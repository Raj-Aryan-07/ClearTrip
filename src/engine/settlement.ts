import type {
  Expense,
  ExpenseCategory,
  LedgerInvariants,
  Member,
  MemberBalanceSummary,
  SettlementPayment,
  SettlementTransfer,
} from '../types';
import { computeEqualSplit } from './money';

export function getEffectiveExpenseShares(
  exp: Expense,
  memberIds: Set<string>
): Record<string, number> {
  const validEntries = Object.entries(exp.split.shares).filter(
    ([memberId, shareMinor]) => Number(shareMinor) > 0 && memberIds.has(memberId)
  );
  const totalShareMinor = Object.values(exp.split.shares).reduce(
    (sum, v) => sum + (v || 0),
    0
  );
  const validSumMinor = validEntries.reduce((sum, [, v]) => sum + (v || 0), 0);

  if (validSumMinor === exp.amountMinor || validSumMinor === totalShareMinor) {
    const out: Record<string, number> = {};
    for (const [memberId, shareMinor] of validEntries) {
      if (shareMinor > 0) out[memberId] = shareMinor;
    }
    return out;
  }

  // Rebalance shares if a participant was removed from the trip
  const remainingIds = validEntries.map(([id]) => id);
  const fallbackIds =
    remainingIds.length > 0 ? remainingIds : memberIds.has(exp.payerId) ? [exp.payerId] : [];
  if (fallbackIds.length === 0 || exp.amountMinor <= 0) return {};
  return computeEqualSplit(exp.amountMinor, fallbackIds);
}

export function computeLedgerStats(
  members: Member[],
  expenses: Expense[],
  settlements: SettlementPayment[] = []
): MemberBalanceSummary[] {
  const map = new Map<string, MemberBalanceSummary>();
  const memberIds = new Set<string>();
  for (const m of members) {
    memberIds.add(m.id);
    map.set(m.id, {
      memberId: m.id,
      paidMinor: 0,
      consumedMinor: 0,
      settledPaidMinor: 0,
      settledReceivedMinor: 0,
      netMinor: 0,
    });
  }

  for (const exp of expenses) {
    if (exp.isDeleted) continue;

    const payerEntry = map.get(exp.payerId);
    if (payerEntry) {
      payerEntry.paidMinor += exp.amountMinor;
    }

    const effectiveShares = getEffectiveExpenseShares(exp, memberIds);
    for (const [memberId, shareMinor] of Object.entries(effectiveShares)) {
      const target = map.get(memberId);
      if (target && shareMinor > 0) {
        target.consumedMinor += shareMinor;
      }
    }
  }

  for (const pay of settlements) {
    const fromEntry = map.get(pay.fromId);
    const toEntry = map.get(pay.toId);
    if (!fromEntry || !toEntry || !Number.isFinite(pay.amountMinor) || pay.amountMinor <= 0) {
      continue;
    }
    fromEntry.settledPaidMinor += pay.amountMinor;
    toEntry.settledReceivedMinor += pay.amountMinor;
  }

  for (const entry of map.values()) {
    entry.netMinor =
      entry.paidMinor -
      entry.consumedMinor +
      entry.settledPaidMinor -
      entry.settledReceivedMinor;
  }

  return Array.from(map.values());
}

export interface NetNode {
  memberId: string;
  netMinor: number;
}

/**
 * Standard greedy max-creditor vs max-debtor settlement in O(n^2).
 */
export function simplifyDebtsGreedy(nodes: NetNode[]): SettlementTransfer[] {
  const debtors = nodes
    .filter((n) => n.netMinor < 0)
    .map((n) => ({ memberId: n.memberId, amount: -n.netMinor }));
  const creditors = nodes
    .filter((n) => n.netMinor > 0)
    .map((n) => ({ memberId: n.memberId, amount: n.netMinor }));

  const transfers: SettlementTransfer[] = [];

  while (debtors.length > 0 && creditors.length > 0) {
    debtors.sort((a, b) => b.amount - a.amount || a.memberId.localeCompare(b.memberId));
    creditors.sort((a, b) => b.amount - a.amount || a.memberId.localeCompare(b.memberId));

    const d = debtors[0];
    const c = creditors[0];
    const settled = Math.min(d.amount, c.amount);

    if (settled > 0) {
      transfers.push({
        fromId: d.memberId,
        toId: c.memberId,
        amountMinor: settled,
      });
    }

    d.amount -= settled;
    c.amount -= settled;
    if (d.amount === 0) debtors.shift();
    if (c.amount === 0) creditors.shift();
  }

  return transfers;
}

const EXACT_DP_MAX_N = 14;

/**
 * Finds the minimum number of settlement payments using Exact Bitmask DP
 * (maximum disjoint zero-sum subset partition) for n <= 14 non-zero balances,
 * with greedy fallback for larger groups.
 */
export function simplifyDebtsExact(nodes: NetNode[]): {
  transfers: SettlementTransfer[];
  solverUsed: 'exact-bitmask-dp' | 'greedy-fallback' | 'none';
  greedyPaymentCount: number;
} {
  const nonZero = nodes
    .filter((n) => n.netMinor !== 0)
    .map((n) => ({ memberId: n.memberId, netMinor: n.netMinor }));

  if (nonZero.length === 0) {
    return { transfers: [], solverUsed: 'none', greedyPaymentCount: 0 };
  }

  const greedyTransfers = simplifyDebtsGreedy(nonZero);
  const totalSum = nonZero.reduce((acc, n) => acc + n.netMinor, 0);

  if (nonZero.length > EXACT_DP_MAX_N || totalSum !== 0) {
    return {
      transfers: greedyTransfers,
      solverUsed: 'greedy-fallback',
      greedyPaymentCount: greedyTransfers.length,
    };
  }

  const n = nonZero.length;
  const fullMask = (1 << n) - 1;
  const subsetSum = new Float64Array(1 << n);

  for (let mask = 1; mask <= fullMask; mask++) {
    const lsb = mask & -mask;
    const bitIdx = Math.clz32(lsb) ^ 31;
    subsetSum[mask] = subsetSum[mask ^ lsb] + nonZero[bitIdx].netMinor;
  }

  // Collect atomic zero-sum subsets (no proper non-empty zero-sum submask)
  const atomicByLowestBit: number[][] = Array.from({ length: n }, () => []);

  for (let mask = 1; mask <= fullMask; mask++) {
    if (subsetSum[mask] !== 0) continue;
    let hasProperZeroSub = false;
    for (let sub = (mask - 1) & mask; sub > 0; sub = (sub - 1) & mask) {
      if (subsetSum[sub] === 0) {
        hasProperZeroSub = true;
        break;
      }
    }
    if (!hasProperZeroSub) {
      const lsb = mask & -mask;
      const bitIdx = Math.clz32(lsb) ^ 31;
      atomicByLowestBit[bitIdx].push(mask);
    }
  }

  const memoCount = new Int32Array(1 << n).fill(-2);
  const memoChoice = new Int32Array(1 << n).fill(0);
  memoCount[0] = 0;

  function solve(mask: number): number {
    if (mask === 0) return 0;
    const cached = memoCount[mask];
    if (cached !== -2) return cached;

    const lsb = mask & -mask;
    const bitIdx = Math.clz32(lsb) ^ 31;
    let best = -1;
    let bestSub = 0;

    const candidates = atomicByLowestBit[bitIdx];
    for (let i = 0; i < candidates.length; i++) {
      const sub = candidates[i];
      if ((sub & mask) !== sub) continue;
      const remCount = solve(mask ^ sub);
      if (remCount >= 0 && 1 + remCount > best) {
        best = 1 + remCount;
        bestSub = sub;
      }
    }

    memoCount[mask] = best;
    memoChoice[mask] = bestSub;
    return best;
  }

  const maxSubsets = solve(fullMask);
  if (maxSubsets <= 0) {
    return {
      transfers: greedyTransfers,
      solverUsed: 'exact-bitmask-dp',
      greedyPaymentCount: greedyTransfers.length,
    };
  }

  const exactTransfers: SettlementTransfer[] = [];
  let cursor = fullMask;
  while (cursor > 0) {
    const sub = memoChoice[cursor];
    if (!sub) break;
    const groupNodes: NetNode[] = [];
    for (let bit = 0; bit < n; bit++) {
      if ((sub & (1 << bit)) !== 0) {
        groupNodes.push(nonZero[bit]);
      }
    }
    exactTransfers.push(...simplifyDebtsGreedy(groupNodes));
    cursor ^= sub;
  }

  // Defensive guarantee: exact never exceeds greedy
  if (exactTransfers.length > greedyTransfers.length) {
    return {
      transfers: greedyTransfers,
      solverUsed: 'exact-bitmask-dp',
      greedyPaymentCount: greedyTransfers.length,
    };
  }

  return {
    transfers: exactTransfers,
    solverUsed: 'exact-bitmask-dp',
    greedyPaymentCount: greedyTransfers.length,
  };
}

export function verifyLedgerInvariants(
  expenses: Expense[],
  balances: MemberBalanceSummary[],
  transfers: SettlementTransfer[],
  solverUsed: 'exact-bitmask-dp' | 'greedy-fallback' | 'none',
  greedyPaymentCount: number
): LedgerInvariants {
  const activeExpenses = expenses.filter((e) => !e.isDeleted);
  const allExpensesBalanced = activeExpenses.every((exp) => {
    const shares = Object.values(exp.split.shares);
    if (shares.some((v) => !Number.isInteger(v) || v < 0)) return false;
    const sumShares = shares.reduce((a, b) => a + b, 0);
    return sumShares === exp.amountMinor;
  });

  const netBalancesSumMinor = balances.reduce((acc, b) => acc + b.netMinor, 0);

  const residual = new Map<string, number>();
  for (const b of balances) {
    residual.set(b.memberId, b.netMinor);
  }
  for (const t of transfers) {
    residual.set(t.fromId, (residual.get(t.fromId) ?? 0) + t.amountMinor);
    residual.set(t.toId, (residual.get(t.toId) ?? 0) - t.amountMinor);
  }
  const settlementClearsAllNets = Array.from(residual.values()).every((v) => v === 0);

  return {
    allExpensesBalanced,
    netBalancesSumMinor,
    settlementClearsAllNets,
    solverUsed,
    greedyPaymentCount,
    actualPaymentCount: transfers.length,
    paymentsSaved: Math.max(0, greedyPaymentCount - transfers.length),
  };
}

export function buildCategoryTotals(
  expenses: Expense[]
): Array<{ category: ExpenseCategory; totalMinor: number }> {
  const totals: Record<ExpenseCategory, number> = {
    stay: 0,
    food: 0,
    transport: 0,
    activities: 0,
    shopping: 0,
    other: 0,
  };
  for (const exp of expenses) {
    if (exp.isDeleted) continue;
    if (Object.prototype.hasOwnProperty.call(totals, exp.category)) {
      totals[exp.category] += exp.amountMinor;
    } else {
      totals.other += exp.amountMinor;
    }
  }
  return (Object.keys(totals) as ExpenseCategory[])
    .map((category) => ({ category, totalMinor: totals[category] }))
    .filter((x) => x.totalMinor > 0)
    .sort((a, b) => b.totalMinor - a.totalMinor);
}

export function buildDayWiseTotals(
  expenses: Expense[]
): Array<{ date: string; totalMinor: number }> {
  const byDate = new Map<string, number>();
  for (const exp of expenses) {
    if (exp.isDeleted) continue;
    byDate.set(exp.date, (byDate.get(exp.date) ?? 0) + exp.amountMinor);
  }
  return Array.from(byDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, totalMinor]) => ({ date, totalMinor }));
}

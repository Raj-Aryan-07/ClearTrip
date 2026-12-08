import type {
  ExplainGraphMode,
  MemberExplainPacket,
  MemberExpenseLine,
  TripState,
} from '../types';
import { computeBudgetGuard } from './budget';
import { formatCurrencyMinor, getTripDayLabel } from './dates';
import { getMemberExclusionReason } from './eligibility';
import {
  computeLedgerStats,
  getEffectiveExpenseShares,
  simplifyDebtsExact,
} from './settlement';

export function buildMemberExplainPacket(
  state: TripState,
  targetMemberId: string
): MemberExplainPacket {
  const member =
    state.members.find((m) => m.id === targetMemberId) ?? state.members[0];
  if (!member) {
    return {
      memberId: targetMemberId,
      memberName: 'Member',
      role: 'member',
      joinedAt: '',
      activePeriods: [],
      activeWindowLabel: 'Not joined',
      paidMinor: 0,
      consumedMinor: 0,
      netMinor: 0,
      owesTo: [],
      owedBy: [],
      includedExpenses: [],
      excludedExpenses: [],
      relevantAuditLogs: [],
    };
  }

  const memberNameById = new Map(state.members.map((m) => [m.id, m.displayName]));
  const balances = computeLedgerStats(state.members, state.expenses, state.settlements);
  const { transfers } = simplifyDebtsExact(
    balances.map((b) => ({ memberId: b.memberId, netMinor: b.netMinor }))
  );

  const myBalance = balances.find((b) => b.memberId === member.id) ?? {
    memberId: member.id,
    paidMinor: 0,
    consumedMinor: 0,
    settledPaidMinor: 0,
    settledReceivedMinor: 0,
    netMinor: 0,
  };

  const owesTo = transfers
    .filter((t) => t.fromId === member.id)
    .map((t) => ({
      toId: t.toId,
      toName: memberNameById.get(t.toId) ?? 'Member',
      amountMinor: t.amountMinor,
    }));

  const owedBy = transfers
    .filter((t) => t.toId === member.id)
    .map((t) => ({
      fromId: t.fromId,
      fromName: memberNameById.get(t.fromId) ?? 'Member',
      amountMinor: t.amountMinor,
    }));

  const includedExpenses: MemberExpenseLine[] = [];
  const excludedExpenses: MemberExpenseLine[] = [];

  const memberIds = new Set(state.members.map((m) => m.id));
  const activeExpenses = state.expenses
    .filter((e) => !e.isDeleted)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);

  for (const exp of activeExpenses) {
    const effectiveShares = getEffectiveExpenseShares(exp, memberIds);
    const shareMinor = effectiveShares[member.id] ?? 0;
    const isOverride = exp.overrideIncluded?.includes(member.id) ?? false;
    const payerName = memberNameById.get(exp.payerId) ?? 'Member';
    const dayLabel = getTripDayLabel(state.trip.startDate, exp.date);

    if (shareMinor > 0) {
      let reason = `Active on ${dayLabel} (${exp.date})`;
      if (exp.isFixed) reason = 'Fixed up-front trip cost';
      else if (isOverride) reason = 'Explicitly included by Trip Admin';

      includedExpenses.push({
        expenseId: exp.id,
        title: exp.title,
        date: exp.date,
        dayLabel,
        totalMinor: exp.amountMinor,
        payerId: exp.payerId,
        payerName,
        shareMinor,
        included: true,
        reason,
        isFixed: exp.isFixed,
        isOverride,
      });
    } else {
      const exclusion =
        getMemberExclusionReason(member, exp.date) ??
        'Not selected in this expense split';
      excludedExpenses.push({
        expenseId: exp.id,
        title: exp.title,
        date: exp.date,
        dayLabel,
        totalMinor: exp.amountMinor,
        payerId: exp.payerId,
        payerName,
        shareMinor: 0,
        included: false,
        reason: exclusion,
        isFixed: exp.isFixed,
        isOverride: false,
      });
    }
  }

  const activeWindowLabel = (member.periods || [])
    .map((p) => {
      const fromLabel = getTripDayLabel(state.trip.startDate, p.from);
      if (!p.to) return `${fromLabel} (${p.from}) → Present`;
      const toLabel = getTripDayLabel(state.trip.startDate, p.to);
      return `${fromLabel} (${p.from}) → ${toLabel} (${p.to})`;
    })
    .join(', ');

  const relevantAuditLogs = state.audit
    .filter(
      (a) =>
        a.actorId === member.id ||
        a.targetId === member.id ||
        a.summary.toLowerCase().includes(member.displayName.toLowerCase())
    )
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, 8)
    .map((a) => ({
      summary: a.summary,
      timestamp: a.timestamp,
      actorName: a.actorName,
    }));

  return {
    memberId: member.id,
    memberName: member.displayName,
    role: member.role,
    joinedAt: member.joinedAt,
    activePeriods: member.periods,
    activeWindowLabel: activeWindowLabel || 'No active period recorded',
    paidMinor: myBalance.paidMinor,
    consumedMinor: myBalance.consumedMinor,
    netMinor: myBalance.netMinor,
    owesTo,
    owedBy,
    includedExpenses,
    excludedExpenses,
    relevantAuditLogs,
  };
}

export interface ExplainerReply {
  text: string;
  graphMode: ExplainGraphMode;
  packet: MemberExplainPacket;
  highlightMemberId: string;
}

export function buildTripOverviewForAI(state: TripState) {
  const memberNameById = new Map(state.members.map((m) => [m.id, m.displayName]));
  const balances = computeLedgerStats(state.members, state.expenses, state.settlements);
  const { transfers, greedyPaymentCount } = simplifyDebtsExact(
    balances.map((b) => ({ memberId: b.memberId, netMinor: b.netMinor }))
  );
  const budget = computeBudgetGuard(state);
  const activeExpenses = state.expenses.filter((e) => !e.isDeleted);
  const outboundTransportMinor = activeExpenses
    .filter((e) => e.category === 'transport')
    .reduce((s, e) => s + e.amountMinor, 0);
  const nonTransportMinor = activeExpenses
    .filter((e) => e.category !== 'transport')
    .reduce((s, e) => s + e.amountMinor, 0);

  return {
    tripName: state.trip.name,
    origin: state.trip.origin,
    destination: state.trip.destination,
    startDate: state.trip.startDate,
    endDate: state.trip.endDate,
    currency: state.trip.baseCurrency || 'INR',
    budgetSummary: budget.hasBudget
      ? {
          initialBudgetRupees: Number((budget.initialBudgetMinor / 100).toFixed(2)),
          spentRupees: Number((budget.totalSpentMinor / 100).toFixed(2)),
          outboundTransportRupees: Number((outboundTransportMinor / 100).toFixed(2)),
          nonTransportSpentRupees: Number((nonTransportMinor / 100).toFixed(2)),
          remainingTotalRupees: Number((budget.remainingTotalMinor / 100).toFixed(2)),
          returnReserveRupees: Number((budget.returnReserveMinor / 100).toFixed(2)),
          safeToSpendAtDestinationRupees: Number((budget.safeToSpendMinor / 100).toFixed(2)),
          safeDailyCapRupees: Number((budget.safeDailyCapMinor / 100).toFixed(2)),
          daysRemaining: budget.daysRemaining,
          status: budget.status,
        }
      : {
          initialBudgetRupees: null,
          spentRupees: Number((budget.totalSpentMinor / 100).toFixed(2)),
          outboundTransportRupees: Number((outboundTransportMinor / 100).toFixed(2)),
          nonTransportSpentRupees: Number((nonTransportMinor / 100).toFixed(2)),
          suggestedReturnReserveRupees: Number((budget.suggestedReturnReserveMinor / 100).toFixed(2)),
          status: 'unconfigured',
        },
    members: state.members.map((m) => {
      const b = balances.find((x) => x.memberId === m.id);
      return {
        name: m.displayName,
        role: m.role,
        activeWindow: (m.periods || [])
          .map((p) => `${p.from} to ${p.to || 'Present'}`)
          .join(', '),
        paidRupees: Number(((b?.paidMinor ?? 0) / 100).toFixed(2)),
        consumedRupees: Number(((b?.consumedMinor ?? 0) / 100).toFixed(2)),
        netRupees: Number(((b?.netMinor ?? 0) / 100).toFixed(2)),
      };
    }),
    minimalSettlements: transfers.map((t) => ({
      from: memberNameById.get(t.fromId) ?? t.fromId,
      to: memberNameById.get(t.toId) ?? t.toId,
      amountRupees: Number((t.amountMinor / 100).toFixed(2)),
    })),
    greedyPaymentCount,
    expenses: state.expenses
      .filter((e) => !e.isDeleted)
      .map((e) => {
        const effectiveShares = getEffectiveExpenseShares(
          e,
          new Set(state.members.map((m) => m.id))
        );
        return {
          title: e.title,
          date: e.date,
          category: e.category,
          paidBy: memberNameById.get(e.payerId) ?? e.payerId,
          amountRupees: Number((e.amountMinor / 100).toFixed(2)),
          participants: Object.entries(effectiveShares)
            .filter(([, s]) => s > 0)
            .map(([id, s]) => `${memberNameById.get(id) ?? id}: ${formatCurrencyMinor(s, state.trip.baseCurrency || 'INR', { hideZeroDecimals: true })}`),
        };
      }),
  };
}

/**
 * 100% deterministic log-reader & Q&A explainer. Works completely offline
 * with zero external API calls and never hallucinates a paisa.
 */
export function answerTripQuestionDeterministic(
  state: TripState,
  question: string,
  activeMemberId: string,
  chatHistory: Array<{ role: 'user' | 'bot'; text: string }> = []
): ExplainerReply {
  const lower = question.toLowerCase();
  const recentUserHistory = chatHistory
    .filter((m) => m.role === 'user')
    .slice(-4)
    .map((m) => m.text.toLowerCase())
    .join(' ');
  const contextText = `${recentUserHistory} ${lower}`.trim();
  const currency = state.trip.baseCurrency || 'INR';

  // Detect ALL mentioned members using Unicode word boundaries sorted by position
  const mentionedMembers = state.members
    .map((m) => {
      const escaped = m.displayName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const match = escaped
        ? new RegExp(`(?:^|[^\\p{L}\\p{N}_])${escaped}(?=$|[^\\p{L}\\p{N}_])`, 'iu').exec(question)
        : null;
      return {
        member: m,
        pos: match ? match.index : -1,
      };
    })
    .filter((entry) => entry.pos !== -1)
    .sort((a, b) => a.pos - b.pos)
    .map((entry) => entry.member);

  const primaryMember = mentionedMembers[0];
  const secondaryMembers = mentionedMembers.slice(1);
  const targetId = primaryMember ? primaryMember.id : activeMemberId;
  const packet = buildMemberExplainPacket(state, targetId);

  const fmt = (minor: number, showSign = false) =>
    formatCurrencyMinor(minor, currency, { showSign, hideZeroDecimals: true });

  // Return-Safe Budget Guard Q&A (supports conversational follow-ups like "no like 3000 was one way and see other expenses to reach")
  const hasFollowUpBudgetSignal =
    lower.includes('one way') ||
    lower.includes('one-way') ||
    lower.includes('to reach') ||
    lower.includes('other expense') ||
    lower.includes('other expence');
  const historyHasBudget =
    recentUserHistory.includes('budget') ||
    recentUserHistory.includes('return') ||
    /\b\d+(?:\.\d+)?\s*k\b/.test(recentUserHistory);
  const isMemberRejoinReturn =
    /\b(?:when|did|has)\b/.test(lower) &&
    mentionedMembers.length > 0 &&
    /\breturn(?:ed|ing)?\b/.test(lower) &&
    !/\b(?:budget|fare|reserve|money|cost|spend|expend|afford|\d+k)\b/.test(lower);
  const asksReturnBudget =
    !isMemberRejoinReturn &&
    (/\breturn\s+(?:fare|trip|travel|reserve|budget|cost|money|ticket)|(?:enough|safe|left|money|afford|budget|expend)\b.*\breturn\b|\breturn\b.*\b(?:home|origin|destination)\b/.test(
      lower
    ) ||
      lower.includes('to return'));

  const asksBudgetOrReturn =
    lower.includes('budget') ||
    asksReturnBudget ||
    lower.includes('travel back') ||
    lower.includes('come back') ||
    lower.includes('expend') ||
    lower.includes('reserve') ||
    lower.includes('afford') ||
    lower.includes('remaining') ||
    lower.includes('money left') ||
    lower.includes('safe to spend') ||
    /\b\d+(?:,\d+)*(?:\.\d+)?\s*k\b/.test(lower) ||
    (hasFollowUpBudgetSignal && (historyHasBudget || Boolean(state.trip.initialBudgetMinor)));

  if (asksBudgetOrReturn) {
    // Scan current message first, then prior chat turns, for an inline budget (e.g. "12k" / "12,000" / "12000 budget")
    const extractInlineBudgetMinor = (txt: string): number | undefined => {
      const strippedOneWay = txt.replace(
        /(\d[\d,]*(?:\.\d+)?)\s*(?:k)?\s*(?:was\s*)?(?:one[\s-]*way|1[\s-]*way)/gi,
        ' '
      );
      const kMatch = strippedOneWay.match(
        /(?:budget|with|have|of|is|was|in|rs\.?|₹)?\s*(\d[\d,]*(?:\.\d+)?)\s*k\b/
      );
      if (kMatch) {
        const parsed = parseFloat(kMatch[1].replace(/,/g, ''));
        if (Number.isFinite(parsed) && parsed > 0) return Math.round(parsed * 1000 * 100);
      }
      const numMatch =
        strippedOneWay.match(/(?:budget(?:\s*(?:is|was|of|in))?|initial|rs\.?|₹)\s*(\d[\d,]{2,})/) ||
        strippedOneWay.match(/\b(\d[\d,]{2,})\s*budget\b/);
      if (numMatch) {
        const parsed = parseInt(numMatch[1].replace(/,/g, ''), 10);
        if (Number.isFinite(parsed) && parsed > 0) return Math.round(parsed * 100);
      }
      return undefined;
    };

    const inlineBudgetMinor =
      extractInlineBudgetMinor(lower) ?? extractInlineBudgetMinor(contextText);

    const activeExps = state.expenses.filter((e) => !e.isDeleted);
    const transportMinor = activeExps
      .filter((e) => e.category === 'transport')
      .reduce((s, e) => s + e.amountMinor, 0);

    // If user explicitly mentions a one-way cost (e.g. "3000 was one way" or "3k was one way"), treat transport as outbound one-way
    const oneWayNumMatch = lower.match(
      /(\d[\d,]*(?:\.\d+)?)\s*(k)?\s*(?:was\s*)?(?:one[\s-]*way|1[\s-]*way)/
    );
    let parsedOneWayMinor: number | undefined;
    if (oneWayNumMatch) {
      const rawOneWay = parseFloat(oneWayNumMatch[1].replace(/,/g, ''));
      const scaledRupees = oneWayNumMatch[2] ? rawOneWay * 1000 : rawOneWay;
      if (Number.isFinite(scaledRupees) && (oneWayNumMatch[2] || scaledRupees >= 50)) {
        parsedOneWayMinor = Math.round(scaledRupees * 100);
      }
    }
    const effectiveReserveOverride =
      parsedOneWayMinor !== undefined || lower.includes('one way') || lower.includes('one-way')
        ? Math.max(parsedOneWayMinor ?? 0, transportMinor)
        : undefined;

    const effectiveBudgetMinor = inlineBudgetMinor ?? state.trip.initialBudgetMinor;
    const guard = computeBudgetGuard(
      state,
      effectiveBudgetMinor,
      effectiveReserveOverride !== undefined && effectiveReserveOverride > 0
        ? effectiveReserveOverride
        : undefined
    );

    const expBreakdown =
      activeExps.length > 0
        ? activeExps.map((e) => `${e.title} (${fmt(e.amountMinor)})`).join(' + ')
        : 'none logged yet';

    if (!guard.hasBudget) {
      return {
        text: `Expenses to reach ${state.trip.destination}: ${expBreakdown} = ${fmt(guard.totalSpentMinor)} total spent (outbound transport: ${fmt(transportMinor)}). Set your Initial Budget in Spend tab (or mention e.g. "12k budget") to lock ${fmt(transportMinor > 0 ? transportMinor : guard.suggestedReturnReserveMinor)} for returning to ${state.trip.origin}.`,
        graphMode: 'category-day',
        packet,
        highlightMemberId: packet.memberId,
      };
    }

    const originDest = `${state.trip.destination} → ${state.trip.origin}`;
    if (guard.deficitMinor > 0) {
      const remainingPhrase =
        guard.remainingTotalMinor < 0
          ? `overspent by ${fmt(-guard.remainingTotalMinor)}`
          : `leaving ${fmt(guard.remainingTotalMinor)}`;
      return {
        text: `Budget Alert! Out of ${fmt(guard.initialBudgetMinor)}, expenses so far (${expBreakdown}) total ${fmt(guard.totalSpentMinor)}, ${remainingPhrase}. With ${fmt(guard.returnReserveMinor)} needed for return travel (${originDest}), you are ${fmt(guard.deficitMinor)} short of your return fare — ${fmt(0)} safe spend left.`,
        graphMode: 'category-day',
        packet,
        highlightMemberId: packet.memberId,
      };
    }

    return {
      text: `Out of ${fmt(guard.initialBudgetMinor)} initial budget, logged expenses (${expBreakdown}) total ${fmt(guard.totalSpentMinor)}, leaving ${fmt(guard.remainingTotalMinor)}. Locking ${fmt(guard.returnReserveMinor)} for your return trip (${originDest}), you can safely spend ${fmt(guard.safeToSpendMinor)} at ${state.trip.destination} (${fmt(guard.safeDailyCapMinor)}/day for ${guard.daysRemaining} day(s) left).`,
      graphMode: 'category-day',
      packet,
      highlightMemberId: packet.memberId,
    };
  }

  // Choose the most illustrative graph mode
  const asksSettlementStrong =
    lower.includes('owe') ||
    lower.includes('whom') ||
    lower.includes('settle') ||
    lower.includes('shrink') ||
    lower.includes('debt') ||
    lower.includes('simplif');
  const asksEligibility =
    lower.includes('why') ||
    lower.includes('when') ||
    lower.includes('join') ||
    lower.includes('leave') ||
    lower.includes('left') ||
    lower.includes('rejoin') ||
    lower.includes('late') ||
    lower.includes('exclude') ||
    lower.includes('eligib');
  let graphMode: ExplainGraphMode = 'paid-vs-consumed';
  if (asksSettlementStrong) {
    graphMode = 'settlement-morph';
  } else if (asksEligibility) {
    graphMode = 'eligibility-timeline';
  } else if (/\bpay(?:s|ing|ment)?\b/i.test(lower)) {
    graphMode = 'settlement-morph';
  } else if (
    lower.includes('category') ||
    lower.includes('day') ||
    lower.includes('most') ||
    lower.includes('trend')
  ) {
    graphMode = 'category-day';
  }

  const paidStr = fmt(packet.paidMinor);
  const consumedStr = fmt(packet.consumedMinor);
  const netStr = fmt(packet.netMinor, true);
  const myBalance = computeLedgerStats(state.members, state.expenses, state.settlements).find(
    (b) => b.memberId === packet.memberId
  );
  const settledParts: string[] = [];
  if (myBalance && myBalance.settledPaidMinor > 0) {
    settledParts.push(`settled paid ${fmt(myBalance.settledPaidMinor)}`);
  }
  if (myBalance && myBalance.settledReceivedMinor > 0) {
    settledParts.push(`settled received ${fmt(myBalance.settledReceivedMinor)}`);
  }
  const settledSuffix = settledParts.length > 0 ? ` (${settledParts.join(', ')})` : '';

  if (graphMode === 'eligibility-timeline') {
    const excludedNote =
      packet.excludedExpenses.length > 0
        ? ` Excluded from ${packet.excludedExpenses.length} expense(s) (${packet.excludedExpenses
            .slice(0, 2)
            .map((e) => `${e.dayLabel} ${e.title}: ${e.reason}`)
            .join('; ')}).`
        : ' Eligible for all trip expenses in your active window.';
    const includedNote =
      packet.includedExpenses.length > 0
        ? ` Charged in ${packet.includedExpenses.length} expense(s) totaling ${consumedStr}.`
        : ` Charged ${fmt(0)} across expenses.`;
    const settleTail =
      packet.owesTo.length > 0
        ? ` Owes ${packet.owesTo.map((o) => `${o.toName} ${fmt(o.amountMinor)}`).join(', ')}.`
        : packet.owedBy.length > 0
        ? ` Owed ${packet.owedBy.map((o) => `${fmt(o.amountMinor)} by ${o.fromName}`).join(', ')}.`
        : '';

    return {
      text: `${packet.memberName} has been active from ${packet.activeWindowLabel}.${excludedNote}${includedNote} Net balance: ${netStr}.${settleTail}`,
      graphMode,
      packet,
      highlightMemberId: packet.memberId,
    };
  }

  if (graphMode === 'settlement-morph') {
    const balances = computeLedgerStats(state.members, state.expenses, state.settlements);
    const { transfers, greedyPaymentCount } = simplifyDebtsExact(
      balances.map((b) => ({ memberId: b.memberId, netMinor: b.netMinor }))
    );

    // Handle pairwise / multi-person query e.g. "how much Karan owes to Neha and Riya"
    if (secondaryMembers.length > 0) {
      const pairwiseParts = secondaryMembers.map((other) => {
        const directPay = transfers.find(
          (t) => t.fromId === packet.memberId && t.toId === other.id
        );
        if (directPay) {
          return `${packet.memberName} pays ${other.displayName} ${fmt(directPay.amountMinor)}`;
        }
        const otherPay = transfers.find(
          (t) => t.fromId === other.id && t.toId === packet.memberId
        );
        if (otherPay) {
          return `${other.displayName} pays ${packet.memberName} ${fmt(otherPay.amountMinor)}`;
        }
        const otherBal = balances.find((b) => b.memberId === other.id);
        const otherStatus =
          (otherBal?.netMinor ?? 0) < 0
            ? `${other.displayName} is also a debtor (net ${fmt(otherBal?.netMinor ?? 0, true)})`
            : (otherBal?.netMinor ?? 0) > 0
            ? `${other.displayName} is owed ${fmt(otherBal?.netMinor ?? 0)} net`
            : `${other.displayName} is at ${fmt(0)}`;
        return `${fmt(0)} direct to ${other.displayName} (${otherStatus})`;
      });

      const overallDuty =
        packet.owesTo.length > 0
          ? `${packet.memberName}'s actual simplified settlement is ${packet.owesTo
              .map((o) => `${fmt(o.amountMinor)} to ${o.toName}`)
              .join(', ')}`
          : packet.owedBy.length > 0
          ? `${packet.memberName} is owed ${packet.owedBy
              .map((o) => `${fmt(o.amountMinor)} from ${o.fromName}`)
              .join(', ')}`
          : `${packet.memberName} is completely settled at ${fmt(0)}`;

      return {
        text: `Between ${packet.memberName} and ${secondaryMembers
          .map((s) => s.displayName)
          .join(' & ')}: ${pairwiseParts.join('; ')}. Overall, ${overallDuty} (active since ${packet.activeWindowLabel}; Paid ${paidStr} vs. consumed ${consumedStr}).`,
        graphMode,
        packet,
        highlightMemberId: packet.memberId,
      };
    }

    let settleLine = `${packet.memberName}'s balance is completely settled (${fmt(0)}).`;
    if (packet.owesTo.length > 0) {
      settleLine = `${packet.memberName} owes ${packet.owesTo
        .map((o) => `${o.toName} ${fmt(o.amountMinor)}`)
        .join(', ')} (active since ${packet.activeWindowLabel}).`;
    } else if (packet.owedBy.length > 0) {
      settleLine = `${packet.memberName} is owed ${packet.owedBy
        .map((o) => `${fmt(o.amountMinor)} from ${o.fromName}`)
        .join(', ')}.`;
    }

    return {
      text: `${settleLine} Paid ${paidStr} vs. consumed ${consumedStr} (net ${netStr}). Exact Bitmask DP settles the whole trip in ${transfers.length} payment(s)${
        greedyPaymentCount > transfers.length
          ? ` (saving ${greedyPaymentCount - transfers.length} vs greedy)`
          : ''
      }.`,
      graphMode,
      packet,
      highlightMemberId: packet.memberId,
    };
  }

  if (graphMode === 'category-day') {
    const activeExp = state.expenses.filter((e) => !e.isDeleted);
    const totalMinor = activeExp.reduce((s, e) => s + e.amountMinor, 0);
    const byCat = new Map<string, number>();
    for (const e of activeExp) {
      byCat.set(e.category, (byCat.get(e.category) ?? 0) + e.amountMinor);
    }
    const topCat = Array.from(byCat.entries()).sort((a, b) => b[1] - a[1])[0];
    const topCatText = topCat
      ? `Top category is ${topCat[0].toUpperCase()} (${fmt(topCat[1])}).`
      : 'No expenses logged yet.';

    return {
      text: `Total trip spend is ${fmt(totalMinor)} across ${activeExp.length} expense(s). ${topCatText} ${packet.memberName}'s personal share is ${consumedStr} (active ${packet.activeWindowLabel}).`,
      graphMode,
      packet,
      highlightMemberId: packet.memberId,
    };
  }

  // Default: paid-vs-consumed full personal summary
  const actionText =
    packet.owesTo.length > 0
      ? `Settlement: pay ${packet.owesTo.map((o) => `${o.toName} ${fmt(o.amountMinor)}`).join(', ')}.`
      : packet.owedBy.length > 0
      ? `Settlement: receive ${packet.owedBy.map((o) => `${fmt(o.amountMinor)} from ${o.fromName}`).join(', ')}.`
      : `All settled at ${fmt(0)}.`;

  return {
    text: `${packet.memberName} (active ${packet.activeWindowLabel}) paid ${paidStr} and consumed ${consumedStr}${settledSuffix}, giving a net balance of ${netStr}. ${actionText}`,
    graphMode,
    packet,
    highlightMemberId: packet.memberId,
  };
}

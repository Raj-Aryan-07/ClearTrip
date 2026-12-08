import type { ExpenseCategory } from '../types';

export const MAX_AMOUNT_MINOR = 100_000_000; // ₹10,00,000.00 safety cap

export const EXPENSE_CATEGORIES: Array<{ id: ExpenseCategory; label: string }> = [
  { id: 'stay', label: 'Stay' },
  { id: 'food', label: 'Food' },
  { id: 'transport', label: 'Transport' },
  { id: 'activities', label: 'Activities' },
  { id: 'shopping', label: 'Shopping' },
  { id: 'other', label: 'Other' },
];

export function toMinorUnits(majorAmount: number): number {
  if (!Number.isFinite(majorAmount)) return 0;
  const rounded = Math.round(
    Math.sign(majorAmount) * (Math.abs(majorAmount) * 100 + 1e-6)
  );
  return rounded === 0 ? 0 : rounded;
}

/**
 * Deterministic equal split in integer minor units (paise).
 * Distributes remainder (amountMinor % n) one unit at a time starting from
 * (rotationIndex % n) so rounding dust never always penalizes the first person.
 */
export function computeEqualSplit(
  amountMinor: number,
  participantIds: string[],
  rotationIndex: number = 0
): Record<string, number> {
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
    throw new Error('Expense amount must be a positive integer in minor units.');
  }
  const uniqueIds = Array.from(new Set(participantIds)).filter(
    (id) => Boolean(id) && id !== '__proto__' && id !== 'constructor' && id !== 'prototype'
  );
  if (uniqueIds.length === 0) {
    throw new Error('At least one participant is required to split an expense.');
  }

  const n = uniqueIds.length;
  const base = Math.floor(amountMinor / n);
  const remainder = amountMinor % n;
  const safeRotation = Number.isFinite(rotationIndex) ? Math.trunc(rotationIndex) : 0;
  const startOffset = ((safeRotation % n) + n) % n;

  const shares: Record<string, number> = {};
  for (const id of uniqueIds) {
    shares[id] = base;
  }

  for (let i = 0; i < remainder; i++) {
    const idx = (startOffset + i) % n;
    shares[uniqueIds[idx]] += 1;
  }

  return shares;
}

export interface ExactSplitValidation {
  valid: boolean;
  allocatedMinor: number;
  remainingMinor: number;
  error?: string;
}

export function validateExactSplit(
  amountMinor: number,
  shares: Record<string, number>
): ExactSplitValidation {
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
    return {
      valid: false,
      allocatedMinor: 0,
      remainingMinor: amountMinor,
      error: 'Enter a valid positive amount.',
    };
  }

  let allocated = 0;
  for (const [memberId, val] of Object.entries(shares)) {
    if (!memberId || memberId === '__proto__' || memberId === 'constructor' || memberId === 'prototype') {
      continue;
    }
    if (!Number.isInteger(val) || val < 0) {
      return {
        valid: false,
        allocatedMinor: allocated,
        remainingMinor: amountMinor - allocated,
        error: 'Each exact share must be zero or a positive amount.',
      };
    }
    allocated += val;
  }

  if (allocated === 0) {
    return {
      valid: false,
      allocatedMinor: 0,
      remainingMinor: amountMinor,
      error: 'At least one participant must have a non-zero share.',
    };
  }

  const remaining = amountMinor - allocated;
  if (remaining !== 0) {
    return {
      valid: false,
      allocatedMinor: allocated,
      remainingMinor: remaining,
      error:
        remaining > 0
          ? 'Exact shares are below the expense total.'
          : 'Exact shares exceed the expense total.',
    };
  }

  return {
    valid: true,
    allocatedMinor: allocated,
    remainingMinor: 0,
  };
}

export function validateExpenseDraft(params: {
  title: string;
  amountMinor: number;
  payerId: string;
  participantIds: string[];
  splitType: 'equal' | 'exact';
  exactShares?: Record<string, number>;
}): string | null {
  if (!params.title.trim()) return 'Please enter an expense title.';
  if (!Number.isInteger(params.amountMinor) || params.amountMinor <= 0) {
    return 'Amount must be greater than zero.';
  }
  if (params.amountMinor > MAX_AMOUNT_MINOR) {
    return 'Amount exceeds the single-expense safety limit.';
  }
  if (!params.payerId) return 'Select who paid for this expense.';
  if (params.participantIds.length === 0) {
    return 'Select at least one person to split this expense among.';
  }
  if (params.splitType === 'exact') {
    const res = validateExactSplit(params.amountMinor, params.exactShares ?? {});
    if (!res.valid) return res.error ?? 'Exact shares must sum to total.';
  }
  return null;
}

/**
 * Pure idempotency + version helper for concurrent expense writes (PS Sec 5 #7).
 */
export function applyExpenseWithIdempotency<
  T extends { id: string; idempotencyKey: string; version: number }
>(
  expenses: T[],
  incoming: T,
  expectedVersion?: number
): { expenses: T[]; deduplicated: boolean; conflict?: boolean } {
  const dup = incoming.idempotencyKey
    ? expenses.find(
        (e) => e.idempotencyKey === incoming.idempotencyKey && e.id !== incoming.id
      )
    : undefined;
  if (dup) return { expenses, deduplicated: true };

  const idx = expenses.findIndex((e) => e.id === incoming.id);
  if (idx !== -1) {
    if (expectedVersion !== undefined && expenses[idx].version !== expectedVersion) {
      return { expenses, deduplicated: false, conflict: true };
    }
    const next = [...expenses];
    next[idx] = { ...incoming, version: expenses[idx].version + 1 };
    return { expenses: next, deduplicated: false };
  }
  if (expectedVersion !== undefined) {
    return { expenses, deduplicated: false, conflict: true };
  }
  return { expenses: [...expenses, incoming], deduplicated: false };
}

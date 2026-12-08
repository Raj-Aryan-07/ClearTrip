import type { Expense, Member } from '../types';

/**
 * Date-inclusive active check at YYYY-MM-DD calendar granularity in trip timezone.
 * - Same-day joiners (from <= date) ARE eligible on their join date.
 * - Early leavers (date <= to) ARE eligible on their leave date, excluded strictly after.
 * - Rejoiners have multiple { from, to? } periods; gap days remain uncharged.
 */
export function isMemberActiveOnDate(member: Member, expenseDate: string): boolean {
  if (!member.periods || member.periods.length === 0) return false;
  return member.periods.some((period) => {
    const afterStart = period.from <= expenseDate;
    const beforeEnd = !period.to || expenseDate <= period.to;
    return afterStart && beforeEnd;
  });
}

export function getDefaultEligibleMemberIds(members: Member[], expenseDate: string): string[] {
  return members
    .filter((m) => isMemberActiveOnDate(m, expenseDate))
    .map((m) => m.id);
}

export function getMemberExclusionReason(member: Member, expenseDate: string): string | null {
  if (isMemberActiveOnDate(member, expenseDate)) return null;
  const sorted = [...(member.periods || [])].sort((a, b) => a.from.localeCompare(b.from));
  if (sorted.length === 0) return 'No active trip dates';

  const firstPeriod = sorted[0];
  if (expenseDate < firstPeriod.from) {
    return `Joined on ${firstPeriod.from} (after expense date)`;
  }

  let latestEnd = firstPeriod.to;
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i];
    if (p.to && (!latestEnd || p.to > latestEnd)) {
      latestEnd = p.to;
    }
    const next = sorted[i + 1];
    if (next && latestEnd && expenseDate > latestEnd && expenseDate < next.from) {
      return `Inactive between ${latestEnd} and ${next.from}`;
    }
    if (!next && latestEnd && expenseDate > latestEnd) {
      return `Left after ${latestEnd}`;
    }
  }

  return 'Not active on this date';
}

/**
 * Determines if a member is eligible to be charged for an expense,
 * factoring in fixed up-front costs and explicit Admin overrides.
 */
export function isMemberEligibleForExpense(
  member: Member,
  expense: Pick<Expense, 'date' | 'isFixed' | 'overrideIncluded'>
): boolean {
  if (expense.isFixed) return true;
  if (expense.overrideIncluded?.includes(member.id)) return true;
  return isMemberActiveOnDate(member, expense.date);
}

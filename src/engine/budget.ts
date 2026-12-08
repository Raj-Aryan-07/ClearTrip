import type { TravelMode, TripState } from '../types';
import { formatLocalDate, getTripDayNumber } from './dates';
import { sortStops } from './route';

export interface BudgetGuardSummary {
  hasBudget: boolean;
  initialBudgetMinor: number;
  totalSpentMinor: number;
  outboundTransportMinor: number;
  remainingTotalMinor: number;
  returnReserveMinor: number;
  suggestedReturnReserveMinor: number;
  isReserveAutoSuggested: boolean;
  reserveSource: 'custom' | 'matched-transport' | 'emergency-buffer';
  safeToSpendMinor: number;
  deficitMinor: number;
  daysRemaining: number;
  safeDailyCapMinor: number;
  status: 'unconfigured' | 'safe' | 'caution' | 'critical';
}

const MODE_RETURN_ESTIMATE_MINOR: Record<TravelMode, number> = {
  flight: 400000,
  car: 220000,
  train: 150000,
  bus: 120000,
  bike: 100000,
  walk: 30000,
};

/**
 * Estimates a realistic return travel reserve from destination back to origin
 * using outbound transport spend (when logged) or the trip's budget/mode baseline.
 */
export function estimateSuggestedReturnReserveMinor(
  state: TripState,
  overrideInitialBudgetMinor?: number
): number {
  const activeExpenses = state.expenses.filter((e) => !e.isDeleted);
  const outboundTransportMinor = activeExpenses
    .filter((e) => e.category === 'transport')
    .reduce((sum, e) => sum + (Number.isFinite(e.amountMinor) ? e.amountMinor : 0), 0);

  const rawBudget = overrideInitialBudgetMinor ?? state.trip.initialBudgetMinor ?? 0;
  const initialBudget = Number.isFinite(rawBudget) ? Math.max(0, rawBudget) : 0;
  const budgetFloorMinor = initialBudget > 0 ? Math.round(initialBudget * 0.2) : 0;

  if (outboundTransportMinor > 0) {
    // Match outbound transport + 20% return-surge buffer, and never drop below the 20% budget floor
    const transportWithSurgeBuffer = Math.round(outboundTransportMinor * 1.2);
    const protectedMinor = Math.max(transportWithSurgeBuffer, budgetFloorMinor);
    if (initialBudget > 0) {
      return Math.min(protectedMinor, Math.round(initialBudget * 0.45));
    }
    return transportWithSurgeBuffer;
  }

  if (initialBudget > 0) {
    return budgetFloorMinor;
  }

  const ordered = sortStops(state.stops);
  const destMode = ordered[ordered.length - 1]?.modeFromPrevious ?? 'train';
  return MODE_RETURN_ESTIMATE_MINOR[destMode] ?? 150000;
}

/**
 * Deterministic Return-Safe Budget Guard (integer minor units only).
 * Computes exact money safely spendable at destination while locking return fare.
 */
export function computeBudgetGuard(
  state: TripState,
  overrideInitialBudgetMinor?: number,
  overrideReturnReserveMinor?: number,
  referenceDate = formatLocalDate()
): BudgetGuardSummary {
  const rawInitial = overrideInitialBudgetMinor ?? state.trip.initialBudgetMinor ?? 0;
  const initialBudgetMinor = Math.max(
    0,
    Math.round(Number.isFinite(rawInitial) ? rawInitial : 0)
  );
  const totalSpentMinor = state.expenses
    .filter((e) => !e.isDeleted)
    .reduce((sum, e) => sum + (Number.isFinite(e.amountMinor) ? e.amountMinor : 0), 0);
  const outboundTransportMinor = state.expenses
    .filter((e) => !e.isDeleted && e.category === 'transport')
    .reduce((sum, e) => sum + (Number.isFinite(e.amountMinor) ? e.amountMinor : 0), 0);

  const suggestedReturnReserveMinor = estimateSuggestedReturnReserveMinor(
    state,
    initialBudgetMinor || undefined
  );
  const explicitReserve =
    overrideReturnReserveMinor ?? state.trip.returnReserveMinor;
  const hasFiniteExplicitReserve =
    explicitReserve !== undefined &&
    explicitReserve !== null &&
    Number.isFinite(explicitReserve);
  const isReserveAutoSuggested = !hasFiniteExplicitReserve;
  const reserveSource: BudgetGuardSummary['reserveSource'] = !isReserveAutoSuggested
    ? 'custom'
    : outboundTransportMinor > 0
    ? 'matched-transport'
    : 'emergency-buffer';
  const returnReserveMinor = Math.max(
    0,
    Math.round(
      hasFiniteExplicitReserve
        ? (explicitReserve as number)
        : suggestedReturnReserveMinor
    )
  );

  const safeRefDate = /^\d{4}-\d{2}-\d{2}$/.test(referenceDate)
    ? referenceDate
    : formatLocalDate();
  const effectiveStart =
    safeRefDate > state.trip.startDate ? safeRefDate : state.trip.startDate;
  const rawDaysRemaining =
    effectiveStart <= state.trip.endDate
      ? getTripDayNumber(effectiveStart, state.trip.endDate)
      : 1;
  const daysRemaining = Number.isFinite(rawDaysRemaining)
    ? Math.max(1, rawDaysRemaining)
    : 1;

  if (initialBudgetMinor <= 0) {
    return {
      hasBudget: false,
      initialBudgetMinor: 0,
      totalSpentMinor,
      outboundTransportMinor,
      remainingTotalMinor: -totalSpentMinor,
      returnReserveMinor,
      suggestedReturnReserveMinor,
      isReserveAutoSuggested,
      reserveSource,
      safeToSpendMinor: 0,
      deficitMinor: 0,
      daysRemaining,
      safeDailyCapMinor: 0,
      status: 'unconfigured',
    };
  }

  const remainingTotalMinor = initialBudgetMinor - totalSpentMinor;
  const safeToSpendMinor = Math.max(0, remainingTotalMinor - returnReserveMinor);
  const deficitMinor =
    remainingTotalMinor < returnReserveMinor
      ? returnReserveMinor - remainingTotalMinor
      : 0;
  const safeDailyCapMinor = Math.floor(safeToSpendMinor / daysRemaining);

  let status: BudgetGuardSummary['status'] = 'safe';
  if (deficitMinor > 0 || remainingTotalMinor <= returnReserveMinor) {
    status = 'critical';
  } else if (safeToSpendMinor <= Math.round(initialBudgetMinor * 0.2)) {
    status = 'caution';
  }

  return {
    hasBudget: true,
    initialBudgetMinor,
    totalSpentMinor,
    outboundTransportMinor,
    remainingTotalMinor,
    returnReserveMinor,
    suggestedReturnReserveMinor,
    isReserveAutoSuggested,
    reserveSource,
    safeToSpendMinor,
    deficitMinor,
    daysRemaining,
    safeDailyCapMinor,
    status,
  };
}

import { describe, expect, it } from 'vitest';
import {
  addDays,
  answerTripQuestionDeterministic,
  applyExpenseWithIdempotency,
  applyStopUpdateWithVersion,
  buildCategoryTotals,
  buildDayWiseTotals,
  buildSequentialOrderKeys,
  computeBudgetGuard,
  computeEqualSplit,
  computeLedgerStats,
  computeStayMinutes,
  createRajasthanDemoTrip,
  deriveRouteLegs,
  generateOrderKeyBetween,
  parseLocalDate,
  simplifyDebtsExact,
  sortStops,
  validateRouteTimes,
  verifyLedgerInvariants,
} from '../src/engine';
import { parseExpenseLocally, planTripWithOptionalAI } from '../src/utils/aiClient';
import { sanitizeCsvCell, sanitizeUpiVpa, sanitizeUserText } from '../src/utils/sanitize';
import type { Expense, Member, SettlementPayment, Stop } from '../src/types';

function makeStop(overrides: Partial<Stop> & { id: string; orderKey: string; name: string }): Stop {
  return {
    tripId: 't-sec5',
    modeFromPrevious: null,
    version: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('TripSplit PS Section 5 — Concurrency, Route Modes, Timing & Analytics', () => {
  it('7. Concurrent stop updates detect stale version conflicts without clobbering', () => {
    const initialStops: Stop[] = [
      makeStop({ id: 's1', orderKey: 'a0', name: 'Jaipur' }),
      makeStop({ id: 's2', orderKey: 'b0', name: 'Ajmer', modeFromPrevious: 'car', version: 1 }),
    ];

    const amanEdit = applyStopUpdateWithVersion(
      initialStops,
      { ...initialStops[1], name: 'Pushkar', updatedBy: 'Aman' },
      1
    );
    expect(amanEdit.ok).toBe(true);
    expect(amanEdit.stops[1].version).toBe(2);
    expect(amanEdit.stops[1].name).toBe('Pushkar');

    // Concurrent edit by Riya based on stale version 1
    const riyaEdit = applyStopUpdateWithVersion(
      amanEdit.stops,
      { ...initialStops[1], name: 'Kishangarh', updatedBy: 'Riya' },
      1
    );
    expect(riyaEdit.ok).toBe(false);
    expect(riyaEdit.conflictMessage).toContain('Updated by Aman');
    expect(riyaEdit.stops[1].name).toBe('Pushkar');
    expect(riyaEdit.stops[1].version).toBe(2);
  });

  it('7b. Expense idempotency deduplicates double-submit retries and bumps version on edits', () => {
    const first: Expense = {
      id: 'exp_1',
      tripId: 't-sec5',
      title: 'Highway Toll',
      amountMinor: 25000,
      category: 'transport',
      date: '2026-12-07',
      payerId: 'm1',
      split: { type: 'equal', shares: { m1: 12500, m2: 12500 } },
      overrideIncluded: [],
      isFixed: false,
      version: 1,
      createdBy: 'm1',
      createdAt: 100,
      idempotencyKey: 'idem_toll_1',
    };

    const res1 = applyExpenseWithIdempotency([], first);
    expect(res1.deduplicated).toBe(false);
    expect(res1.expenses).toHaveLength(1);

    // Retry with same idempotencyKey but different generated id must deduplicate
    const retryDup: Expense = { ...first, id: 'exp_1_retry' };
    const res2 = applyExpenseWithIdempotency(res1.expenses, retryDup);
    expect(res2.deduplicated).toBe(true);
    expect(res2.expenses).toHaveLength(1);
    expect(res2.expenses[0].id).toBe('exp_1');

    // Editing same expense id increments version cleanly
    const editRes = applyExpenseWithIdempotency(res2.expenses, { ...first, amountMinor: 30000 });
    expect(editRes.deduplicated).toBe(false);
    expect(editRes.expenses[0].version).toBe(2);
    expect(editRes.expenses[0].amountMinor).toBe(30000);
  });

  it('7c. Mid-route order key insertions stay strictly ordered between neighbors', () => {
    const kOrigin = generateOrderKeyBetween(null, null);
    const kDest = generateOrderKeyBetween(kOrigin, null);
    const kMid1 = generateOrderKeyBetween(kOrigin, kDest);
    const kMid2 = generateOrderKeyBetween(kOrigin, kMid1);

    const stops = sortStops([
      makeStop({ id: 'dest', orderKey: kDest, name: 'Udaipur', modeFromPrevious: 'train' }),
      makeStop({ id: 'mid2', orderKey: kMid2, name: 'Ajmer', modeFromPrevious: 'car' }),
      makeStop({ id: 'orig', orderKey: kOrigin, name: 'Jaipur' }),
      makeStop({ id: 'mid1', orderKey: kMid1, name: 'Jodhpur', modeFromPrevious: 'bus' }),
    ]);

    expect(stops.map((s) => s.id)).toEqual(['orig', 'mid2', 'mid1', 'dest']);
  });

  it('9. Travel mode changes per leg reflect across route legs cleanly', () => {
    const stops: Stop[] = [
      makeStop({ id: 's1', orderKey: 'a0', name: 'Delhi', modeFromPrevious: null }),
      makeStop({ id: 's2', orderKey: 'b0', name: 'Jaipur', modeFromPrevious: 'train' }),
      makeStop({ id: 's3', orderKey: 'c0', name: 'Jodhpur', modeFromPrevious: 'car' }),
    ];

    const updated = applyStopUpdateWithVersion(
      stops,
      { ...stops[1], modeFromPrevious: 'flight', updatedBy: 'Aman' },
      1
    );
    expect(updated.ok).toBe(true);

    const legs = deriveRouteLegs(updated.stops);
    expect(legs).toHaveLength(2);
    expect(legs[0].mode).toBe('flight');
    expect(legs[1].mode).toBe('car');
    expect(updated.stops[0].modeFromPrevious).toBeNull();
  });

  it('Computes stay minutes and validates intra-stop and cross-stop time ordering', () => {
    expect(computeStayMinutes('2026-12-07T10:00', '2026-12-07T14:30')).toBe(270);
    expect(computeStayMinutes('2026-12-07T14:30', '2026-12-07T10:00')).toBeUndefined();

    const badStops: Stop[] = [
      makeStop({
        id: 's1',
        orderKey: 'a0',
        name: 'Jaipur',
        arrivalAt: '2026-12-07T12:00',
        departureAt: '2026-12-07T10:00',
      }),
      makeStop({
        id: 's2',
        orderKey: 'b0',
        name: 'Pushkar',
        modeFromPrevious: 'car',
        arrivalAt: '2026-12-07T09:00',
      }),
    ];

    const warnings = validateRouteTimes(badStops);
    expect(warnings.s1?.length).toBeGreaterThan(0);
    expect(warnings.s2?.length).toBeGreaterThan(0);
  });

  it('Applies recorded settlement payments and aggregates category/day totals without deleted rows', () => {
    const members: Member[] = ['m1', 'm2'].map((id) => ({
      id,
      tripId: 't-sec5',
      displayName: id,
      role: id === 'm1' ? 'admin' : 'member',
      joinedAt: '2026-12-07T09:00:00Z',
      periods: [{ from: '2026-12-07' }],
      isActive: true,
      colorToken: '#3B82F6',
    }));

    const expenses: Expense[] = [
      {
        id: 'e1',
        tripId: 't-sec5',
        title: 'Stay',
        amountMinor: 100000,
        category: 'stay',
        date: '2026-12-07',
        payerId: 'm1',
        split: { type: 'equal', shares: computeEqualSplit(100000, ['m1', 'm2']) },
        overrideIncluded: [],
        isFixed: true,
        version: 1,
        createdBy: 'm1',
        createdAt: 1,
        idempotencyKey: 'k1',
      },
      {
        id: 'e_del',
        tripId: 't-sec5',
        title: 'Mistake Dinner',
        amountMinor: 50000,
        category: 'food',
        date: '2026-12-08',
        payerId: 'm1',
        split: { type: 'equal', shares: computeEqualSplit(50000, ['m1', 'm2']) },
        overrideIncluded: [],
        isFixed: false,
        isDeleted: true,
        version: 1,
        createdBy: 'm1',
        createdAt: 2,
        idempotencyKey: 'k2',
      },
    ];

    const payments: SettlementPayment[] = [
      {
        id: 'pay_1',
        tripId: 't-sec5',
        fromId: 'm2',
        toId: 'm1',
        amountMinor: 50000,
        date: '2026-12-07',
        createdBy: 'm2',
        createdAt: 3,
      },
    ];

    const balances = computeLedgerStats(members, expenses, payments);
    expect(balances.every((b) => b.netMinor === 0)).toBe(true);

    const exact = simplifyDebtsExact(balances);
    expect(exact.transfers).toHaveLength(0);

    const inv = verifyLedgerInvariants(
      expenses,
      balances,
      exact.transfers,
      exact.solverUsed,
      exact.greedyPaymentCount
    );
    expect(inv.allExpensesBalanced).toBe(true);
    expect(inv.netBalancesSumMinor).toBe(0);
    expect(inv.settlementClearsAllNets).toBe(true);

    expect(buildCategoryTotals(expenses)).toEqual([{ category: 'stay', totalMinor: 100000 }]);
    expect(buildDayWiseTotals(expenses)).toEqual([{ date: '2026-12-07', totalMinor: 100000 }]);
  });

  it('Return-Safe Budget Guard enforces 20% protection floor and +20% transport surge buffer', () => {
    const demo = createRajasthanDemoTrip('2026-12-07');
    demo.trip.returnReserveMinor = undefined;
    // Demo has ₹1,200 transport spend (10% of ₹12,000); 20% floor locks ₹2,400 by default
    const guard12k = computeBudgetGuard(demo, 1200000, undefined, '2026-12-07');
    expect(guard12k.returnReserveMinor).toBe(240000);

    // Higher outbound transport (₹3,000 out of ₹12,000) adds +20% surge buffer => ₹3,600
    demo.expenses[2] = { ...demo.expenses[2], amountMinor: 300000 };
    const guardSurge = computeBudgetGuard(demo, 1200000, undefined, '2026-12-07');
    expect(guardSurge.returnReserveMinor).toBe(360000);
  });

  it('Sanitizes HTML/XSS strings, validates UPI VPAs, and neutralizes CSV formula injection', () => {
    expect(sanitizeUserText('  <script>alert(1)</script>Hotel  Jaipur  ')).toBe('alert(1)Hotel Jaipur');
    expect(sanitizeUserText('<b>Safe</b> Stop')).toBe('Safe Stop');
    expect(sanitizeUpiVpa('aman@okicici')).toBe('aman@okicici');
    expect(sanitizeUpiVpa('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeCsvCell('=CMD("calc")')).toBe('\'=CMD("calc")');
    expect(sanitizeCsvCell('+SUM(A1:A2)')).toBe('\'+SUM(A1:A2)');
    expect(sanitizeCsvCell(' =CMD("calc")')).toBe('\' =CMD("calc")');
    expect(sanitizeCsvCell('\n+SUM(1,2)')).toBe('\'\n+SUM(1,2)');
    expect(sanitizeCsvCell('Jaipur Hotel')).toBe('Jaipur Hotel');
  });

  it('Guards concurrent deletion conflicts, negative-share invariants, and large integer DP balances', () => {
    const firstExp: Expense = {
      id: 'exp_c1',
      tripId: 't-sec5',
      title: 'Rafting',
      amountMinor: 100000,
      category: 'activities',
      date: '2026-12-07',
      payerId: 'm1',
      split: { type: 'equal', shares: { m1: 50000, m2: 50000 } },
      overrideIncluded: [],
      isFixed: false,
      version: 2,
      createdBy: 'm1',
      createdAt: 10,
      idempotencyKey: 'idem_raft_1',
    };
    expect(applyExpenseWithIdempotency([], firstExp, 2).conflict).toBe(true);

    const stopConflict = applyStopUpdateWithVersion(
      [makeStop({ id: 's1', orderKey: 'a0', name: 'Delhi' })],
      makeStop({ id: 'deleted_s2', orderKey: 'b0', name: 'Jaipur' }),
      1
    );
    expect(stopConflict.ok).toBe(false);

    const badExp: Expense = {
      ...firstExp,
      split: { type: 'exact', shares: { m1: 150000, m2: -50000 } },
    };
    const badInv = verifyLedgerInvariants([badExp], [], [], 'none', 0);
    expect(badInv.allExpensesBalanced).toBe(false);

    // Balances exceeding signed 32-bit int max (2,147,483,647 paise = ₹2.14Cr+) settle cleanly
    const big = simplifyDebtsExact([
      { memberId: 'A', netMinor: 3_000_000_000 },
      { memberId: 'B', netMinor: -1_500_000_000 },
      { memberId: 'C', netMinor: -1_500_000_000 },
    ]);
    expect(big.transfers).toHaveLength(2);
    expect(big.transfers.reduce((sum, t) => sum + t.amountMinor, 0)).toBe(3_000_000_000);
  });

  it('Rejects invalid rollover calendar dates and avoids 0-suffixed fractional order keys', () => {
    expect(Number.isNaN(parseLocalDate('2026-02-31').getTime())).toBe(true);
    expect(Number.isNaN(parseLocalDate('2026-02-28').getTime())).toBe(false);

    const keys = buildSequentialOrderKeys(40);
    expect(keys).toHaveLength(40);
    for (let i = 0; i < keys.length; i++) {
      expect(keys[i].endsWith('0')).toBe(false);
      if (i > 0) {
        expect(keys[i - 1] < keys[i]).toBe(true);
        const mid = generateOrderKeyBetween(keys[i - 1], keys[i]);
        expect(keys[i - 1] < mid && mid < keys[i]).toBe(true);
      }
    }
  });

  it('Sorts category totals descending & parses comma/k amounts with exact word boundaries', () => {
    const demo = createRajasthanDemoTrip('2026-12-01');
    // food (2400) < stay (9000), transport (1200)
    const cats = buildCategoryTotals(demo.expenses);
    expect(cats.map((c) => c.category)).toEqual(['stay', 'food', 'transport']);

    const parsedComma = parseExpenseLocally('Riya paid ₹1,200 for lunch', ['Aman', 'Riya', 'Ramesh']);
    expect(parsedComma.amountRupees).toBe(1200);
    expect(parsedComma.payerName).toBe('Riya');

    const parsedK = parseExpenseLocally('Paid 2.5k for hotel in Jaipur', ['Ram', 'Aman']);
    expect(parsedK.amountRupees).toBe(2500);
    expect(parsedK.payerName).toBeNull(); // Must NOT match "Ram" inside words like "program"
  });

  it('Routes eligibility why-pay questions accurately and prioritizes inline what-if budgets', () => {
    const demo = createRajasthanDemoTrip('2026-12-01');
    const whyReply = answerTripQuestionDeterministic(
      demo,
      "Why didn't Neha pay for Day 1 hotel?",
      'mem_neha'
    );
    expect(whyReply.graphMode).toBe('eligibility-timeline');

    demo.trip.initialBudgetMinor = 1000000; // ₹10,000 stored
    const whatIf = answerTripQuestionDeterministic(
      demo,
      'What if our budget is 20k, how much left to return?',
      'mem_aman'
    );
    expect(whatIf.text).toContain('20,000');
  });

  it('Preserves Goa sub-hubs, avoids Day-N amount misreads, and handles trailing budgets & 3k one-way', async () => {
    // M1: Multi-day Goa local plan keeps North Goa (Mapusa)
    const goaPlan = await planTripWithOptionalAI({
      origin: 'Mumbai',
      destination: 'Goa',
      days: 6,
      budgetStyle: 'budget',
    });
    expect(goaPlan.intermediateStops.some((s) => s.name.includes('North Goa'))).toBe(true);

    // M2: "Day 2" does not hijack amount extraction
    const parsedDay = parseExpenseLocally('Aman paid for Dinner on Day 2 for 1200', ['Aman', 'Riya']);
    expect(parsedDay.amountRupees).toBe(1200);
    expect(parsedDay.payerName).toBe('Aman');

    // M8: "3k was one way" + "15000 budget"
    const demo = createRajasthanDemoTrip('2026-12-01');
    demo.expenses = [demo.expenses[2]]; // ₹1,200 transport
    demo.trip.initialBudgetMinor = undefined;
    demo.trip.returnReserveMinor = undefined;
    const reply = answerTripQuestionDeterministic(
      demo,
      'With 15000 budget and 3k was one way how much safe to spend?',
      'mem_aman'
    );
    expect(reply.text).toContain('15,000');
    expect(reply.text).toContain('3,000');
    expect(reply.text).toContain('10,800');

    // T4: addDays handles invalid dates without "NaN-NaN-NaN" & buildSequentialOrderKeys stays sorted > 945
    expect(addDays('invalid-date', 3)).toBe('invalid-date');
    const largeKeys = buildSequentialOrderKeys(1000);
    expect(largeKeys).toHaveLength(1000);
    for (let i = 1; i < largeKeys.length; i++) {
      expect(largeKeys[i - 1] < largeKeys[i]).toBe(true);
      expect(largeKeys[i].endsWith('0')).toBe(false);
    }
  });
});

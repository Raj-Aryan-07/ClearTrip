import { describe, expect, it } from 'vitest';
import {
  answerTripQuestionDeterministic,
  buildMemberExplainPacket,
  buildSequentialOrderKeys,
  computeBudgetGuard,
  computeEqualSplit,
  computeLedgerStats,
  createRajasthanDemoTrip,
  deriveRouteLegs,
  generateOrderKeyBetween,
  getDefaultEligibleMemberIds,
  isMemberActiveOnDate,
  isMemberEligibleForExpense,
  simplifyDebtsExact,
  simplifyDebtsGreedy,
  sortStops,
  validateExactSplit,
  verifyLedgerInvariants,
} from '../src/engine';
import type { Member, Stop } from '../src/types';

describe('TripSplit Deterministic Engine — Section 5 & Property Tests', () => {
  it('1. Person joins mid-trip (Rajasthan sample: Neha excluded Day 1–2, included Day 4)', () => {
    const demo = createRajasthanDemoTrip('2026-12-01');
    const balances = computeLedgerStats(demo.members, demo.expenses);
    const byId = new Map(balances.map((b) => [b.memberId, b]));

    expect(byId.get('mem_aman')?.paidMinor).toBe(900000);
    expect(byId.get('mem_aman')?.consumedMinor).toBe(410000);
    expect(byId.get('mem_aman')?.netMinor).toBe(490000);

    expect(byId.get('mem_riya')?.netMinor).toBe(-170000);
    expect(byId.get('mem_karan')?.netMinor).toBe(-290000);
    expect(byId.get('mem_neha')?.consumedMinor).toBe(30000);
    expect(byId.get('mem_neha')?.netMinor).toBe(-30000);

    const { transfers, solverUsed, greedyPaymentCount } = simplifyDebtsExact(
      balances.map((b) => ({ memberId: b.memberId, netMinor: b.netMinor }))
    );
    expect(transfers).toHaveLength(3);
    const inv = verifyLedgerInvariants(
      demo.expenses,
      balances,
      transfers,
      solverUsed,
      greedyPaymentCount
    );
    expect(inv.allExpensesBalanced).toBe(true);
    expect(inv.netBalancesSumMinor).toBe(0);
    expect(inv.settlementClearsAllNets).toBe(true);
  });

  it('2. Person leaves early (inclusive leave date, excluded strictly after)', () => {
    const member: Member = {
      id: 'm1',
      tripId: 't1',
      displayName: 'Early Leaver',
      role: 'member',
      joinedAt: '2026-12-01T09:00:00Z',
      periods: [{ from: '2026-12-01', to: '2026-12-03' }],
      isActive: false,
      colorToken: '#3B82F6',
    };
    expect(isMemberActiveOnDate(member, '2026-12-01')).toBe(true);
    expect(isMemberActiveOnDate(member, '2026-12-03')).toBe(true);
    expect(isMemberActiveOnDate(member, '2026-12-04')).toBe(false);

    // Admin override explicitly includes an inactive/late member
    expect(
      isMemberEligibleForExpense(member, {
        date: '2026-12-04',
        isFixed: false,
        overrideIncluded: ['m1'],
      })
    ).toBe(true);
  });

  it('2b. Member rejoins after leaving (gap days remain uncharged)', () => {
    const rejoined: Member = {
      id: 'm2',
      tripId: 't1',
      displayName: 'Rejoiner',
      role: 'member',
      joinedAt: '2026-12-01T09:00:00Z',
      periods: [
        { from: '2026-12-01', to: '2026-12-02' },
        { from: '2026-12-05' },
      ],
      isActive: true,
      colorToken: '#10B981',
    };
    expect(isMemberActiveOnDate(rejoined, '2026-12-02')).toBe(true);
    expect(isMemberActiveOnDate(rejoined, '2026-12-03')).toBe(false);
    expect(isMemberActiveOnDate(rejoined, '2026-12-04')).toBe(false);
    expect(isMemberActiveOnDate(rejoined, '2026-12-05')).toBe(true);
  });

  it('3 & 4. Partial split & payer inside the split (no self-debt)', () => {
    const demo = createRajasthanDemoTrip('2026-12-01');
    const eligibleDay2 = getDefaultEligibleMemberIds(demo.members, '2026-12-02');
    expect(eligibleDay2).toEqual(['mem_aman', 'mem_riya', 'mem_karan']);

    // Riya pays ₹600 split only between Riya and Karan
    const shares = computeEqualSplit(60000, ['mem_riya', 'mem_karan']);
    const balances = computeLedgerStats(
      demo.members,
      [
        {
          id: 'e1',
          tripId: demo.trip.id,
          title: 'Cab',
          amountMinor: 60000,
          category: 'transport',
          date: '2026-12-02',
          payerId: 'mem_riya',
          split: { type: 'equal', shares },
          overrideIncluded: [],
          isFixed: false,
          version: 1,
          createdBy: 'mem_riya',
          createdAt: 1,
          idempotencyKey: 'k1',
        },
      ],
      []
    );
    const byId = new Map(balances.map((b) => [b.memberId, b.netMinor]));
    expect(byId.get('mem_aman')).toBe(0);
    expect(byId.get('mem_neha')).toBe(0);
    expect(byId.get('mem_riya')).toBe(30000);
    expect(byId.get('mem_karan')).toBe(-30000);
  });

  it('5. Uneven division & fairness remainder rotation (₹1,000/3, ₹100.01/3, and 10x ₹100.01/3)', () => {
    const s1 = computeEqualSplit(100000, ['a', 'b', 'c'], 0);
    expect(Object.values(s1)).toEqual([33334, 33333, 33333]);
    expect(Object.values(s1).reduce((x, y) => x + y, 0)).toBe(100000);

    const s2 = computeEqualSplit(10001, ['a', 'b', 'c'], 0);
    expect(Object.values(s2)).toEqual([3334, 3334, 3333]);
    expect(Object.values(s2).reduce((x, y) => x + y, 0)).toBe(10001);

    const totals: Record<string, number> = { a: 0, b: 0, c: 0 };
    for (let i = 0; i < 10; i++) {
      const sp = computeEqualSplit(10001, ['a', 'b', 'c'], i);
      totals.a += sp.a;
      totals.b += sp.b;
      totals.c += sp.c;
    }
    const vals = Object.values(totals).sort((x, y) => y - x);
    expect(vals).toEqual([33337, 33337, 33336]);
    expect(vals.reduce((x, y) => x + y, 0)).toBe(100010);

    expect(validateExactSplit(10000, { a: 4000, b: 6000 }).valid).toBe(true);
    expect(validateExactSplit(10000, { a: 4000, b: 5000 }).remainingMinor).toBe(1000);
  });

  it('6. Circular debts (A->B->C->A equal amounts collapse to 0 payments)', () => {
    const members: Member[] = ['A', 'B', 'C'].map((id) => ({
      id,
      tripId: 't',
      displayName: id,
      role: 'member',
      joinedAt: '2026-12-01T00:00:00Z',
      periods: [{ from: '2026-12-01' }],
      isActive: true,
      colorToken: '#E86C4A',
    }));
    const balances = computeLedgerStats(members, [
      {
        id: 'e1',
        tripId: 't',
        title: 'A pays B',
        amountMinor: 50000,
        category: 'food',
        date: '2026-12-01',
        payerId: 'A',
        split: { type: 'exact', shares: { B: 50000 } },
        overrideIncluded: [],
        isFixed: false,
        version: 1,
        createdBy: 'A',
        createdAt: 1,
        idempotencyKey: '1',
      },
      {
        id: 'e2',
        tripId: 't',
        title: 'B pays C',
        amountMinor: 50000,
        category: 'food',
        date: '2026-12-01',
        payerId: 'B',
        split: { type: 'exact', shares: { C: 50000 } },
        overrideIncluded: [],
        isFixed: false,
        version: 1,
        createdBy: 'B',
        createdAt: 2,
        idempotencyKey: '2',
      },
      {
        id: 'e3',
        tripId: 't',
        title: 'C pays A',
        amountMinor: 50000,
        category: 'food',
        date: '2026-12-01',
        payerId: 'C',
        split: { type: 'exact', shares: { A: 50000 } },
        overrideIncluded: [],
        isFixed: false,
        version: 1,
        createdBy: 'C',
        createdAt: 3,
        idempotencyKey: '3',
      },
    ]);
    const { transfers } = simplifyDebtsExact(
      balances.map((b) => ({ memberId: b.memberId, netMinor: b.netMinor }))
    );
    expect(transfers).toHaveLength(0);
  });

  it('6b. Exact Bitmask DP beats greedy on verified counterexample (-7,+10,+12,-5,-10)', () => {
    const nodes = [
      { memberId: 'A', netMinor: -70000 },
      { memberId: 'B', netMinor: 100000 },
      { memberId: 'C', netMinor: 120000 },
      { memberId: 'D', netMinor: -50000 },
      { memberId: 'E', netMinor: -100000 },
    ];
    const greedy = simplifyDebtsGreedy(nodes);
    const exact = simplifyDebtsExact(nodes);
    expect(greedy).toHaveLength(4);
    expect(exact.transfers).toHaveLength(3);
    expect(exact.solverUsed).toBe('exact-bitmask-dp');
  });

  it('8 & 9. Mid-route stop insertion & travel mode persistence on destination stop', () => {
    const baseStops: Stop[] = [
      { id: '1', tripId: 't', orderKey: 'B', name: 'Delhi', modeFromPrevious: null, version: 1, updatedAt: 1 },
      { id: '2', tripId: 't', orderKey: 'H', name: 'Jaipur', modeFromPrevious: 'train', version: 1, updatedAt: 1 },
      { id: '3', tripId: 't', orderKey: 'N', name: 'Pushkar', modeFromPrevious: 'car', version: 1, updatedAt: 1 },
    ];
    const insertKey = generateOrderKeyBetween('H', 'N');
    const updatedStops: Stop[] = [
      ...baseStops,
      { id: '4', tripId: 't', orderKey: insertKey, name: 'Ajmer', modeFromPrevious: 'bus', version: 1, updatedAt: 2 },
    ];
    const ordered = sortStops(updatedStops);
    expect(ordered.map((s) => s.name)).toEqual(['Delhi', 'Jaipur', 'Ajmer', 'Pushkar']);
    const legs = deriveRouteLegs(ordered);
    expect(legs.map((l) => `${l.fromStop.name}->${l.toStop.name}:${l.mode}`)).toEqual([
      'Delhi->Jaipur:train',
      'Jaipur->Ajmer:bus',
      'Ajmer->Pushkar:car',
    ]);
  });

  it('Property test: 500 random zero-sum vectors settle to 0 and exact <= greedy', () => {
    let seed = 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let trial = 0; trial < 500; trial++) {
      const size = 3 + Math.floor(rand() * 8); // 3 to 10 people
      const nets = Array.from({ length: size }, () => 0);
      for (let e = 0; e < size + 2; e++) {
        const payer = Math.floor(rand() * size);
        const amt = (1 + Math.floor(rand() * 50)) * 100;
        const k = 1 + Math.floor(rand() * size);
        const participants = Array.from({ length: k }, (_, i) => (payer + i) % size);
        const split = computeEqualSplit(amt, participants.map(String), e);
        nets[payer] += amt;
        for (const [id, share] of Object.entries(split)) {
          nets[Number(id)] -= share;
        }
      }

      const nodes = nets.map((netMinor, idx) => ({ memberId: `M${idx}`, netMinor }));
      const { transfers, greedyPaymentCount } = simplifyDebtsExact(nodes);
      expect(transfers.length).toBeLessThanOrEqual(greedyPaymentCount);

      const residual = new Map(nodes.map((n) => [n.memberId, n.netMinor]));
      for (const t of transfers) {
        residual.set(t.fromId, (residual.get(t.fromId) ?? 0) + t.amountMinor);
        residual.set(t.toId, (residual.get(t.toId) ?? 0) - t.amountMinor);
      }
      for (const val of residual.values()) {
        expect(val).toBe(0);
      }
    }
  });

  it('Log-reader explainer builds verified packet & deterministic answers for Neha', () => {
    const demo = createRajasthanDemoTrip('2026-12-01');
    const packet = buildMemberExplainPacket(demo, 'mem_neha');
    expect(packet.netMinor).toBe(-30000);
    expect(packet.excludedExpenses).toHaveLength(2);
    expect(packet.includedExpenses).toHaveLength(1);
    expect(packet.owesTo[0].toName).toBe('Aman');

    const reply = answerTripQuestionDeterministic(
      demo,
      'What do I owe, to whom, and from when?',
      'mem_neha'
    );
    expect(reply.text).toContain('Neha');
    expect(reply.text).toContain('Aman');
    expect(reply.text).toContain('300');
    expect(reply.graphMode).toBe('settlement-morph');

    // Multi-person subject resolution (subject "karan" appears after Riya in roster)
    const multiReply = answerTripQuestionDeterministic(
      demo,
      'how much karan owes to neha and riya',
      'mem_riya'
    );
    expect(multiReply.highlightMemberId).toBe('mem_karan');
    expect(multiReply.text).toContain('Karan');
    expect(multiReply.text).toContain('Neha');
    expect(multiReply.text).toContain('Riya');
    expect(multiReply.text).toContain('Aman');
    expect(multiReply.text).toContain('2,900');
  });

  it('Return-Safe Budget Guard protects return fare and calculates destination spend cap', () => {
    const demo = createRajasthanDemoTrip('2026-12-01');
    demo.trip.initialBudgetMinor = 2000000; // ₹20,000
    demo.trip.returnReserveMinor = 300000; // ₹3,000 return fare locked
    // Rajasthan demo expenses = 9,000 + 2,400 + 1,200 = ₹12,600 (1260000 paise)
    const guard = computeBudgetGuard(demo, undefined, undefined, '2026-12-03');
    expect(guard.hasBudget).toBe(true);
    expect(guard.totalSpentMinor).toBe(1260000);
    expect(guard.remainingTotalMinor).toBe(740000);
    expect(guard.returnReserveMinor).toBe(300000);
    expect(guard.safeToSpendMinor).toBe(440000); // ₹4,400 safely spendable at destination
    expect(guard.deficitMinor).toBe(0);

    const budgetReply = answerTripQuestionDeterministic(
      demo,
      'How much can we expend at destination and still have enough to return?',
      'mem_aman'
    );
    expect(budgetReply.text).toContain('20,000');
    expect(budgetReply.text).toContain('3,000');
    expect(budgetReply.text).toContain('4,400');

    // Inline 12k budget alert when ₹12,600 is already spent
    demo.trip.initialBudgetMinor = undefined;
    demo.trip.returnReserveMinor = undefined;
    const alertReply = answerTripQuestionDeterministic(
      demo,
      'With initial budget 12k how much is left to return?',
      'mem_aman'
    );
    expect(alertReply.text).toContain('Budget Alert');
    expect(alertReply.text).toContain('₹0');
  });

  it('Stop sorting matches ALPHABET across uppercase/lowercase keys & SplitBot handles follow-ups', () => {
    const base = createRajasthanDemoTrip('2026-12-01');
    const [s0, s1, s2] = sortStops(base.stops);
    const s3: Stop = {
      ...s2,
      id: 'stop_4',
      name: 'Guwahati Main City',
      orderKey: generateOrderKeyBetween(s2.orderKey, null), // lowercase letter > 'N'
    };
    const sorted = sortStops([s3, s0, s2, s1]);
    expect(sorted.map((s) => s.id)).toEqual([s0.id, s1.id, s2.id, s3.id]);

    const seq = buildSequentialOrderKeys(6);
    for (let i = 1; i < seq.length; i++) {
      expect(seq[i - 1] < seq[i]).toBe(true);
    }

    // Conversational follow-up retaining 12k from prior turn + one-way 3000 return fare
    base.expenses = [
      {
        id: 'e_train',
        tripId: base.trip.id,
        title: 'Train',
        amountMinor: 300000,
        category: 'transport',
        date: '2026-12-05',
        payerId: 'mem_aman',
        split: { type: 'equal', shares: { mem_aman: 300000 } },
        overrideIncluded: [],
        isFixed: true,
        version: 1,
        createdBy: 'mem_aman',
        createdAt: 1,
        idempotencyKey: 'k1',
      },
      {
        id: 'e_stay',
        tripId: base.trip.id,
        title: 'Stay At Terminal',
        amountMinor: 240000,
        category: 'stay',
        date: '2026-12-06',
        payerId: 'mem_aman',
        split: { type: 'equal', shares: { mem_aman: 240000 } },
        overrideIncluded: [],
        isFixed: true,
        version: 1,
        createdBy: 'mem_aman',
        createdAt: 2,
        idempotencyKey: 'k2',
      },
      {
        id: 'e_bus',
        tripId: base.trip.id,
        title: 'Bus fare',
        amountMinor: 20000,
        category: 'transport',
        date: '2026-12-06',
        payerId: 'mem_riya',
        split: { type: 'equal', shares: { mem_riya: 20000 } },
        overrideIncluded: [],
        isFixed: false,
        version: 1,
        createdBy: 'mem_riya',
        createdAt: 3,
        idempotencyKey: 'k3',
      },
    ];
    base.trip.initialBudgetMinor = undefined;
    base.trip.returnReserveMinor = undefined;

    const followUp = answerTripQuestionDeterministic(
      base,
      'no like 3000 was one way and see other expences to reach',
      'mem_aman',
      [{ role: 'user', text: 'With 12k budget how much can we spend safely to return?' }]
    );
    expect(followUp.text).toContain('12,000');
    expect(followUp.text).toContain('5,600');
    expect(followUp.text).toContain('3,200');
  });
});

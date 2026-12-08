import type { TripState } from '../types';
import { addDays, formatLocalDate } from './dates';
import { computeEqualSplit } from './money';

/**
 * Builds the exact PS Section 9 "Rajasthan Trip" (Day 1–6) pre-filled demo state
 * with verified totals (₹12,600 total, 3 minimal settlement payments).
 */
export function createRajasthanDemoTrip(baseStartDate?: string): TripState {
  const startDate = baseStartDate || formatLocalDate();
  const day2 = addDays(startDate, 1);
  const day3 = addDays(startDate, 2);
  const day4 = addDays(startDate, 3);
  const endDate = addDays(startDate, 5); // Day 6
  const tripId = 'demo-rajasthan-2026';
  const now = Date.now();

  const amanId = 'mem_aman';
  const riyaId = 'mem_riya';
  const karanId = 'mem_karan';
  const nehaId = 'mem_neha';

  return {
    trip: {
      id: tripId,
      name: 'Rajasthan Trip',
      origin: 'Delhi',
      destination: 'Udaipur',
      startDate,
      endDate,
      timezone: 'Asia/Kolkata',
      baseCurrency: 'INR',
      joinCode: 'RAJ2026',
      status: 'open',
      adminIds: [amanId],
      categoryBudgets: {
        stay: 1000000,      // ₹10,000
        food: 400000,       // ₹4,000
        transport: 300000,  // ₹3,000
      },
      createdAt: now - 86400000 * 5,
      createdBy: amanId,
    },
    members: [
      {
        id: amanId,
        tripId,
        displayName: 'Aman',
        role: 'admin',
        joinedAt: `${startDate}T07:30:00+05:30`,
        periods: [{ from: startDate }],
        isActive: true,
        upiVpa: 'aman@upi',
        colorToken: '#E86C4A',
      },
      {
        id: riyaId,
        tripId,
        displayName: 'Riya',
        role: 'member',
        joinedAt: `${startDate}T08:15:00+05:30`,
        periods: [{ from: startDate }],
        isActive: true,
        upiVpa: 'riya@upi',
        colorToken: '#3B82F6',
      },
      {
        id: karanId,
        tripId,
        displayName: 'Karan',
        role: 'member',
        joinedAt: `${startDate}T08:40:00+05:30`,
        periods: [{ from: startDate }],
        isActive: true,
        upiVpa: 'karan@upi',
        colorToken: '#F59E0B',
      },
      {
        id: nehaId,
        tripId,
        displayName: 'Neha',
        role: 'member',
        joinedAt: `${day4}T10:15:00+05:30`,
        periods: [{ from: day4 }],
        isActive: true,
        upiVpa: 'neha@upi',
        colorToken: '#10B981',
      },
    ],
    stops: [
      {
        id: 'stop_delhi',
        tripId,
        orderKey: 'B',
        name: 'Delhi',
        departureAt: `${startDate}T06:00`,
        notes: 'Origin meetup at New Delhi Railway Station',
        modeFromPrevious: null,
        version: 1,
        updatedBy: 'Aman',
        updatedAt: now - 86400000 * 5,
      },
      {
        id: 'stop_jaipur',
        tripId,
        orderKey: 'H',
        name: 'Jaipur',
        arrivalAt: `${startDate}T11:30`,
        departureAt: `${day3}T09:00`,
        stayMinutes: 2730,
        notes: 'Amer Fort, Hawa Mahal & heritage stay',
        modeFromPrevious: 'train',
        version: 1,
        updatedBy: 'Aman',
        updatedAt: now - 86400000 * 5,
      },
      {
        id: 'stop_ajmer',
        tripId,
        orderKey: 'K',
        name: 'Ajmer',
        arrivalAt: `${day3}T11:15`,
        departureAt: `${day3}T15:00`,
        stayMinutes: 225,
        notes: 'Added mid-route on Day 3 between Jaipur and Pushkar',
        modeFromPrevious: 'car',
        version: 1,
        updatedBy: 'Riya',
        updatedAt: now - 86400000 * 2,
      },
      {
        id: 'stop_pushkar',
        tripId,
        orderKey: 'N',
        name: 'Pushkar',
        arrivalAt: `${day3}T16:00`,
        departureAt: `${day5Local(startDate)}T08:00`,
        stayMinutes: 2400,
        notes: 'Neha joins on Day 4; lakeside sunset & scooter loop',
        modeFromPrevious: 'car',
        version: 1,
        updatedBy: 'Aman',
        updatedAt: now - 86400000 * 4,
      },
      {
        id: 'stop_udaipur',
        tripId,
        orderKey: 'T',
        name: 'Udaipur',
        arrivalAt: `${day5Local(startDate)}T15:30`,
        departureAt: `${endDate}T19:00`,
        stayMinutes: 1650,
        notes: 'City Palace, Lake Pichola & trip close',
        modeFromPrevious: 'bus',
        version: 1,
        updatedBy: 'Aman',
        updatedAt: now - 86400000 * 4,
      },
    ],
    expenses: [
      {
        id: 'exp_hotel',
        tripId,
        title: 'Jaipur Hotel Booking',
        amountMinor: 900000, // ₹9,000
        category: 'stay',
        date: startDate,
        payerId: amanId,
        split: {
          type: 'equal',
          shares: computeEqualSplit(900000, [amanId, riyaId, karanId], 0),
        },
        overrideIncluded: [],
        isFixed: true,
        version: 1,
        createdBy: amanId,
        createdAt: now - 86400000 * 5,
        idempotencyKey: 'seed-hotel',
      },
      {
        id: 'exp_dinner',
        tripId,
        title: 'Jaipur Dinner',
        amountMinor: 240000, // ₹2,400
        category: 'food',
        date: day2,
        payerId: riyaId,
        split: {
          type: 'equal',
          shares: computeEqualSplit(240000, [amanId, riyaId, karanId], 1),
        },
        overrideIncluded: [],
        isFixed: false,
        version: 1,
        createdBy: riyaId,
        createdAt: now - 86400000 * 4,
        idempotencyKey: 'seed-dinner',
      },
      {
        id: 'exp_scooter',
        tripId,
        title: 'Pushkar Scooter Rental',
        amountMinor: 120000, // ₹1,200
        category: 'transport',
        date: day4,
        payerId: karanId,
        split: {
          type: 'equal',
          shares: computeEqualSplit(120000, [amanId, riyaId, karanId, nehaId], 2),
        },
        overrideIncluded: [],
        isFixed: false,
        version: 1,
        createdBy: karanId,
        createdAt: now - 86400000 * 2,
        idempotencyKey: 'seed-scooter',
      },
    ],
    settlements: [],
    audit: [
      {
        id: 'aud_1',
        tripId,
        actorId: amanId,
        actorName: 'Aman',
        action: 'trip_created',
        targetType: 'trip',
        targetId: tripId,
        summary: 'Aman created Rajasthan Trip (Delhi → Jaipur → Pushkar → Udaipur) and invited Riya & Karan.',
        timestamp: now - 86400000 * 5,
      },
      {
        id: 'aud_2',
        tripId,
        actorId: amanId,
        actorName: 'Aman',
        action: 'expense_added',
        targetType: 'expense',
        targetId: 'exp_hotel',
        summary: 'Aman logged Fixed Cost "Jaipur Hotel Booking" (₹9,000) split among Aman, Riya, Karan.',
        timestamp: now - 86400000 * 5 + 3600000,
      },
      {
        id: 'aud_3',
        tripId,
        actorId: riyaId,
        actorName: 'Riya',
        action: 'expense_added',
        targetType: 'expense',
        targetId: 'exp_dinner',
        summary: 'Riya logged "Jaipur Dinner" (₹2,400) on Day 2 split equally among Aman, Riya, Karan.',
        timestamp: now - 86400000 * 4,
      },
      {
        id: 'aud_4',
        tripId,
        actorId: riyaId,
        actorName: 'Riya',
        action: 'stop_inserted',
        targetType: 'stop',
        targetId: 'stop_ajmer',
        summary: 'Riya inserted intermediate stop Ajmer between Jaipur and Pushkar on Day 3.',
        timestamp: now - 86400000 * 2,
      },
      {
        id: 'aud_5',
        tripId,
        actorId: nehaId,
        actorName: 'Neha',
        action: 'member_joined',
        targetType: 'member',
        targetId: nehaId,
        summary: `Neha joined via invite link on Day 4 (${day4}); excluded from Day 1–3 expenses by default.`,
        timestamp: now - 86400000 * 2 + 7200000,
      },
      {
        id: 'aud_6',
        tripId,
        actorId: karanId,
        actorName: 'Karan',
        action: 'expense_added',
        targetType: 'expense',
        targetId: 'exp_scooter',
        summary: 'Karan logged "Pushkar Scooter Rental" (₹1,200) on Day 4 split among all 4 members.',
        timestamp: now - 86400000 * 2 + 10800000,
      },
    ],
  };
}

function day5Local(startDate: string): string {
  return addDays(startDate, 4);
}

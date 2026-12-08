export type TravelMode = 'car' | 'bus' | 'train' | 'flight' | 'bike' | 'walk';

export type ExpenseCategory =
  | 'stay'
  | 'food'
  | 'transport'
  | 'activities'
  | 'shopping'
  | 'other';

export type SplitType = 'equal' | 'exact';

export type MemberRole = 'admin' | 'member';

export type TripStatus = 'open' | 'closed';

export interface MemberPeriod {
  from: string; // YYYY-MM-DD in trip timezone
  to?: string;  // YYYY-MM-DD inclusive, omitted while active
}

export interface Trip {
  id: string;
  name: string;
  origin: string;
  destination: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  timezone: string;
  baseCurrency: string; // e.g. 'INR'
  joinCode: string;
  status: TripStatus;
  adminIds: string[];
  memberUids?: string[];
  unclaimedPlaceholders?: Array<{ id: string; displayName: string }>;
  initialBudgetMinor?: number; // Total trip budget in integer minor units (paise)
  returnReserveMinor?: number; // Protected reserve for returning from destination -> origin
  categoryBudgets?: Partial<Record<ExpenseCategory, number>>; // optional minor units
  createdAt: number;
  createdBy: string;
}

export interface Member {
  id: string;
  tripId: string;
  uid?: string; // Firebase auth.uid once claimed/joined
  displayName: string;
  role: MemberRole;
  joinedAt: string; // Full ISO timestamp
  periods: MemberPeriod[];
  isActive: boolean;
  placeholder?: boolean;
  upiVpa?: string;
  upiQrDataUrl?: string;
  colorToken: string;
}

export interface Stop {
  id: string;
  tripId: string;
  orderKey: string;
  name: string;
  arrivalAt?: string;   // ISO local datetime string YYYY-MM-DDTHH:mm
  departureAt?: string; // ISO local datetime string YYYY-MM-DDTHH:mm
  stayMinutes?: number;
  notes?: string;
  modeFromPrevious: TravelMode | null; // null on origin stop
  version: number;
  updatedBy?: string;
  updatedAt: number;
}

export interface RouteLeg {
  id: string;
  fromStop: Stop;
  toStop: Stop;
  mode: TravelMode;
}

export interface Expense {
  id: string;
  tripId: string;
  title: string;
  amountMinor: number; // Integer minor units (paise) — NEVER float
  category: ExpenseCategory;
  date: string; // YYYY-MM-DD in trip timezone
  payerId: string;
  split: {
    type: SplitType;
    shares: Record<string, number>; // memberId -> integer minor units
  };
  overrideIncluded: string[]; // memberIds explicitly included by Admin despite date
  isFixed: boolean;           // Inherent/fixed up-front cost (hotel, cab, rental, tickets)
  version: number;
  isDeleted?: boolean;
  createdBy: string;
  createdAt: number;
  idempotencyKey: string;
}

export interface SettlementPayment {
  id: string;
  tripId: string;
  fromId: string;
  toId: string;
  amountMinor: number;
  date: string; // YYYY-MM-DD
  note?: string;
  createdBy: string;
  createdAt: number;
}

export interface SettlementTransfer {
  fromId: string;
  toId: string;
  amountMinor: number;
}

export interface AuditEntry {
  id: string;
  tripId: string;
  actorId: string;
  actorName: string;
  action:
    | 'trip_created'
    | 'trip_updated'
    | 'trip_closed'
    | 'trip_reopened'
    | 'member_joined'
    | 'member_left'
    | 'member_rejoined'
    | 'member_promoted'
    | 'member_removed'
    | 'member_updated'
    | 'stop_added'
    | 'stop_inserted'
    | 'stop_updated'
    | 'stop_reordered'
    | 'stop_deleted'
    | 'expense_added'
    | 'expense_updated'
    | 'expense_deleted'
    | 'payment_recorded'
    | 'payment_deleted';
  targetType: 'trip' | 'member' | 'stop' | 'expense' | 'settlement';
  targetId: string;
  summary: string;
  timestamp: number;
}

export interface MemberBalanceSummary {
  memberId: string;
  paidMinor: number;
  consumedMinor: number;
  settledPaidMinor: number;
  settledReceivedMinor: number;
  netMinor: number; // + = owed money, - = owes money
}

export interface LedgerInvariants {
  allExpensesBalanced: boolean;
  netBalancesSumMinor: number;
  settlementClearsAllNets: boolean;
  solverUsed: 'exact-bitmask-dp' | 'greedy-fallback' | 'none';
  greedyPaymentCount: number;
  actualPaymentCount: number;
  paymentsSaved: number;
}

export interface TripState {
  trip: Trip;
  members: Member[];
  stops: Stop[];
  expenses: Expense[];
  settlements: SettlementPayment[];
  audit: AuditEntry[];
}

export type ExplainGraphMode =
  | 'paid-vs-consumed'
  | 'eligibility-timeline'
  | 'settlement-morph'
  | 'category-day';

export interface MemberExpenseLine {
  expenseId: string;
  title: string;
  date: string;
  dayLabel: string;
  totalMinor: number;
  payerId: string;
  payerName: string;
  shareMinor: number;
  included: boolean;
  reason: string;
  isFixed: boolean;
  isOverride: boolean;
}

export interface MemberExplainPacket {
  memberId: string;
  memberName: string;
  role: MemberRole;
  joinedAt: string;
  activePeriods: MemberPeriod[];
  activeWindowLabel: string;
  paidMinor: number;
  consumedMinor: number;
  netMinor: number;
  owesTo: Array<{ toId: string; toName: string; amountMinor: number }>;
  owedBy: Array<{ fromId: string; fromName: string; amountMinor: number }>;
  includedExpenses: MemberExpenseLine[];
  excludedExpenses: MemberExpenseLine[];
  relevantAuditLogs: Array<{ summary: string; timestamp: number; actorName: string }>;
}

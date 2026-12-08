import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  buildCategoryTotals,
  buildDayWiseTotals,
  buildSequentialOrderKeys,
  computeEqualSplit,
  computeLedgerStats,
  computeStayMinutes,
  deriveRouteLegs,
  formatCurrencyMinor,
  formatLocalDate,
  MAX_AMOUNT_MINOR,
  simplifyDebtsExact,
  sortStops,
  validateRouteTimes,
  verifyLedgerInvariants,
} from '../engine';
import type {
  AuditEntry,
  Expense,
  ExpenseCategory,
  LedgerInvariants,
  Member,
  MemberBalanceSummary,
  RouteLeg,
  SettlementPayment,
  SettlementTransfer,
  SplitType,
  Stop,
  TravelMode,
  Trip,
  TripState,
} from '../types';
import {
  formatFirebaseError,
  isFirebaseConfigured,
  registerWithEmail,
  signInOrLinkWithGoogle,
  signInWithEmail,
  signOutFirebase,
  subscribeAuthState,
} from '../data/firebase';
import {
  buildInsertOrderKey,
  createNewTripRepo,
  deleteCloudTripSummaryLocal,
  deleteMemberRepo,
  deleteSavedTripLocal,
  deleteSettlementPaymentRepo,
  deleteStopRepo,
  fetchTripOnce,
  findAndJoinTripByCode,
  getOrSeedDemoTripLocal,
  listMySavedTripsRepo,
  listSavedTripsLocal,
  recordSettlementPaymentRepo,
  reorderStopsRepo,
  resetDemoTripLocal,
  subscribeTripRealtime,
  uid,
  updateTripDetailsRepo,
  updateTripStatusRepo,
  upsertExpenseRepo,
  upsertMemberRepo,
  upsertStopRepo,
} from '../data/tripRepo';
import { soundFx } from '../utils/soundFx';
import { sanitizeUpiVpa, sanitizeUserText } from '../utils/sanitize';

export type ActiveTab = 'landing' | 'route' | 'spend' | 'crew' | 'settle' | 'splitbot' | 'summary';
export type ThemeMode = 'light' | 'dark';

export const TRIP_PAGE_ORDER: ActiveTab[] = [
  'landing',
  'route',
  'spend',
  'crew',
  'settle',
  'splitbot',
  'summary',
];

function parseHashToTab(hash: string): ActiveTab {
  const clean = hash.replace(/^#\/?/, '').trim().toLowerCase();
  if (clean === 'route') return 'route';
  if (clean === 'spend') return 'spend';
  if (clean === 'crew') return 'crew';
  if (clean === 'settle') return 'settle';
  if (clean === 'splitbot') return 'splitbot';
  if (clean === 'summary') return 'summary';
  return 'landing';
}

const ACTIVE_TRIP_KEY = 'tripsplit_active_trip_id_v1';
const ACTIVE_MEMBER_KEY_PREFIX = 'tripsplit_active_member_v1_';
const THEME_KEY = 'tripsplit_theme_v1';
const LOCAL_AUTH_EMAIL_KEY = 'tripsplit_local_auth_email_v1';
const LOCAL_AUTH_NAME_KEY = 'tripsplit_local_auth_name_v1';

function safeGetStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetStorage(key: string, val: string): void {
  try {
    localStorage.setItem(key, val);
  } catch {
    // Ignore private-mode or quota errors
  }
}

function safeRemoveStorage(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

export interface PendingTripDraft {
  name: string;
  origin: string;
  destination: string;
  startDate: string;
  endDate: string;
  baseCurrency: string;
  firstMode?: TravelMode;
  intermediateStops?: Array<{ name: string; mode: TravelMode | null; note?: string }>;
  initialBudgetMinor?: number;
  returnReserveMinor?: number;
}

interface ToastMessage {
  id: string;
  text: string;
  tone?: 'info' | 'success' | 'warning';
  undoAction?: () => Promise<void>;
}

interface TripContextValue {
  theme: ThemeMode;
  toggleTheme: () => void;
  activeTab: ActiveTab;
  navDirection: 1 | -1;
  setActiveTab: (tab: ActiveTab) => void;
  isOnline: boolean;
  syncStatus: 'synced' | 'syncing' | 'offline' | 'error';
  firebaseEnabled: boolean;
  authEmail: string | null;
  authName: string | null;
  pendingTripDraft: PendingTripDraft | null;
  setPendingTripDraft: (draft: PendingTripDraft | null) => void;
  lastSyncedAt: number;
  isLoading: boolean;
  tripState: TripState | null;
  savedTrips: Trip[];
  currentMember: Member | null;
  isCurrentUserAdmin: boolean;
  orderedStops: Stop[];
  routeLegs: RouteLeg[];
  routeWarnings: Record<string, string[]>;
  balances: MemberBalanceSummary[];
  settlementsPlan: SettlementTransfer[];
  invariants: LedgerInvariants;
  totalTripMinor: number;
  perPersonAvgMinor: number;
  categoryTotals: Array<{ category: ExpenseCategory; totalMinor: number }>;
  dayWiseTotals: Array<{ date: string; totalMinor: number }>;
  toast: ToastMessage | null;
  dismissToast: (id?: string) => void;
  showAuthModal: boolean;
  setShowAuthModal: (open: boolean) => void;
  showSettingsModal: boolean;
  setShowSettingsModal: (open: boolean) => void;
  soundMuted: boolean;
  toggleSoundMute: () => void;
  // Actions
  openDemoTrip: () => Promise<void>;
  resetDemoTrip: () => Promise<void>;
  switchSavedTrip: (tripId: string) => void;
  deleteSavedTrip: (tripId: string) => void;
  switchDemoPersona: (memberId: string) => void;
  refreshTrip: () => Promise<void>;
  createTrip: (params: {
    name: string;
    origin: string;
    destination: string;
    startDate: string;
    endDate: string;
    baseCurrency: string;
    creatorName: string;
    firstMode?: TravelMode;
    intermediateStops?: Array<{ name: string; mode: TravelMode | null; note?: string }>;
    initialBudgetMinor?: number;
    returnReserveMinor?: number;
  }) => Promise<void>;
  joinTripByCode: (params: {
    joinCode: string;
    displayName: string;
    claimMemberId?: string;
  }) => Promise<boolean>;
  addOrInsertStop: (params: {
    name: string;
    afterIndex: number;
    modeFromPrevious: TravelMode | null;
    arrivalAt?: string;
    departureAt?: string;
    notes?: string;
  }) => Promise<void>;
  updateStop: (stop: Stop) => Promise<void>;
  reorderStops: (sourceIndex: number, targetIndex: number) => Promise<void>;
  removeStop: (stopId: string) => Promise<void>;
  addExpense: (params: {
    title: string;
    amountMinor: number;
    category: ExpenseCategory;
    date: string;
    payerId: string;
    splitType: SplitType;
    participantIds: string[];
    exactShares?: Record<string, number>;
    overrideIncluded: string[];
    isFixed: boolean;
  }) => Promise<void>;
  updateExpense: (
    expenseId: string,
    params: {
      title: string;
      amountMinor: number;
      category: ExpenseCategory;
      date: string;
      payerId: string;
      splitType: SplitType;
      participantIds: string[];
      exactShares?: Record<string, number>;
      overrideIncluded: string[];
      isFixed: boolean;
    }
  ) => Promise<void>;
  softDeleteExpense: (expenseId: string) => Promise<void>;
  addPlaceholderMember: (displayName: string, joinDate: string, upiVpa?: string) => Promise<void>;
  markMemberLeft: (memberId: string, leaveDate: string) => Promise<void>;
  rejoinMember: (memberId: string, rejoinDate: string) => Promise<void>;
  toggleAdminRole: (memberId: string) => Promise<void>;
  removeMember: (memberId: string) => Promise<void>;
  updateMemberUpi: (memberId: string, upiVpa: string, upiQrDataUrl?: string | null) => Promise<void>;
  recordPayment: (fromId: string, toId: string, amountMinor: number, note?: string) => Promise<void>;
  deleteSettlement: (paymentId: string) => Promise<void>;
  toggleTripStatus: () => Promise<boolean>;
  updateTripDetails: (updates: {
    name: string;
    origin: string;
    destination: string;
    startDate: string;
    endDate: string;
    baseCurrency: string;
    initialBudgetMinor?: number;
    returnReserveMinor?: number;
  }) => Promise<void>;
  updateTripBudget: (initialBudgetMinor: number, returnReserveMinor?: number) => Promise<void>;
  signInGoogle: () => Promise<void>;
  signInEmailAccount: (
    email: string,
    password: string,
    isRegister: boolean,
    displayName?: string
  ) => Promise<void>;
  exitActiveTrip: () => void;
  signOutAccount: () => Promise<void>;
}

const TripContext = createContext<TripContextValue | null>(null);

export const TripProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = safeGetStorage(THEME_KEY);
    return saved === 'dark' ? 'dark' : 'light';
  });
  const [activeTab, setActiveTabRaw] = useState<ActiveTab>(() => {
    return typeof window !== 'undefined' ? parseHashToTab(window.location.hash) : 'landing';
  });
  const [navDirection, setNavDirection] = useState<1 | -1>(1);
  const activeTabRef = useRef<ActiveTab>(activeTab);
  activeTabRef.current = activeTab;

  const setActiveTab = useCallback((nextTab: ActiveTab) => {
    const prev = activeTabRef.current;
    if (prev === nextTab) return;
    const prevIdx = TRIP_PAGE_ORDER.indexOf(prev);
    const nextIdx = TRIP_PAGE_ORDER.indexOf(nextTab);
    activeTabRef.current = nextTab;
    setNavDirection(nextIdx >= prevIdx ? 1 : -1);
    setActiveTabRaw(nextTab);
    if (typeof window !== 'undefined') {
      const nextHash = nextTab === 'landing' ? '#/overview' : `#/${nextTab}`;
      if (window.location.hash !== nextHash) {
        window.location.hash = nextHash;
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      const target = parseHashToTab(window.location.hash);
      const prev = activeTabRef.current;
      if (prev === target) return;
      const prevIdx = TRIP_PAGE_ORDER.indexOf(prev);
      const nextIdx = TRIP_PAGE_ORDER.indexOf(target);
      activeTabRef.current = target;
      setNavDirection(nextIdx >= prevIdx ? 1 : -1);
      setActiveTabRaw(target);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const isOnlineRef = useRef<boolean>(isOnline);
  isOnlineRef.current = isOnline;
  const [syncStatus, setSyncStatus] = useState<'synced' | 'syncing' | 'offline' | 'error'>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced'
  );
  const [authReady, setAuthReady] = useState<boolean>(() => !isFirebaseConfigured);
  const [authUid, setAuthUid] = useState<string | null>(null);
  const [authEmail, setAuthEmail] = useState<string | null>(() => {
    return isFirebaseConfigured ? null : safeGetStorage(LOCAL_AUTH_EMAIL_KEY);
  });
  const [authName, setAuthName] = useState<string | null>(() => {
    return isFirebaseConfigured ? null : safeGetStorage(LOCAL_AUTH_NAME_KEY);
  });
  const [pendingTripDraft, setPendingTripDraft] = useState<PendingTripDraft | null>(null);
  const [activeTripId, setActiveTripId] = useState<string | null>(() => {
    return safeGetStorage(ACTIVE_TRIP_KEY);
  });
  const [tripState, setTripState] = useState<TripState | null>(null);
  const tripStateRef = useRef<TripState | null>(tripState);
  tripStateRef.current = tripState;
  const [currentMemberId, setCurrentMemberId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number>(Date.now());
  const [savedTrips, setSavedTrips] = useState<Trip[]>(() =>
    isFirebaseConfigured ? [] : listSavedTripsLocal()
  );
  const savedTripsRef = useRef<Trip[]>(savedTrips);
  savedTripsRef.current = savedTrips;
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [soundMuted, setSoundMuted] = useState<boolean>(() => {
    const m = safeGetStorage('tripsplit_sound_muted_v1') === 'true';
    soundFx.muted = m;
    return m;
  });

  const toggleSoundMute = useCallback(() => {
    setSoundMuted((prev) => {
      const next = !prev;
      soundFx.muted = next;
      safeSetStorage('tripsplit_sound_muted_v1', String(next));
      return next;
    });
  }, []);

  const pushToast = useCallback(
    (text: string, tone: ToastMessage['tone'] = 'info', undoAction?: () => Promise<void>) => {
      const id = uid('toast');
      setToast({ id, text, tone, undoAction });
      setTimeout(() => {
        setToast((cur) => (cur?.id === id ? null : cur));
      }, undoAction ? 6000 : 3500);
    },
    []
  );

  const dismissToast = useCallback((id?: string) => {
    setToast((cur) => (!id || cur?.id === id ? null : cur));
  }, []);

  // Theme class sync
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    safeSetStorage(THEME_KEY, theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  // Network online/offline banner listener
  useEffect(() => {
    const up = () => setIsOnline(true);
    const down = () => setIsOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  // Firebase Auth restore on reload (keeps pre-Firebase localStorage from bleeding into Cloud mode)
  useEffect(() => {
    if (!isOnline) {
      setSyncStatus('offline');
    } else {
      setSyncStatus((cur) => (cur === 'offline' ? 'synced' : cur));
    }
  }, [isOnline]);

  useEffect(() => {
    return subscribeAuthState((user) => {
      setAuthReady(true);
      setAuthUid(user?.uid ?? null);
      if (isFirebaseConfigured) {
        if (user && !user.isAnonymous && user.email) {
          setAuthEmail(user.email);
          const prefix = user.email.split('@')[0] || 'Traveler';
          const fallbackName = prefix.charAt(0).toUpperCase() + prefix.slice(1);
          const restoredName =
            user.displayName?.trim() ||
            safeGetStorage(LOCAL_AUTH_NAME_KEY) ||
            fallbackName;
          setAuthName(restoredName);
          safeSetStorage(LOCAL_AUTH_NAME_KEY, restoredName);
        } else {
          safeRemoveStorage(LOCAL_AUTH_EMAIL_KEY);
          safeRemoveStorage(LOCAL_AUTH_NAME_KEY);
          setAuthEmail(null);
          setAuthName(null);
        }
        void listMySavedTripsRepo(user?.uid ?? null).then(setSavedTrips);
      }
    });
  }, []);

  // Handle ?join=CODE URL parameter automatically
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const joinParam = params.get('join')?.trim().toUpperCase();
    if (joinParam && tripState?.trip.joinCode?.toUpperCase() !== joinParam) {
      setShowAuthModal(true);
    }
  }, [tripState?.trip.joinCode]);

  // Realtime trip subscription (waits for Firebase auth ready to avoid boot race)
  useEffect(() => {
    if (!activeTripId) {
      setTripState(null);
      return;
    }
    if (!authReady) return;

    safeSetStorage(ACTIVE_TRIP_KEY, activeTripId);
    const savedMem = safeGetStorage(`${ACTIVE_MEMBER_KEY_PREFIX}${activeTripId}`);
    if (savedMem) setCurrentMemberId(savedMem);
    setSyncStatus(isOnlineRef.current ? 'syncing' : 'offline');

    const unsub = subscribeTripRealtime(
      activeTripId,
      (nextState, meta) => {
        setTripState(nextState);
        setLastSyncedAt(Date.now());
        setSyncStatus(isOnlineRef.current ? 'synced' : 'offline');
        if (isFirebaseConfigured) {
          if (!savedTripsRef.current.some((t) => t.id === nextState.trip.id)) {
            void listMySavedTripsRepo(authUid).then(setSavedTrips);
          }
        } else {
          setSavedTrips(listSavedTripsLocal());
        }

        // Keep active member aligned cleanly with authUid in Cloud mode (or demo/local)
        setCurrentMemberId((prevId) => {
          if (
            isFirebaseConfigured &&
            nextState.trip.id !== 'demo-rajasthan-2026' &&
            authUid
          ) {
            const matched = nextState.members.find(
              (m) => m.id === authUid || m.uid === authUid
            );
            if (matched) {
              safeSetStorage(`${ACTIVE_MEMBER_KEY_PREFIX}${activeTripId}`, matched.id);
              return matched.id;
            }
            return null;
          }
          if (prevId && nextState.members.some((m) => m.id === prevId)) return prevId;
          const stored = safeGetStorage(`${ACTIVE_MEMBER_KEY_PREFIX}${activeTripId}`);
          if (stored && nextState.members.some((m) => m.id === stored)) return stored;
          return nextState.members[0]?.id ?? null;
        });

        if (meta?.actorName && meta.actorName !== 'Demo Reset') {
          pushToast(`Synced update from ${meta.actorName}`, 'info');
        }
      },
      (err) => {
        setSyncStatus('error');
        const code = (err as { code?: string })?.code || '';
        const msg = err?.message || '';
        if (
          code === 'permission-denied' ||
          code === 'not-found' ||
          msg.includes('not found') ||
          msg.includes('permission')
        ) {
          safeRemoveStorage(ACTIVE_TRIP_KEY);
          setActiveTripId(null);
          setCurrentMemberId(null);
          setTripState(null);
          setActiveTab('landing');
          pushToast('Previous trip unavailable in Cloud — open or create a trip.', 'info');
        } else {
          pushToast(formatFirebaseError(err), 'warning');
        }
      }
    );

    return () => unsub();
  }, [activeTripId, authReady, authUid, pushToast, setActiveTab]);

  const currentMember = useMemo(() => {
    if (!tripState) return null;
    const matched = tripState.members.find((m) => m.id === currentMemberId);
    if (matched) return matched;
    if (isFirebaseConfigured && tripState.trip.id !== 'demo-rajasthan-2026') {
      return null;
    }
    return tripState.members[0] ?? null;
  }, [tripState, currentMemberId]);

  const currentMemberRef = useRef<Member | null>(currentMember);
  currentMemberRef.current = currentMember;

  const isCurrentUserAdmin = useMemo(() => {
    if (!tripState || !currentMember) return false;
    return (
      currentMember.role === 'admin' ||
      tripState.trip.adminIds.includes(currentMember.id)
    );
  }, [tripState, currentMember]);

  const orderedStops = useMemo(
    () => (tripState ? sortStops(tripState.stops) : []),
    [tripState]
  );

  const routeLegs = useMemo(() => deriveRouteLegs(orderedStops), [orderedStops]);
  const routeWarnings = useMemo(() => validateRouteTimes(orderedStops), [orderedStops]);

  const balances = useMemo(() => {
    if (!tripState) return [];
    return computeLedgerStats(
      tripState.members,
      tripState.expenses,
      tripState.settlements
    );
  }, [tripState]);

  const settlementSolve = useMemo(() => {
    return simplifyDebtsExact(
      balances.map((b) => ({ memberId: b.memberId, netMinor: b.netMinor }))
    );
  }, [balances]);

  const invariants = useMemo(() => {
    if (!tripState) {
      return {
        allExpensesBalanced: true,
        netBalancesSumMinor: 0,
        settlementClearsAllNets: true,
        solverUsed: 'none' as const,
        greedyPaymentCount: 0,
        actualPaymentCount: 0,
        paymentsSaved: 0,
      };
    }
    return verifyLedgerInvariants(
      tripState.expenses,
      balances,
      settlementSolve.transfers,
      settlementSolve.solverUsed,
      settlementSolve.greedyPaymentCount
    );
  }, [tripState, balances, settlementSolve]);

  const totalTripMinor = useMemo(() => {
    if (!tripState) return 0;
    return tripState.expenses
      .filter((e) => !e.isDeleted)
      .reduce((acc, e) => acc + e.amountMinor, 0);
  }, [tripState]);

  const perPersonAvgMinor = useMemo(() => {
    if (!tripState || tripState.members.length === 0) return 0;
    return Math.round(totalTripMinor / tripState.members.length);
  }, [tripState, totalTripMinor]);

  const categoryTotals = useMemo(
    () => (tripState ? buildCategoryTotals(tripState.expenses) : []),
    [tripState]
  );

  const dayWiseTotals = useMemo(
    () => (tripState ? buildDayWiseTotals(tripState.expenses) : []),
    [tripState]
  );

  // Actions
  const openDemoTrip = useCallback(async () => {
    setIsLoading(true);
    try {
      const demo = getOrSeedDemoTripLocal();
      safeSetStorage(`${ACTIVE_MEMBER_KEY_PREFIX}${demo.trip.id}`, 'mem_aman');
      setCurrentMemberId('mem_aman');
      setActiveTripId(demo.trip.id);
      setTripState(demo);
      setActiveTab('route');
      pushToast('Opened Rajasthan Trip demo (Aman · Admin)', 'success');
    } finally {
      setIsLoading(false);
    }
  }, [pushToast, setActiveTab]);

  const resetDemoTrip = useCallback(async () => {
    const fresh = resetDemoTripLocal();
    safeSetStorage(`${ACTIVE_MEMBER_KEY_PREFIX}${fresh.trip.id}`, 'mem_aman');
    setCurrentMemberId('mem_aman');
    setActiveTripId(fresh.trip.id);
    setTripState(fresh);
    pushToast('Reset Rajasthan Demo Trip to verified PS state', 'info');
  }, [pushToast]);

  const switchSavedTrip = useCallback(
    (tripId: string) => {
      let resolvedMemberId: string | null = null;
      if (tripId === 'demo-rajasthan-2026') {
        safeSetStorage(`${ACTIVE_MEMBER_KEY_PREFIX}${tripId}`, 'mem_aman');
        resolvedMemberId = 'mem_aman';
      } else if (authName) {
        const storeRaw = safeGetStorage('tripsplit_trips_store_v1');
        if (storeRaw) {
          try {
            const parsed = JSON.parse(storeRaw);
            const targetMembers: Member[] | undefined = parsed?.[tripId]?.members;
            const match = targetMembers?.find(
              (m) => m.displayName.trim().toLowerCase() === authName.trim().toLowerCase()
            );
            if (match) {
              safeSetStorage(`${ACTIVE_MEMBER_KEY_PREFIX}${tripId}`, match.id);
              resolvedMemberId = match.id;
            }
          } catch {
            // Fall through to stored/default member resolution
          }
        }
      }
      setTripState(null);
      setCurrentMemberId(resolvedMemberId);
      setActiveTripId(tripId);
      setActiveTab('route');
    },
    [authName, setActiveTab]
  );

  const deleteSavedTrip = useCallback(
    (tripId: string) => {
      if (isFirebaseConfigured && tripId !== 'demo-rajasthan-2026') {
        if (authUid) deleteCloudTripSummaryLocal(authUid, tripId);
        setSavedTrips((prev) => prev.filter((t) => t.id !== tripId));
      } else {
        deleteSavedTripLocal(tripId);
        setSavedTrips(listSavedTripsLocal());
      }
      safeRemoveStorage(`${ACTIVE_MEMBER_KEY_PREFIX}${tripId}`);
      if (activeTripId === tripId) {
        safeRemoveStorage(ACTIVE_TRIP_KEY);
        setActiveTripId(null);
        setCurrentMemberId(null);
        setTripState(null);
        setActiveTab('landing');
      }
      pushToast('Removed trip from Recent Trips', 'info');
    },
    [activeTripId, authUid, pushToast, setActiveTab]
  );

  const switchDemoPersona = useCallback(
    (memberId: string) => {
      if (!tripState || tripState.trip.id !== 'demo-rajasthan-2026') return;
      const target = tripState.members.find((m) => m.id === memberId);
      if (!target) return;
      safeSetStorage(`${ACTIVE_MEMBER_KEY_PREFIX}${tripState.trip.id}`, memberId);
      setCurrentMemberId(memberId);
      pushToast(`Viewing as ${target.displayName} (${target.role})`, 'info');
    },
    [tripState, pushToast]
  );

  const refreshTrip = useCallback(async () => {
    if (!activeTripId) return;
    setSyncStatus('syncing');
    try {
      const latest = await fetchTripOnce(activeTripId);
      if (latest) {
        setTripState(latest);
        setLastSyncedAt(Date.now());
        setSyncStatus(isOnline ? 'synced' : 'offline');
        pushToast('Trip synced with latest data', 'success');
      } else {
        setSyncStatus('error');
      }
    } catch (err) {
      setSyncStatus('error');
      pushToast(formatFirebaseError(err), 'warning');
    }
  }, [activeTripId, isOnline, pushToast]);

  const createTrip = useCallback(
    async (params: {
      name: string;
      origin: string;
      destination: string;
      startDate: string;
      endDate: string;
      baseCurrency: string;
      creatorName: string;
      firstMode?: TravelMode;
      intermediateStops?: Array<{ name: string; mode: TravelMode | null; note?: string }>;
      initialBudgetMinor?: number;
      returnReserveMinor?: number;
    }) => {
      setIsLoading(true);
      try {
        const res = await createNewTripRepo(params);
        safeSetStorage(
          `${ACTIVE_MEMBER_KEY_PREFIX}${res.state.trip.id}`,
          res.currentMemberId
        );
        setCurrentMemberId(res.currentMemberId);
        setActiveTripId(res.state.trip.id);
        setTripState(res.state);
        if (isFirebaseConfigured) {
          const list = await listMySavedTripsRepo(res.currentMemberId);
          setSavedTrips(list);
        } else {
          setSavedTrips(listSavedTripsLocal());
        }
        if (window.location.search.includes('join=')) {
          window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`);
        }
        setActiveTab('route');
        setShowAuthModal(false);
        pushToast(`Created "${res.state.trip.name}" · Code: ${res.state.trip.joinCode}`, 'success');
      } catch (err) {
        pushToast(formatFirebaseError(err), 'warning');
        throw err;
      } finally {
        setIsLoading(false);
      }
    },
    [pushToast, setActiveTab]
  );

  const joinTripByCode = useCallback(
    async (params: {
      joinCode: string;
      displayName: string;
      claimMemberId?: string;
    }): Promise<boolean> => {
      try {
        const res = await findAndJoinTripByCode(params);
        if (!res) return false;
        safeSetStorage(`${ACTIVE_MEMBER_KEY_PREFIX}${res.tripId}`, res.memberId);
        setCurrentMemberId(res.memberId);
        setActiveTripId(res.tripId);
        const latest = await fetchTripOnce(res.tripId);
        if (latest) setTripState(latest);
        if (isFirebaseConfigured) {
          void listMySavedTripsRepo(res.memberId).then(setSavedTrips);
        } else {
          setSavedTrips(listSavedTripsLocal());
        }
        if (window.location.search.includes('join=')) {
          window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`);
        }
        setActiveTab('route');
        setShowAuthModal(false);
        pushToast(`Joined trip as ${params.displayName}!`, 'success');
        return true;
      } catch (err) {
        pushToast(formatFirebaseError(err), 'warning');
        throw err;
      }
    },
    [pushToast, setActiveTab]
  );

  const addOrInsertStop = useCallback(
    async (params: {
      name: string;
      afterIndex: number;
      modeFromPrevious: TravelMode | null;
      arrivalAt?: string;
      departureAt?: string;
      notes?: string;
    }) => {
      if (!tripState || !currentMember) return;
      if (tripState.trip.status === 'closed') {
        pushToast('Trip is closed. Admin must reopen to edit route.', 'warning');
        return;
      }
      const orderKey = buildInsertOrderKey(orderedStops, params.afterIndex);
      const stopId = uid('stop');
      const isMiddle = params.afterIndex >= 0 && params.afterIndex < orderedStops.length - 1;
      const cleanStopName = sanitizeUserText(params.name, 80);
      if (!cleanStopName) return;
      const cleanNotes = params.notes ? sanitizeUserText(params.notes, 200) : undefined;
      const stop: Stop = {
        id: stopId,
        tripId: tripState.trip.id,
        orderKey,
        name: cleanStopName,
        arrivalAt: params.arrivalAt || undefined,
        departureAt: params.departureAt || undefined,
        stayMinutes: computeStayMinutes(params.arrivalAt, params.departureAt),
        notes: cleanNotes || undefined,
        modeFromPrevious: params.afterIndex < 0 ? null : params.modeFromPrevious ?? 'car',
        version: 1,
        updatedBy: currentMember.displayName,
        updatedAt: Date.now(),
      };
      const audit: AuditEntry = {
        id: uid('aud'),
        tripId: tripState.trip.id,
        actorId: currentMember.id,
        actorName: currentMember.displayName,
        action: isMiddle ? 'stop_inserted' : 'stop_added',
        targetType: 'stop',
        targetId: stopId,
        summary: `${currentMember.displayName} ${isMiddle ? 'inserted' : 'added'} stop "${stop.name}".`,
        timestamp: Date.now(),
      };
      await upsertStopRepo(tripState.trip.id, stop, audit);
      if (
        isCurrentUserAdmin &&
        params.afterIndex >= orderedStops.length - 1 &&
        stop.name !== tripState.trip.destination
      ) {
        const destAudit: AuditEntry = {
          id: uid('aud'),
          tripId: tripState.trip.id,
          actorId: currentMember.id,
          actorName: currentMember.displayName,
          action: 'trip_updated',
          targetType: 'trip',
          targetId: tripState.trip.id,
          summary: `${currentMember.displayName} extended final destination to "${stop.name}".`,
          timestamp: Date.now(),
        };
        await updateTripDetailsRepo(tripState.trip.id, { destination: stop.name }, destAudit);
      }
      pushToast(
        isMiddle ? `Inserted stop: ${stop.name}` : `Extended route to ${stop.name}`,
        'success'
      );
    },
    [tripState, currentMember, isCurrentUserAdmin, orderedStops, pushToast]
  );

  const updateStop = useCallback(
    async (stop: Stop) => {
      if (!tripState || !currentMember) return;
      if (tripState.trip.status === 'closed') {
        pushToast('Trip is closed. Admin must reopen to edit stops.', 'warning');
        return;
      }
      const cleanName = sanitizeUserText(stop.name, 80);
      if (!cleanName) return;
      const nextStop: Stop = {
        ...stop,
        name: cleanName,
        notes: stop.notes ? sanitizeUserText(stop.notes, 200) || undefined : undefined,
        stayMinutes: computeStayMinutes(stop.arrivalAt, stop.departureAt),
        updatedBy: currentMember.displayName,
        updatedAt: Date.now(),
      };
      const audit: AuditEntry = {
        id: uid('aud'),
        tripId: tripState.trip.id,
        actorId: currentMember.id,
        actorName: currentMember.displayName,
        action: 'stop_updated',
        targetType: 'stop',
        targetId: stop.id,
        summary: `${currentMember.displayName} updated stop "${stop.name}" (${stop.modeFromPrevious ?? 'origin'}).`,
        timestamp: Date.now(),
      };
      const res = await upsertStopRepo(tripState.trip.id, nextStop, audit, stop.version);
      if (!res.ok) {
        pushToast(res.conflictMessage || 'Could not save stop — reloaded latest', 'warning');
        await refreshTrip();
        return;
      }
      if (isCurrentUserAdmin) {
        const isOrigin = orderedStops[0]?.id === stop.id;
        const isDest = orderedStops[orderedStops.length - 1]?.id === stop.id;
        if (
          (isOrigin && nextStop.name !== tripState.trip.origin) ||
          (isDest && nextStop.name !== tripState.trip.destination)
        ) {
          const epAudit: AuditEntry = {
            id: uid('aud'),
            tripId: tripState.trip.id,
            actorId: currentMember.id,
            actorName: currentMember.displayName,
            action: 'trip_updated',
            targetType: 'trip',
            targetId: tripState.trip.id,
            summary: `${currentMember.displayName} updated route endpoint to "${nextStop.name}".`,
            timestamp: Date.now(),
          };
          await updateTripDetailsRepo(
            tripState.trip.id,
            {
              ...(isOrigin ? { origin: nextStop.name } : {}),
              ...(isDest ? { destination: nextStop.name } : {}),
            },
            epAudit
          );
        }
      }
    },
    [tripState, currentMember, isCurrentUserAdmin, orderedStops, pushToast, refreshTrip]
  );

  const reorderStops = useCallback(
    async (sourceIndex: number, targetIndex: number) => {
      if (!tripState || !currentMember) return;
      if (tripState.trip.status === 'closed') {
        pushToast('Trip is closed. Reopen to reorder stops.', 'warning');
        return;
      }
      if (sourceIndex === targetIndex || sourceIndex < 0 || targetIndex < 0) return;
      const list = [...orderedStops];
      const [moved] = list.splice(sourceIndex, 1);
      if (!moved) return;
      list.splice(targetIndex, 0, moved);

      // Assign clean strictly increasing keys; keep current version so repo transaction verifies & increments it
      const seqKeys = buildSequentialOrderKeys(list.length);
      const updatedStops: Stop[] = list.map((s, idx) => ({
        ...s,
        orderKey: seqKeys[idx],
        modeFromPrevious: idx === 0 ? null : s.modeFromPrevious ?? 'car',
        updatedBy: s.id === moved.id ? currentMember.displayName : s.updatedBy,
        updatedAt: s.id === moved.id ? Date.now() : s.updatedAt,
      }));
      const audit: AuditEntry = {
        id: uid('aud'),
        tripId: tripState.trip.id,
        actorId: currentMember.id,
        actorName: currentMember.displayName,
        action: 'stop_reordered',
        targetType: 'stop',
        targetId: moved.id,
        summary: `${currentMember.displayName} reordered "${moved.name}" to stop #${targetIndex + 1}.`,
        timestamp: Date.now(),
      };
      try {
        await reorderStopsRepo(tripState.trip.id, updatedStops, audit, isCurrentUserAdmin);
        pushToast(`Moved "${moved.name}" to position #${targetIndex + 1}`, 'info');
      } catch (err) {
        pushToast(formatFirebaseError(err), 'warning');
        await refreshTrip();
      }
    },
    [tripState, currentMember, isCurrentUserAdmin, orderedStops, pushToast, refreshTrip]
  );

  const removeStop = useCallback(
    async (stopId: string) => {
      if (!tripState || !currentMember) return;
      if (tripState.trip.status === 'closed') {
        pushToast('Trip is closed. Reopen to remove stops.', 'warning');
        return;
      }
      if (orderedStops.length <= 2) {
        pushToast('A route must keep at least an origin and destination stop.', 'warning');
        return;
      }
      const target = tripState.stops.find((s) => s.id === stopId);
      if (!target) return;
      const audit: AuditEntry = {
        id: uid('aud'),
        tripId: tripState.trip.id,
        actorId: currentMember.id,
        actorName: currentMember.displayName,
        action: 'stop_deleted',
        targetType: 'stop',
        targetId: stopId,
        summary: `${currentMember.displayName} removed stop "${target.name}".`,
        timestamp: Date.now(),
      };
      const remaining = orderedStops.filter((s) => s.id !== stopId);
      const removedOrigin = orderedStops[0]?.id === stopId && remaining[0] && remaining[0].modeFromPrevious !== null;
      const nextOriginStop = removedOrigin
        ? {
            ...remaining[0],
            modeFromPrevious: null,
            version: (remaining[0].version || 1) + 1,
            updatedBy: currentMember.displayName,
            updatedAt: Date.now(),
          }
        : undefined;
      await deleteStopRepo(tripState.trip.id, stopId, audit, nextOriginStop);
      if (isCurrentUserAdmin) {
        const newOrigin = remaining[0]?.name;
        const newDest = remaining[remaining.length - 1]?.name;
        if (
          (newOrigin && newOrigin !== tripState.trip.origin) ||
          (newDest && newDest !== tripState.trip.destination)
        ) {
          const epAudit: AuditEntry = {
            id: uid('aud'),
            tripId: tripState.trip.id,
            actorId: currentMember.id,
            actorName: currentMember.displayName,
            action: 'trip_updated',
            targetType: 'trip',
            targetId: tripState.trip.id,
            summary: `${currentMember.displayName} updated route endpoints after removing "${target.name}".`,
            timestamp: Date.now(),
          };
          await updateTripDetailsRepo(
            tripState.trip.id,
            { ...(newOrigin ? { origin: newOrigin } : {}), ...(newDest ? { destination: newDest } : {}) },
            epAudit
          );
        }
      }
      pushToast(`Removed stop "${target.name}"`, 'info');
    },
    [tripState, currentMember, isCurrentUserAdmin, orderedStops, pushToast]
  );

  const addExpense = useCallback(
    async (params: {
      title: string;
      amountMinor: number;
      category: ExpenseCategory;
      date: string;
      payerId: string;
      splitType: SplitType;
      participantIds: string[];
      exactShares?: Record<string, number>;
      overrideIncluded: string[];
      isFixed: boolean;
    }) => {
      if (!tripState || !currentMember) return;
      if (tripState.trip.status === 'closed') {
        pushToast('Trip is closed. Admin must reopen to add expenses.', 'warning');
        return;
      }

      if (params.overrideIncluded.length > 0 && !isCurrentUserAdmin) {
        pushToast('Only Trip Admins can override late-joiner/early-leaver rules.', 'warning');
        return;
      }

      const activeCount = tripState.expenses.filter((e) => !e.isDeleted).length;
      const shares =
        params.splitType === 'equal'
          ? computeEqualSplit(params.amountMinor, params.participantIds, activeCount)
          : { ...(params.exactShares ?? {}) };

      const cleanTitle = sanitizeUserText(params.title, 100);
      if (!cleanTitle) return;
      const expId = uid('exp');
      const now = Date.now();
      const expense: Expense = {
        id: expId,
        tripId: tripState.trip.id,
        title: cleanTitle,
        amountMinor: params.amountMinor,
        category: params.category,
        date: params.date,
        payerId: params.payerId,
        split: {
          type: params.splitType,
          shares,
        },
        overrideIncluded: params.overrideIncluded,
        isFixed: params.isFixed,
        version: 1,
        createdBy: currentMember.id,
        createdAt: now,
        idempotencyKey: uid('idem'),
      };

      const audit: AuditEntry = {
        id: uid('aud'),
        tripId: tripState.trip.id,
        actorId: currentMember.id,
        actorName: currentMember.displayName,
        action: 'expense_added',
        targetType: 'expense',
        targetId: expId,
        summary: `${currentMember.displayName} added "${expense.title}" (${expense.date})${
          expense.overrideIncluded.length > 0 ? ' [Admin Override]' : ''
        }${expense.isFixed ? ' [Fixed Cost]' : ''}.`,
        timestamp: now,
      };

      await upsertExpenseRepo(tripState.trip.id, expense, audit);
      pushToast(`Saved "${expense.title}"`, 'success', async () => {
        const liveState = tripStateRef.current;
        const liveMem = currentMemberRef.current;
        if (!liveState || !liveMem) return;
        if (liveState.trip.status === 'closed') {
          pushToast('Cannot undo: trip is now closed.', 'warning');
          return;
        }
        const liveExp = liveState.expenses.find((e) => e.id === expense.id);
        if (!liveExp || liveExp.isDeleted) return;
        try {
          await upsertExpenseRepo(
            liveState.trip.id,
            { ...liveExp, isDeleted: true },
            {
              id: uid('aud'),
              tripId: liveState.trip.id,
              actorId: liveMem.id,
              actorName: liveMem.displayName,
              action: 'expense_deleted',
              targetType: 'expense',
              targetId: liveExp.id,
              summary: `${liveMem.displayName} undid expense "${liveExp.title}".`,
              timestamp: Date.now(),
            },
            liveExp.version || 1
          );
        } catch (err) {
          pushToast(formatFirebaseError(err), 'warning');
        }
      });
    },
    [tripState, currentMember, isCurrentUserAdmin, pushToast]
  );

  const updateExpense = useCallback(
    async (
      expenseId: string,
      params: {
        title: string;
        amountMinor: number;
        category: ExpenseCategory;
        date: string;
        payerId: string;
        splitType: SplitType;
        participantIds: string[];
        exactShares?: Record<string, number>;
        overrideIncluded: string[];
        isFixed: boolean;
      }
    ) => {
      if (!tripState || !currentMember) return;
      if (tripState.trip.status === 'closed') {
        pushToast('Trip is closed. Admin must reopen to edit expenses.', 'warning');
        return;
      }
      const existing = tripState.expenses.find((e) => e.id === expenseId && !e.isDeleted);
      if (!existing) return;

      const sortedIncomingOverrides = [...params.overrideIncluded].sort();
      const sortedExistingOverrides = [...existing.overrideIncluded].sort();
      const overridesChanged =
        sortedIncomingOverrides.length !== sortedExistingOverrides.length ||
        sortedIncomingOverrides.some((v, i) => v !== sortedExistingOverrides[i]);

      if (overridesChanged && !isCurrentUserAdmin) {
        const msg = 'Only Trip Admins can override late-joiner/early-leaver rules.';
        pushToast(msg, 'warning');
        throw new Error(msg);
      }

      const activeCount = tripState.expenses.filter((e) => !e.isDeleted).length;
      const shares =
        params.splitType === 'equal'
          ? computeEqualSplit(params.amountMinor, params.participantIds, activeCount)
          : { ...(params.exactShares ?? {}) };

      const cleanTitle = sanitizeUserText(params.title, 100);
      if (!cleanTitle) {
        throw new Error('Expense title cannot be empty.');
      }

      const updated: Expense = {
        ...existing,
        title: cleanTitle,
        amountMinor: params.amountMinor,
        category: params.category,
        date: params.date,
        payerId: params.payerId,
        split: {
          type: params.splitType,
          shares,
        },
        overrideIncluded: isCurrentUserAdmin ? params.overrideIncluded : existing.overrideIncluded,
        isFixed: params.isFixed,
        version: (existing.version || 1) + 1,
      };

      const audit: AuditEntry = {
        id: uid('aud'),
        tripId: tripState.trip.id,
        actorId: currentMember.id,
        actorName: currentMember.displayName,
        action: 'expense_updated',
        targetType: 'expense',
        targetId: expenseId,
        summary: `${currentMember.displayName} updated "${updated.title}" (${updated.date})${
          updated.overrideIncluded.length > 0 ? ' [Admin Override]' : ''
        }.`,
        timestamp: Date.now(),
      };

      await upsertExpenseRepo(tripState.trip.id, updated, audit, existing.version || 1);
      pushToast(`Updated "${updated.title}"`, 'success');
    },
    [tripState, currentMember, isCurrentUserAdmin, pushToast]
  );

  const softDeleteExpense = useCallback(
    async (expenseId: string) => {
      if (!tripState || !currentMember) return;
      if (tripState.trip.status === 'closed') {
        pushToast('Trip is closed. Admin must reopen to delete expenses.', 'warning');
        return;
      }
      const target = tripState.expenses.find((e) => e.id === expenseId && !e.isDeleted);
      if (!target) return;
      const audit: AuditEntry = {
        id: uid('aud'),
        tripId: tripState.trip.id,
        actorId: currentMember.id,
        actorName: currentMember.displayName,
        action: 'expense_deleted',
        targetType: 'expense',
        targetId: expenseId,
        summary: `${currentMember.displayName} deleted expense "${target.title}".`,
        timestamp: Date.now(),
      };
      await upsertExpenseRepo(tripState.trip.id, { ...target, isDeleted: true }, audit, target.version || 1);
      pushToast(`Deleted "${target.title}"`, 'info', async () => {
        const liveState = tripStateRef.current;
        const liveMem = currentMemberRef.current;
        if (!liveState || !liveMem) return;
        if (liveState.trip.status === 'closed') {
          pushToast('Cannot undo: trip is now closed.', 'warning');
          return;
        }
        const liveExp = liveState.expenses.find((e) => e.id === target.id) ?? target;
        try {
          await upsertExpenseRepo(
            liveState.trip.id,
            { ...liveExp, isDeleted: false },
            {
              id: uid('aud'),
              tripId: liveState.trip.id,
              actorId: liveMem.id,
              actorName: liveMem.displayName,
              action: 'expense_deleted',
              targetType: 'expense',
              targetId: liveExp.id,
              summary: `${liveMem.displayName} restored expense "${liveExp.title}".`,
              timestamp: Date.now(),
            },
            liveExp.version || 1
          );
        } catch (err) {
          pushToast(formatFirebaseError(err), 'warning');
        }
      });
    },
    [tripState, currentMember, pushToast]
  );

  const addPlaceholderMember = useCallback(
    async (displayName: string, joinDate: string, upiVpa?: string) => {
      if (!tripState || !currentMember || !isCurrentUserAdmin) {
        pushToast('Only Trip Admins can add members.', 'warning');
        return;
      }
      if (tripState.trip.status === 'closed') {
        pushToast('Trip is closed. Reopen to add members.', 'warning');
        return;
      }
      const trimmed = sanitizeUserText(displayName, 60);
      if (!trimmed) return;
      if (tripState.members.some((m) => m.displayName.trim().toLowerCase() === trimmed.toLowerCase())) {
        pushToast(`"${trimmed}" is already in this trip — use a unique name or initials.`, 'warning');
        return;
      }
      const cleanUpi = upiVpa?.trim() ? sanitizeUpiVpa(upiVpa) : undefined;
      if (upiVpa?.trim() && !cleanUpi) {
        pushToast('Enter a valid UPI ID (e.g. neha@upi) without spaces or special characters.', 'warning');
        return;
      }
      const colors = ['#E86C4A', '#3B82F6', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899'];
      const newMem: Member = {
        id: uid('mem'),
        tripId: tripState.trip.id,
        displayName: trimmed,
        role: 'member',
        joinedAt: `${joinDate}T09:00:00`,
        periods: [{ from: joinDate }],
        isActive: true,
        placeholder: true,
        upiVpa: cleanUpi,
        colorToken: colors[tripState.members.length % colors.length],
      };
      const audit: AuditEntry = {
        id: uid('aud'),
        tripId: tripState.trip.id,
        actorId: currentMember.id,
        actorName: currentMember.displayName,
        action: 'member_joined',
        targetType: 'member',
        targetId: newMem.id,
        summary: `${currentMember.displayName} added member "${newMem.displayName}" starting ${joinDate}.`,
        timestamp: Date.now(),
      };
      const nextUnclaimed = [
        ...(tripState.trip.unclaimedPlaceholders || []).filter((p) => p.id !== newMem.id),
        { id: newMem.id, displayName: newMem.displayName },
      ];
      await upsertMemberRepo(tripState.trip.id, newMem, audit, undefined, nextUnclaimed);
      pushToast(`Added ${newMem.displayName}`, 'success');
    },
    [tripState, currentMember, isCurrentUserAdmin, pushToast]
  );

  const markMemberLeft = useCallback(
    async (memberId: string, leaveDate: string) => {
      if (!tripState || !currentMember || !isCurrentUserAdmin) {
        pushToast('Only Trip Admins can mark a member left/inactive.', 'warning');
        return;
      }
      if (tripState.trip.status === 'closed') {
        pushToast('Trip is closed. Reopen to edit member dates.', 'warning');
        return;
      }
      const target = tripState.members.find((m) => m.id === memberId);
      if (!target) return;
      const lastPeriod = target.periods[target.periods.length - 1];
      if (lastPeriod && leaveDate < lastPeriod.from) {
        pushToast(`Leave date cannot be earlier than join date (${lastPeriod.from}).`, 'warning');
        return;
      }
      const updatedPeriods = target.periods.map((p, idx) =>
        idx === target.periods.length - 1 ? { ...p, to: leaveDate } : p
      );
      const updated: Member = { ...target, isActive: false, periods: updatedPeriods };
      const audit: AuditEntry = {
        id: uid('aud'),
        tripId: tripState.trip.id,
        actorId: currentMember.id,
        actorName: currentMember.displayName,
        action: 'member_left',
        targetType: 'member',
        targetId: memberId,
        summary: `${currentMember.displayName} marked ${target.displayName} left/inactive after ${leaveDate}.`,
        timestamp: Date.now(),
      };
      await upsertMemberRepo(tripState.trip.id, updated, audit);
      pushToast(`${target.displayName} marked inactive after ${leaveDate}`, 'info');
    },
    [tripState, currentMember, isCurrentUserAdmin, pushToast]
  );

  const rejoinMember = useCallback(
    async (memberId: string, rejoinDate: string) => {
      if (!tripState || !currentMember || !isCurrentUserAdmin) return;
      if (tripState.trip.status === 'closed') {
        pushToast('Trip is closed. Reopen to reactivate members.', 'warning');
        return;
      }
      const target = tripState.members.find((m) => m.id === memberId);
      if (!target || target.isActive) return;
      const lastPeriod = target.periods[target.periods.length - 1];
      if (lastPeriod?.to && rejoinDate < lastPeriod.to) {
        pushToast(`Rejoin date cannot be earlier than leave date (${lastPeriod.to}).`, 'warning');
        return;
      }
      const updated: Member = {
        ...target,
        isActive: true,
        periods: [...target.periods, { from: rejoinDate }],
      };
      const audit: AuditEntry = {
        id: uid('aud'),
        tripId: tripState.trip.id,
        actorId: currentMember.id,
        actorName: currentMember.displayName,
        action: 'member_rejoined',
        targetType: 'member',
        targetId: memberId,
        summary: `${currentMember.displayName} reactivated ${target.displayName} starting ${rejoinDate}.`,
        timestamp: Date.now(),
      };
      await upsertMemberRepo(tripState.trip.id, updated, audit);
      pushToast(`${target.displayName} rejoined on ${rejoinDate}`, 'success');
    },
    [tripState, currentMember, isCurrentUserAdmin, pushToast]
  );

  const toggleAdminRole = useCallback(
    async (memberId: string) => {
      if (!tripState || !currentMember || !isCurrentUserAdmin) return;
      if (tripState.trip.status === 'closed') {
        pushToast('Trip is closed. Reopen to update roles.', 'warning');
        return;
      }
      const target = tripState.members.find((m) => m.id === memberId);
      if (!target) return;
      if (target.placeholder && isFirebaseConfigured && tripState.trip.id !== 'demo-rajasthan-2026') {
        pushToast('Only joined members with a signed-in account can be promoted to Admin.', 'warning');
        return;
      }
      const nextRole = target.role === 'admin' ? 'member' : 'admin';
      const nextAdminIds =
        nextRole === 'admin'
          ? Array.from(new Set([...tripState.trip.adminIds, memberId]))
          : tripState.trip.adminIds.filter((id) => id !== memberId);
      if (nextAdminIds.length === 0) {
        pushToast('At least one Trip Admin is required.', 'warning');
        return;
      }
      const audit: AuditEntry = {
        id: uid('aud'),
        tripId: tripState.trip.id,
        actorId: currentMember.id,
        actorName: currentMember.displayName,
        action: 'member_promoted',
        targetType: 'member',
        targetId: memberId,
        summary: `${currentMember.displayName} changed ${target.displayName}'s role to ${nextRole}.`,
        timestamp: Date.now(),
      };
      await upsertMemberRepo(
        tripState.trip.id,
        { ...target, role: nextRole },
        audit,
        nextAdminIds
      );
      pushToast(`${target.displayName} is now ${nextRole}`, 'success');
    },
    [tripState, currentMember, isCurrentUserAdmin, pushToast]
  );

  const removeMember = useCallback(
    async (memberId: string) => {
      if (!tripState || !currentMember || !isCurrentUserAdmin) return;
      if (tripState.trip.status === 'closed') {
        pushToast('Reopen the trip before removing members.', 'warning');
        return;
      }
      if (memberId === currentMember.id) {
        pushToast('You cannot remove yourself from the trip.', 'warning');
        return;
      }
      const target = tripState.members.find((m) => m.id === memberId);
      if (!target) return;

      const nextAdminIds = tripState.trip.adminIds.filter((id) => id !== memberId);
      if (nextAdminIds.length === 0) {
        pushToast('At least one Trip Admin is required.', 'warning');
        return;
      }

      const replacement = tripState.members.find(
        (m) =>
          m.id !== memberId &&
          m.displayName.trim().toLowerCase() === target.displayName.trim().toLowerCase()
      );

      if (!replacement) {
        const bal = balances.find((b) => b.memberId === memberId);
        if (bal && bal.netMinor < 0) {
          const owedText = formatCurrencyMinor(
            -bal.netMinor,
            tripState.trip.baseCurrency || 'INR',
            { hideZeroDecimals: true }
          );
          pushToast(
            `Cannot remove ${target.displayName} until they pay their pending balance (${owedText}).`,
            'warning'
          );
          return;
        }
      }

      const updatedExpenses: Expense[] = [];
      tripState.expenses.forEach((exp, idx) => {
        if (exp.isDeleted) return;
        const isPayer = exp.payerId === memberId;
        const hadShare = memberId in exp.split.shares;
        const hadOverride = exp.overrideIncluded.includes(memberId);
        if (!isPayer && !hadShare && !hadOverride) return;

        if (isPayer && !replacement) {
          // Soft-delete expenses paid by a permanently removed member so Sum(Nets) stays 0
          updatedExpenses.push({
            ...exp,
            isDeleted: true,
            version: (exp.version || 1) + 1,
          });
          return;
        }

        let nextShares: Record<string, number> = { ...exp.split.shares };
        let nextOverrides = exp.overrideIncluded.filter((id) => id !== memberId);
        const nextPayerId = isPayer && replacement ? replacement.id : exp.payerId;

        if (hadShare || hadOverride) {
          if (replacement) {
            const oldShare = nextShares[memberId] || 0;
            delete nextShares[memberId];
            if (oldShare > 0) {
              nextShares[replacement.id] = (nextShares[replacement.id] || 0) + oldShare;
            }
            if (hadOverride && !nextOverrides.includes(replacement.id)) {
              nextOverrides = [...nextOverrides, replacement.id];
            }
          } else {
            const remainingIds = Object.entries(exp.split.shares)
              .filter(([id, s]) => id !== memberId && (s || 0) > 0)
              .map(([id]) => id);
            const fallbackIds = remainingIds.length > 0 ? remainingIds : [nextPayerId];
            nextShares = computeEqualSplit(exp.amountMinor, fallbackIds, idx);
          }
        }

        const nextSplitType = !replacement && exp.split.type === 'exact' && (hadShare || hadOverride)
          ? 'equal'
          : exp.split.type;

        updatedExpenses.push({
          ...exp,
          payerId: nextPayerId,
          split: {
            type: nextSplitType,
            shares: nextShares,
          },
          overrideIncluded: nextOverrides,
          version: (exp.version || 1) + 1,
        });
      });

      const updatedSettlements: SettlementPayment[] = [];
      const deletedSettlementIds: string[] = [];
      tripState.settlements.forEach((pay) => {
        if (pay.fromId !== memberId && pay.toId !== memberId) return;
        if (replacement) {
          updatedSettlements.push({
            ...pay,
            fromId: pay.fromId === memberId ? replacement.id : pay.fromId,
            toId: pay.toId === memberId ? replacement.id : pay.toId,
          });
        } else {
          deletedSettlementIds.push(pay.id);
        }
      });

      const audit: AuditEntry = {
        id: uid('aud'),
        tripId: tripState.trip.id,
        actorId: currentMember.id,
        actorName: currentMember.displayName,
        action: 'member_removed',
        targetType: 'member',
        targetId: memberId,
        summary: `${currentMember.displayName} removed ${target.displayName} from the trip.`,
        timestamp: Date.now(),
      };
      const nextUnclaimed = (tripState.trip.unclaimedPlaceholders || []).filter(
        (p) => p.id !== memberId
      );
      await deleteMemberRepo(
        tripState.trip.id,
        memberId,
        audit,
        nextAdminIds.length !== tripState.trip.adminIds.length ? nextAdminIds : undefined,
        updatedExpenses,
        updatedSettlements,
        deletedSettlementIds,
        nextUnclaimed.length !== (tripState.trip.unclaimedPlaceholders || []).length
          ? nextUnclaimed
          : undefined,
        target.uid
      );
      pushToast(`Removed ${target.displayName} from the trip`, 'success');
    },
    [tripState, currentMember, isCurrentUserAdmin, balances, pushToast]
  );

  const updateMemberUpi = useCallback(
    async (memberId: string, upiVpa: string, upiQrDataUrl?: string | null) => {
      if (!tripState || !currentMember) return;
      if (tripState.trip.status === 'closed') {
        pushToast('Trip is closed. Reopen to update UPI payment details.', 'warning');
        return;
      }
      const target = tripState.members.find((m) => m.id === memberId);
      if (!target) return;
      if (!isCurrentUserAdmin && target.id !== currentMember.id) {
        pushToast('Only Trip Admins or the member themselves can update this UPI ID.', 'warning');
        return;
      }
      const cleanedVpa = upiVpa.trim() ? sanitizeUpiVpa(upiVpa) : undefined;
      if (upiVpa.trim() && !cleanedVpa) {
        pushToast('Enter a valid UPI ID (e.g. name@upi).', 'warning');
        return;
      }
      const validQrDataUrl =
        typeof upiQrDataUrl === 'string' &&
        /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(upiQrDataUrl) &&
        upiQrDataUrl.length <= 140_000
          ? upiQrDataUrl
          : undefined;
      if (typeof upiQrDataUrl === 'string' && !validQrDataUrl) {
        pushToast('Invalid QR image — upload a PNG, JPEG, or WebP file.', 'warning');
        return;
      }
      const nextQr =
        upiQrDataUrl === undefined
          ? target.upiQrDataUrl
          : upiQrDataUrl === null
          ? undefined
          : validQrDataUrl;
      const audit: AuditEntry = {
        id: uid('aud'),
        tripId: tripState.trip.id,
        actorId: currentMember.id,
        actorName: currentMember.displayName,
        action: 'member_updated',
        targetType: 'member',
        targetId: memberId,
        summary: `${currentMember.displayName} updated payment details for ${target.displayName}.`,
        timestamp: Date.now(),
      };
      await upsertMemberRepo(
        tripState.trip.id,
        { ...target, upiVpa: cleanedVpa, upiQrDataUrl: nextQr },
        audit
      );
      pushToast(`Saved payment details for ${target.displayName}`, 'success');
    },
    [tripState, currentMember, isCurrentUserAdmin, pushToast]
  );

  const recordPayment = useCallback(
    async (fromId: string, toId: string, amountMinor: number, note?: string) => {
      if (!tripState || !currentMember) return;
      if (tripState.trip.status === 'closed') {
        pushToast('Trip is closed. Admin must reopen to record settlement payments.', 'warning');
        return;
      }
      if (!Number.isInteger(amountMinor) || amountMinor <= 0 || !fromId || !toId || fromId === toId) {
        pushToast('Invalid settlement transfer details.', 'warning');
        return;
      }
      if (amountMinor > MAX_AMOUNT_MINOR) {
        pushToast('Payment exceeds single-transfer safety limit.', 'warning');
        return;
      }
      const fromName = tripState.members.find((m) => m.id === fromId)?.displayName || 'Member';
      const toName = tripState.members.find((m) => m.id === toId)?.displayName || 'Member';
      const currency = tripState.trip.baseCurrency || 'INR';
      const payment: SettlementPayment = {
        id: uid('pay'),
        tripId: tripState.trip.id,
        fromId,
        toId,
        amountMinor,
        date: formatLocalDate(),
        note: note ? sanitizeUserText(note, 140) || undefined : undefined,
        createdBy: currentMember.id,
        createdAt: Date.now(),
      };
      const audit: AuditEntry = {
        id: uid('aud'),
        tripId: tripState.trip.id,
        actorId: currentMember.id,
        actorName: currentMember.displayName,
        action: 'payment_recorded',
        targetType: 'settlement',
        targetId: payment.id,
        summary: `${fromName} recorded settlement payment of ${formatCurrencyMinor(amountMinor, currency)} to ${toName}.`,
        timestamp: Date.now(),
      };
      await recordSettlementPaymentRepo(tripState.trip.id, payment, audit);
      soundFx.playSettleChime();
      pushToast(`Recorded payment: ${fromName} → ${toName}`, 'success');
    },
    [tripState, currentMember, pushToast]
  );

  const deleteSettlement = useCallback(
    async (paymentId: string) => {
      if (!tripState || !currentMember || !isCurrentUserAdmin) {
        pushToast('Only Trip Admins can undo a recorded payment.', 'warning');
        return;
      }
      if (tripState.trip.status === 'closed') {
        pushToast('Trip is closed. Reopen to remove recorded settlement payments.', 'warning');
        return;
      }
      const target = tripState.settlements.find((s) => s.id === paymentId);
      if (!target) return;
      const currency = tripState.trip.baseCurrency || 'INR';
      const audit: AuditEntry = {
        id: uid('aud'),
        tripId: tripState.trip.id,
        actorId: currentMember.id,
        actorName: currentMember.displayName,
        action: 'payment_deleted',
        targetType: 'settlement',
        targetId: paymentId,
        summary: `${currentMember.displayName} removed recorded payment (${formatCurrencyMinor(target.amountMinor, currency)}).`,
        timestamp: Date.now(),
      };
      await deleteSettlementPaymentRepo(tripState.trip.id, paymentId, audit);
      pushToast('Removed recorded settlement payment', 'info');
    },
    [tripState, currentMember, isCurrentUserAdmin, pushToast]
  );

  const toggleTripStatus = useCallback(async (): Promise<boolean> => {
    if (!tripState || !currentMember || !isCurrentUserAdmin) {
      pushToast('Only Trip Admins can close or reopen the trip.', 'warning');
      return false;
    }
    const nextStatus = tripState.trip.status === 'open' ? 'closed' : 'open';
    const audit: AuditEntry = {
      id: uid('aud'),
      tripId: tripState.trip.id,
      actorId: currentMember.id,
      actorName: currentMember.displayName,
      action: nextStatus === 'closed' ? 'trip_closed' : 'trip_reopened',
      targetType: 'trip',
      targetId: tripState.trip.id,
      summary: `${currentMember.displayName} ${nextStatus === 'closed' ? 'closed' : 'reopened'} "${tripState.trip.name}".`,
      timestamp: Date.now(),
    };
    await updateTripStatusRepo(tripState.trip.id, nextStatus, audit);
    if (nextStatus === 'closed') soundFx.playSettleChime();
    pushToast(
      nextStatus === 'closed'
        ? 'Trip closed! Final analysis & settlement generated.'
        : 'Trip reopened for edits.',
      'success'
    );
    return true;
  }, [tripState, currentMember, isCurrentUserAdmin, pushToast]);

  const updateTripDetails = useCallback(
    async (updates: {
      name: string;
      origin: string;
      destination: string;
      startDate: string;
      endDate: string;
      baseCurrency: string;
      initialBudgetMinor?: number;
      returnReserveMinor?: number;
    }) => {
      if (!tripState || !currentMember || !isCurrentUserAdmin) {
        pushToast('Only Trip Admins can edit trip settings.', 'warning');
        return;
      }
      if (tripState.trip.status === 'closed') {
        const msg = 'Trip is closed. Reopen the trip above before saving trip settings.';
        pushToast(msg, 'warning');
        throw new Error(msg);
      }
      const safeUpdates = {
        ...updates,
        name: sanitizeUserText(updates.name, 90) || tripState.trip.name,
        origin: sanitizeUserText(updates.origin, 80) || tripState.trip.origin,
        destination: sanitizeUserText(updates.destination, 80) || tripState.trip.destination,
      };
      const audit: AuditEntry = {
        id: uid('aud'),
        tripId: tripState.trip.id,
        actorId: currentMember.id,
        actorName: currentMember.displayName,
        action: 'trip_updated',
        targetType: 'trip',
        targetId: tripState.trip.id,
        summary: `${currentMember.displayName} updated trip settings (${safeUpdates.name}, ${safeUpdates.baseCurrency}).`,
        timestamp: Date.now(),
      };
      await updateTripDetailsRepo(tripState.trip.id, safeUpdates, audit);
      const originStop = orderedStops[0];
      if (originStop && safeUpdates.origin !== originStop.name) {
        const stopAudit: AuditEntry = {
          id: uid('aud'),
          tripId: tripState.trip.id,
          actorId: currentMember.id,
          actorName: currentMember.displayName,
          action: 'stop_updated',
          targetType: 'stop',
          targetId: originStop.id,
          summary: `${currentMember.displayName} synced origin stop to "${safeUpdates.origin}".`,
          timestamp: Date.now(),
        };
        await upsertStopRepo(
          tripState.trip.id,
          { ...originStop, name: safeUpdates.origin, updatedBy: currentMember.displayName, updatedAt: Date.now() },
          stopAudit,
          originStop.version
        );
      }
      const destStop = orderedStops[orderedStops.length - 1];
      if (destStop && destStop.id !== originStop?.id && safeUpdates.destination !== destStop.name) {
        const stopAudit: AuditEntry = {
          id: uid('aud'),
          tripId: tripState.trip.id,
          actorId: currentMember.id,
          actorName: currentMember.displayName,
          action: 'stop_updated',
          targetType: 'stop',
          targetId: destStop.id,
          summary: `${currentMember.displayName} synced destination stop to "${safeUpdates.destination}".`,
          timestamp: Date.now(),
        };
        await upsertStopRepo(
          tripState.trip.id,
          { ...destStop, name: safeUpdates.destination, updatedBy: currentMember.displayName, updatedAt: Date.now() },
          stopAudit,
          destStop.version
        );
      }
      if (isFirebaseConfigured) {
        void listMySavedTripsRepo(authUid ?? currentMember.id).then(setSavedTrips);
      } else {
        setSavedTrips(listSavedTripsLocal());
      }
      pushToast('Trip settings saved', 'success');
    },
    [tripState, currentMember, isCurrentUserAdmin, authUid, orderedStops, pushToast]
  );

  const updateTripBudget = useCallback(
    async (initialBudgetMinor: number, returnReserveMinor?: number) => {
      if (!tripState || !currentMember || !isCurrentUserAdmin) {
        pushToast('Only Trip Admins can edit Trip Budget & Return Reserve.', 'warning');
        return;
      }
      if (tripState.trip.status === 'closed') {
        const msg = 'Trip is closed. Reopen to edit Trip Budget & Return Reserve.';
        pushToast(msg, 'warning');
        throw new Error(msg);
      }
      const currency = tripState.trip.baseCurrency || 'INR';
      const audit: AuditEntry = {
        id: uid('aud'),
        tripId: tripState.trip.id,
        actorId: currentMember.id,
        actorName: currentMember.displayName,
        action: 'trip_updated',
        targetType: 'trip',
        targetId: tripState.trip.id,
        summary: `${currentMember.displayName} set trip budget to ${formatCurrencyMinor(initialBudgetMinor, currency, { hideZeroDecimals: true })}${
          returnReserveMinor !== undefined
            ? ` (return reserve ${formatCurrencyMinor(returnReserveMinor, currency, { hideZeroDecimals: true })})`
            : ''
        }.`,
        timestamp: Date.now(),
      };
      await updateTripDetailsRepo(
        tripState.trip.id,
        {
          initialBudgetMinor: initialBudgetMinor > 0 ? initialBudgetMinor : undefined,
          returnReserveMinor:
            returnReserveMinor !== undefined && returnReserveMinor >= 0
              ? returnReserveMinor
              : undefined,
        },
        audit
      );
      pushToast('Updated Return-Safe Budget Guard', 'success');
    },
    [tripState, currentMember, isCurrentUserAdmin, pushToast]
  );

  const completePostSignIn = useCallback(
    async (
      cleanEmail: string,
      cleanName: string,
      persistLocalEmail: boolean,
      signedInUid?: string
    ) => {
      if (persistLocalEmail) {
        safeSetStorage(LOCAL_AUTH_EMAIL_KEY, cleanEmail);
      }
      safeSetStorage(LOCAL_AUTH_NAME_KEY, cleanName);
      setAuthEmail(cleanEmail);
      setAuthName(cleanName);
      setShowAuthModal(false);

      if (pendingTripDraft) {
        const draft = pendingTripDraft;
        await createTrip({ ...draft, creatorName: cleanName });
        setPendingTripDraft(null);
        return;
      }

      // If signed in while viewing the Rajasthan Demo sandbox or another user's Cloud Trip,
      // exit cleanly so the user doesn't see stale member identity or permission-denied writes.
      const isDifferentCloudMember =
        Boolean(signedInUid) &&
        Boolean(tripState) &&
        tripState?.trip.id !== 'demo-rajasthan-2026' &&
        !tripState?.members.some((m) => m.id === signedInUid || m.uid === signedInUid);

      if (
        activeTripId === 'demo-rajasthan-2026' ||
        tripState?.trip.id === 'demo-rajasthan-2026' ||
        isDifferentCloudMember
      ) {
        const previousJoinCode = tripState?.trip.joinCode;
        safeRemoveStorage(ACTIVE_TRIP_KEY);
        setActiveTripId(null);
        setCurrentMemberId(null);
        setTripState(null);
        setActiveTab('landing');
        pushToast(
          isDifferentCloudMember
            ? `Signed in as ${cleanName} · Guest trip code: ${previousJoinCode ?? 'N/A'} (rejoin via Join Trip if needed)`
            : `Signed in as ${cleanName} · Demo closed`,
          'info'
        );
        return;
      }

      pushToast(`Signed in as ${cleanName} (${cleanEmail})`, 'success');
    },
    [pendingTripDraft, createTrip, activeTripId, tripState, setActiveTab, pushToast]
  );

  const signInGoogle = useCallback(async () => {
    if (!isFirebaseConfigured) {
      pushToast('Add Firebase config in .env to enable cloud Google Sign-In; use Name + Email below locally.', 'info');
      return;
    }
    try {
      const user = await signInOrLinkWithGoogle();
      if (user?.email) {
        const prefix = user.email.split('@')[0] || 'Traveler';
        const resolvedName = user.displayName?.trim() || prefix.charAt(0).toUpperCase() + prefix.slice(1);
        await completePostSignIn(user.email, resolvedName, false, user.uid);
      }
    } catch (err) {
      pushToast(formatFirebaseError(err), 'warning');
      throw err;
    }
  }, [completePostSignIn, pushToast]);

  const signInEmailAccount = useCallback(
    async (email: string, password: string, isRegister: boolean, displayName?: string) => {
      const cleanEmail = email.trim();
      const rawPrefix = cleanEmail.split('@')[0] || 'Traveler';
      const fallbackName = rawPrefix.charAt(0).toUpperCase() + rawPrefix.slice(1);
      const cleanName = (displayName || '').trim() || fallbackName;

      if (!isFirebaseConfigured) {
        await completePostSignIn(cleanEmail, cleanName, true);
        return;
      }
      const user = isRegister
        ? await registerWithEmail(email, password, cleanName)
        : await signInWithEmail(email, password);
      if (user?.email) {
        const resolvedName =
          !isRegister && user.displayName?.trim() ? user.displayName.trim() : cleanName;
        await completePostSignIn(user.email, resolvedName, false, user.uid);
      }
    },
    [completePostSignIn]
  );

  const exitActiveTrip = useCallback(() => {
    safeRemoveStorage(ACTIVE_TRIP_KEY);
    setActiveTripId(null);
    setCurrentMemberId(null);
    setTripState(null);
    setActiveTab('landing');
    pushToast('Returned to ClearTrip Home', 'info');
  }, [setActiveTab, pushToast]);

  const signOutAccount = useCallback(async () => {
    await signOutFirebase();
    safeRemoveStorage(LOCAL_AUTH_EMAIL_KEY);
    safeRemoveStorage(LOCAL_AUTH_NAME_KEY);
    safeRemoveStorage(ACTIVE_TRIP_KEY);
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith(ACTIVE_MEMBER_KEY_PREFIX)) {
          localStorage.removeItem(k);
        }
      }
    } catch {
      // Ignore storage restriction
    }
    setAuthEmail(null);
    setAuthName(null);
    setActiveTripId(null);
    setCurrentMemberId(null);
    setTripState(null);
    setPendingTripDraft(null);
    setActiveTab('landing');
    pushToast('Signed out cleanly', 'info');
  }, [pushToast, setActiveTab]);

  const contextValue = useMemo<TripContextValue>(
    () => ({
      theme,
      toggleTheme,
      activeTab,
      navDirection,
      setActiveTab,
      isOnline,
      syncStatus,
      firebaseEnabled: isFirebaseConfigured,
      authEmail,
      authName,
      pendingTripDraft,
      setPendingTripDraft,
      lastSyncedAt,
      isLoading,
      tripState,
      savedTrips,
      currentMember,
      isCurrentUserAdmin,
      orderedStops,
      routeLegs,
      routeWarnings,
      balances,
      settlementsPlan: settlementSolve.transfers,
      invariants,
      totalTripMinor,
      perPersonAvgMinor,
      categoryTotals,
      dayWiseTotals,
      toast,
      dismissToast,
      showAuthModal,
      setShowAuthModal,
      showSettingsModal,
      setShowSettingsModal,
      soundMuted,
      toggleSoundMute,
      openDemoTrip,
      resetDemoTrip,
      switchSavedTrip,
      deleteSavedTrip,
      switchDemoPersona,
      refreshTrip,
      createTrip,
      joinTripByCode,
      addOrInsertStop,
      updateStop,
      reorderStops,
      removeStop,
      addExpense,
      updateExpense,
      softDeleteExpense,
      addPlaceholderMember,
      markMemberLeft,
      rejoinMember,
      toggleAdminRole,
      removeMember,
      updateMemberUpi,
      recordPayment,
      deleteSettlement,
      toggleTripStatus,
      updateTripDetails,
      updateTripBudget,
      signInGoogle,
      signInEmailAccount,
      exitActiveTrip,
      signOutAccount,
    }),
    [
      theme,
      toggleTheme,
      activeTab,
      navDirection,
      setActiveTab,
      isOnline,
      syncStatus,
      authEmail,
      authName,
      pendingTripDraft,
      lastSyncedAt,
      isLoading,
      tripState,
      savedTrips,
      currentMember,
      isCurrentUserAdmin,
      orderedStops,
      routeLegs,
      routeWarnings,
      balances,
      settlementSolve.transfers,
      invariants,
      totalTripMinor,
      perPersonAvgMinor,
      categoryTotals,
      dayWiseTotals,
      toast,
      dismissToast,
      showAuthModal,
      showSettingsModal,
      soundMuted,
      toggleSoundMute,
      openDemoTrip,
      resetDemoTrip,
      switchSavedTrip,
      deleteSavedTrip,
      switchDemoPersona,
      refreshTrip,
      createTrip,
      joinTripByCode,
      addOrInsertStop,
      updateStop,
      reorderStops,
      removeStop,
      addExpense,
      updateExpense,
      softDeleteExpense,
      addPlaceholderMember,
      markMemberLeft,
      rejoinMember,
      toggleAdminRole,
      removeMember,
      updateMemberUpi,
      recordPayment,
      deleteSettlement,
      toggleTripStatus,
      updateTripDetails,
      updateTripBudget,
      signInGoogle,
      signInEmailAccount,
      exitActiveTrip,
      signOutAccount,
    ]
  );

  return <TripContext.Provider value={contextValue}>{children}</TripContext.Provider>;
};

export function useTrip(): TripContextValue {
  const ctx = useContext(TripContext);
  if (!ctx) throw new Error('useTrip must be used within TripProvider');
  return ctx;
}

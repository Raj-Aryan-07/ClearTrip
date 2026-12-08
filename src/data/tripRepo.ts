import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { sanitizeUserText } from '../utils/sanitize';
import {
  applyExpenseWithIdempotency,
  applyStopUpdateWithVersion,
  createRajasthanDemoTrip,
  formatLocalDate,
  generateOrderKeyBetween,
} from '../engine';
import type {
  AuditEntry,
  Expense,
  Member,
  SettlementPayment,
  Stop,
  Trip,
  TripState,
} from '../types';
import { ensureAnonymousAuth, getFirebaseServices, isFirebaseConfigured } from './firebase';

const LOCAL_TRIPS_KEY = 'tripsplit_trips_store_v1';
const CLOUD_RECENT_KEY_PREFIX = 'tripsplit_cloud_recent_v1_';
const BROADCAST_NAME = 'tripsplit_realtime_sync_v1';
const IN_TAB_SYNC_EVENT = 'tripsplit_in_tab_sync_v1';

function isNavigatorOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/**
 * When offline with Firestore persistentLocalCache, local mutations update onSnapshot caches
 * immediately while server-ACK Promises remain pending until reconnect. Wait briefly for early
 * synchronous/cache failures, then resolve so offline UI forms never hang.
 */
function settleOfflineQueuedWrite(writePromise: Promise<unknown>, waitMsIfOffline = 250): Promise<void> {
  if (!isNavigatorOffline()) {
    return writePromise.then(() => undefined);
  }
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve();
      }
    }, waitMsIfOffline);
    writePromise.then(
      () => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          resolve();
        }
      },
      (err) => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(err);
        }
      }
    );
  });
}

function stripUndefined<T>(value: T): T {
  if (value === undefined) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

type BatchWriteOp =
  | { kind: 'set'; ref: ReturnType<typeof doc>; data: object; merge?: boolean }
  | { kind: 'delete'; ref: ReturnType<typeof doc> };

async function commitBatchOpsInChunks(
  db: NonNullable<ReturnType<typeof getFirebaseServices>>['db'],
  ops: BatchWriteOp[],
  chunkSize = 450
): Promise<void> {
  for (let i = 0; i < ops.length; i += chunkSize) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + chunkSize)) {
      if (op.kind === 'delete') {
        batch.delete(op.ref);
      } else if (op.merge) {
        batch.set(op.ref, op.data as Record<string, unknown>, { merge: true });
      } else {
        batch.set(op.ref, op.data as Record<string, unknown>);
      }
    }
    await settleOfflineQueuedWrite(batch.commit());
  }
}

export function saveCloudTripSummary(uidKey: string, trip: Trip): void {
  if (!uidKey || isDemoTripId(trip.id)) return;
  try {
    const key = `${CLOUD_RECENT_KEY_PREFIX}${uidKey}`;
    const raw = localStorage.getItem(key);
    const list: Trip[] = raw ? JSON.parse(raw) : [];
    const next = [trip, ...list.filter((t) => t.id !== trip.id)].slice(0, 12);
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function deleteCloudTripSummaryLocal(uidKey: string, tripId: string): void {
  if (!uidKey) return;
  try {
    const key = `${CLOUD_RECENT_KEY_PREFIX}${uidKey}`;
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const list: Trip[] = JSON.parse(raw);
    localStorage.setItem(key, JSON.stringify(list.filter((t) => t.id !== tripId)));
  } catch {
    // Ignore
  }
}

export async function listMySavedTripsRepo(uidKey?: string | null): Promise<Trip[]> {
  if (!isFirebaseConfigured) {
    return listSavedTripsLocal();
  }
  const services = getFirebaseServices();
  if (!services || !uidKey) {
    const demo = getOrSeedDemoTripLocal();
    return [demo.trip];
  }

  const byId = new Map<string, Trip>();
  try {
    const [adminSnap, memberSnap] = await Promise.all([
      getDocs(query(collection(services.db, 'trips'), where('adminIds', 'array-contains', uidKey))),
      getDocs(query(collection(services.db, 'trips'), where('memberUids', 'array-contains', uidKey))),
    ]);
    for (const d of [...adminSnap.docs, ...memberSnap.docs]) {
      const t = d.data() as Trip;
      if (t?.id) {
        byId.set(t.id, t);
      }
    }
    try {
      const freshList = Array.from(byId.values())
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 12);
      localStorage.setItem(`${CLOUD_RECENT_KEY_PREFIX}${uidKey}`, JSON.stringify(freshList));
    } catch {
      // Ignore storage quota errors
    }
  } catch {
    // Offline or auth pending — fallback to cached summaries
    try {
      const raw = localStorage.getItem(`${CLOUD_RECENT_KEY_PREFIX}${uidKey}`);
      if (raw) {
        for (const t of JSON.parse(raw) as Trip[]) {
          if (t?.id && !isDemoTripId(t.id)) byId.set(t.id, t);
        }
      }
    } catch {
      // Ignore
    }
  }

  return Array.from(byId.values()).sort((a, b) => b.createdAt - a.createdAt);
}

function computeTripStateVersionSignature(state: TripState): string {
  const stopSig = [...state.stops]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((s) => `${s.id}:${s.orderKey}:${s.version}:${s.modeFromPrevious ?? ''}:${s.updatedAt}`)
    .join('|');
  const tripSig = `${state.trip.name}:${state.trip.destination}:${state.trip.status}:${state.trip.initialBudgetMinor ?? ''}:${state.trip.returnReserveMinor ?? ''}`;
  return `${tripSig}#${stopSig}#${state.members.length}#${state.expenses.length}#${state.settlements.length}#${state.audit.length}`;
}

function getLatestStateTimestamp(state: TripState): number {
  const auditTs = state.audit.reduce((m, a) => Math.max(m, a.timestamp || 0), 0);
  const stopTs = state.stops.reduce((m, s) => Math.max(m, s.updatedAt || 0), 0);
  const expTs = state.expenses.reduce((m, e) => Math.max(m, e.createdAt || 0), 0);
  return Math.max(auditTs, stopTs, expTs, state.trip.createdAt || 0);
}

const _syncQueueByTrip = new Map<string, Promise<void>>();
const _queuedLatestSync = new Map<string, TripState>();

function pushTripSyncRemote(state: TripState): Promise<void> {
  const tripId = state?.trip?.id;
  if (!tripId) return Promise.resolve();
  _queuedLatestSync.set(tripId, state);
  const existing = _syncQueueByTrip.get(tripId);
  if (existing) return existing;

  const runner = (async () => {
    while (_queuedLatestSync.has(tripId)) {
      const latest = _queuedLatestSync.get(tripId)!;
      _queuedLatestSync.delete(tripId);
      try {
        await fetch('/api/sync/trip', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(latest),
        });
      } catch {
        // Optional sync backend offline — localStorage + BroadcastChannel still active
      }
    }
  })().finally(() => {
    _syncQueueByTrip.delete(tripId);
  });

  _syncQueueByTrip.set(tripId, runner);
  return runner;
}

async function fetchTripSyncRemote(tripId: string): Promise<TripState | null> {
  try {
    const res = await fetch(`/api/sync/trip/${encodeURIComponent(tripId)}`);
    if (!res.ok) return null;
    const data = await res.json();
    return data?.ok && data?.state ? (data.state as TripState) : null;
  } catch {
    return null;
  }
}

async function fetchTripByCodeRemote(joinCode: string): Promise<TripState | null> {
  try {
    const res = await fetch(`/api/sync/by-code/${encodeURIComponent(joinCode)}`);
    if (!res.ok) return null;
    const data = await res.json();
    return data?.ok && data?.state ? (data.state as TripState) : null;
  } catch {
    return null;
  }
}

const MEMBER_COLORS = ['#E86C4A', '#3B82F6', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899'];

const isDemoTripId = (tripId: string): boolean => tripId === 'demo-rajasthan-2026';

function useLocalForTrip(tripId: string): boolean {
  return !getFirebaseServices() || isDemoTripId(tripId);
}

function pickMemberColor(index: number): string {
  return MEMBER_COLORS[index % MEMBER_COLORS.length];
}

function cryptoRandomBytes(len: number): Uint8Array | null {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const buf = new Uint8Array(len);
    globalThis.crypto.getRandomValues(buf);
    return buf;
  }
  return null;
}

export function generateJoinCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const rand = cryptoRandomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i++) {
    const idx = rand ? rand[i] % chars.length : Math.floor(Math.random() * chars.length);
    out += chars[idx];
  }
  return out;
}

export function uid(prefix: string): string {
  const rand = cryptoRandomBytes(4);
  const suffix = rand
    ? Array.from(rand, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 7)
    : Math.random().toString(36).slice(2, 7);
  return `${prefix}_${Date.now().toString(36)}_${suffix}`;
}

// ===========================================================================
// Local + BroadcastChannel Multi-Tab Persistence Engine (API-free Fallback)
// ===========================================================================
function readLocalStore(): Record<string, TripState> {
  try {
    const raw = localStorage.getItem(LOCAL_TRIPS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalStore(store: Record<string, TripState>, changedTripId?: string, actorName?: string): void {
  try {
    localStorage.setItem(LOCAL_TRIPS_KEY, JSON.stringify(store));
    if (changedTripId && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(IN_TAB_SYNC_EVENT, {
          detail: { tripId: changedTripId, actorName },
        })
      );
      if (store[changedTripId] && !isDemoTripId(changedTripId) && !isFirebaseConfigured) {
        void pushTripSyncRemote(store[changedTripId]);
      }
    }
    if (typeof BroadcastChannel !== 'undefined' && changedTripId) {
      const ch = new BroadcastChannel(BROADCAST_NAME);
      ch.postMessage({ type: 'trip_updated', tripId: changedTripId, actorName, ts: Date.now() });
      ch.close();
    }
  } catch (err) {
    if (import.meta.env.DEV) {
      console.error('[TripSplit Storage Error]:', err);
    }
  }
}

export function getOrSeedDemoTripLocal(): TripState {
  const store = readLocalStore();
  const demoId = 'demo-rajasthan-2026';
  if (!store[demoId]) {
    store[demoId] = createRajasthanDemoTrip();
    writeLocalStore(store);
  }
  return store[demoId];
}

export function resetDemoTripLocal(): TripState {
  const store = readLocalStore();
  const fresh = createRajasthanDemoTrip();
  store[fresh.trip.id] = fresh;
  writeLocalStore(store, fresh.trip.id, 'Demo Reset');
  return fresh;
}

export function listSavedTripsLocal(): Trip[] {
  const store = readLocalStore();
  return Object.values(store)
    .map((s) => s.trip)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function deleteSavedTripLocal(tripId: string): void {
  const store = readLocalStore();
  if (store[tripId]) {
    delete store[tripId];
    writeLocalStore(store, tripId, 'Trip Removed');
  }
}

// ===========================================================================
// Unified Repository Operations (Firestore when configured, Local + Sync else)
// ===========================================================================
export async function createNewTripRepo(params: {
  name: string;
  origin: string;
  destination: string;
  startDate: string;
  endDate: string;
  baseCurrency: string;
  creatorName: string;
  firstMode?: Stop['modeFromPrevious'];
  intermediateStops?: Array<{ name: string; mode: Stop['modeFromPrevious']; note?: string }>;
  initialBudgetMinor?: number;
  returnReserveMinor?: number;
}): Promise<{ state: TripState; currentMemberId: string }> {
  const authUser = await ensureAnonymousAuth();
  const tripId = uid('trip');
  const creatorId = authUser?.uid || uid('mem');
  const now = Date.now();
  const joinCode = generateJoinCode();

  const trip: Trip = {
    id: tripId,
    name: sanitizeUserText(params.name, 90) || 'Untitled Trip',
    origin: sanitizeUserText(params.origin, 80) || 'Origin',
    destination: sanitizeUserText(params.destination, 80) || 'Destination',
    startDate: params.startDate,
    endDate: params.endDate,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata',
    baseCurrency: params.baseCurrency || 'INR',
    joinCode,
    status: 'open',
    adminIds: [creatorId],
    initialBudgetMinor: params.initialBudgetMinor && params.initialBudgetMinor > 0 ? params.initialBudgetMinor : undefined,
    returnReserveMinor: params.returnReserveMinor !== undefined && params.returnReserveMinor >= 0 ? params.returnReserveMinor : undefined,
    memberUids: [creatorId],
    createdAt: now,
    createdBy: creatorId,
  };

  const creator: Member = {
    id: creatorId,
    tripId,
    uid: authUser?.uid,
    displayName: sanitizeUserText(params.creatorName, 60) || 'Trip Admin',
    role: 'admin',
    joinedAt: new Date().toISOString(),
    periods: [{ from: params.startDate }],
    isActive: true,
    colorToken: pickMemberColor(0),
  };

  const originStop: Stop = {
    id: uid('stop'),
    tripId,
    orderKey: 'B',
    name: sanitizeUserText(params.origin, 80) || 'Origin',
    departureAt: `${params.startDate}T08:00`,
    modeFromPrevious: null,
    version: 1,
    updatedBy: creator.displayName,
    updatedAt: now,
  };

  const destStop: Stop = {
    id: uid('stop'),
    tripId,
    orderKey: 'N',
    name: sanitizeUserText(params.destination, 80) || 'Destination',
    arrivalAt: `${params.endDate}T18:00`,
    modeFromPrevious: params.firstMode ?? 'train',
    version: 1,
    updatedBy: creator.displayName,
    updatedAt: now,
  };

  const auditEntry: AuditEntry = {
    id: uid('aud'),
    tripId,
    actorId: creatorId,
    actorName: creator.displayName,
    action: 'trip_created',
    targetType: 'trip',
    targetId: tripId,
    summary: `${creator.displayName} created "${trip.name}" (${trip.origin} → ${trip.destination}).`,
    timestamp: now,
  };

  const midStops: Stop[] = [];
  let prevKey = 'B';
  for (const item of params.intermediateStops ?? []) {
    const cleanMidName = sanitizeUserText(item.name, 80);
    if (!cleanMidName) continue;
    const key = generateOrderKeyBetween(prevKey, 'N');
    prevKey = key;
    midStops.push({
      id: uid('stop'),
      tripId,
      orderKey: key,
      name: cleanMidName,
      modeFromPrevious: item.mode ?? 'car',
      notes: item.note ? sanitizeUserText(item.note, 200) || undefined : undefined,
      version: 1,
      updatedBy: creator.displayName,
      updatedAt: now,
    });
  }

  const state: TripState = {
    trip,
    members: [creator],
    stops: [originStop, ...midStops, destStop],
    expenses: [],
    settlements: [],
    audit: [auditEntry],
  };

  const services = getFirebaseServices();
  if (services) {
    const { db } = services;
    // Sequential creation ensures trips/{tripId} and members/{creatorId} exist
    // before Firestore security rules evaluate isTripAdmin / isTripMember on stops & audit.
    await settleOfflineQueuedWrite(setDoc(doc(db, 'trips', tripId), stripUndefined(trip)));
    await settleOfflineQueuedWrite(setDoc(doc(db, 'trips', tripId, 'members', creatorId), stripUndefined(creator)));
    const batch = writeBatch(db);
    for (const s of [originStop, ...midStops, destStop]) {
      batch.set(doc(db, 'trips', tripId, 'stops', s.id), stripUndefined(s));
    }
    batch.set(doc(db, 'trips', tripId, 'audit', auditEntry.id), stripUndefined(auditEntry));
    await settleOfflineQueuedWrite(batch.commit());
    saveCloudTripSummary(creatorId, trip);
  } else {
    const store = readLocalStore();
    store[tripId] = state;
    writeLocalStore(store, tripId, creator.displayName);
  }

  return { state, currentMemberId: creatorId };
}

export async function fetchTripPreviewByCode(joinCode: string): Promise<{
  tripId: string;
  tripName: string;
  unclaimedPlaceholders: Array<{ id: string; displayName: string }>;
} | null> {
  const cleanCode = joinCode.trim().toUpperCase();
  if (cleanCode.length < 4) return null;
  const services = cleanCode === 'RAJ2026' ? null : getFirebaseServices();
  if (services) {
    try {
      await ensureAnonymousAuth();
      const q = query(collection(services.db, 'trips'), where('joinCode', '==', cleanCode), limit(1));
      const snap = await getDocs(q);
      if (snap.empty) return null;
      const tripData = snap.docs[0].data() as Trip;
      return {
        tripId: snap.docs[0].id,
        tripName: tripData.name,
        unclaimedPlaceholders: tripData.unclaimedPlaceholders ?? [],
      };
    } catch {
      return null;
    }
  }
  if (cleanCode === 'RAJ2026') getOrSeedDemoTripLocal();
  const store = readLocalStore();
  let entry = Object.values(store).find((s) => s.trip.joinCode.toUpperCase() === cleanCode);
  if (!entry) {
    const remote = await fetchTripByCodeRemote(cleanCode);
    if (remote) entry = remote;
  }
  if (!entry) return null;
  const unclaimed = entry.members
    .filter((m) => m.placeholder)
    .map((m) => ({ id: m.id, displayName: m.displayName }));
  return {
    tripId: entry.trip.id,
    tripName: entry.trip.name,
    unclaimedPlaceholders: unclaimed,
  };
}

export async function findAndJoinTripByCode(params: {
  joinCode: string;
  displayName: string;
  claimMemberId?: string;
}): Promise<{ tripId: string; memberId: string } | null> {
  const cleanCode = params.joinCode.trim().toUpperCase();
  const cleanName = sanitizeUserText(params.displayName, 60) || 'Guest Traveler';
  const authUser = await ensureAnonymousAuth();
  const today = formatLocalDate();
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();

  const services = cleanCode === 'RAJ2026' ? null : getFirebaseServices();
  if (services) {
    const { db } = services;
    const q = query(collection(db, 'trips'), where('joinCode', '==', cleanCode), limit(1));
    const snap = await getDocs(q);
    if (snap.empty) return null;
    const tripDoc = snap.docs[0];
    const tripData = tripDoc.data() as Trip;
    if (tripData.status === 'closed') {
      throw new Error('This trip is closed — ask the Trip Admin to reopen it before joining.');
    }
    const tripId = tripDoc.id;

    const memberId = authUser?.uid || uid('mem');
    const existingSelfSnap = await getDoc(doc(db, 'trips', tripId, 'members', memberId));
    if (existingSelfSnap.exists()) {
      saveCloudTripSummary(memberId, tripData);
      return { tripId, memberId };
    }

    const colorIdx = cleanName.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
    const placeholderHint = params.claimMemberId
      ? (tripData.unclaimedPlaceholders || []).find((p) => p.id === params.claimMemberId)
      : undefined;

    const newMember: Member = {
      id: memberId,
      tripId,
      uid: authUser?.uid,
      displayName: cleanName,
      role: 'member',
      joinedAt: nowIso,
      periods: [{ from: today }],
      isActive: true,
      colorToken: pickMemberColor(colorIdx),
    };
    const audit: AuditEntry = {
      id: uid('aud'),
      tripId,
      actorId: memberId,
      actorName: cleanName,
      action: 'member_joined',
      targetType: 'member',
      targetId: memberId,
      summary: `${cleanName} joined via invite code (${today})${
        placeholderHint ? ` (claimed ${placeholderHint.displayName})` : ''
      }.`,
      timestamp: nowMs,
    };

    // Create self member doc first so Firestore security rules recognize isTripMember(tripId)
    const selfMemberRef = doc(db, 'trips', tripId, 'members', memberId);
    const initialClaimDoc = params.claimMemberId
      ? { ...newMember, claimingPlaceholderId: params.claimMemberId }
      : newMember;
    await setDoc(selfMemberRef, stripUndefined(initialClaimDoc));

    let claimingStillActive = Boolean(params.claimMemberId);
    if (params.claimMemberId) {
      let claimedSuccessfully = false;
      try {
        const claimRef = doc(db, 'trips', tripId, 'members', params.claimMemberId);
        const claimSnap = await getDoc(claimRef);
        if (claimSnap.exists()) {
          const placeholder = claimSnap.data() as Member;
          if (placeholder.placeholder) {
            const [expSnap, paySnap] = await Promise.all([
              getDocs(collection(db, 'trips', tripId, 'expenses')),
              getDocs(collection(db, 'trips', tripId, 'settlements')),
            ]);
            const rewriteOps: BatchWriteOp[] = [];
            for (const d of expSnap.docs) {
              const exp = d.data() as Expense;
              const isPayer = exp.payerId === params.claimMemberId;
              const hasShare = params.claimMemberId in exp.split.shares;
              const hasOverride = (exp.overrideIncluded || []).includes(params.claimMemberId);
              if (!isPayer && !hasShare && !hasOverride) continue;
              const nextShares = { ...exp.split.shares };
              if (hasShare) {
                const oldVal = nextShares[params.claimMemberId] || 0;
                delete nextShares[params.claimMemberId];
                nextShares[memberId] = (nextShares[memberId] || 0) + oldVal;
              }
              const nextOverrides = hasOverride
                ? Array.from(
                    new Set(
                      (exp.overrideIncluded || []).map((id) =>
                        id === params.claimMemberId ? memberId : id
                      )
                    )
                  )
                : exp.overrideIncluded;
              rewriteOps.push({
                kind: 'set',
                ref: d.ref,
                data: stripUndefined({
                  ...exp,
                  payerId: isPayer ? memberId : exp.payerId,
                  split: { ...exp.split, shares: nextShares },
                  overrideIncluded: nextOverrides,
                  version: (exp.version || 1) + 1,
                }),
              });
            }

            for (const d of paySnap.docs) {
              const pay = d.data() as SettlementPayment;
              if (pay.fromId !== params.claimMemberId && pay.toId !== params.claimMemberId) continue;
              rewriteOps.push({
                kind: 'set',
                ref: d.ref,
                data: stripUndefined({
                  ...pay,
                  fromId: pay.fromId === params.claimMemberId ? memberId : pay.fromId,
                  toId: pay.toId === params.claimMemberId ? memberId : pay.toId,
                }),
              });
            }

            const remainingPlaceholders = (tripData.unclaimedPlaceholders || []).filter(
              (p) => p.id !== params.claimMemberId
            );
            const finalizeOps: BatchWriteOp[] = [
              {
                kind: 'set',
                ref: selfMemberRef,
                data: {
                  ...stripUndefined({
                    ...newMember,
                    displayName: cleanName || placeholder.displayName,
                    periods: placeholder.periods?.length ? placeholder.periods : newMember.periods,
                    isActive: placeholder.isActive,
                    upiVpa: placeholder.upiVpa,
                    upiQrDataUrl: placeholder.upiQrDataUrl,
                    placeholder: false,
                  }),
                  claimingPlaceholderId: deleteField(),
                },
                merge: true,
              },
              { kind: 'delete', ref: claimRef },
              {
                kind: 'set',
                ref: doc(db, 'trips', tripId),
                data: {
                  memberUids: arrayUnion(memberId),
                  unclaimedPlaceholders: remainingPlaceholders,
                },
                merge: true,
              },
              {
                kind: 'set',
                ref: doc(db, 'trips', tripId, 'audit', audit.id),
                data: stripUndefined(audit),
              },
            ];

            await commitBatchOpsInChunks(db, rewriteOps);
            await commitBatchOpsInChunks(db, finalizeOps);
            claimedSuccessfully = true;
            claimingStillActive = false;
            saveCloudTripSummary(memberId, tripData);
            return { tripId, memberId };
          }
        }
      } catch (claimErr) {
        // Clear dangling claimingPlaceholderId so the caller never holds claim privileges if claim aborted
        try {
          await setDoc(selfMemberRef, { claimingPlaceholderId: deleteField() }, { merge: true });
          claimingStillActive = false;
        } catch {
          // Best-effort cleanup
        }
        const recheckSnap = await getDoc(doc(db, 'trips', tripId, 'members', params.claimMemberId)).catch(() => null);
        if (recheckSnap && recheckSnap.exists() && (recheckSnap.data() as Member).placeholder) {
          throw claimErr;
        }
      }
      if (!claimedSuccessfully && claimingStillActive) {
        try {
          await setDoc(selfMemberRef, { claimingPlaceholderId: deleteField() }, { merge: true });
        } catch {
          // Best-effort cleanup
        }
      }
    }

    const joinBatch = writeBatch(db);
    if (params.claimMemberId) {
      joinBatch.set(selfMemberRef, { claimingPlaceholderId: deleteField() }, { merge: true });
    }
    joinBatch.set(doc(db, 'trips', tripId, 'audit', audit.id), stripUndefined(audit));
    joinBatch.set(doc(db, 'trips', tripId), { memberUids: arrayUnion(memberId) }, { merge: true });
    try {
      await joinBatch.commit();
    } catch {
      await setDoc(doc(db, 'trips', tripId, 'audit', audit.id), stripUndefined(audit));
    }
    saveCloudTripSummary(memberId, tripData);
    return { tripId, memberId };
  }

  // Local store fallback (also resolves trips created in other browsers/incognito via local sync relay)
  if (cleanCode === 'RAJ2026') {
    getOrSeedDemoTripLocal();
  }
  const store = readLocalStore();
  let entry = Object.values(store).find(
    (s) => s.trip.joinCode.toUpperCase() === cleanCode
  );
  if (!entry) {
    const remoteEntry = await fetchTripByCodeRemote(cleanCode);
    if (remoteEntry) {
      store[remoteEntry.trip.id] = remoteEntry;
      entry = remoteEntry;
    }
  }
  if (!entry) return null;
  if (entry.trip.status === 'closed') {
    throw new Error('This trip is closed — ask the Trip Admin to reopen it before joining.');
  }

  const tripId = entry.trip.id;
  if (params.claimMemberId) {
    const idx = entry.members.findIndex(
      (m) => m.id === params.claimMemberId && m.placeholder === true
    );
    if (idx !== -1) {
      entry.members[idx] = {
        ...entry.members[idx],
        displayName: cleanName || entry.members[idx].displayName,
        placeholder: false,
        joinedAt: nowIso,
      };
      if (entry.trip.unclaimedPlaceholders) {
        entry.trip.unclaimedPlaceholders = entry.trip.unclaimedPlaceholders.filter(
          (p) => p.id !== params.claimMemberId
        );
      }
      entry.audit.push({
        id: uid('aud'),
        tripId,
        actorId: entry.members[idx].id,
        actorName: entry.members[idx].displayName,
        action: 'member_joined',
        targetType: 'member',
        targetId: entry.members[idx].id,
        summary: `${entry.members[idx].displayName} claimed their spot via invite code on ${today}.`,
        timestamp: nowMs,
      });
      writeLocalStore(store, tripId, entry.members[idx].displayName);
      return { tripId, memberId: entry.members[idx].id };
    }
  }

  const memberId = uid('mem');
  const newMember: Member = {
    id: memberId,
    tripId,
    displayName: cleanName,
    role: 'member',
    joinedAt: nowIso,
    periods: [{ from: today }],
    isActive: true,
    colorToken: pickMemberColor(entry.members.length),
  };
  entry.members.push(newMember);
  entry.audit.push({
    id: uid('aud'),
    tripId,
    actorId: memberId,
    actorName: cleanName,
    action: 'member_joined',
    targetType: 'member',
    targetId: memberId,
    summary: `${cleanName} joined via invite code on ${today}.`,
    timestamp: nowMs,
  });
  writeLocalStore(store, tripId, cleanName);
  return { tripId, memberId };
}

export async function fetchTripOnce(tripId: string): Promise<TripState | null> {
  if (useLocalForTrip(tripId)) {
    if (isDemoTripId(tripId)) return getOrSeedDemoTripLocal();
    const store = readLocalStore();
    if (store[tripId]) return store[tripId];
    const remote = await fetchTripSyncRemote(tripId);
    if (remote) {
      store[tripId] = remote;
      try {
        localStorage.setItem(LOCAL_TRIPS_KEY, JSON.stringify(store));
      } catch {
        // Ignore storage quota errors
      }
      return remote;
    }
    return null;
  }

  await ensureAnonymousAuth();
  const { db } = getFirebaseServices()!;
  const tripSnap = await getDoc(doc(db, 'trips', tripId));
  if (!tripSnap.exists()) return null;
  const trip = tripSnap.data() as Trip;
  const [mSnap, sSnap, eSnap, pSnap, aSnap] = await Promise.all([
    getDocs(collection(db, 'trips', tripId, 'members')),
    getDocs(collection(db, 'trips', tripId, 'stops')),
    getDocs(collection(db, 'trips', tripId, 'expenses')),
    getDocs(collection(db, 'trips', tripId, 'settlements')),
    getDocs(collection(db, 'trips', tripId, 'audit')),
  ]);
  return {
    trip,
    members: mSnap.docs.map((d) => d.data() as Member),
    stops: sSnap.docs.map((d) => d.data() as Stop),
    expenses: eSnap.docs.map((d) => d.data() as Expense),
    settlements: pSnap.docs.map((d) => d.data() as SettlementPayment),
    audit: aSnap.docs.map((d) => d.data() as AuditEntry),
  };
}

export function subscribeTripRealtime(
  tripId: string,
  onUpdate: (state: TripState, meta?: { actorName?: string }) => void,
  onError?: (err: Error) => void
): () => void {
  if (useLocalForTrip(tripId)) {
    let lastSig = '';
    const emitLocal = (actorName?: string) => {
      const store = readLocalStore();
      if (store[tripId]) {
        lastSig = computeTripStateVersionSignature(store[tripId]);
        onUpdate(store[tripId], { actorName });
      }
    };

    if (isDemoTripId(tripId)) getOrSeedDemoTripLocal();
    emitLocal();

    const shouldRelaySync = !isDemoTripId(tripId) && !isFirebaseConfigured;
    const initialLocal = readLocalStore()[tripId];
    if (initialLocal && shouldRelaySync) {
      void pushTripSyncRemote(initialLocal);
    }

    let ch: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel(BROADCAST_NAME);
      ch.onmessage = (ev) => {
        if (ev.data?.tripId === tripId) {
          emitLocal(ev.data?.actorName);
        }
      };
    }

    const onInTab = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tripId?: string; actorName?: string }>).detail;
      if (detail?.tripId === tripId) {
        emitLocal();
      }
    };
    window.addEventListener(IN_TAB_SYNC_EVENT, onInTab);

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === LOCAL_TRIPS_KEY) emitLocal();
    };
    window.addEventListener('storage', onStorage);

    let failedPolls = 0;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let localDisposed = false;

    const schedulePoll = () => {
      if (!shouldRelaySync || localDisposed) return;
      const delay = Math.min(30000, 2500 * Math.pow(2, failedPolls));
      pollTimer = setTimeout(async () => {
        if (localDisposed) return;
        const remote = await fetchTripSyncRemote(tripId);
        if (localDisposed) return;
        if (!remote) {
          failedPolls = Math.min(4, failedPolls + 1);
          schedulePoll();
          return;
        }
        failedPolls = 0;
        const remoteSig = computeTripStateVersionSignature(remote);
        if (remoteSig !== lastSig) {
          const store = readLocalStore();
          const local = store[tripId];
          if (!local || getLatestStateTimestamp(remote) >= getLatestStateTimestamp(local)) {
            store[tripId] = remote;
            try {
              localStorage.setItem(LOCAL_TRIPS_KEY, JSON.stringify(store));
            } catch {
              // Ignore storage quota errors
            }
            lastSig = remoteSig;
            const latestActor = remote.audit[remote.audit.length - 1]?.actorName;
            onUpdate(remote, { actorName: latestActor });
          }
        }
        schedulePoll();
      }, delay);
    };

    if (shouldRelaySync) {
      schedulePoll();
    }

    return () => {
      localDisposed = true;
      ch?.close();
      window.removeEventListener(IN_TAB_SYNC_EVENT, onInTab);
      window.removeEventListener('storage', onStorage);
      if (pollTimer) clearTimeout(pollTimer);
    };
  }

  const services = getFirebaseServices()!;
  let disposed = false;
  let unsubs: Unsubscribe[] = [];

  void (async () => {
    try {
      const user = await ensureAnonymousAuth();
      if (disposed) return;

      let current: Partial<TripState> = {};
      const maybeEmit = () => {
        if (disposed) return;
        if (
          current.trip &&
          current.members &&
          current.stops &&
          current.expenses &&
          current.settlements !== undefined &&
          current.audit !== undefined
        ) {
          if (user?.uid) saveCloudTripSummary(user.uid, current.trip);
          onUpdate({
            trip: current.trip,
            members: current.members,
            stops: current.stops,
            expenses: current.expenses,
            settlements: current.settlements,
            audit: current.audit,
          });
        }
      };

      const handleErr = (err: Error) => {
        if (!disposed) onError?.(err);
      };

      const { db } = services;
      unsubs = [
        onSnapshot(
          doc(db, 'trips', tripId),
          (snap) => {
            if (snap.exists()) {
              current.trip = snap.data() as Trip;
              maybeEmit();
            } else {
              handleErr(new Error('Trip not found in Cloud Firestore'));
            }
          },
          handleErr
        ),
        onSnapshot(
          collection(db, 'trips', tripId, 'members'),
          (snap) => {
            current.members = snap.docs.map((d) => d.data() as Member);
            maybeEmit();
          },
          handleErr
        ),
        onSnapshot(
          collection(db, 'trips', tripId, 'stops'),
          (snap) => {
            current.stops = snap.docs.map((d) => d.data() as Stop);
            maybeEmit();
          },
          handleErr
        ),
        onSnapshot(
          collection(db, 'trips', tripId, 'expenses'),
          (snap) => {
            current.expenses = snap.docs.map((d) => d.data() as Expense);
            maybeEmit();
          },
          handleErr
        ),
        onSnapshot(
          collection(db, 'trips', tripId, 'settlements'),
          (snap) => {
            current.settlements = snap.docs.map((d) => d.data() as SettlementPayment);
            maybeEmit();
          },
          handleErr
        ),
        onSnapshot(
          collection(db, 'trips', tripId, 'audit'),
          (snap) => {
            current.audit = snap.docs.map((d) => d.data() as AuditEntry);
            maybeEmit();
          },
          handleErr
        ),
      ];
    } catch (err) {
      if (!disposed) onError?.(err as Error);
    }
  })();

  return () => {
    disposed = true;
    unsubs.forEach((u) => u());
  };
}

export async function mutateTripState(
  tripId: string,
  actorName: string,
  updater: (draft: TripState) => TripState
): Promise<{ ok: boolean; conflictMessage?: string }> {
  if (useLocalForTrip(tripId)) {
    const store = readLocalStore();
    const existing = store[tripId];
    if (!existing) return { ok: false };
    const cloned: TripState = JSON.parse(JSON.stringify(existing));
    store[tripId] = updater(cloned);
    writeLocalStore(store, tripId, actorName);
    return { ok: true };
  }
  return { ok: true };
}

export async function upsertStopRepo(
  tripId: string,
  stop: Stop,
  audit: AuditEntry,
  expectedVersion?: number
): Promise<{ ok: boolean; conflictMessage?: string }> {
  if (useLocalForTrip(tripId)) {
    return mutateTripState(tripId, audit.actorName, (draft) => {
      const applied = applyStopUpdateWithVersion(draft.stops, stop, expectedVersion);
      if (!applied.ok) {
        throw new Error(applied.conflictMessage || 'Updated by teammate — reloaded latest');
      }
      draft.stops = applied.stops;
      draft.audit.push(audit);
      return draft;
    }).catch((e) => ({ ok: false, conflictMessage: e.message }));
  }

  const { db } = getFirebaseServices()!;
  const stopRef = doc(db, 'trips', tripId, 'stops', stop.id);
  if (isNavigatorOffline()) {
    const batch = writeBatch(db);
    const nextVersion = expectedVersion !== undefined ? expectedVersion + 1 : stop.version;
    batch.set(stopRef, stripUndefined({ ...stop, version: nextVersion }));
    batch.set(doc(db, 'trips', tripId, 'audit', audit.id), stripUndefined(audit));
    try {
      await settleOfflineQueuedWrite(batch.commit());
      return { ok: true };
    } catch (err: any) {
      return { ok: false, conflictMessage: err?.message || 'Could not queue offline stop update' };
    }
  }
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(stopRef);
      if (snap.exists() && expectedVersion !== undefined) {
        const cur = snap.data() as Stop;
        if (cur.version !== expectedVersion) {
          throw new Error(`Updated by ${cur.updatedBy || 'teammate'} — reloaded latest`);
        }
        tx.set(stopRef, stripUndefined({ ...stop, version: cur.version + 1 }));
      } else {
        tx.set(stopRef, stripUndefined(stop));
      }
      tx.set(doc(db, 'trips', tripId, 'audit', audit.id), stripUndefined(audit));
    });
    return { ok: true };
  } catch (err: any) {
    return { ok: false, conflictMessage: err?.message || 'Concurrent update conflict' };
  }
}

export async function reorderStopsRepo(
  tripId: string,
  orderedStops: Stop[],
  audit: AuditEntry,
  isAdmin = true
): Promise<void> {
  const originName = orderedStops[0]?.name;
  const destName = orderedStops[orderedStops.length - 1]?.name;
  if (useLocalForTrip(tripId)) {
    await mutateTripState(tripId, audit.actorName, (draft) => {
      const updatedById = new Map(
        orderedStops.map((s) => [s.id, { ...s, version: (s.version || 1) + 1 }])
      );
      draft.stops = draft.stops.map((s) => updatedById.get(s.id) ?? s);
      if (isAdmin) {
        if (originName) draft.trip.origin = originName;
        if (destName) draft.trip.destination = destName;
      }
      draft.audit.push(audit);
      return draft;
    });
    return;
  }
  const { db } = getFirebaseServices()!;
  if (isNavigatorOffline()) {
    const batch = writeBatch(db);
    for (const s of orderedStops) {
      batch.set(
        doc(db, 'trips', tripId, 'stops', s.id),
        stripUndefined({ ...s, version: (s.version || 1) + 1 })
      );
    }
    batch.set(doc(db, 'trips', tripId, 'audit', audit.id), stripUndefined(audit));
    if (isAdmin && (originName || destName)) {
      batch.set(
        doc(db, 'trips', tripId),
        stripUndefined({
          ...(originName ? { origin: originName } : {}),
          ...(destName ? { destination: destName } : {}),
        }),
        { merge: true }
      );
    }
    await settleOfflineQueuedWrite(batch.commit());
    return;
  }
  await runTransaction(db, async (tx) => {
    for (const s of orderedStops) {
      const stopRef = doc(db, 'trips', tripId, 'stops', s.id);
      const snap = await tx.get(stopRef);
      if (snap.exists()) {
        const existingVersion = (snap.data() as Stop).version || 1;
        if (existingVersion !== s.version) {
          throw new Error(
            'Conflict: a teammate updated one of these stops. Refreshing latest route...'
          );
        }
      }
    }
    for (const s of orderedStops) {
      const stopRef = doc(db, 'trips', tripId, 'stops', s.id);
      tx.set(
        stopRef,
        stripUndefined({
          ...s,
          version: (s.version || 1) + 1,
        })
      );
    }
    tx.set(doc(db, 'trips', tripId, 'audit', audit.id), stripUndefined(audit));
    if (isAdmin && (originName || destName)) {
      tx.set(
        doc(db, 'trips', tripId),
        stripUndefined({
          ...(originName ? { origin: originName } : {}),
          ...(destName ? { destination: destName } : {}),
        }),
        { merge: true }
      );
    }
  });
}

export async function deleteStopRepo(
  tripId: string,
  stopId: string,
  audit: AuditEntry,
  nextOriginStop?: Stop
): Promise<void> {
  if (useLocalForTrip(tripId)) {
    await mutateTripState(tripId, audit.actorName, (draft) => {
      draft.stops = draft.stops
        .filter((s) => s.id !== stopId)
        .map((s) => (nextOriginStop && s.id === nextOriginStop.id ? nextOriginStop : s));
      draft.audit.push(audit);
      return draft;
    });
    return;
  }
  const { db } = getFirebaseServices()!;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'trips', tripId, 'stops', stopId));
  if (nextOriginStop) {
    batch.set(doc(db, 'trips', tripId, 'stops', nextOriginStop.id), stripUndefined(nextOriginStop));
  }
  batch.set(doc(db, 'trips', tripId, 'audit', audit.id), stripUndefined(audit));
  await settleOfflineQueuedWrite(batch.commit());
}

export async function upsertExpenseRepo(
  tripId: string,
  expense: Expense,
  audit: AuditEntry,
  expectedVersion?: number
): Promise<void> {
  if (useLocalForTrip(tripId)) {
    await mutateTripState(tripId, audit.actorName, (draft) => {
      const applied = applyExpenseWithIdempotency(draft.expenses, expense, expectedVersion);
      if (applied.conflict) {
        throw new Error('Conflict: this expense was modified by a teammate. Please review and try again.');
      }
      if (applied.deduplicated) return draft;
      draft.expenses = applied.expenses;
      draft.audit.push(audit);
      return draft;
    });
    return;
  }
  const { db } = getFirebaseServices()!;
  const expRef = doc(db, 'trips', tripId, 'expenses', expense.id);
  if (isNavigatorOffline()) {
    const batch = writeBatch(db);
    const nextVersion = expectedVersion !== undefined ? expectedVersion + 1 : expense.version;
    batch.set(expRef, stripUndefined({ ...expense, version: nextVersion }));
    batch.set(doc(db, 'trips', tripId, 'audit', audit.id), stripUndefined(audit));
    await settleOfflineQueuedWrite(batch.commit());
    return;
  }
  const existing = await getDocs(
    query(collection(db, 'trips', tripId, 'expenses'), where('idempotencyKey', '==', expense.idempotencyKey))
  );
  if (!existing.empty && existing.docs.some((d) => d.id !== expense.id)) {
    return;
  }
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(expRef);
    const currentVersion = snap.exists() ? ((snap.data() as Expense).version || 1) : undefined;
    if (expectedVersion !== undefined && currentVersion !== undefined && currentVersion !== expectedVersion) {
      throw new Error('Conflict: this expense was modified by a teammate. Please review and try again.');
    }
    const nextVersion = currentVersion !== undefined ? currentVersion + 1 : expense.version;
    tx.set(expRef, stripUndefined({ ...expense, version: nextVersion }));
    tx.set(doc(db, 'trips', tripId, 'audit', audit.id), stripUndefined(audit));
  });
}

export async function upsertMemberRepo(
  tripId: string,
  member: Member,
  audit: AuditEntry,
  updatedAdminIds?: string[],
  unclaimedPlaceholders?: Array<{ id: string; displayName: string }>
): Promise<void> {
  if (useLocalForTrip(tripId)) {
    await mutateTripState(tripId, audit.actorName, (draft) => {
      const idx = draft.members.findIndex((m) => m.id === member.id);
      if (idx !== -1) draft.members[idx] = member;
      else draft.members.push(member);
      if (updatedAdminIds) draft.trip.adminIds = updatedAdminIds;
      if (unclaimedPlaceholders) draft.trip.unclaimedPlaceholders = unclaimedPlaceholders;
      draft.audit.push(audit);
      return draft;
    });
    return;
  }
  const { db } = getFirebaseServices()!;
  const batch = writeBatch(db);
  batch.set(doc(db, 'trips', tripId, 'members', member.id), stripUndefined(member));
  if (updatedAdminIds || unclaimedPlaceholders) {
    batch.set(
      doc(db, 'trips', tripId),
      stripUndefined({
        ...(updatedAdminIds ? { adminIds: updatedAdminIds } : {}),
        ...(unclaimedPlaceholders ? { unclaimedPlaceholders } : {}),
      }),
      { merge: true }
    );
  }
  batch.set(doc(db, 'trips', tripId, 'audit', audit.id), stripUndefined(audit));
  await settleOfflineQueuedWrite(batch.commit());
}

export async function deleteMemberRepo(
  tripId: string,
  memberId: string,
  audit: AuditEntry,
  updatedAdminIds?: string[],
  updatedExpenses: Expense[] = [],
  updatedSettlements: SettlementPayment[] = [],
  deletedSettlementIds: string[] = [],
  unclaimedPlaceholders?: Array<{ id: string; displayName: string }>,
  memberUid?: string
): Promise<void> {
  if (useLocalForTrip(tripId)) {
    await mutateTripState(tripId, audit.actorName, (draft) => {
      draft.members = draft.members.filter((m) => m.id !== memberId);
      for (const exp of updatedExpenses) {
        const idx = draft.expenses.findIndex((e) => e.id === exp.id);
        if (idx !== -1) draft.expenses[idx] = exp;
      }
      for (const pay of updatedSettlements) {
        const idx = draft.settlements.findIndex((s) => s.id === pay.id);
        if (idx !== -1) draft.settlements[idx] = pay;
      }
      if (deletedSettlementIds.length > 0) {
        const delSet = new Set(deletedSettlementIds);
        draft.settlements = draft.settlements.filter((s) => !delSet.has(s.id));
      }
      if (updatedAdminIds) draft.trip.adminIds = updatedAdminIds;
      if (unclaimedPlaceholders) draft.trip.unclaimedPlaceholders = unclaimedPlaceholders;
      draft.audit.push(audit);
      return draft;
    });
    return;
  }
  const { db } = getFirebaseServices()!;
  const removeUids = Array.from(new Set([memberId, ...(memberUid ? [memberUid] : [])]));
  const rewriteOps: BatchWriteOp[] = [];
  for (const exp of updatedExpenses) {
    rewriteOps.push({
      kind: 'set',
      ref: doc(db, 'trips', tripId, 'expenses', exp.id),
      data: stripUndefined(exp),
    });
  }
  for (const pay of updatedSettlements) {
    rewriteOps.push({
      kind: 'set',
      ref: doc(db, 'trips', tripId, 'settlements', pay.id),
      data: stripUndefined(pay),
    });
  }
  for (const sId of deletedSettlementIds) {
    rewriteOps.push({
      kind: 'delete',
      ref: doc(db, 'trips', tripId, 'settlements', sId),
    });
  }
  await commitBatchOpsInChunks(db, rewriteOps);

  const finalizeOps: BatchWriteOp[] = [
    { kind: 'delete', ref: doc(db, 'trips', tripId, 'members', memberId) },
    {
      kind: 'set',
      ref: doc(db, 'trips', tripId),
      data: {
        ...stripUndefined({
          ...(updatedAdminIds ? { adminIds: updatedAdminIds } : {}),
          ...(unclaimedPlaceholders ? { unclaimedPlaceholders } : {}),
        }),
        memberUids: arrayRemove(...removeUids),
      },
      merge: true,
    },
    { kind: 'set', ref: doc(db, 'trips', tripId, 'audit', audit.id), data: stripUndefined(audit) },
  ];
  await commitBatchOpsInChunks(db, finalizeOps);
}

export async function recordSettlementPaymentRepo(
  tripId: string,
  payment: SettlementPayment,
  audit: AuditEntry
): Promise<void> {
  if (useLocalForTrip(tripId)) {
    await mutateTripState(tripId, audit.actorName, (draft) => {
      draft.settlements.push(payment);
      draft.audit.push(audit);
      return draft;
    });
    return;
  }
  const { db } = getFirebaseServices()!;
  const batch = writeBatch(db);
  batch.set(doc(db, 'trips', tripId, 'settlements', payment.id), stripUndefined(payment));
  batch.set(doc(db, 'trips', tripId, 'audit', audit.id), stripUndefined(audit));
  await settleOfflineQueuedWrite(batch.commit());
}

export async function deleteSettlementPaymentRepo(
  tripId: string,
  paymentId: string,
  audit: AuditEntry
): Promise<void> {
  if (useLocalForTrip(tripId)) {
    await mutateTripState(tripId, audit.actorName, (draft) => {
      draft.settlements = draft.settlements.filter((s) => s.id !== paymentId);
      draft.audit.push(audit);
      return draft;
    });
    return;
  }
  const { db } = getFirebaseServices()!;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'trips', tripId, 'settlements', paymentId));
  batch.set(doc(db, 'trips', tripId, 'audit', audit.id), stripUndefined(audit));
  await settleOfflineQueuedWrite(batch.commit());
}

export async function updateTripStatusRepo(
  tripId: string,
  status: 'open' | 'closed',
  audit: AuditEntry
): Promise<void> {
  if (useLocalForTrip(tripId)) {
    await mutateTripState(tripId, audit.actorName, (draft) => {
      draft.trip.status = status;
      draft.audit.push(audit);
      return draft;
    });
    return;
  }
  const { db } = getFirebaseServices()!;
  const batch = writeBatch(db);
  batch.set(doc(db, 'trips', tripId), { status }, { merge: true });
  batch.set(doc(db, 'trips', tripId, 'audit', audit.id), stripUndefined(audit));
  await settleOfflineQueuedWrite(batch.commit());
}

export async function updateTripDetailsRepo(
  tripId: string,
  updates: Partial<
    Pick<
      Trip,
      | 'name'
      | 'origin'
      | 'destination'
      | 'startDate'
      | 'endDate'
      | 'baseCurrency'
      | 'initialBudgetMinor'
      | 'returnReserveMinor'
    >
  >,
  audit: AuditEntry
): Promise<void> {
  if (useLocalForTrip(tripId)) {
    await mutateTripState(tripId, audit.actorName, (draft) => {
      draft.trip = { ...draft.trip, ...updates };
      draft.audit.push(audit);
      return draft;
    });
    return;
  }
  const { db } = getFirebaseServices()!;
  const firestoreUpdates: Record<string, unknown> = { ...stripUndefined(updates) };
  if ('initialBudgetMinor' in updates && updates.initialBudgetMinor === undefined) {
    firestoreUpdates.initialBudgetMinor = deleteField();
  }
  if ('returnReserveMinor' in updates && updates.returnReserveMinor === undefined) {
    firestoreUpdates.returnReserveMinor = deleteField();
  }
  const batch = writeBatch(db);
  batch.set(doc(db, 'trips', tripId), firestoreUpdates, { merge: true });
  batch.set(doc(db, 'trips', tripId, 'audit', audit.id), stripUndefined(audit));
  await settleOfflineQueuedWrite(batch.commit());
}

export function buildInsertOrderKey(orderedStops: Stop[], afterIndex: number): string {
  const prev = afterIndex >= 0 ? orderedStops[afterIndex]?.orderKey ?? null : null;
  const next = afterIndex + 1 < orderedStops.length ? orderedStops[afterIndex + 1]?.orderKey ?? null : null;
  return generateOrderKeyBetween(prev, next);
}

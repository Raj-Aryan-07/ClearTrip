import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Plus, LogIn, ShieldCheck, Globe } from 'lucide-react';
import { useTrip } from '../../context/TripContext';
import { formatFirebaseError } from '../../data/firebase';
import { fetchTripPreviewByCode } from '../../data/tripRepo';
import { formatLocalDate, addDays, TRAVEL_MODES } from '../../engine';
import type { TravelMode } from '../../types';
import { ModalPortal } from '../ui/ModalPortal';

export const TripEntryModal: React.FC = () => {
  const {
    showAuthModal,
    setShowAuthModal,
    createTrip,
    joinTripByCode,
    tripState,
    firebaseEnabled,
    signInGoogle,
    signInEmailAccount,
    signOutAccount,
    authEmail,
    authName,
    pendingTripDraft,
    setPendingTripDraft,
  } = useTrip();

  const isDemoTrip = tripState?.trip.id === 'demo-rajasthan-2026';

  const [mode, setMode] = useState<'join' | 'create' | 'account'>('account');

  // Join fields
  const [joinCode, setJoinCode] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [claimMemberId, setClaimMemberId] = useState<string>('');
  const [unclaimedSpots, setUnclaimedSpots] = useState<Array<{ id: string; displayName: string }>>([]);
  const [joinError, setJoinError] = useState<string | null>(null);

  // Create fields
  const [tripName, setTripName] = useState('');
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [startDate, setStartDate] = useState(formatLocalDate());
  const [endDate, setEndDate] = useState(addDays(formatLocalDate(), 4));
  const [baseCurrency, setBaseCurrency] = useState('INR');
  const [creatorName, setCreatorName] = useState('');
  const [firstMode, setFirstMode] = useState<TravelMode>('train');
  const [initialBudgetStr, setInitialBudgetStr] = useState('');
  const [returnReserveStr, setReturnReserveStr] = useState('');

  // Account fields
  const [loginName, setLoginName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isRegister, setIsRegister] = useState(false);
  const [accountMsg, setAccountMsg] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [submittingAction, setSubmittingAction] = useState<'join' | 'create' | 'account' | 'google' | null>(null);

  const wasOpenRef = useRef(false);

  useEffect(() => {
    const isOpenTransition = showAuthModal && !wasOpenRef.current;
    wasOpenRef.current = showAuthModal;
    if (!isOpenTransition) return;

    const params = new URLSearchParams(window.location.search);
    const code = params.get('join')?.trim().toUpperCase();
    if (code) {
      setJoinCode(code);
      setMode('join');
    } else if (pendingTripDraft) {
      setJoinCode('');
      setMode('account');
    } else if (authEmail) {
      setJoinCode('');
      setMode('create');
    } else {
      setJoinCode('');
      setMode('account');
    }

    const today = formatLocalDate();
    setTripName('');
    setOrigin('');
    setDestination('');
    setStartDate(today);
    setEndDate(addDays(today, 4));
    setBaseCurrency('INR');
    setFirstMode('train');
    setInitialBudgetStr('');
    setReturnReserveStr('');
    setPassword('');
    setIsRegister(false);
    setCreatorName(authName || '');
    setDisplayName(authName || '');
    setLoginName(authName || '');
    setEmail(authEmail || '');
    setJoinError(null);
    setCreateError(null);
    setAccountMsg(null);
    setClaimMemberId('');
  }, [showAuthModal, pendingTripDraft, authName, authEmail]);

  useEffect(() => {
    if (!showAuthModal || mode !== 'join') return;
    const cleaned = joinCode.trim().toUpperCase();
    if (cleaned.length < 4) {
      setUnclaimedSpots([]);
      setClaimMemberId('');
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const preview = await fetchTripPreviewByCode(cleaned);
        if (cancelled) return;
        const list = preview?.unclaimedPlaceholders ?? [];
        setUnclaimedSpots(list);
        setClaimMemberId((prev) => (list.some((p) => p.id === prev) ? prev : ''));
      } catch {
        if (!cancelled) {
          setUnclaimedSpots([]);
          setClaimMemberId('');
        }
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [showAuthModal, mode, joinCode]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingAction) return;
    setJoinError(null);
    if (!joinCode.trim() || !displayName.trim()) {
      setJoinError('Enter both the trip join code and your display name.');
      return;
    }
    setSubmittingAction('join');
    try {
      const ok = await joinTripByCode({
        joinCode: joinCode.trim(),
        displayName: displayName.trim(),
        claimMemberId: claimMemberId || undefined,
      });
      if (!ok) {
        setJoinError('Trip code not found. Try RAJ2026 for the demo trip or create a new trip.');
      }
    } catch (err) {
      setJoinError(formatFirebaseError(err));
    } finally {
      setSubmittingAction(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingAction) return;
    setCreateError(null);
    if (!tripName.trim() || !origin.trim() || !destination.trim() || !creatorName.trim()) {
      setCreateError('Please fill Trip Name, Origin, Destination, and Your Name.');
      return;
    }
    if (!startDate || !endDate) {
      setCreateError('Please select valid Start Date and End Date.');
      return;
    }
    if (endDate < startDate) {
      setCreateError('End Date cannot be earlier than Start Date.');
      return;
    }
    const parsedInitial = Number(initialBudgetStr);
    if (initialBudgetStr.trim() && (!Number.isFinite(parsedInitial) || parsedInitial < 0)) {
      setCreateError('Enter a valid non-negative Initial Budget.');
      return;
    }
    const parsedReserve = Number(returnReserveStr);
    if (returnReserveStr.trim() && (!Number.isFinite(parsedReserve) || parsedReserve < 0)) {
      setCreateError('Enter a valid non-negative Return Travel Reserve.');
      return;
    }
    const initialBudgetMinor =
      Number.isFinite(parsedInitial) && parsedInitial > 0
        ? Math.round(parsedInitial * 100)
        : undefined;
    const returnReserveMinor =
      returnReserveStr.trim() !== '' && Number.isFinite(parsedReserve) && parsedReserve >= 0
        ? Math.round(parsedReserve * 100)
        : undefined;
    setSubmittingAction('create');
    try {
      await createTrip({
        name: tripName,
        origin,
        destination,
        startDate,
        endDate,
        baseCurrency,
        creatorName,
        firstMode,
        initialBudgetMinor,
        returnReserveMinor,
      });
    } catch (err) {
      setCreateError(formatFirebaseError(err));
    } finally {
      setSubmittingAction(null);
    }
  };

  const handleAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingAction) return;
    setAccountMsg(null);
    if (isRegister && !loginName.trim()) {
      setAccountMsg('Enter your full name so trip members know who you are.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setAccountMsg('Enter a valid email address.');
      return;
    }
    if (isRegister && (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password))) {
      setAccountMsg('Password must be 8+ characters with letters and numbers.');
      return;
    }
    if (!isRegister && !password) {
      setAccountMsg('Enter your password.');
      return;
    }
    setSubmittingAction('account');
    try {
      await signInEmailAccount(email.trim(), password, isRegister, loginName.trim());
      setPassword('');
    } catch (err) {
      setAccountMsg(formatFirebaseError(err));
    } finally {
      setSubmittingAction(null);
    }
  };

  return (
    <AnimatePresence>
      {showAuthModal && (
        <ModalPortal>
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            className="w-full max-w-lg p-6 rounded-3xl bg-white dark:bg-obsidian-900 border border-slate-200 dark:border-white/10 shadow-2xl space-y-4 relative max-h-[86vh] overflow-y-auto my-auto"
          >
          <button
            type="button"
            onClick={() => {
              setPendingTripDraft(null);
              setShowAuthModal(false);
            }}
            aria-label="Close modal"
            className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>

          <div>
            <h2 className="text-lg font-heading font-bold text-slate-900 dark:text-white">
              Join, Create or Sign In
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Join or create a trip with a code, or sign in with Google/Email to sync across devices.
            </p>
          </div>

          {/* Segmented Switcher */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-obsidian-800">
            {[
              { id: 'account' as const, label: authEmail ? 'My Account' : 'Sign In' },
              { id: 'join' as const, label: 'Join Trip' },
              { id: 'create' as const, label: 'Create Trip' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setMode(t.id);
                  setJoinError(null);
                  setCreateError(null);
                  setAccountMsg(null);
                }}
                className={`py-2 rounded-xl text-xs font-semibold transition-all ${
                  mode === t.id
                    ? 'bg-coral-500 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {mode === 'join' && (
            <form onSubmit={handleJoin} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Trip Join Code
                </label>
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="e.g. RAJ2026"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-sm font-mono uppercase tracking-widest"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Your Display Name
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Kabir"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-sm"
                />
              </div>
              {unclaimedSpots.length > 0 && (
                <div className="p-2.5 rounded-xl bg-calmBlue-500/10 border border-calmBlue-500/20 space-y-1.5">
                  <div className="text-[11px] font-medium text-calmBlue-700 dark:text-calmBlue-300">
                    Pre-added spots waiting to be claimed (optional):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setClaimMemberId('');
                        setDisplayName(authName || '');
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
                        claimMemberId === ''
                          ? 'bg-coral-500 text-white border-coral-500'
                          : 'bg-white dark:bg-obsidian-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/10'
                      }`}
                    >
                      Join as New Member
                    </button>
                    {unclaimedSpots.map((spot) => (
                      <button
                        key={spot.id}
                        type="button"
                        onClick={() => {
                          setClaimMemberId(spot.id);
                          setDisplayName(spot.displayName);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                          claimMemberId === spot.id
                            ? 'bg-coral-500 text-white border-coral-500'
                            : 'bg-white dark:bg-obsidian-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/10'
                        }`}
                      >
                        Claim: {spot.displayName}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {joinError && (
                <div className="text-xs text-red-600 dark:text-red-400 bg-red-500/10 px-3 py-2 rounded-xl">
                  {joinError}
                </div>
              )}
              <button
                type="submit"
                disabled={submittingAction !== null}
                className="w-full py-3 rounded-xl bg-coral-500 hover:bg-coral-600 text-white text-sm font-semibold shadow-glow-coral flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <LogIn className="w-4 h-4" />
                <span>{submittingAction === 'join' ? 'Joining Trip...' : 'Join Trip Now'}</span>
              </button>
              {tripState && (
                <p className="text-[11px] text-slate-400 text-center">
                  Active trip code: <span className="font-mono font-bold">{tripState.trip.joinCode}</span>
                </p>
              )}
            </form>
          )}

          {mode === 'create' && (
            <form onSubmit={handleCreate} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Trip Name</label>
                  <input
                    required
                    type="text"
                    value={tripName}
                    onChange={(e) => setTripName(e.target.value)}
                    placeholder="Goa Weekend"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Your Name (Trip Admin)</label>
                  <input
                    required
                    type="text"
                    value={creatorName}
                    onChange={(e) => setCreatorName(e.target.value)}
                    placeholder="Aman"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Origin City</label>
                  <input
                    required
                    type="text"
                    value={origin}
                    onChange={(e) => setOrigin(e.target.value)}
                    placeholder="Mumbai"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Destination City</label>
                  <input
                    required
                    type="text"
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                    placeholder="Goa"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Start Date</label>
                  <input
                    required
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      const next = e.target.value;
                      setStartDate(next);
                      if (endDate < next) setEndDate(next);
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">End Date</label>
                  <input
                    required
                    type="date"
                    min={startDate}
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-mono"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-xs font-medium mb-1">Currency</label>
                  <select
                    value={baseCurrency}
                    onChange={(e) => setBaseCurrency(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-sm font-mono"
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Initial Budget ({baseCurrency}, optional)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={initialBudgetStr}
                    onChange={(e) => setInitialBudgetStr(e.target.value)}
                    placeholder="e.g. 12000"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Return Travel Reserve ({baseCurrency}, auto if blank)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={returnReserveStr}
                    onChange={(e) => setReturnReserveStr(e.target.value)}
                    placeholder="Auto-locks ~20% for return"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Initial Travel Mode</label>
                <div className="flex flex-wrap gap-1.5">
                  {TRAVEL_MODES.map((tm) => (
                    <button
                      key={tm.id}
                      type="button"
                      onClick={() => setFirstMode(tm.id)}
                      className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${
                        firstMode === tm.id
                          ? 'bg-coral-500 text-white border-coral-500'
                          : 'bg-slate-50 dark:bg-obsidian-800 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {tm.label}
                    </button>
                  ))}
                </div>
              </div>

              {createError && (
                <div className="text-xs text-red-600 dark:text-red-400 bg-red-500/10 px-3 py-2 rounded-xl">
                  {createError}
                </div>
              )}

              <button
                type="submit"
                disabled={submittingAction !== null}
                className="w-full py-3 rounded-xl bg-coral-500 hover:bg-coral-600 text-white text-sm font-semibold shadow-glow-coral flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {submittingAction === 'create'
                    ? 'Creating Trip...'
                    : 'Create Trip & Generate Join Code'}
                </span>
              </button>
            </form>
          )}

          {mode === 'account' && (
            <div className="space-y-3">
              <div
                className={`p-3 rounded-2xl border text-xs flex items-start gap-2 ${
                  pendingTripDraft
                    ? 'bg-coral-500/10 border-coral-500/30 text-coral-700 dark:text-coral-300'
                    : authEmail
                    ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                    : 'bg-calmBlue-500/10 border-calmBlue-500/25 text-calmBlue-700 dark:text-calmBlue-300'
                }`}
              >
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {pendingTripDraft
                    ? `Sign in below so "${pendingTripDraft.name}" lists YOUR real name as Trip Admin.`
                    : authEmail
                    ? `Signed in as ${authName || authEmail} (${authEmail}). Create or join a trip with your account.`
                    : isDemoTrip
                    ? 'You are currently in Rajasthan Demo. Sign in with your Name & Email to switch to your own account.'
                    : tripState && firebaseEnabled
                    ? `Active guest Cloud trip "${tripState.trip.name}" (Code: ${tripState.trip.joinCode}). Registering a new email upgrades this session; signing into an existing account switches to that account (keep Code ${tripState.trip.joinCode} to rejoin).`
                    : 'Sign in with your Name & Email so trips show YOUR real name as Admin and expense payer.'}
                </span>
              </div>

              {authEmail && !pendingTripDraft && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMode('create')}
                    className="py-2.5 px-3 rounded-xl bg-coral-500 hover:bg-coral-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create New Trip</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('join')}
                    className="py-2.5 px-3 rounded-xl border border-slate-200 dark:border-white/15 hover:border-coral-500 text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <LogIn className="w-3.5 h-3.5 text-coral-500" />
                    <span>Join by Code</span>
                  </button>
                </div>
              )}

              <button
                type="button"
                disabled={submittingAction !== null}
                onClick={async () => {
                  if (submittingAction) return;
                  setAccountMsg(null);
                  if (!firebaseEnabled) {
                    setAccountMsg('Add Firebase config in .env to enable cloud Google Sign-In; use Name + Email below locally.');
                    return;
                  }
                  setSubmittingAction('google');
                  try {
                    await signInGoogle();
                  } catch (err) {
                    setAccountMsg(formatFirebaseError(err));
                  } finally {
                    setSubmittingAction(null);
                  }
                }}
                className="w-full py-2.5 rounded-xl border border-slate-200 dark:border-white/15 hover:border-coral-500 text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Globe className="w-4 h-4 text-calmBlue-500" />
                <span>
                  {submittingAction === 'google'
                    ? 'Opening Google Sign-In...'
                    : `Continue with Google ${firebaseEnabled ? '' : '(Needs .env)'}`}
                </span>
              </button>

              <form onSubmit={handleAccountSubmit} className="space-y-2.5 pt-2 border-t border-slate-200/70 dark:border-white/10">
                <input
                  required={isRegister}
                  type="text"
                  value={loginName}
                  onChange={(e) => setLoginName(e.target.value)}
                  placeholder={isRegister ? 'Your Full Name (e.g. Raj Sharma)' : 'Your Full Name (optional on Sign In)'}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-medium"
                />
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address (e.g. raj@cleartrip.app)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs"
                />
                <input
                  required
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password (8+ chars, letters & numbers)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs"
                />
                {accountMsg && <div className="text-xs text-coral-500">{accountMsg}</div>}
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setIsRegister((v) => !v)}
                    className="text-xs text-slate-500 hover:text-coral-500 underline"
                  >
                    {isRegister ? 'Have an account? Sign In' : 'New user? Register'}
                  </button>
                  <div className="flex items-center gap-2">
                    {authEmail && (
                      <button
                        type="button"
                        onClick={() => signOutAccount()}
                        className="px-3 py-2 rounded-xl border border-red-300 dark:border-red-500/30 text-red-600 dark:text-red-400 text-xs font-semibold"
                      >
                        Sign Out
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={submittingAction !== null}
                      className="px-4 py-2 rounded-xl bg-coral-500 text-white text-xs font-semibold disabled:opacity-60"
                    >
                      {submittingAction === 'account'
                        ? 'Signing in...'
                        : pendingTripDraft
                        ? 'Sign In & Create Trip'
                        : isRegister
                        ? 'Register'
                        : 'Sign In'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          )}
        </motion.div>
      </ModalPortal>
      )}
    </AnimatePresence>
  );
};

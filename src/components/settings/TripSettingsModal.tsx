import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CheckCircle2,
  Lock,
  Moon,
  RefreshCw,
  RotateCcw,
  Settings,
  Shield,
  Sun,
  Unlock,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useTrip } from '../../context/TripContext';
import { fetchAiHealth, type AiHealthStatus } from '../../utils/aiClient';
import { ModalPortal } from '../ui/ModalPortal';

export const TripSettingsModal: React.FC = () => {
  const {
    showSettingsModal,
    setShowSettingsModal,
    tripState,
    isCurrentUserAdmin,
    theme,
    toggleTheme,
    soundMuted,
    toggleSoundMute,
    updateTripDetails,
    toggleTripStatus,
    resetDemoTrip,
    firebaseEnabled,
  } = useTrip();

  const [name, setName] = useState('');
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [initialBudgetStr, setInitialBudgetStr] = useState('');
  const [returnReserveStr, setReturnReserveStr] = useState('');
  const [aiStatus, setAiStatus] = useState<AiHealthStatus | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const wasOpenTripIdRef = useRef<string | null>(null);
  const isClosedTrip = tripState?.trip.status === 'closed';

  useEffect(() => {
    if (!showSettingsModal) {
      wasOpenTripIdRef.current = null;
      return;
    }
    const currentId = tripState?.trip.id ?? '__none__';
    if (wasOpenTripIdRef.current === currentId) return;
    wasOpenTripIdRef.current = currentId;

    setSettingsError(null);
    fetchAiHealth().then(setAiStatus);
    if (tripState) {
      setName(tripState.trip.name);
      setOrigin(tripState.trip.origin);
      setDestination(tripState.trip.destination);
      setStartDate(tripState.trip.startDate);
      setEndDate(tripState.trip.endDate);
      setCurrency(tripState.trip.baseCurrency || 'INR');
      setInitialBudgetStr(
        tripState.trip.initialBudgetMinor
          ? String(Number((tripState.trip.initialBudgetMinor / 100).toFixed(2)))
          : ''
      );
      setReturnReserveStr(
        tripState.trip.returnReserveMinor !== undefined
          ? String(Number((tripState.trip.returnReserveMinor / 100).toFixed(2)))
          : ''
      );
    }
    // Only initialize fields when modal opens or switches trips so background syncs never overwrite typed edits
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showSettingsModal, tripState?.trip.id]);

  const handleSaveTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tripState || saving) return;
    if (!name.trim() || !origin.trim() || !destination.trim()) {
      setSettingsError('Trip Title, Origin, and Destination cannot be empty.');
      return;
    }
    if (!startDate || !endDate) {
      setSettingsError('Please select valid Start Date and End Date.');
      return;
    }
    if (endDate < startDate) {
      setSettingsError('End date cannot be earlier than start date.');
      return;
    }
    const parsedBudget = Number(initialBudgetStr);
    if (initialBudgetStr.trim() && (!Number.isFinite(parsedBudget) || parsedBudget < 0)) {
      setSettingsError('Enter a valid non-negative Initial Budget.');
      return;
    }
    const parsedReserve = Number(returnReserveStr);
    if (returnReserveStr.trim() && (!Number.isFinite(parsedReserve) || parsedReserve < 0)) {
      setSettingsError('Enter a valid non-negative Return Travel Reserve.');
      return;
    }

    setSettingsError(null);
    setSaving(true);
    try {
      await updateTripDetails({
        name: name.trim(),
        origin: origin.trim(),
        destination: destination.trim(),
        startDate,
        endDate,
        baseCurrency: currency,
        initialBudgetMinor:
          initialBudgetStr.trim() !== '' && Number.isFinite(parsedBudget) && parsedBudget > 0
            ? Math.round(parsedBudget * 100)
            : undefined,
        returnReserveMinor:
          returnReserveStr.trim() !== '' && Number.isFinite(parsedReserve) && parsedReserve >= 0
            ? Math.round(parsedReserve * 100)
            : undefined,
      });
      setShowSettingsModal(false);
    } catch {
      setSettingsError('Could not save settings. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {showSettingsModal && (
        <ModalPortal>
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 8 }}
          className="w-full max-w-lg p-6 rounded-3xl bg-white dark:bg-obsidian-900 border border-slate-200 dark:border-white/10 shadow-2xl space-y-5 relative max-h-[86vh] overflow-y-auto my-auto"
        >
          <button
            type="button"
            onClick={() => setShowSettingsModal(false)}
            aria-label="Close settings"
            className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-coral-500/15 text-coral-500 flex items-center justify-center">
              <Settings className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-heading font-bold text-slate-900 dark:text-white">
                App &amp; Trip Settings
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Customize appearance, audio chimes, AI backend diagnostics, and trip metadata.
              </p>
            </div>
          </div>

          {/* 1. App Preferences */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-obsidian-800/80 border border-slate-200/70 dark:border-white/5 space-y-3">
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400">
              Preferences &amp; System Status
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={toggleTheme}
                className="px-3 py-2.5 rounded-xl bg-white dark:bg-obsidian-900 border border-slate-200 dark:border-white/10 text-xs font-semibold flex items-center justify-between hover:border-coral-400 transition-colors"
              >
                <span className="flex items-center gap-2">
                  {theme === 'light' ? (
                    <Sun className="w-4 h-4 text-amber-500" />
                  ) : (
                    <Moon className="w-4 h-4 text-calmBlue-400" />
                  )}
                  <span>{theme === 'light' ? 'Daylight Theme' : 'Obsidian Dark'}</span>
                </span>
              </button>

              <button
                type="button"
                onClick={toggleSoundMute}
                className="px-3 py-2.5 rounded-xl bg-white dark:bg-obsidian-900 border border-slate-200 dark:border-white/10 text-xs font-semibold flex items-center justify-between hover:border-coral-400 transition-colors"
              >
                <span className="flex items-center gap-2">
                  {soundMuted ? (
                    <VolumeX className="w-4 h-4 text-slate-400" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-emerald-500" />
                  )}
                  <span>{soundMuted ? 'Sound Chimes Off' : 'Sound Chimes On'}</span>
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-mono">
              <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <CheckCircle2
                  className={`w-3.5 h-3.5 ${
                    aiStatus?.aiConfigured ? 'text-emerald-500' : 'text-amber-500'
                  }`}
                />
                <span>
                  {aiStatus?.aiConfigured
                    ? `AI Live (${aiStatus.provider} · ${aiStatus.model})`
                    : 'AI Backend: Offline Fallback (Run port 8000 for live OpenRouter)'}
                </span>
              </span>
              <button
                type="button"
                onClick={() => fetchAiHealth().then(setAiStatus)}
                className="text-coral-500 hover:underline flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Recheck</span>
              </button>
            </div>

            <div className="text-[11px] font-mono text-slate-500">
              Sync Engine:{' '}
              <strong className="text-slate-700 dark:text-slate-200">
                {firebaseEnabled ? 'Cloud Firestore + Offline Persistence' : 'Local Multi-Tab Sync (BroadcastChannel)'}
              </strong>
            </div>
          </div>

          {/* 2. Active Trip Configuration (Admin) */}
          {tripState && (
            <form onSubmit={handleSaveTrip} className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <Shield className="w-3.5 h-3.5 text-coral-500" />
                  <span>Trip Settings {isCurrentUserAdmin ? '(Admin Unlocked)' : '(Admin Only)'}</span>
                </span>
                {isCurrentUserAdmin && (
                  <button
                    type="button"
                    onClick={() => toggleTripStatus()}
                    className="text-[11px] font-mono font-bold text-coral-500 hover:underline flex items-center gap-1"
                  >
                    {tripState.trip.status === 'open' ? (
                      <>
                        <Lock className="w-3 h-3" /> Close Trip
                      </>
                    ) : (
                      <>
                        <Unlock className="w-3 h-3" /> Reopen Trip
                      </>
                    )}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium mb-1">Trip Title</label>
                  <input
                    disabled={!isCurrentUserAdmin || isClosedTrip}
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">Origin</label>
                  <input
                    disabled={!isCurrentUserAdmin || isClosedTrip}
                    type="text"
                    value={origin}
                    onChange={(e) => setOrigin(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">Destination</label>
                  <input
                    disabled={!isCurrentUserAdmin || isClosedTrip}
                    type="text"
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">Start Date</label>
                  <input
                    disabled={!isCurrentUserAdmin || isClosedTrip}
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      const next = e.target.value;
                      setStartDate(next);
                      if (endDate && endDate < next) setEndDate(next);
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-mono disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">End Date</label>
                  <input
                    disabled={!isCurrentUserAdmin || isClosedTrip}
                    type="date"
                    min={startDate || undefined}
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-mono disabled:opacity-60"
                  />
                </div>
                {settingsError && (
                  <p className="sm:col-span-2 text-xs text-rose-500 font-medium">{settingsError}</p>
                )}
                <div>
                  <label className="block text-[11px] font-medium mb-1">Base Currency</label>
                  <select
                    disabled={!isCurrentUserAdmin || isClosedTrip}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-mono disabled:opacity-60"
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1">Initial Budget ({currency})</label>
                  <input
                    disabled={!isCurrentUserAdmin || isClosedTrip}
                    type="number"
                    step="0.01"
                    min={0}
                    value={initialBudgetStr}
                    onChange={(e) => setInitialBudgetStr(e.target.value)}
                    placeholder="e.g. 12000"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-mono disabled:opacity-60"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium mb-1">
                    Return Travel Reserve ({currency}, auto-calculates if blank)
                  </label>
                  <input
                    disabled={!isCurrentUserAdmin || isClosedTrip}
                    type="number"
                    step="0.01"
                    min={0}
                    value={returnReserveStr}
                    onChange={(e) => setReturnReserveStr(e.target.value)}
                    placeholder="Reserve for return journey home"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-mono disabled:opacity-60"
                  />
                </div>
              </div>

              {isClosedTrip && isCurrentUserAdmin && (
                <p className="text-[11px] font-mono text-amber-600 dark:text-amber-400">
                  Trip is closed — click Reopen Trip above to edit settings.
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                {tripState.trip.id === 'demo-rajasthan-2026' ? (
                  <button
                    type="button"
                    onClick={async () => {
                      await resetDemoTrip();
                      setShowSettingsModal(false);
                    }}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 hover:border-coral-400 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-coral-500" />
                    <span>Reset Demo Trip</span>
                  </button>
                ) : (
                  <span />
                )}

                {isCurrentUserAdmin && !isClosedTrip && (
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2.5 rounded-xl bg-coral-500 hover:bg-coral-600 disabled:opacity-60 text-white text-xs font-semibold shadow-glow-coral"
                  >
                    {saving ? 'Saving...' : 'Save Trip Settings'}
                  </button>
                )}
              </div>
            </form>
          )}
        </motion.div>
      </ModalPortal>
      )}
    </AnimatePresence>
  );
};

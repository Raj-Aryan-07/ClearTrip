import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowRight,
  Calculator,
  CalendarCheck2,
  Compass,
  Loader2,
  MapPin,
  PieChart,
  Plus,
  Receipt,
  Scale,
  ShieldCheck,
  Sparkles,
  Users,
  Wand2,
  PiggyBank,
  X,
} from 'lucide-react';
import { useTrip, type ActiveTab } from '../../context/TripContext';
import { addDays, formatLocalDate } from '../../engine';
import {
  fetchAiHealth,
  planTripWithOptionalAI,
  type AiHealthStatus,
  type AiTripPlanResult,
  type BudgetStyle,
} from '../../utils/aiClient';
import {
  HeroRibbonCanvas,
  ScrollReveal,
  StaggerContainer,
  StaggerItem,
} from '../ui/MotionPrimitives';
import {
  PinboardDefs,
  RedPushpin,
  TautRedString,
} from '../route/PinboardPrimitives';

const STARTER_PRESETS: Array<{
  label: string;
  origin: string;
  destination: string;
  days: number;
  style: BudgetStyle;
}> = [
  { label: 'Goa 4d Budget', origin: 'Mumbai', destination: 'Goa', days: 4, style: 'budget' },
  { label: 'Manali 3d Overnight', origin: 'Delhi', destination: 'Manali', days: 3, style: 'budget' },
  { label: 'Delhi → Udaipur', origin: 'Delhi', destination: 'Udaipur', days: 5, style: 'experience' },
];

const QUICK_PLANNER_DRAFT_KEY = 'tripsplit_quick_planner_v1';

type PlanWithEndpoints = AiTripPlanResult & {
  planOrigin: string;
  planDestination: string;
  planDays: number;
  planBudgetMinor?: number;
};

function readQuickPlannerDraft(): {
  origin: string;
  destination: string;
  daysStr: string;
  budgetStr: string;
  budgetStyle: BudgetStyle;
} {
  try {
    const raw = sessionStorage.getItem(QUICK_PLANNER_DRAFT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        origin: typeof parsed.origin === 'string' ? parsed.origin : 'Delhi',
        destination: typeof parsed.destination === 'string' ? parsed.destination : 'Goa',
        daysStr: typeof parsed.daysStr === 'string' ? parsed.daysStr : '4',
        budgetStr: typeof parsed.budgetStr === 'string' ? parsed.budgetStr : '12000',
        budgetStyle:
          parsed.budgetStyle === 'balanced' || parsed.budgetStyle === 'experience'
            ? parsed.budgetStyle
            : 'budget',
      };
    }
  } catch {
    // Ignore storage errors
  }
  return { origin: 'Delhi', destination: 'Goa', daysStr: '4', budgetStr: '12000', budgetStyle: 'budget' };
}

export const LandingView: React.FC = () => {
  const {
    tripState,
    openDemoTrip,
    exitActiveTrip,
    setShowAuthModal,
    savedTrips,
    switchSavedTrip,
    deleteSavedTrip,
    setActiveTab,
    createTrip,
    authEmail,
    authName,
    setPendingTripDraft,
    currentMember,
    isCurrentUserAdmin,
  } = useTrip();

  const isDemoTrip = tripState?.trip.id === 'demo-rajasthan-2026';

  const initialDraft = readQuickPlannerDraft();
  const [aiHealth, setAiHealth] = useState<AiHealthStatus>({
    aiConfigured: false,
    provider: 'none',
    model: 'none',
  });
  const [origin, setOrigin] = useState(initialDraft.origin);
  const [destination, setDestination] = useState(initialDraft.destination);
  const [daysStr, setDaysStr] = useState(initialDraft.daysStr);
  const days = Math.max(1, Math.min(21, Number(daysStr) || 1));
  const [budgetStr, setBudgetStr] = useState(initialDraft.budgetStr);
  const [budgetStyle, setBudgetStyle] = useState<BudgetStyle>(initialDraft.budgetStyle);
  const [planning, setPlanning] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [proposedPlan, setProposedPlan] = useState<PlanWithEndpoints | null>(null);
  const planReqIdRef = useRef(0);

  useEffect(() => {
    try {
      sessionStorage.setItem(
        QUICK_PLANNER_DRAFT_KEY,
        JSON.stringify({ origin, destination, daysStr, budgetStr, budgetStyle })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [origin, destination, daysStr, budgetStr, budgetStyle]);

  useEffect(() => {
    let active = true;
    const syncHealth = () => {
      fetchAiHealth().then((status) => {
        if (active) setAiHealth(status);
      });
    };
    syncHealth();
    const retry = setTimeout(syncHealth, 1800);
    window.addEventListener('focus', syncHealth);
    return () => {
      active = false;
      clearTimeout(retry);
      window.removeEventListener('focus', syncHealth);
    };
  }, []);

  const handleSuggestPlan = async (e?: React.FormEvent, override?: typeof STARTER_PRESETS[number]) => {
    if (e) e.preventDefault();
    setPlanError(null);
    const o = override ? override.origin : origin;
    const d = override ? override.destination : destination;
    const dy = override ? override.days : days;
    const st = override ? override.style : budgetStyle;
    if (override) {
      setOrigin(o);
      setDestination(d);
      setDaysStr(String(dy));
      setBudgetStyle(st);
    }
    const cleanO = o.trim();
    const cleanD = d.trim();
    if (!cleanO || !cleanD) return;
    if (cleanO.toLowerCase() === cleanD.toLowerCase()) {
      setPlanError('Origin and destination should be different cities.');
      return;
    }
    const parsedBudgetNum = Number(budgetStr);
    const budgetRupees =
      Number.isFinite(parsedBudgetNum) && parsedBudgetNum > 0 ? parsedBudgetNum : undefined;
    const reqId = ++planReqIdRef.current;
    setPlanning(true);
    try {
      void fetchAiHealth().then((status) => {
        if (planReqIdRef.current === reqId) setAiHealth(status);
      });
      const plan = await planTripWithOptionalAI({
        origin: cleanO,
        destination: cleanD,
        days: dy,
        budgetStyle: st,
        budgetRupees,
      });
      if (planReqIdRef.current !== reqId) return;
      setProposedPlan({
        ...plan,
        planOrigin: cleanO,
        planDestination: cleanD,
        planDays: dy,
        planBudgetMinor: budgetRupees ? Math.round(budgetRupees * 100) : undefined,
      });
    } finally {
      if (planReqIdRef.current === reqId) setPlanning(false);
    }
  };

  const handleLaunchProposedTrip = async () => {
    if (!proposedPlan || launching) return;
    const start = formatLocalDate();
    const end = addDays(start, Math.max(0, proposedPlan.planDays - 1));
    const draft = {
      name: proposedPlan.title,
      origin: proposedPlan.planOrigin,
      destination: proposedPlan.planDestination,
      startDate: start,
      endDate: end,
      baseCurrency: 'INR',
      firstMode: proposedPlan.destinationMode,
      intermediateStops: proposedPlan.intermediateStops,
      initialBudgetMinor: proposedPlan.planBudgetMinor,
    };

    const resolvedName =
      authName?.trim() || (authEmail ? authEmail.split('@')[0] : '');

    if (!resolvedName) {
      setPendingTripDraft(draft);
      setShowAuthModal(true);
      return;
    }

    setLaunching(true);
    setPlanError(null);
    try {
      await createTrip({
        ...draft,
        creatorName: resolvedName,
      });
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : 'Could not launch trip. Please try again.');
    } finally {
      setLaunching(false);
    }
  };

  const workspaceTabs: {
    id: Exclude<ActiveTab, 'landing'>;
    tag: string;
    title: string;
    desc: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'route',
      tag: '01 · ROUTE',
      title: 'Multi-Stop Route & Map',
      desc: 'Live Red-Pin SVG map + drag-and-drop itinerary across 6 travel modes.',
      icon: <MapPin className="w-4 h-4 text-coral-500" />,
    },
    {
      id: 'spend',
      tag: '02 · SPEND',
      title: '3-Tap Expense Log',
      desc: 'Quick-fill natural input, integer-paise splits & late-joiner guard.',
      icon: <Receipt className="w-4 h-4 text-calmBlue-500" />,
    },
    {
      id: 'crew',
      tag: '03 · CREW',
      title: 'Crew & Invites',
      desc: 'Share invite codes, join/leave periods, Admin roles & UPI IDs.',
      icon: <Users className="w-4 h-4 text-emerald-500" />,
    },
    {
      id: 'settle',
      tag: '04 · SETTLE',
      title: 'Balances & Settle',
      desc: 'Live +/- nets, Exact Bitmask DP minimal payments & UPI pay modal.',
      icon: <Scale className="w-4 h-4 text-amber-500" />,
    },
    {
      id: 'splitbot',
      tag: '05 · SPLITBOT',
      title: 'SplitBot AI Guide',
      desc: 'Reads live ledger logs to explain who owes whom, why & from when.',
      icon: <Sparkles className="w-4 h-4 text-coral-500" />,
    },
    {
      id: 'summary',
      tag: '06 · SUMMARY',
      title: 'Summary & Audit',
      desc: 'KPI cards, 3 Recharts charts, fairness radial gauge & CSV export.',
      icon: <PieChart className="w-4 h-4 text-calmBlue-500" />,
    },
  ];

  const handleOpenOrDemoTab = async (tab: Exclude<ActiveTab, 'landing'>) => {
    if (!tripState) {
      setShowAuthModal(true);
      return;
    }
    setActiveTab(tab);
  };

  return (
    <div className="space-y-10 pb-24 overflow-x-hidden">
      {/* ================================================================ */}
      {/* 1. SPLIT ARCHITECTURAL HERO + INSTANT AI TRIP BUILDER            */}
      {/* ================================================================ */}
      <section className="relative p-4 sm:p-8 md:p-10 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 shadow-elevated overflow-hidden bg-gradient-to-b from-white/95 via-cream-100/90 to-cream-200/95 dark:from-obsidian-900/95 dark:via-obsidian-850/90 dark:to-obsidian-950/95">
        <HeroRibbonCanvas />
        <div className="absolute inset-0 pointer-events-none bg-gradient-to-t from-cream-100/95 via-cream-100/50 to-transparent dark:from-obsidian-900/95 dark:via-obsidian-900/55 dark:to-transparent" />

        <div className="relative z-10 space-y-6">
          {/* Metadata Hairline Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 dark:border-white/10 pb-3 font-mono text-[10px] sm:text-[11px] tracking-[0.07em] text-slate-500 dark:text-slate-400 uppercase">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-coral-600 dark:text-coral-400 font-bold">01 // CLEARTRIP</span>
              <span>·</span>
              <span>Built by Raj Aryan</span>
              <span className="hidden sm:inline">·</span>
              <span className="hidden sm:inline">Exact Paise Ledger</span>
              <span className="hidden sm:inline">·</span>
              <span className="hidden sm:inline">Bitmask DP Settlement</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => fetchAiHealth().then(setAiHealth)}
                title="Click to check live OpenRouter backend connection (port 8000)"
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-semibold tracking-normal transition-opacity hover:opacity-85 ${
                  aiHealth.aiConfigured
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-200/70 dark:bg-obsidian-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    aiHealth.aiConfigured ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                  }`}
                />
                {aiHealth.aiConfigured
                  ? `AI Planner: ${aiHealth.provider.toUpperCase()} Live`
                  : 'Offline Planner (Tap to Check Backend)'}
              </button>
              <button
                type="button"
                onClick={() => setShowAuthModal(true)}
                className="px-2.5 py-0.5 rounded-full bg-coral-500/10 hover:bg-coral-500/20 text-coral-600 dark:text-coral-400 font-semibold tracking-normal"
              >
                {currentMember
                  ? `${currentMember.displayName}${isCurrentUserAdmin ? ' · ADMIN' : ''}`
                  : authName
                  ? `Signed in: ${authName}`
                  : authEmail
                  ? `Signed in: ${authEmail}`
                  : 'Not Logged In · Tap to Sign In'}
              </button>
            </div>
          </div>

          {/* 2-Column Hero Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            {/* Left Column: Pitch + Quick Planner + Actions */}
            <div className="lg:col-span-7 space-y-4">
              <div className="text-xs font-mono tracking-wider text-coral-600 dark:text-coral-400 font-semibold uppercase flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Smart Stop Suggestions · Fair Group Splits</span>
              </div>

              <h1 className="text-3xl sm:text-4xl md:text-5xl font-heading font-bold tracking-tight leading-[1.06] text-slate-900 dark:text-white">
                Plan smarter stops. Cut group costs. Settle cleanly.
              </h1>

              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-xl leading-relaxed">
                Drop your origin &amp; destination below to auto-build budget-saving halts and fun local spots — or open the live Rajasthan demo in one click.
              </p>

              {/* Inline 10-Second AI Trip Planner Form */}
              <form
                onSubmit={(e) => handleSuggestPlan(e)}
                className="p-3 sm:p-3.5 rounded-2xl glass-card border border-slate-200/80 dark:border-white/10 space-y-2.5 shadow-soft"
              >
                <div className="grid grid-cols-2 sm:grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={origin}
                    onChange={(e) => setOrigin(e.target.value)}
                    placeholder="From (e.g. Delhi)"
                    className="col-span-1 sm:col-span-3 px-3 py-2 rounded-xl bg-white/90 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-medium"
                  />
                  <input
                    type="text"
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                    placeholder="To (e.g. Goa)"
                    className="col-span-1 sm:col-span-3 px-3 py-2 rounded-xl bg-white/90 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-medium"
                  />
                  <div
                    className="col-span-1 sm:col-span-2 flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl bg-white/90 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 focus-within:border-coral-500"
                    title="Trip duration in days (1–21)"
                  >
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label="Trip duration in days"
                      maxLength={2}
                      value={daysStr}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/[^\d]/g, '');
                        if (!digits) {
                          setDaysStr('');
                          return;
                        }
                        const num = Number(digits);
                        if (num === 0) {
                          setDaysStr('');
                          return;
                        }
                        setDaysStr(String(Math.min(21, num)));
                      }}
                      onBlur={() => setDaysStr(String(days))}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          setDaysStr(String(Math.min(21, days + 1)));
                        } else if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          setDaysStr(String(Math.max(1, days - 1)));
                        }
                      }}
                      className="w-7 bg-transparent text-xs font-mono font-bold text-center tabular-nums focus:outline-none"
                    />
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">days</span>
                  </div>
                  <div
                    className="col-span-1 sm:col-span-4 flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/90 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10"
                    title="Initial Trip Budget in ₹ (any amount)"
                  >
                    <span className="text-[10px] font-mono uppercase text-slate-400 shrink-0">
                      Budget ₹
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={budgetStr}
                      onChange={(e) => setBudgetStr(e.target.value.replace(/[^\d]/g, ''))}
                      placeholder="e.g. 12000 or 50000"
                      className="w-full min-w-0 bg-transparent text-xs font-mono font-bold"
                    />
                  </div>
                </div>

                {planError && (
                  <p className="text-[11px] font-medium text-rose-500">{planError}</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'budget', label: 'Cost Saver' },
                        { id: 'balanced', label: 'Balanced' },
                        { id: 'experience', label: 'Experience' },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setBudgetStyle(s.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold transition-colors ${
                          budgetStyle === s.id
                            ? 'bg-coral-500 text-white'
                            : 'bg-slate-100 dark:bg-obsidian-800 text-slate-500 hover:text-slate-800 dark:hover:text-white'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>

                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="submit"
                    disabled={planning || !origin.trim() || !destination.trim()}
                    className="w-full sm:w-auto justify-center px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-obsidian-950 text-xs font-semibold flex items-center gap-1.5 hover:opacity-95 disabled:opacity-50"
                  >
                    {planning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5 text-coral-400 dark:text-coral-600" />}
                    <span>{planning ? 'Planning...' : 'Suggest Stops & Save'}</span>
                  </motion.button>
                </div>
              </form>

              {/* Primary CTAs + Starter Pills */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {tripState && !isDemoTrip ? (
                  <>
                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      onClick={() => setActiveTab('route')}
                      className="px-5 py-3 rounded-full bg-coral-500 hover:bg-coral-600 text-white text-xs sm:text-sm font-semibold shadow-glow-coral flex items-center gap-2 transition-all min-h-[44px]"
                    >
                      <span>Resume {tripState.trip.name}</span>
                      <ArrowRight className="w-4 h-4" />
                    </motion.button>
                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      onClick={() => setShowAuthModal(true)}
                      className="px-4 py-3 rounded-full bg-white/90 dark:bg-obsidian-800 border border-slate-300/80 dark:border-white/15 hover:border-coral-500 text-slate-800 dark:text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors min-h-[44px]"
                    >
                      <Plus className="w-4 h-4 text-coral-500" />
                      <span>New / Join Trip</span>
                    </motion.button>
                  </>
                ) : isDemoTrip ? (
                  <>
                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      onClick={() => setActiveTab('route')}
                      className="px-5 py-3 rounded-full bg-amber-500 hover:bg-amber-600 text-white text-xs sm:text-sm font-semibold shadow-sm flex items-center gap-2 transition-all min-h-[44px]"
                    >
                      <span>Resume Demo Sandbox</span>
                      <ArrowRight className="w-4 h-4" />
                    </motion.button>
                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      onClick={() => {
                        exitActiveTrip();
                        setShowAuthModal(true);
                      }}
                      className="px-4 py-3 rounded-full bg-coral-500 hover:bg-coral-600 text-white text-xs sm:text-sm font-semibold shadow-glow-coral flex items-center gap-1.5 transition-colors min-h-[44px]"
                    >
                      <Plus className="w-4 h-4" />
                      <span>{authEmail ? 'Exit Demo & Create Trip' : 'Sign In / Create Own Trip'}</span>
                    </motion.button>
                  </>
                ) : (
                  <>
                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      onClick={() => setShowAuthModal(true)}
                      className="w-full sm:w-auto justify-center px-5 py-3 rounded-full bg-coral-500 hover:bg-coral-600 text-white text-xs sm:text-sm font-semibold shadow-glow-coral flex items-center gap-2 transition-all min-h-[44px]"
                    >
                      <Plus className="w-4 h-4" />
                      <span>{authEmail ? 'Create / Join a Trip' : 'Sign In / Start Your Trip'}</span>
                    </motion.button>
                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      onClick={() => openDemoTrip()}
                      className="w-full sm:w-auto justify-center px-4 py-3 rounded-full bg-white/90 dark:bg-obsidian-800 border border-slate-300/80 dark:border-white/15 hover:border-amber-500 text-slate-800 dark:text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors min-h-[44px]"
                    >
                      <span>Try Rajasthan Demo (Aman)</span>
                      <ArrowRight className="w-4 h-4 text-amber-500" />
                    </motion.button>
                  </>
                )}
              </div>

              {/* Starter Preset Chips */}
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="font-mono text-slate-400">Try preset:</span>
                {STARTER_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => handleSuggestPlan(undefined, preset)}
                    className="px-2.5 py-1 rounded-full bg-white/80 dark:bg-obsidian-800/90 border border-slate-200 dark:border-white/10 hover:border-coral-400 font-medium text-slate-600 dark:text-slate-300 transition-colors"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Right Column: Dynamic AI Plan Preview OR Live Red-Pin Demo Preview */}
            <div className="lg:col-span-5">
              <AnimatePresence mode="wait">
                {proposedPlan ? (
                  <motion.div
                    key="ai-plan-card"
                    initial={{ opacity: 0, y: 10, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -8 }}
                    className="p-5 rounded-3xl bg-white/95 dark:bg-obsidian-900/95 border border-coral-500/35 shadow-elevated space-y-3.5"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-slate-200/70 dark:border-white/10 pb-2.5">
                      <div className="min-w-0">
                        <span className="text-[10px] font-mono font-bold uppercase text-coral-500">
                          {proposedPlan.source === 'openrouter-ai' ? 'AI Recommended Plan' : 'Smart Offline Plan'}
                        </span>
                        <h3 className="text-sm font-heading font-bold text-slate-900 dark:text-white truncate">
                          {proposedPlan.title}
                        </h3>
                      </div>
                      <Compass className="w-4 h-4 text-coral-500 shrink-0" />
                    </div>

                    {/* Proposed Route Chain */}
                    <div className="space-y-1.5">
                      <div className="text-[10px] font-mono uppercase text-slate-400">
                        Recommended Stops ({proposedPlan.intermediateStops.length + 2})
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                        <span className="px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold">
                          {proposedPlan.planOrigin}
                        </span>
                        {proposedPlan.intermediateStops.map((s, idx) => (
                          <React.Fragment key={idx}>
                            <ArrowRight className="w-3 h-3 text-slate-400" />
                            <span
                              title={s.note || ''}
                              className="px-2 py-0.5 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 font-bold"
                            >
                              {s.name} ({s.mode})
                            </span>
                          </React.Fragment>
                        ))}
                        <ArrowRight className="w-3 h-3 text-slate-400" />
                        <span className="px-2 py-0.5 rounded-lg bg-coral-500/15 text-coral-600 dark:text-coral-400 font-bold">
                          {proposedPlan.planDestination} ({proposedPlan.destinationMode})
                        </span>
                      </div>
                      {proposedPlan.practicalAdvice && (
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed pt-1">
                          {proposedPlan.practicalAdvice}
                        </p>
                      )}
                      <p className="text-[10px] font-mono text-slate-400 pt-0.5">
                        Verify live train/flight availability, timings &amp; fares on IRCTC or official carriers.
                      </p>
                    </div>

                    {/* Cost Saver Tips */}
                    <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 space-y-1">
                      <div className="text-[10px] font-mono font-bold uppercase text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                        <PiggyBank className="w-3.5 h-3.5" />
                        <span>Ways to Cut Cost</span>
                      </div>
                      <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-200 list-disc pl-4">
                        {proposedPlan.costSaverTips.map((t, i) => (
                          <li key={i}>{t}</li>
                        ))}
                      </ul>
                    </div>

                    {/* Enjoyment Boosters */}
                    <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20 space-y-1">
                      <div className="text-[10px] font-mono font-bold uppercase text-amber-700 dark:text-amber-300 flex items-center gap-1">
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Enjoyment Boosters</span>
                      </div>
                      <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-200 list-disc pl-4">
                        {proposedPlan.enjoymentBoosters.map((t, i) => (
                          <li key={i}>{t}</li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      disabled={launching}
                      onClick={handleLaunchProposedTrip}
                      className="w-full py-3 rounded-2xl bg-coral-500 hover:bg-coral-600 disabled:opacity-60 text-white text-xs font-semibold shadow-glow-coral flex items-center justify-center gap-1.5"
                    >
                      <span>{launching ? 'Creating Trip...' : 'Create This Trip & Drop Red Pins'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </motion.div>
                ) : (
                  <motion.div
                    key="demo-preview-card"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="p-5 rounded-3xl bg-white/90 dark:bg-obsidian-900/90 border border-slate-200/80 dark:border-white/10 shadow-elevated space-y-4"
                  >
                    <div className="flex items-center justify-between text-xs font-mono">
                      <span className="text-red-600 dark:text-red-400 font-bold flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
                        Sample Red-Pin Trail
                      </span>
                      <span className="text-slate-400">₹12,600 Verified</span>
                    </div>

                    {/* Mini Visual Red String & Pushpins Map SVG */}
                    <div className="p-2.5 rounded-2xl bg-[#FBF7EE] dark:bg-[#111520] border border-amber-900/10 dark:border-white/10 overflow-hidden shadow-inner">
                      <svg viewBox="0 0 360 132" className="w-full h-28 overflow-visible">
                        <PinboardDefs prefix="hero" />
                        <rect width="360" height="132" fill="url(#hero-paper-grid)" className="text-amber-900/70 dark:text-slate-300" />

                        {/* Taut straight crimson threads pulled pin-to-pin */}
                        <TautRedString x1={48} y1={52} x2={138} y2={84} delay={0.05} strokeWidth={2.2} filterId="hero-string-shadow" />
                        <TautRedString x1={138} y1={84} x2={228} y2={48} delay={0.14} strokeWidth={2.2} filterId="hero-string-shadow" />
                        <TautRedString x1={228} y1={48} x2={312} y2={88} delay={0.23} strokeWidth={2.2} filterId="hero-string-shadow" />
                        {/* Subtle secondary connection thread like a real pinboard trail */}
                        <TautRedString x1={48} y1={52} x2={228} y2={48} delay={0.32} strokeWidth={1.35} filterId="hero-string-shadow" />

                        {[
                          { x: 48, y: 52, label: 'Delhi' },
                          { x: 138, y: 84, label: 'Jaipur' },
                          { x: 228, y: 48, label: 'Ajmer' },
                          { x: 312, y: 88, label: 'Udaipur' },
                        ].map((pt, idx) => (
                          <g key={pt.label}>
                            <RedPushpin x={pt.x} y={pt.y} prefix="hero" labelNumber={idx + 1} scale={0.86} />
                            <rect
                              x={pt.x - 24}
                              y={pt.y + 8}
                              width="48"
                              height="15"
                              rx="5"
                              className="fill-white/95 dark:fill-obsidian-850/95 stroke-slate-300/80 dark:stroke-white/15"
                              strokeWidth="0.8"
                            />
                            <text
                              x={pt.x}
                              y={pt.y + 18.2}
                              textAnchor="middle"
                              fontSize="8.5"
                              fontWeight="bold"
                              className="fill-slate-800 dark:fill-slate-100"
                            >
                              {pt.label}
                            </text>
                          </g>
                        ))}
                      </svg>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                      <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                        <div className="font-bold">Late Joiners Safe</div>
                        <div className="text-[10px] opacity-80">Neha Day 4 ₹300 only</div>
                      </div>
                      <div className="p-2.5 rounded-xl bg-calmBlue-500/10 text-calmBlue-700 dark:text-calmBlue-300">
                        <div className="font-bold">Exact Bitmask DP</div>
                        <div className="text-[10px] opacity-80">Minimal transfers only</div>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================ */}
      {/* 2. COMPACT HORIZONTAL RECENT TRIPS STRIP                         */}
      {/* ================================================================ */}
      {savedTrips.length > 0 && (
        <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
          <span className="text-[11px] font-mono font-bold uppercase text-slate-400 shrink-0">
            Recent Trips:
          </span>
          {savedTrips.map((t) => (
            <div
              key={t.id}
              className="shrink-0 pl-3.5 pr-1.5 py-1.5 rounded-2xl glass-card border border-slate-200/80 dark:border-white/10 hover:border-coral-400 flex items-center gap-1.5 text-xs transition-all tactile-card"
            >
              <button
                type="button"
                onClick={() => switchSavedTrip(t.id)}
                className="flex items-center gap-2 text-left"
              >
                <span className="font-heading font-bold text-slate-900 dark:text-white">{t.name}</span>
                {t.id === 'demo-rajasthan-2026' && (
                  <span className="px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 font-mono text-[9px] font-bold uppercase">
                    Demo
                  </span>
                )}
                <span className="font-mono text-[10px] text-slate-400">({t.joinCode})</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  deleteSavedTrip(t.id);
                }}
                aria-label={`Remove ${t.name}`}
                title={`Remove ${t.name}`}
                className="p-1 rounded-full text-slate-400 hover:text-red-500 hover:bg-red-500/10 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* ================================================================ */}
      {/* 3. BAND 01: 6 SEPARATED WORKSPACE TABS                           */}
      {/* ================================================================ */}
      <ScrollReveal className="space-y-5">
        <div className="flex items-center gap-3 border-b border-slate-200/80 dark:border-white/10 pb-3">
          <span className="font-mono text-[11px] tracking-[0.1em] text-coral-500 font-bold uppercase">
            01 · Dedicated Workspace Tabs
          </span>
          <div className="flex-1 h-[1px] bg-slate-200 dark:bg-white/10" />
        </div>

        <StaggerContainer className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {workspaceTabs.map((item) => (
            <StaggerItem key={item.id}>
              <button
                type="button"
                onClick={() => handleOpenOrDemoTab(item.id)}
                className="w-full text-left p-4 sm:p-5 rounded-3xl glass-card ambient-glow-card border border-slate-200/80 dark:border-white/10 hover:border-coral-400/70 transition-all tactile-card h-full flex flex-col justify-between gap-2.5 group"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400">
                      {item.tag}
                    </span>
                    <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-obsidian-800 flex items-center justify-center group-hover:scale-105 transition-transform">
                      {item.icon}
                    </div>
                  </div>
                  <h3 className="text-sm sm:text-base font-heading font-bold text-slate-900 dark:text-white group-hover:text-coral-500 transition-colors">
                    {item.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {item.desc}
                  </p>
                </div>

                <div className="flex items-center gap-1 text-[11px] font-mono font-semibold text-coral-500 pt-1">
                  <span>{tripState ? 'Open Tab' : 'Sign In / Create Trip'}</span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                </div>
              </button>
            </StaggerItem>
          ))}
        </StaggerContainer>
      </ScrollReveal>

      {/* ================================================================ */}
      {/* 4. BAND 02: DETERMINISTIC FAIRNESS GUARANTEES                    */}
      {/* ================================================================ */}
      <ScrollReveal className="space-y-4">
        <div className="flex items-center gap-3 border-b border-slate-200/80 dark:border-white/10 pb-3">
          <span className="font-mono text-[11px] tracking-[0.1em] text-coral-500 font-bold uppercase">
            02 · Zero-Leakage Fairness Core
          </span>
          <div className="flex-1 h-[1px] bg-slate-200 dark:bg-white/10" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="p-4 sm:p-5 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 space-y-1.5">
            <CalendarCheck2 className="w-5 h-5 text-emerald-500" />
            <h3 className="text-sm font-heading font-bold text-slate-900 dark:text-white">
              Date-Granular Join Windows
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Late joiners &amp; early leavers only split expenses logged while active.
            </p>
          </div>

          <div className="p-4 sm:p-5 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 space-y-1.5">
            <Calculator className="w-5 h-5 text-calmBlue-500" />
            <h3 className="text-sm font-heading font-bold text-slate-900 dark:text-white">
              Exact Integer Paise
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Shares always equal every rupee total with deterministic remainder rotation.
            </p>
          </div>

          <div className="p-4 sm:p-5 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 space-y-1.5">
            <ShieldCheck className="w-5 h-5 text-coral-500" />
            <h3 className="text-sm font-heading font-bold text-slate-900 dark:text-white">
              Circular Debt Simplification
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Bitmask DP finds the mathematically fewest settlement payments.
            </p>
          </div>
        </div>
      </ScrollReveal>

      <footer className="pt-2 pb-1 text-center text-[11px] font-mono text-slate-400 dark:text-slate-500">
        ClearTrip · Built by <span className="font-semibold text-slate-600 dark:text-slate-300">Raj Aryan</span>
      </footer>
    </div>
  );
};

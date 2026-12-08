import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
} from 'recharts';
import {
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Compass,
  Download,
  History,
  PieChart as PieChartIcon,
  Printer,
  Scale,
  Share2,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { useTrip } from '../../context/TripContext';
import {
  addDays,
  diffDays,
  formatCurrencyMinor,
  formatShortDate,
  getTripDayLabel,
} from '../../engine';
import { sanitizeCsvCell } from '../../utils/sanitize';
import { ScrollReveal, StaggerContainer, StaggerItem } from '../ui/MotionPrimitives';

type SummarySection = 'all' | 'charts' | 'timeline' | 'audit';
type AuditFilter = 'all' | 'expense' | 'member' | 'stop' | 'settlement';

const CHART_COLORS = ['#E86C4A', '#3B82F6', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899'];

const GlassChartTooltip: React.FC<{
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number;
    color?: string;
    payload?: { fill?: string };
  }>;
  label?: string;
  currency: string;
}> = ({ active, payload, label, currency }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="px-3.5 py-2.5 rounded-2xl glass-card border border-slate-200/80 dark:border-white/15 shadow-elevated text-xs space-y-1">
      {label && <div className="font-mono font-bold text-slate-700 dark:text-slate-200">{label}</div>}
      {payload.map((entry, idx) => (
        <div key={idx} className="flex items-center justify-between gap-4 font-mono">
          <span className="flex items-center gap-1.5 text-slate-500 dark:text-slate-300">
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: entry.payload?.fill || entry.color || '#E86C4A' }}
            />
            <span>{entry.name}</span>
          </span>
          <span className="font-bold tabular-nums text-slate-900 dark:text-white">
            {formatCurrencyMinor(Math.round((entry.value ?? 0) * 100), currency, { hideZeroDecimals: true })}
          </span>
        </div>
      ))}
    </div>
  );
};

export const SummaryTab: React.FC = () => {
  const {
    tripState,
    totalTripMinor,
    perPersonAvgMinor,
    categoryTotals,
    dayWiseTotals,
    balances,
    settlementsPlan,
    invariants,
    orderedStops,
    setActiveTab,
  } = useTrip();

  const [section, setSection] = useState<SummarySection>('all');
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [auditFilter, setAuditFilter] = useState<AuditFilter>('all');
  const [copiedShare, setCopiedShare] = useState(false);

  const currency = tripState?.trip.baseCurrency || 'INR';

  const activeExpenses = useMemo(
    () => (tripState ? tripState.expenses.filter((e) => !e.isDeleted) : []),
    [tripState]
  );

  const memberById = useMemo(
    () => new Map(tripState ? tripState.members.map((m) => [m.id, m]) : []),
    [tripState]
  );

  const dayNodes = useMemo(() => {
    if (!tripState) return [];
    const rawSpan = diffDays(tripState.trip.startDate, tripState.trip.endDate) + 1;
    const span = Number.isFinite(rawSpan) ? Math.min(21, Math.max(1, rawSpan)) : 1;
    const totalsMap = new Map(dayWiseTotals.map((d) => [d.date, d.totalMinor]));
    const list: { date: string; dayLabel: string; totalMinor: number; expenseCount: number }[] = [];
    for (let i = 0; i < span; i++) {
      const dStr = addDays(tripState.trip.startDate, i);
      list.push({
        date: dStr,
        dayLabel: `D${i + 1}`,
        totalMinor: totalsMap.get(dStr) ?? 0,
        expenseCount: activeExpenses.filter((e) => e.date === dStr).length,
      });
    }
    return list;
  }, [tripState, dayWiseTotals, activeExpenses]);

  if (!tripState) return null;

  const topCategory = categoryTotals[0];
  const topCatPct =
    topCategory && totalTripMinor > 0
      ? Math.round((topCategory.totalMinor / totalTripMinor) * 100)
      : 0;

  const categoryChartData = categoryTotals.map((c, idx) => ({
    name: c.category.toUpperCase(),
    value: Number((c.totalMinor / 100).toFixed(2)),
    pct: totalTripMinor > 0 ? Math.round((c.totalMinor / totalTripMinor) * 100) : 0,
    fill: CHART_COLORS[idx % CHART_COLORS.length],
  }));

  const dayChartData = dayWiseTotals.map((d) => ({
    day: getTripDayLabel(tripState.trip.startDate, d.date),
    date: d.date,
    Spend: Number((d.totalMinor / 100).toFixed(2)),
  }));

  const paidVsConsumedData = balances.map((b) => ({
    name: memberById.get(b.memberId)?.displayName ?? b.memberId,
    Paid: Number((b.paidMinor / 100).toFixed(2)),
    Consumed: Number((b.consumedMinor / 100).toFixed(2)),
  }));

  // SVG Fairness & Settlement Progress Gauge Math
  const radius = 60;
  const circumference = 2 * Math.PI * radius;
  const passedChecks =
    (invariants.allExpensesBalanced ? 1 : 0) +
    (invariants.netBalancesSumMinor === 0 ? 1 : 0) +
    (invariants.settlementClearsAllNets ? 1 : 0);
  const settledBonus = tripState.trip.status === 'closed' || settlementsPlan.length === 0 ? 1 : 0.75;
  const healthRatio = Math.min(1, (passedChecks + settledBonus) / 4);
  const strokeDashoffset = circumference - healthRatio * circumference;
  const healthPct = Math.round(healthRatio * 100);

  const selectedDayExpenses = selectedDay
    ? activeExpenses.filter((e) => e.date === selectedDay)
    : [];

  const filteredAudit = [...tripState.audit]
    .sort((a, b) => b.timestamp - a.timestamp)
    .filter((entry) => {
      if (auditFilter === 'all') return true;
      const t = entry.action.toLowerCase();
      if (auditFilter === 'expense') return t.includes('expense');
      if (auditFilter === 'member') return t.includes('member') || t.includes('role');
      if (auditFilter === 'stop') return t.includes('stop') || t.includes('route');
      if (auditFilter === 'settlement') return t.includes('payment') || t.includes('trip');
      return true;
    });

  const handleExportCsv = () => {
    const header = ['Date', 'Title', 'Category', 'Payer', 'AmountMajor', 'SplitType', 'Fixed'];
    const rows = activeExpenses.map((e) => [
      sanitizeCsvCell(e.date),
      `"${sanitizeCsvCell(e.title).replace(/"/g, '""')}"`,
      sanitizeCsvCell(e.category),
      `"${sanitizeCsvCell(memberById.get(e.payerId)?.displayName ?? e.payerId).replace(/"/g, '""')}"`,
      (e.amountMinor / 100).toFixed(2),
      e.split.type,
      e.isFixed ? 'Yes' : 'No',
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = tripState.trip.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    a.download = `${slug || 'cleartrip'}-ledger.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const effectiveOrigin = orderedStops[0]?.name || tripState.trip.origin;
  const effectiveDest = orderedStops[orderedStops.length - 1]?.name || tripState.trip.destination;

  const handleShareWrap = async () => {
    const lines = [
      `*${tripState.trip.name}* (${effectiveOrigin} → ${effectiveDest})`,
      `Dates: ${tripState.trip.startDate} to ${tripState.trip.endDate}`,
      `Total Spend: *${formatCurrencyMinor(totalTripMinor, currency, { hideZeroDecimals: true })}* (${activeExpenses.length} expenses · ${tripState.members.length} members)`,
      '',
    ];
    if (settlementsPlan.length === 0) {
      lines.push('All debts settled cleanly! (0 transfers remaining)');
    } else {
      lines.push(`*Minimal Settlement Plan (${settlementsPlan.length}):*`);
      settlementsPlan.forEach((t, idx) => {
        const fromName = memberById.get(t.fromId)?.displayName ?? 'Member';
        const toName = memberById.get(t.toId)?.displayName ?? 'Member';
        lines.push(
          `${idx + 1}. ${fromName} → ${toName}: *${formatCurrencyMinor(t.amountMinor, currency, {
            hideZeroDecimals: true,
          })}*`
        );
      });
    }
    const text = lines.join('\n');
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: `${tripState.trip.name} Summary`, text });
        return;
      }
    } catch {
      // Fallback to clipboard if user cancels native share sheet
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedShare(true);
        setTimeout(() => setCopiedShare(false), 2000);
      }
    } catch {
      // Clipboard denied
    }
  };

  return (
    <div className="space-y-6 pb-4">
      {/* ================================================================ */}
      {/* SEGMENTED ANALYTICS NAVIGATION BAR                               */}
      {/* ================================================================ */}
      <div className="no-print p-2 rounded-2xl glass-card border border-slate-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-nowrap sm:flex-wrap overflow-x-auto w-full sm:w-auto gap-1.5 pb-1 sm:pb-0 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
          {[
            { id: 'all' as const, label: 'All Overview' },
            { id: 'charts' as const, label: 'Charts' },
            { id: 'timeline' as const, label: 'Day Timeline' },
            { id: 'audit' as const, label: `Fairness & Audit (${tripState.audit.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-heading font-semibold transition-all ${
                section === tab.id
                  ? 'bg-coral-500 text-white shadow-glow-coral'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-obsidian-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
          <button
            type="button"
            onClick={handleShareWrap}
            className="flex-1 sm:flex-initial justify-center px-3 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-mono font-semibold flex items-center gap-1.5 transition-colors"
          >
            {copiedShare ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
            <span>{copiedShare ? 'Copied Wrap!' : 'Share / Copy'}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="flex-1 sm:flex-initial justify-center px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-obsidian-800 hover:text-coral-500 text-xs font-mono font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print / PDF</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex-1 sm:flex-initial justify-center px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-obsidian-800 hover:text-coral-500 text-xs font-mono font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* ================================================================ */}
      {/* 1. CONTEXTUAL INTELLIGENCE BANNER                                */}
      {/* ================================================================ */}
      <ScrollReveal>
        <div className="p-5 sm:p-6 rounded-3xl glass-card ambient-glow-card border border-coral-200/50 dark:border-coral-800/30 bg-gradient-to-r from-coral-500/10 via-amber-500/5 to-calmBlue-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-soft">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="p-3 rounded-2xl bg-coral-500/15 text-coral-600 dark:text-coral-400 shrink-0">
              <PieChartIcon className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-coral-500/15 text-coral-600 dark:text-coral-400">
                  {tripState.trip.status === 'closed' ? 'Trip Closed' : 'Live Ledger'} · {effectiveOrigin} → {effectiveDest}
                </span>
                {topCategory && (
                  <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                    • Top spend: <strong className="uppercase">{topCategory.category}</strong> ({topCatPct}%)
                  </span>
                )}
              </div>
              <h2 className="text-base sm:text-lg font-heading font-bold text-slate-900 dark:text-white mt-1">
                {tripState.trip.name} — Financial Summary
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {activeExpenses.length} expenses across {tripState.members.length} members settled with {invariants.solverUsed}.
              </p>
            </div>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
            <motion.button
              whileTap={{ scale: 0.95 }}
              type="button"
              onClick={() => setActiveTab('settle')}
              className="px-4 py-2.5 rounded-xl bg-white/90 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 hover:border-coral-400 text-xs font-semibold flex items-center gap-1.5"
            >
              <Scale className="w-3.5 h-3.5 text-coral-500" />
              <span>Settle ({settlementsPlan.length})</span>
            </motion.button>
            <motion.button
              whileTap={{ scale: 0.95 }}
              type="button"
              onClick={() => setActiveTab('splitbot')}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-coral-500 to-amber-500 text-white text-xs font-semibold shadow-glow-coral flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Ask SplitBot</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </motion.button>
          </div>
        </div>
      </ScrollReveal>

      {/* ================================================================ */}
      {/* 2. 3 TACTILE HOVER-LIFT KPI METRIC CARDS                         */}
      {/* ================================================================ */}
      {section === 'all' && (
        <StaggerContainer className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <StaggerItem>
            <div className="p-4 sm:p-5 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 hover:-translate-y-1 transition-transform duration-200 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-amber-600 dark:text-amber-400">Total Trip Spend</span>
                <div className="p-2 rounded-xl bg-amber-500/15 text-amber-500">
                  <Wallet className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl sm:text-3xl font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                {formatCurrencyMinor(totalTripMinor, currency, { hideZeroDecimals: true })}
              </div>
              <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3 text-amber-500" />
                <span>{activeExpenses.length} active expense entries</span>
              </div>
            </div>
          </StaggerItem>

          <StaggerItem>
            <div className="p-4 sm:p-5 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 hover:-translate-y-1 transition-transform duration-200 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-calmBlue-600 dark:text-calmBlue-400">Fair Share Average</span>
                <div className="p-2 rounded-xl bg-calmBlue-500/15 text-calmBlue-500">
                  <TrendingUp className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl sm:text-3xl font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                {formatCurrencyMinor(perPersonAvgMinor, currency, { hideZeroDecimals: true })}
              </div>
              <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
                <Compass className="w-3 h-3 text-calmBlue-500" />
                <span>Total divided by {tripState.members.length} members</span>
              </div>
            </div>
          </StaggerItem>

          <StaggerItem>
            <div className="p-4 sm:p-5 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 hover:-translate-y-1 transition-transform duration-200 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">Minimal Payments</span>
                <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-500">
                  <Scale className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl sm:text-3xl font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                {settlementsPlan.length}{' '}
                <span className="text-xs font-sans font-normal text-slate-400">transfers</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
                <ShieldCheck className="w-3 h-3 text-emerald-500" />
                <span>
                  {invariants.paymentsSaved > 0
                    ? `Saved ${invariants.paymentsSaved} vs greedy`
                    : invariants.solverUsed}
                </span>
              </div>
            </div>
          </StaggerItem>
        </StaggerContainer>
      )}

      {/* ================================================================ */}
      {/* 3. CONNECTED DAY-BY-DAY INTERACTIVE SPEND RAIL                   */}
      {/* ================================================================ */}
      {(section === 'all' || section === 'timeline') && (
        <ScrollReveal>
          <div className="p-5 sm:p-6 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-white/5 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-heading font-bold text-slate-900 dark:text-white">
                    Trip Day-by-Day Spend Rail
                    {diffDays(tripState.trip.startDate, tripState.trip.endDate) + 1 > 21 && (
                      <span className="ml-1.5 text-[10px] font-mono font-normal text-slate-400">
                        (first 21 days)
                      </span>
                    )}
                  </h3>
                  <span className="no-print text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold">
                    Tap any day
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Click any day node to inspect expenses and participant shares logged on that date.
                </p>
              </div>
              {selectedDay && (
                <button
                  type="button"
                  onClick={() => setSelectedDay(null)}
                  className="no-print text-xs font-mono text-coral-500 flex items-center gap-1 hover:underline"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Clear day filter</span>
                </button>
              )}
            </div>

            <div className="relative pt-2 pb-1 overflow-x-auto">
              <div className="flex items-start gap-3 min-w-max px-1 relative">
                {dayNodes.map((day) => {
                  const hasSpend = day.totalMinor > 0;
                  const isSel = selectedDay === day.date;
                  return (
                    <button
                      key={day.date}
                      type="button"
                      onClick={() => setSelectedDay(isSel ? null : day.date)}
                      className="flex flex-col items-center gap-1.5 group min-w-[64px]"
                    >
                      <span
                        className={`text-[10px] font-mono ${
                          isSel ? 'text-coral-500 font-bold' : 'text-slate-400'
                        }`}
                      >
                        {formatShortDate(day.date)}
                      </span>
                      <motion.div
                        whileHover={{ scale: 1.1, y: -2 }}
                        whileTap={{ scale: 0.94 }}
                        className={`w-11 h-11 rounded-2xl flex flex-col items-center justify-center text-xs font-mono font-bold transition-all ${
                          isSel
                            ? 'bg-coral-500 text-white shadow-glow-coral ring-2 ring-coral-400/50'
                            : hasSpend
                            ? 'bg-gradient-to-tr from-emerald-500 to-teal-400 text-white shadow-sm'
                            : 'bg-slate-100 dark:bg-obsidian-800 text-slate-400 border border-slate-200/80 dark:border-white/5'
                        }`}
                      >
                        <span>{day.dayLabel}</span>
                      </motion.div>
                      <span className="text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-300 font-semibold">
                        {hasSpend
                          ? formatCurrencyMinor(day.totalMinor, currency, { hideZeroDecimals: true })
                          : formatCurrencyMinor(0, currency, { hideZeroDecimals: true })}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <AnimatePresence>
              {selectedDay && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden pt-2 border-t border-slate-200/70 dark:border-white/10"
                >
                  <div className="space-y-2 pt-1">
                    <div className="text-xs font-mono font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-coral-500" />
                      <span>
                        {getTripDayLabel(tripState.trip.startDate, selectedDay)} ({selectedDay}) —{' '}
                        {selectedDayExpenses.length} expense(s)
                      </span>
                    </div>
                    {selectedDayExpenses.length === 0 ? (
                      <div className="text-xs text-slate-400 py-2">No expenses logged on this day.</div>
                    ) : (
                      selectedDayExpenses.map((e) => (
                        <div
                          key={e.id}
                          className="p-2.5 rounded-xl bg-slate-50 dark:bg-obsidian-800 flex items-center justify-between text-xs"
                        >
                          <span>
                            <strong>{e.title}</strong> · paid by{' '}
                            {memberById.get(e.payerId)?.displayName ?? 'Member'}
                          </span>
                          <span className="font-mono font-bold tabular-nums">
                            {formatCurrencyMinor(e.amountMinor, currency, { hideZeroDecimals: true })}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </ScrollReveal>
      )}

      {/* ================================================================ */}
      {/* 4. RADIANT SVG PRECISION GAUGE (FAIRNESS & SETTLEMENT DIAL)      */}
      {/* ================================================================ */}
      {(section === 'all' || section === 'audit') && (
        <ScrollReveal>
          <div className="p-5 sm:p-6 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 grid grid-cols-1 md:grid-cols-12 gap-6 items-center shadow-sm">
            <div className="md:col-span-5 flex flex-col items-center justify-center">
              <div className="relative w-44 h-44 flex items-center justify-center">
                <motion.div
                  animate={{ scale: [1, 1.07, 1], opacity: [0.35, 0.55, 0.35] }}
                  transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
                  className="absolute inset-2 rounded-full bg-gradient-to-tr from-coral-400/20 via-calmBlue-400/25 to-emerald-400/20 blur-2xl pointer-events-none"
                />

                <svg className="w-full h-full transform -rotate-90 overflow-visible" viewBox="0 0 160 160">
                  <defs>
                    <linearGradient id="ledgerHealthGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#E86C4A" />
                      <stop offset="50%" stopColor="#3B82F6" />
                      <stop offset="100%" stopColor="#10B981" />
                    </linearGradient>
                  </defs>

                  {Array.from({ length: 24 }).map((_, i) => {
                    const ang = (i / 24) * Math.PI * 2;
                    return (
                      <line
                        key={i}
                        x1={80 + Math.cos(ang) * 73}
                        y1={80 + Math.sin(ang) * 73}
                        x2={80 + Math.cos(ang) * 68}
                        y2={80 + Math.sin(ang) * 68}
                        className="stroke-slate-300/60 dark:stroke-white/15"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                      />
                    );
                  })}

                  <circle
                    cx="80"
                    cy="80"
                    r={radius}
                    className="stroke-slate-200/80 dark:stroke-obsidian-800"
                    strokeWidth="9"
                    fill="transparent"
                  />

                  <motion.circle
                    cx="80"
                    cy="80"
                    r={radius}
                    stroke="url(#ledgerHealthGrad)"
                    strokeWidth="9"
                    strokeDasharray={circumference}
                    initial={{ strokeDashoffset: circumference }}
                    animate={{ strokeDashoffset }}
                    transition={{ duration: 1.2, ease: 'easeOut' }}
                    strokeLinecap="round"
                    fill="transparent"
                  />

                  {healthRatio > 0 && (
                    (() => {
                      const beadAng = healthRatio * Math.PI * 2;
                      return (
                        <circle
                          cx={80 + Math.cos(beadAng) * radius}
                          cy={80 + Math.sin(beadAng) * radius}
                          r="4.5"
                          fill="#FFFFFF"
                          className="drop-shadow-[0_0_8px_#10B981]"
                        />
                      );
                    })()
                  )}
                </svg>

                <div className="absolute flex flex-col items-center text-center">
                  <span className="text-3xl font-mono font-bold text-slate-900 dark:text-white tracking-tight">
                    {healthPct}%
                  </span>
                  <span className="text-[10px] uppercase font-mono tracking-wider text-slate-400">
                    Ledger Integrity
                  </span>
                  <span className="text-[9px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold mt-1">
                    {passedChecks}/3 Invariants PASS
                  </span>
                </div>
              </div>
            </div>

            <div className="md:col-span-7 space-y-3">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-emerald-600 dark:text-emerald-400 font-bold">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>Zero-Leakage Verification Engine</span>
              </div>
              <h4 className="text-base font-heading font-bold text-slate-900 dark:text-white">
                Deterministic Paise Invariants &amp; Fairness Proof
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono">
                <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                  Shares = Totals: {invariants.allExpensesBalanced ? 'PASS ✓' : 'FAIL'}
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                  Sum(Nets) = {invariants.netBalancesSumMinor} paise ✓
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                  Clears All Debts: {invariants.settlementClearsAllNets ? 'PASS ✓' : 'FAIL'}
                </div>
                <div className="p-2.5 rounded-xl bg-calmBlue-500/10 text-calmBlue-700 dark:text-calmBlue-300">
                  Solver: {invariants.solverUsed}
                </div>
              </div>
            </div>
          </div>
        </ScrollReveal>
      )}

      {/* ================================================================ */}
      {/* 5. 3 INTERACTIVE RECHARTS ANALYTICS CARDS                        */}
      {/* ================================================================ */}
      {(section === 'all' || section === 'charts') && (
        activeExpenses.length === 0 ? (
          <div className="p-8 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 text-center space-y-3">
            <p className="text-sm font-heading font-bold text-slate-800 dark:text-white">
              No expense analytics yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Log your first hotel, food, or transport expense in Spend to unlock Category, Daily, and Paid vs. Consumed charts.
            </p>
            <button
              type="button"
              onClick={() => setActiveTab('spend')}
              className="px-4 py-2 rounded-xl bg-coral-500 text-white text-xs font-semibold shadow-glow-coral"
            >
              Add First Expense →
            </button>
          </div>
        ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-5 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-heading font-bold text-slate-900 dark:text-white">
                  Category Breakdown
                </h3>
                <span className="text-[10px] font-mono text-slate-400">
                  {categoryChartData.length} categories
                </span>
              </div>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categoryChartData}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={48}
                      outerRadius={78}
                      paddingAngle={3}
                    >
                      {categoryChartData.map((_, i) => (
                        <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip content={<GlassChartTooltip currency={currency} />} />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="p-5 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-heading font-bold text-slate-900 dark:text-white">
                  Day-Wise Spending Curve
                </h3>
                <span className="text-[10px] font-mono text-slate-400">
                  {dayChartData.length} active days
                </span>
              </div>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={dayChartData}>
                    <defs>
                      <linearGradient id="daySpendFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#E86C4A" stopOpacity={0.45} />
                        <stop offset="95%" stopColor="#E86C4A" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.12} />
                    <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <Tooltip content={<GlassChartTooltip currency={currency} />} />
                    <Area
                      type="monotone"
                      dataKey="Spend"
                      stroke="#E86C4A"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: '#E86C4A', stroke: '#FFFFFF', strokeWidth: 2 }}
                      activeDot={{ r: 6 }}
                      fill="url(#daySpendFill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="p-5 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-heading font-bold text-slate-900 dark:text-white">
                Who Paid vs. Actually Consumed
              </h3>
              <span className="text-[10px] font-mono text-slate-400">
                Blue = Fronted · Green = Consumed Share
              </span>
            </div>
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={paidVsConsumedData}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.12} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                  <Tooltip content={<GlassChartTooltip currency={currency} />} />
                  <Legend />
                  <Bar dataKey="Paid" fill="#3B82F6" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Consumed" fill="#10B981" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
        )
      )}

      {/* ================================================================ */}
      {/* MEMBER STANDINGS & MINIMAL SETTLEMENT WRAP (Shown on All / Print) */}
      {/* ================================================================ */}
      {(section === 'all' || section === 'audit') && (
        <div className="p-5 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-heading font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Scale className="w-4 h-4 text-coral-500" />
                <span>Final Member Balances &amp; Minimised Settlement Plan</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Who paid vs. consumed, net standing, and exact fewest transfers ({invariants.solverUsed}).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('settle')}
              className="no-print px-3 py-1.5 rounded-xl bg-coral-500/10 text-coral-600 dark:text-coral-400 text-xs font-semibold hover:bg-coral-500/20"
            >
              Open Settle Tab →
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {tripState.members.map((m) => {
              const bal = balances.find((b) => b.memberId === m.id);
              const net = bal?.netMinor ?? 0;
              return (
                <div
                  key={m.id}
                  className="px-3.5 py-2.5 rounded-2xl bg-slate-50/90 dark:bg-obsidian-800/80 border border-slate-200/70 dark:border-white/5 flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="font-heading font-bold text-slate-900 dark:text-white">
                      {m.displayName}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500">
                      Paid {formatCurrencyMinor(bal?.paidMinor ?? 0, currency, { hideZeroDecimals: true })} · Share{' '}
                      {formatCurrencyMinor(bal?.consumedMinor ?? 0, currency, { hideZeroDecimals: true })}
                      {bal && (bal.settledPaidMinor > 0 || bal.settledReceivedMinor > 0) && ' · Settled adjusted'}
                    </div>
                  </div>
                  <div
                    className={`font-mono font-bold tabular-nums ${
                      net > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : net < 0
                        ? 'text-coral-600 dark:text-coral-400'
                        : 'text-slate-400'
                    }`}
                  >
                    {formatCurrencyMinor(net, currency, { showSign: true, hideZeroDecimals: true })}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-2 border-t border-slate-200/70 dark:border-white/10 space-y-1.5">
            {settlementsPlan.length === 0 ? (
              <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                <span>All balances settled — 0 transfers remaining.</span>
              </div>
            ) : (
              settlementsPlan.map((t, i) => (
                <div
                  key={`${t.fromId}-${t.toId}-${i}`}
                  className="px-3 py-2 rounded-xl bg-emerald-500/5 border border-emerald-500/20 flex items-center justify-between text-xs"
                >
                  <span>
                    <strong>{memberById.get(t.fromId)?.displayName ?? 'Member'}</strong> →{' '}
                    <strong>{memberById.get(t.toId)?.displayName ?? 'Member'}</strong>
                  </span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {formatCurrencyMinor(t.amountMinor, currency, { hideZeroDecimals: true })}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* 6. FILTERABLE AUDIT LOG TRAIL                                    */}
      {/* ================================================================ */}
      {(section === 'all' || section === 'audit') && (
        <div className="p-5 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-coral-500" />
              <h3 className="text-sm font-heading font-bold text-slate-900 dark:text-white">
                Timestamped Ledger Audit Log ({filteredAudit.length})
              </h3>
            </div>

            <div className="no-print flex flex-wrap gap-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'expense', label: 'Expenses' },
                  { id: 'member', label: 'Members' },
                  { id: 'stop', label: 'Route' },
                  { id: 'settlement', label: 'Settle' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setAuditFilter(f.id)}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold transition-colors ${
                    auditFilter === f.id
                      ? 'bg-coral-500 text-white'
                      : 'bg-slate-100 dark:bg-obsidian-800 text-slate-500'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 max-h-64 print:max-h-none overflow-y-auto print:overflow-visible pt-1">
            {filteredAudit.length === 0 ? (
              <div className="text-xs text-slate-400 py-3 text-center">No audit entries match this filter.</div>
            ) : (
              filteredAudit.map((a) => (
                <div
                  key={a.id}
                  className="px-3 py-2 rounded-xl bg-slate-50/90 dark:bg-obsidian-800/80 text-[11px] font-mono text-slate-600 dark:text-slate-300 flex items-start justify-between gap-2"
                >
                  <span>{a.summary}</span>
                  <span className="text-[10px] text-slate-400 shrink-0">
                    {new Date(a.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

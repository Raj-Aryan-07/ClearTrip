import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Plus,
  Sparkles,
  Trash2,
  X,
  Lock,
  ShieldAlert,
  Calendar,
  Wand2,
  Search,
  Wallet,
  ShieldCheck,
  Edit3,
  Info,
  Check,
} from 'lucide-react';
import { useTrip } from '../../context/TripContext';
import {
  computeBudgetGuard,
  EXPENSE_CATEGORIES,
  formatCurrencyMinor,
  formatLocalDate,
  getDefaultEligibleMemberIds,
  getMemberExclusionReason,
  getTripDayLabel,
  toMinorUnits,
  validateExactSplit,
  validateExpenseDraft,
} from '../../engine';
import type { Expense, ExpenseCategory, SplitType } from '../../types';
import { parseExpenseWithOptionalAI } from '../../utils/aiClient';
import { ModalPortal } from '../ui/ModalPortal';

export const SpendTab: React.FC = () => {
  const {
    tripState,
    currentMember,
    isCurrentUserAdmin,
    addExpense,
    updateExpense,
    softDeleteExpense,
    updateTripBudget,
  } = useTrip();

  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState('');
  const [reserveDraft, setReserveDraft] = useState('');
  const [budgetError, setBudgetError] = useState<string | null>(null);
  const [savingBudget, setSavingBudget] = useState(false);
  const [budgetInfoOpen, setBudgetInfoOpen] = useState<'reserve' | 'safe' | null>(null);
  const [submittingExpense, setSubmittingExpense] = useState(false);
  const [deletingExpenseId, setDeletingExpenseId] = useState<string | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [nlPrompt, setNlPrompt] = useState('');
  const [nlBusy, setNlBusy] = useState(false);

  const [title, setTitle] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('food');
  const [date, setDate] = useState(formatLocalDate());
  const [payerId, setPayerId] = useState('');
  const [splitType, setSplitType] = useState<SplitType>('equal');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [exactMajor, setExactMajor] = useState<Record<string, string>>({});
  const [overrideIds, setOverrideIds] = useState<string[]>([]);
  const [isFixed, setIsFixed] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<ExpenseCategory | 'all'>('all');

  const activeExpenses = useMemo(
    () =>
      tripState
        ? tripState.expenses
            .filter((e) => !e.isDeleted)
            .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
        : [],
    [tripState]
  );

  const memberById = useMemo(
    () => new Map(tripState ? tripState.members.map((m) => [m.id, m]) : []),
    [tripState]
  );

  const filteredExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeExpenses.filter((e) => {
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
      if (!q) return true;
      const payerName = (memberById.get(e.payerId)?.displayName || '').toLowerCase();
      return (
        e.title.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        payerName.includes(q)
      );
    });
  }, [activeExpenses, categoryFilter, searchQuery, memberById]);

  if (!tripState) return null;

  const isClosed = tripState.trip.status === 'closed';
  const currency = tripState.trip.baseCurrency || 'INR';
  const filteredTotalMinor = filteredExpenses.reduce((s, e) => s + e.amountMinor, 0);
  const budgetGuard = computeBudgetGuard(tripState);

  const openBudgetEditor = () => {
    setBudgetDraft(
      tripState.trip.initialBudgetMinor
        ? String(Number((tripState.trip.initialBudgetMinor / 100).toFixed(2)))
        : '12000'
    );
    setReserveDraft(
      tripState.trip.returnReserveMinor !== undefined
        ? String(Number((tripState.trip.returnReserveMinor / 100).toFixed(2)))
        : ''
    );
    setBudgetError(null);
    setEditingBudget(true);
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingBudget) return;
    const rawBudget = Number(budgetDraft || 0);
    if (!Number.isFinite(rawBudget) || rawBudget < 0) {
      setBudgetError('Enter a valid non-negative Initial Trip Budget.');
      return;
    }
    const rawReserve = reserveDraft.trim() === '' ? undefined : Number(reserveDraft);
    if (rawReserve !== undefined && (!Number.isFinite(rawReserve) || rawReserve < 0)) {
      setBudgetError('Enter a valid non-negative Return Travel Reserve.');
      return;
    }
    setBudgetError(null);
    setSavingBudget(true);
    try {
      const initialMinor = toMinorUnits(rawBudget);
      const reserveMinor = rawReserve === undefined ? undefined : toMinorUnits(rawReserve);
      await updateTripBudget(initialMinor, reserveMinor);
      setEditingBudget(false);
    } catch {
      setBudgetError('Could not save Budget Guard. Please retry.');
    } finally {
      setSavingBudget(false);
    }
  };

  const openAddModal = () => {
    const defaultDate =
      tripState.trip.startDate <= formatLocalDate() && formatLocalDate() <= tripState.trip.endDate
        ? formatLocalDate()
        : tripState.trip.endDate;
    setDate(defaultDate);
    setPayerId(currentMember?.id ?? tripState.members[0]?.id ?? '');
    setSelectedIds(getDefaultEligibleMemberIds(tripState.members, defaultDate));
    setOverrideIds([]);
    setIsFixed(false);
    setSplitType('equal');
    setExactMajor({});
    setTitle('');
    setAmountStr('');
    setCategory('food');
    setNlPrompt('');
    setFormError(null);
    setEditingExpenseId(null);
    setShowAdd(true);
  };

  const openEditModal = (exp: Expense) => {
    setEditingExpenseId(exp.id);
    setTitle(exp.title);
    setAmountStr(String(Number((exp.amountMinor / 100).toFixed(2))));
    setCategory(exp.category);
    setDate(exp.date);
    setPayerId(exp.payerId);
    setSplitType(exp.split.type);
    const activeMemberIds = new Set(tripState.members.map((m) => m.id));
    const participantIds = Object.entries(exp.split.shares)
      .filter(([id, s]) => s > 0 && activeMemberIds.has(id))
      .map(([id]) => id);
    setSelectedIds(participantIds);
    const exactMap: Record<string, string> = {};
    for (const [id, s] of Object.entries(exp.split.shares)) {
      if (activeMemberIds.has(id)) {
        exactMap[id] = String(Number((s / 100).toFixed(2)));
      }
    }
    setExactMajor(exactMap);
    setOverrideIds((exp.overrideIncluded || []).filter((id) => activeMemberIds.has(id)));
    setIsFixed(exp.isFixed);
    setNlPrompt('');
    setFormError(null);
    setShowAdd(true);
  };

  const handleDateChange = (nextDate: string) => {
    setDate(nextDate);
    if (!isFixed) {
      setSelectedIds(getDefaultEligibleMemberIds(tripState.members, nextDate));
      setOverrideIds([]);
    }
  };

  const handleFixedToggle = (checked: boolean) => {
    setIsFixed(checked);
    if (checked) {
      setOverrideIds([]);
      setSelectedIds(tripState.members.map((m) => m.id));
    } else {
      setSelectedIds(getDefaultEligibleMemberIds(tripState.members, date));
      setOverrideIds([]);
    }
  };

  const toggleParticipant = (memberId: string, eligibleByDate: boolean) => {
    if (!eligibleByDate && !isFixed && !isCurrentUserAdmin) {
      return; // Members cannot override late-joiner/early-leaver rule
    }
    setSelectedIds((prev) => {
      const exists = prev.includes(memberId);
      if (exists) {
        setOverrideIds((ov) => ov.filter((id) => id !== memberId));
        return prev.filter((id) => id !== memberId);
      } else {
        if (!eligibleByDate && !isFixed) {
          setOverrideIds((ov) => Array.from(new Set([...ov, memberId])));
        }
        return [...prev, memberId];
      }
    });
  };

  const handleQuickFillAI = async () => {
    if (!nlPrompt.trim()) return;
    setNlBusy(true);
    try {
      const suggestion = await parseExpenseWithOptionalAI(
        nlPrompt,
        tripState.members.map((m) => m.displayName)
      );
      if (suggestion.title) setTitle(suggestion.title);
      if (suggestion.amountRupees) setAmountStr(String(suggestion.amountRupees));
      setCategory(suggestion.category);
      if (suggestion.payerName) {
        const match = tripState.members.find(
          (m) => m.displayName.toLowerCase() === suggestion.payerName?.toLowerCase()
        );
        if (match) {
          setPayerId(match.id);
          if (suggestion.splitAll === false) {
            setSelectedIds([match.id]);
            setOverrideIds([]);
          }
        }
      }
      setFormError(null);
    } finally {
      setNlBusy(false);
    }
  };

  const amountMinor = toMinorUnits(Number(amountStr));
  const exactSharesMinor: Record<string, number> = {};
  for (const id of selectedIds) {
    exactSharesMinor[id] = toMinorUnits(Number(exactMajor[id] || 0));
  }
  const exactCheck = validateExactSplit(amountMinor, exactSharesMinor);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingExpense) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setFormError('Please select a valid expense date.');
      return;
    }
    const err = validateExpenseDraft({
      title,
      amountMinor,
      payerId,
      participantIds: selectedIds,
      splitType,
      exactShares: exactSharesMinor,
    });
    if (err) {
      setFormError(err);
      return;
    }

    if (editingExpenseId && !activeExpenses.some((ex) => ex.id === editingExpenseId)) {
      setFormError('This expense was removed while you were editing. Refresh and try again.');
      return;
    }

    setSubmittingExpense(true);
    try {
      const payload = {
        title,
        amountMinor,
        category,
        date,
        payerId,
        splitType,
        participantIds: selectedIds,
        exactShares: splitType === 'exact' ? exactSharesMinor : undefined,
        overrideIncluded: overrideIds,
        isFixed,
      };
      if (editingExpenseId) {
        await updateExpense(editingExpenseId, payload);
      } else {
        await addExpense(payload);
      }
      setEditingExpenseId(null);
      setShowAdd(false);
    } catch (submitErr: unknown) {
      setFormError(
        submitErr instanceof Error
          ? submitErr.message
          : 'Could not save expense. Please review and try again.'
      );
    } finally {
      setSubmittingExpense(false);
    }
  };

  return (
    <div className="space-y-4 pb-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-heading font-bold text-slate-900 dark:text-white">
            Shared Expenses ({activeExpenses.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Late-joiners & early-leavers are excluded automatically outside their active dates.
          </p>
        </div>

        {!isClosed && (
          <motion.button
            whileTap={{ scale: 0.95 }}
            type="button"
            onClick={openAddModal}
            className="w-full sm:w-auto px-4 py-2.5 rounded-2xl bg-coral-500 hover:bg-coral-600 text-white text-xs font-semibold shadow-glow-coral flex items-center justify-center gap-1.5 min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            <span>Add Expense</span>
          </motion.button>
        )}
      </div>

      {/* Return-Safe Budget Guard Card */}
      <div className="relative z-30 p-3.5 sm:p-4 rounded-2xl glass-card border border-slate-200/80 dark:border-white/10 space-y-3">
        <div className="flex flex-wrap items-start sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                budgetGuard.status === 'critical'
                  ? 'bg-red-500/15 text-red-500'
                  : budgetGuard.status === 'caution'
                  ? 'bg-amber-500/15 text-amber-500'
                  : 'bg-emerald-500/15 text-emerald-500'
              }`}
            >
              <Wallet className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-heading font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <span>Return-Safe Budget Guard</span>
                {budgetGuard.hasBudget && (
                  <span
                    className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full ${
                      budgetGuard.status === 'critical'
                        ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                        : budgetGuard.status === 'caution'
                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                        : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {budgetGuard.status === 'critical'
                      ? 'Protect Return Fare!'
                      : budgetGuard.status === 'caution'
                      ? 'Low Buffer'
                      : 'Return Safe'}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {budgetGuard.reserveSource === 'emergency-buffer'
                  ? `No travel expense logged yet — holding a 20% emergency/return buffer until you log travel or set your exact reserve.`
                  : budgetGuard.reserveSource === 'matched-transport'
                  ? `Auto-locking ${formatCurrencyMinor(budgetGuard.returnReserveMinor, currency, { hideZeroDecimals: true })} (20% return & fare-surge protection) so ${tripState.trip.destination} → ${tripState.trip.origin} return stays safe.`
                  : `Locking your custom return/emergency reserve (${tripState.trip.destination} → ${tripState.trip.origin}) before showing safe spendable money.`}
              </p>
            </div>
          </div>

          {isCurrentUserAdmin && !isClosed && (
            <button
              type="button"
              onClick={openBudgetEditor}
              className="w-full sm:w-auto px-3 py-1.5 rounded-xl bg-white/90 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 hover:border-coral-400 text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Edit3 className="w-3.5 h-3.5 text-coral-500" />
              <span>{budgetGuard.hasBudget ? 'Edit Budget / Reserve' : 'Set Initial Budget'}</span>
            </button>
          )}
        </div>

        {editingBudget && !isClosed && (
          <form onSubmit={handleSaveBudget} className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-200/70 dark:border-white/10">
            <div>
              <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
                Initial Trip Budget ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={budgetDraft}
                onChange={(e) => setBudgetDraft(e.target.value)}
                placeholder="12000"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-mono font-bold"
              />
            </div>
            <div>
              <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
                Return Travel Reserve ({currency}, auto if blank)
              </label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={reserveDraft}
                onChange={(e) => setReserveDraft(e.target.value)}
                placeholder={`Auto (${Number((budgetGuard.suggestedReturnReserveMinor / 100).toFixed(2))})`}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-mono"
              />
            </div>
            <div className="flex items-end gap-2">
              <button
                type="submit"
                disabled={savingBudget}
                className="flex-1 py-2 rounded-xl bg-coral-500 disabled:opacity-60 text-white text-xs font-semibold"
              >
                {savingBudget ? 'Saving...' : 'Save Budget Guard'}
              </button>
              <button
                type="button"
                onClick={() => setEditingBudget(false)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs"
              >
                Cancel
              </button>
            </div>
            {budgetError && (
              <p className="sm:col-span-3 text-[11px] font-medium text-rose-500">{budgetError}</p>
            )}
          </form>
        )}

        {budgetGuard.hasBudget && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-white/70 dark:bg-obsidian-800/70 border border-slate-200/70 dark:border-white/10">
              <div className="text-[10px] font-mono uppercase text-slate-400">Initial Budget</div>
              <div className="text-sm font-mono font-bold text-slate-900 dark:text-white">
                {formatCurrencyMinor(budgetGuard.initialBudgetMinor, currency, { hideZeroDecimals: true })}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-white/70 dark:bg-obsidian-800/70 border border-slate-200/70 dark:border-white/10">
              <div className="text-[10px] font-mono uppercase text-slate-400">Spent So Far</div>
              <div className="text-sm font-mono font-bold text-coral-500">
                {formatCurrencyMinor(budgetGuard.totalSpentMinor, currency, { hideZeroDecimals: true })}
              </div>
            </div>
            <div
              role="button"
              tabIndex={0}
              onClick={() => setBudgetInfoOpen((cur) => (cur === 'reserve' ? null : 'reserve'))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setBudgetInfoOpen((cur) => (cur === 'reserve' ? null : 'reserve'));
                }
              }}
              className="relative p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 cursor-pointer hover:border-amber-500/60 transition-colors focus:outline-none focus:ring-2 focus:ring-amber-400/50"
            >
              <div className="text-[10px] font-mono uppercase text-amber-700 dark:text-amber-300 flex items-center justify-between gap-1">
                <span>
                  {budgetGuard.reserveSource === 'custom'
                    ? 'Custom Return Reserve'
                    : budgetGuard.reserveSource === 'matched-transport'
                    ? 'Return Shield (20%+)'
                    : 'Safety Buffer (20% Est.)'}
                </span>
                <Info className="w-3.5 h-3.5 shrink-0 opacity-80" />
              </div>
              <div className="text-sm font-mono font-bold text-amber-700 dark:text-amber-300">
                {formatCurrencyMinor(budgetGuard.returnReserveMinor, currency, { hideZeroDecimals: true })}
              </div>
              <div className="text-[10px] font-mono text-amber-700/80 dark:text-amber-300/80">
                {budgetGuard.reserveSource === 'emergency-buffer'
                  ? 'Tap for info'
                  : budgetGuard.reserveSource === 'matched-transport'
                  ? '20% floor + surge shield'
                  : 'Locked return/emergency'}
              </div>
            </div>
            <div
              role="button"
              tabIndex={0}
              onClick={() => setBudgetInfoOpen((cur) => (cur === 'safe' ? null : 'safe'))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setBudgetInfoOpen((cur) => (cur === 'safe' ? null : 'safe'));
                }
              }}
              className={`relative p-2.5 rounded-xl border cursor-pointer transition-colors focus:outline-none focus:ring-2 ${
                budgetGuard.deficitMinor > 0
                  ? 'bg-red-500/10 border-red-500/30 hover:border-red-500/60 focus:ring-red-400/50'
                  : 'bg-emerald-500/10 border-emerald-500/25 hover:border-emerald-500/60 focus:ring-emerald-400/50'
              }`}
            >
              <div
                className={`text-[10px] font-mono uppercase font-bold flex items-center justify-between gap-1 ${
                  budgetGuard.deficitMinor > 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                <span>Safe to Spend Now</span>
                <Info className="w-3.5 h-3.5 shrink-0 opacity-80" />
              </div>
              <div
                className={`text-sm font-mono font-bold flex items-center gap-1 ${
                  budgetGuard.deficitMinor > 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {formatCurrencyMinor(budgetGuard.safeToSpendMinor, currency, { hideZeroDecimals: true })}
                </span>
              </div>
              <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                {budgetGuard.deficitMinor > 0
                  ? `${formatCurrencyMinor(budgetGuard.deficitMinor, currency, { hideZeroDecimals: true })} into return fund`
                  : `${formatCurrencyMinor(budgetGuard.safeDailyCapMinor, currency, { hideZeroDecimals: true })}/day (${budgetGuard.daysRemaining}d left)`}
              </div>
            </div>
          </div>
        )}

        <AnimatePresence>
          {budgetGuard.hasBudget && budgetInfoOpen && (
            <motion.div
              key={budgetInfoOpen}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.15 }}
              className={`p-3.5 rounded-2xl border text-[11px] leading-relaxed space-y-1.5 ${
                budgetInfoOpen === 'reserve'
                  ? 'bg-amber-500/10 border-amber-500/35 text-slate-700 dark:text-slate-200'
                  : 'bg-emerald-500/10 border-emerald-500/35 text-slate-700 dark:text-slate-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`font-heading font-bold text-xs flex items-center gap-1.5 ${
                    budgetInfoOpen === 'reserve'
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {budgetInfoOpen === 'reserve'
                      ? 'Emergency & Return Travel Backup'
                      : 'Your Spendable Trip Allowance'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setBudgetInfoOpen(null)}
                  aria-label="Close budget explanation"
                  className="p-0.5 rounded-full text-slate-500 hover:text-slate-800 dark:hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {budgetInfoOpen === 'reserve' ? (
                <p>
                  Plan your normal trip within{' '}
                  <strong className="font-mono text-emerald-700 dark:text-emerald-300">
                    {formatCurrencyMinor(budgetGuard.safeToSpendMinor, currency, { hideZeroDecimals: true })}
                  </strong>
                  , leaving{' '}
                  <strong className="font-mono text-amber-700 dark:text-amber-300">
                    {formatCurrencyMinor(budgetGuard.returnReserveMinor, currency, { hideZeroDecimals: true })}
                  </strong>{' '}
                  untouched as your backup reserve. If train/cab costs increase or an emergency hits during the trip, you can draw from this buffer without getting stranded returning to {tripState.trip.origin}.
                </p>
              ) : (
                <p>
                  This is the exact money left to travel, stay, eat, and enjoy after deducting your{' '}
                  <strong className="font-mono">
                    {formatCurrencyMinor(budgetGuard.totalSpentMinor, currency, { hideZeroDecimals: true })}
                  </strong>{' '}
                  spent so far and locking{' '}
                  <strong className="font-mono text-amber-700 dark:text-amber-300">
                    {formatCurrencyMinor(budgetGuard.returnReserveMinor, currency, { hideZeroDecimals: true })}
                  </strong>{' '}
                  for return &amp; emergencies ({budgetGuard.daysRemaining} day(s) left ≈{' '}
                  <strong className="font-mono">
                    {formatCurrencyMinor(budgetGuard.safeDailyCapMinor, currency, { hideZeroDecimals: true })}/day
                  </strong>
                  ).
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Search + Category Filter + Live Filtered Total */}
      {activeExpenses.length > 0 && (
        <div className="p-3 sm:p-3.5 rounded-2xl glass-card border border-slate-200/80 dark:border-white/10 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by expense title or payer..."
                className="w-full pl-8 pr-3 py-2 rounded-xl bg-white/80 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs"
              />
            </div>
            <div className="w-full sm:w-auto text-center sm:text-left px-3 py-1.5 rounded-xl bg-coral-500/10 text-coral-600 dark:text-coral-400 font-mono text-xs font-bold tabular-nums">
              Showing: {formatCurrencyMinor(filteredTotalMinor, currency, { hideZeroDecimals: true })} ({filteredExpenses.length})
            </div>
          </div>

          <div className="flex flex-nowrap sm:flex-wrap overflow-x-auto gap-1.5 pb-1 sm:pb-0 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold transition-colors ${
                categoryFilter === 'all'
                  ? 'bg-coral-500 text-white'
                  : 'bg-slate-100 dark:bg-obsidian-800 text-slate-500 hover:text-slate-800 dark:hover:text-white'
              }`}
            >
              All ({activeExpenses.length})
            </button>
            {EXPENSE_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategoryFilter(c.id)}
                className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold transition-colors ${
                  categoryFilter === c.id
                    ? 'bg-coral-500 text-white'
                    : 'bg-slate-100 dark:bg-obsidian-800 text-slate-500 hover:text-slate-800 dark:hover:text-white'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Expense List */}
      {filteredExpenses.length === 0 ? (
        <div className="p-8 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 text-center space-y-3">
          <div className="text-sm font-heading font-bold text-slate-800 dark:text-white">
            {activeExpenses.length === 0 ? 'No expenses logged yet' : 'No matching expenses'}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            {activeExpenses.length === 0
              ? 'Add your first shared hotel booking, dinner, or cab in 3 taps.'
              : 'Clear search or switch category filter to see other expenses.'}
          </p>
          {activeExpenses.length === 0 && !isClosed && (
            <button
              type="button"
              onClick={openAddModal}
              className="px-4 py-2 rounded-xl bg-coral-500 text-white text-xs font-semibold"
            >
              + Add First Expense
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredExpenses.map((exp) => {
            const payer = memberById.get(exp.payerId);
            const participantEntries = Object.entries(exp.split.shares).filter(([, s]) => s > 0);
            const dayLabel = getTripDayLabel(tripState.trip.startDate, exp.date);

            return (
              <div
                key={exp.id}
                className="p-4 rounded-2xl glass-card border border-slate-200/80 dark:border-white/10 shadow-soft space-y-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-mono uppercase font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-obsidian-800 text-slate-600 dark:text-slate-300">
                        {exp.category}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {dayLabel} ({exp.date})
                      </span>
                      {exp.isFixed && (
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-calmBlue-500/15 text-calmBlue-600 dark:text-calmBlue-400 flex items-center gap-1">
                          <Lock className="w-2.5 h-2.5" />
                          Fixed Cost
                        </span>
                      )}
                      {exp.overrideIncluded.length > 0 && (
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center gap-1">
                          <ShieldAlert className="w-2.5 h-2.5" />
                          Admin Override
                        </span>
                      )}
                    </div>

                    <h3 className="text-sm sm:text-base font-heading font-bold text-slate-900 dark:text-white mt-1">
                      {exp.title}
                    </h3>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Paid by <strong className="text-slate-800 dark:text-slate-200">{payer?.displayName ?? 'Member'}</strong> · {exp.split.type === 'equal' ? 'Equal split' : 'Exact split'}
                    </div>
                  </div>

                  <div className="text-right shrink-0 flex items-start gap-2">
                    <div className="text-base sm:text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatCurrencyMinor(exp.amountMinor, currency, { hideZeroDecimals: true })}
                    </div>
                    {!isClosed && (
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(exp)}
                          aria-label={`Edit ${exp.title}`}
                          title="Edit expense & participants"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-coral-500"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={deletingExpenseId === exp.id}
                          onClick={async () => {
                            if (deletingExpenseId) return;
                            setDeletingExpenseId(exp.id);
                            try {
                              await softDeleteExpense(exp.id);
                            } catch {
                              // Error handled cleanly
                            } finally {
                              setDeletingExpenseId(null);
                            }
                          }}
                          aria-label={`Delete ${exp.title}`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 disabled:opacity-40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Participant Shares */}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {participantEntries.map(([mId, share]) => {
                    const m = memberById.get(mId);
                    const isOverridden = exp.overrideIncluded.includes(mId);
                    return (
                      <span
                        key={mId}
                        className={`text-[11px] font-mono px-2 py-0.5 rounded-lg border ${
                          isOverridden
                            ? 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                            : 'bg-slate-50 dark:bg-obsidian-800 border-slate-200/80 dark:border-white/5 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {m?.displayName ?? mId}: {formatCurrencyMinor(share, currency, { hideZeroDecimals: true })}
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 3-Tap Add Expense Modal */}
      <AnimatePresence>
        {showAdd && (
          <ModalPortal>
            <motion.form
              onSubmit={handleSubmit}
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              className="w-full max-w-lg p-5 sm:p-6 rounded-3xl bg-white dark:bg-obsidian-900 border border-slate-200 dark:border-white/10 shadow-2xl space-y-4 relative max-h-[86vh] overflow-y-auto my-auto"
            >
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                aria-label="Close add expense dialog"
                className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>

              <div>
                <h3 className="text-lg font-heading font-bold text-slate-900 dark:text-white">
                  {editingExpenseId ? 'Edit Expense & Participants' : '3-Tap Expense Entry'}
                </h3>
                <p className="text-xs text-slate-400">
                  Deterministic integer-paise splitting · Late-joiner protection active
                </p>
              </div>

              {/* Optional AI NL Quick-Fill (Form Fields Only — User Confirms) */}
              <div className="p-2.5 rounded-2xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200/80 dark:border-white/10 flex gap-2">
                <input
                  type="text"
                  value={nlPrompt}
                  onChange={(e) => setNlPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleQuickFillAI();
                    }
                  }}
                  placeholder={`Quick fill: "${currentMember?.displayName || tripState.members[0]?.displayName || 'Alex'} paid 2400 for dinner in ${tripState.trip.destination || 'Goa'}"`}
                  className="flex-1 bg-transparent text-xs focus:outline-none px-1"
                />
                <button
                  type="button"
                  disabled={nlBusy || !nlPrompt.trim()}
                  onClick={handleQuickFillAI}
                  className="px-3 py-1.5 rounded-xl bg-coral-500/15 hover:bg-coral-500/25 text-coral-600 dark:text-coral-400 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-40"
                >
                  <Wand2 className="w-3 h-3" />
                  <span>{nlBusy ? 'Filling...' : 'Auto-Fill'}</span>
                </button>
              </div>

              {/* Amount & Title */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Amount ({currency})</label>
                  <input
                    autoFocus
                    required
                    type="number"
                    step="0.01"
                    min="0.01"
                    inputMode="decimal"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    placeholder="2400"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-base font-mono font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Expense Title</label>
                  <input
                    required
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Jaipur Dinner"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-sm"
                  />
                </div>
              </div>

              {/* Category Chips */}
              <div>
                <label className="block text-xs font-medium mb-1.5">Category</label>
                <div className="flex flex-wrap gap-1.5">
                  {EXPENSE_CATEGORIES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCategory(c.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${
                        category === c.id
                          ? 'bg-coral-500 text-white border-coral-500'
                          : 'bg-slate-50 dark:bg-obsidian-800 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Payer & Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Who Paid (1 Person)</label>
                  <select
                    value={payerId}
                    onChange={(e) => setPayerId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-sm"
                  >
                    {tripState.members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName} ({m.role})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Expense Date</label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => handleDateChange(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-mono"
                  />
                </div>
              </div>

              {/* Fixed Up-Front Cost & Split Type */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isFixed}
                    onChange={(e) => handleFixedToggle(e.target.checked)}
                    className="accent-coral-500 w-4 h-4"
                  />
                  <span>Inherent / Fixed up-front cost (hotel, cab, tickets)</span>
                </label>

                <div className="flex p-0.5 rounded-xl bg-slate-100 dark:bg-obsidian-800 text-xs">
                  <button
                    type="button"
                    onClick={() => setSplitType('equal')}
                    className={`px-3 py-1 rounded-lg font-semibold ${
                      splitType === 'equal' ? 'bg-coral-500 text-white' : 'text-slate-500'
                    }`}
                  >
                    Equal
                  </button>
                  <button
                    type="button"
                    onClick={() => setSplitType('exact')}
                    className={`px-3 py-1 rounded-lg font-semibold ${
                      splitType === 'exact' ? 'bg-coral-500 text-white' : 'text-slate-500'
                    }`}
                  >
                    Exact
                  </button>
                </div>
              </div>

              {/* Participants with Late-Joiner / Early-Leaver Reason Chips */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    Split Among ({selectedIds.length} selected)
                  </span>
                  {splitType === 'exact' && amountMinor > 0 && (
                    <span
                      className={`font-mono font-bold ${
                        exactCheck.remainingMinor === 0 ? 'text-emerald-500' : 'text-coral-500'
                      }`}
                    >
                      Remaining: {formatCurrencyMinor(exactCheck.remainingMinor, currency)}
                    </span>
                  )}
                </div>

                <div className="space-y-1.5">
                  {tripState.members.map((m) => {
                    const exclusion = getMemberExclusionReason(m, date);
                    const eligibleByDate = !exclusion;
                    const checked = selectedIds.includes(m.id);
                    const lockedForMember = !eligibleByDate && !isFixed && !isCurrentUserAdmin;

                    return (
                      <div
                        key={m.id}
                        className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                          checked
                            ? 'bg-coral-500/5 border-coral-500/30'
                            : 'bg-slate-50 dark:bg-obsidian-800 border-slate-200/70 dark:border-white/5'
                        }`}
                      >
                        <button
                          type="button"
                          aria-pressed={checked}
                          disabled={lockedForMember}
                          onClick={() => toggleParticipant(m.id, eligibleByDate)}
                          className="flex items-center gap-2 text-left flex-1 disabled:opacity-55"
                        >
                          <span
                            aria-hidden="true"
                            className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                              checked
                                ? 'bg-coral-500 border-coral-500 text-white'
                                : 'bg-white dark:bg-obsidian-900 border-slate-300 dark:border-white/25'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                          <div>
                            <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                              <span>{m.displayName}</span>
                              {!eligibleByDate && !isFixed && checked && (
                                <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300">
                                  Admin Override
                                </span>
                              )}
                            </div>
                            {exclusion && !isFixed && (
                              <div className="text-[10px] font-mono text-slate-400">
                                {exclusion}
                                {!isCurrentUserAdmin && ' (Admin required to override)'}
                              </div>
                            )}
                          </div>
                        </button>

                        {splitType === 'exact' && checked && (
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={exactMajor[m.id] ?? ''}
                            onChange={(e) =>
                              setExactMajor((prev) => ({ ...prev, [m.id]: e.target.value }))
                            }
                            placeholder="0.00"
                            className="w-24 px-2 py-1 rounded-lg bg-white dark:bg-obsidian-900 border border-slate-200 dark:border-white/15 text-xs font-mono text-right"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {formError && (
                <div className="text-xs text-red-600 dark:text-red-400 bg-red-500/10 px-3 py-2 rounded-xl">
                  {formError}
                </div>
              )}

              <button
                type="submit"
                disabled={submittingExpense}
                className="w-full py-3 rounded-xl bg-coral-500 hover:bg-coral-600 disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold shadow-glow-coral flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-4 h-4" />
                <span>
                  {submittingExpense
                    ? 'Saving...'
                    : editingExpenseId
                    ? 'Update Expense'
                    : 'Save Expense'}
                </span>
              </button>
            </motion.form>
          </ModalPortal>
        )}
      </AnimatePresence>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Lock,
  QrCode,
  Scale,
  Share2,
  Sparkles,
  Trash2,
  Unlock,
  Wallet,
  X,
} from 'lucide-react';
import { useTrip } from '../../context/TripContext';
import { formatCurrencyMinor, MAX_AMOUNT_MINOR, toMinorUnits } from '../../engine';
import { sanitizeUpiVpa } from '../../utils/sanitize';
import { ModalPortal } from '../ui/ModalPortal';

export const SettleTab: React.FC = () => {
  const {
    tripState,
    balances,
    settlementsPlan,
    invariants,
    isCurrentUserAdmin,
    toggleTripStatus,
    recordPayment,
    deleteSettlement,
    setActiveTab,
  } = useTrip();

  const [upiModal, setUpiModal] = useState<{
    fromId: string;
    toId: string;
    fromName: string;
    toName: string;
    toVpa?: string;
    toQrDataUrl?: string;
    amountMinor: number;
  } | null>(null);
  const [partialModal, setPartialModal] = useState<{
    fromId: string;
    toId: string;
    fromName: string;
    toName: string;
    maxMinor: number;
    amountStr: string;
    note: string;
    error: string | null;
  } | null>(null);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [copiedAmount, setCopiedAmount] = useState(false);
  const [copiedPlan, setCopiedPlan] = useState(false);
  const [submittingPaymentKey, setSubmittingPaymentKey] = useState<string | null>(null);
  const [deletingPaymentId, setDeletingPaymentId] = useState<string | null>(null);
  const copyTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  useEffect(() => {
    return () => {
      copyTimersRef.current.forEach((t) => clearTimeout(t));
      copyTimersRef.current = [];
    };
  }, []);

  if (!tripState) return null;

  const isClosed = tripState.trip.status === 'closed';
  const currency = tripState.trip.baseCurrency || 'INR';
  const memberById = new Map(tripState.members.map((m) => [m.id, m]));
  const balById = new Map(balances.map((b) => [b.memberId, b]));
  const solverLabel =
    invariants.solverUsed === 'none'
      ? 'Settled (0 transfers)'
      : invariants.solverUsed === 'exact-bitmask-dp'
      ? 'Exact Bitmask DP'
      : 'Greedy Fallback';

  const safeCopy = async (text: string, onDone: () => void) => {
    try {
      if (!navigator.clipboard?.writeText) return;
      await navigator.clipboard.writeText(text);
      onDone();
    } catch {
      // Clipboard unavailable or denied
    }
  };

  const trackResetTimer = (fn: () => void, ms: number) => {
    const t = setTimeout(fn, ms);
    copyTimersRef.current.push(t);
  };

  const buildUpiUrl = (vpa: string, name: string, amountMinor: number, includeAmount = true) => {
    const safeVpa = sanitizeUpiVpa(vpa);
    if (!safeVpa) return null;
    const am = (amountMinor / 100).toFixed(2);
    const note = Array.from(`ClearTrip ${tripState.trip.name}`).slice(0, 50).join('');
    const pairs: Array<[string, string]> = [
      ['pa', safeVpa],
      ['pn', name.trim() || 'Traveler'],
      ...(includeAmount ? ([['am', am]] as Array<[string, string]>) : []),
      ['cu', 'INR'],
      ['tn', note],
    ];
    return `upi://pay?${pairs
      .map(([k, val]) => `${k}=${k === 'pa' ? val : encodeURIComponent(val)}`)
      .join('&')}`;
  };

  const copySettlementPlanText = () => {
    const lines: string[] = [
      `*${tripState.trip.name}* — Settlement Plan`,
      `Status: ${tripState.trip.status.toUpperCase()}`,
      '',
    ];
    if (settlementsPlan.length === 0) {
      lines.push('Everyone is settled up! 0 transfers remaining.');
    } else {
      lines.push(`*Minimised Transfers (${settlementsPlan.length}):*`);
      settlementsPlan.forEach((t, i) => {
        const f = memberById.get(t.fromId)?.displayName ?? 'Member';
        const to = memberById.get(t.toId)?.displayName ?? 'Member';
        const amt = formatCurrencyMinor(t.amountMinor, currency, { hideZeroDecimals: true });
        const vpa = memberById.get(t.toId)?.upiVpa;
        lines.push(`${i + 1}. ${f} → ${to}: *${amt}*${vpa ? ` (UPI: ${vpa})` : ''}`);
      });
    }
    lines.push('', `Open trip: ${window.location.origin}/?join=${tripState.trip.joinCode}`);
    void safeCopy(lines.join('\n'), () => {
      setCopiedPlan(true);
      trackResetTimer(() => setCopiedPlan(false), 2000);
    });
  };

  return (
    <div className="space-y-5 pb-4">
      {/* Header + Close/Reopen Control */}
      <div className="p-4 sm:p-5 rounded-3xl glass-card ambient-glow-card border border-slate-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-coral-500" />
            <h2 className="text-lg font-heading font-bold text-slate-900 dark:text-white">
              Net Balances &amp; Minimal Settlement
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Running Net = Paid − Consumed + Settled Paid − Settled Received · Solver: {solverLabel}
          </p>
        </div>

        {isCurrentUserAdmin && (
          <motion.button
            whileTap={{ scale: 0.95 }}
            type="button"
            onClick={async () => {
              const wasOpen = tripState.trip.status === 'open';
              try {
                const toggled = await toggleTripStatus();
                if (wasOpen && toggled) setActiveTab('summary');
              } catch {
                // Handled gracefully
              }
            }}
            className={`w-full sm:w-auto px-4 py-2.5 rounded-2xl text-xs font-semibold flex items-center justify-center gap-1.5 min-h-[42px] shrink-0 ${
              tripState.trip.status === 'open'
                ? 'bg-coral-500 hover:bg-coral-600 text-white shadow-glow-coral'
                : 'bg-slate-800 hover:bg-slate-900 text-white dark:bg-white dark:text-obsidian-950'
            }`}
          >
            {tripState.trip.status === 'open' ? (
              <>
                <Lock className="w-3.5 h-3.5" />
                <span>Close Trip</span>
              </>
            ) : (
              <>
                <Unlock className="w-3.5 h-3.5" />
                <span>Reopen Trip</span>
              </>
            )}
          </motion.button>
        )}
      </div>

      {/* Live Net Standings Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {tripState.members.map((m) => {
          const bal = balById.get(m.id);
          const net = bal?.netMinor ?? 0;
          const isPositive = net > 0;
          const isNegative = net < 0;

          return (
            <div
              key={m.id}
              className="p-4 rounded-2xl glass-card border border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-3 shadow-soft"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center text-white font-heading font-bold text-xs shrink-0"
                  style={{ backgroundColor: m.colorToken }}
                >
                  {m.displayName.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-heading font-bold text-slate-900 dark:text-white truncate">
                    {m.displayName}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    Paid {formatCurrencyMinor(bal?.paidMinor ?? 0, currency, { hideZeroDecimals: true })} · Used{' '}
                    {formatCurrencyMinor(bal?.consumedMinor ?? 0, currency, { hideZeroDecimals: true })}
                    {bal && (bal.settledPaidMinor > 0 || bal.settledReceivedMinor > 0) && (
                      <span>
                        {' '}
                        · Settled{' '}
                        {bal.settledPaidMinor > 0
                          ? `-${formatCurrencyMinor(bal.settledPaidMinor, currency, { hideZeroDecimals: true })}`
                          : ''}
                        {bal.settledPaidMinor > 0 && bal.settledReceivedMinor > 0 ? '/' : ''}
                        {bal.settledReceivedMinor > 0
                          ? `+${formatCurrencyMinor(bal.settledReceivedMinor, currency, { hideZeroDecimals: true })}`
                          : ''}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="text-right shrink-0">
                <div
                  className={`inline-flex items-center gap-1 text-base font-mono font-bold tabular-nums ${
                    isPositive
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : isNegative
                      ? 'text-coral-600 dark:text-coral-400'
                      : 'text-slate-500'
                  }`}
                >
                  {isPositive && <ArrowDownLeft className="w-4 h-4" />}
                  {isNegative && <ArrowUpRight className="w-4 h-4" />}
                  {net === 0 && <CheckCircle2 className="w-4 h-4 text-emerald-500" />}
                  <span>
                    {formatCurrencyMinor(net, currency, {
                      showSign: true,
                      hideZeroDecimals: true,
                    })}
                  </span>
                </div>
                <div className="text-[10px] font-mono text-slate-400">
                  {isPositive ? 'is owed' : isNegative ? 'owes' : 'settled'}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Minimised Settlement Plan */}
      <div className="p-5 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-heading font-bold text-slate-900 dark:text-white">
              Minimised Settlement Transfers ({settlementsPlan.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Exact Bitmask DP simplifies circular debt chains into the fewest transfers.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {invariants.paymentsSaved > 0 && (
              <span className="text-[10px] font-mono font-bold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                Saved {invariants.paymentsSaved} payment(s) vs greedy
              </span>
            )}
            <button
              type="button"
              onClick={copySettlementPlanText}
              className="px-2.5 py-1 rounded-xl bg-white/90 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 hover:border-coral-400 text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1"
            >
              {copiedPlan ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Share2 className="w-3.5 h-3.5 text-coral-500" />}
              <span>{copiedPlan ? 'Copied for WhatsApp!' : 'Copy Plan'}</span>
            </button>
          </div>
        </div>

        {settlementsPlan.length === 0 ? (
          <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Everyone is completely settled! Zero transfers remaining.</span>
          </div>
        ) : (
          <div className="space-y-2">
            {settlementsPlan.map((t, idx) => {
              const fromM = memberById.get(t.fromId);
              const toM = memberById.get(t.toId);
              return (
                <div
                  key={`${t.fromId}-${t.toId}-${idx}`}
                  className="p-3.5 rounded-2xl bg-white/85 dark:bg-obsidian-800/85 border border-slate-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="text-xs sm:text-sm flex flex-wrap items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-lg bg-coral-500/15 text-coral-600 dark:text-coral-400 font-semibold">
                      {fromM?.displayName ?? 'Member'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                    <span className="px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold">
                      {toM?.displayName ?? 'Member'}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white ml-1">
                      {formatCurrencyMinor(t.amountMinor, currency, { hideZeroDecimals: true })}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {currency === 'INR' && (
                      <button
                        type="button"
                        onClick={() => {
                          setUpiModal({
                            fromId: t.fromId,
                            toId: t.toId,
                            fromName: fromM?.displayName ?? 'Member',
                            toName: toM?.displayName ?? 'Member',
                            toVpa: toM?.upiVpa,
                            toQrDataUrl: toM?.upiQrDataUrl,
                            amountMinor: t.amountMinor,
                          });
                        }}
                        className="px-3 py-1.5 rounded-xl bg-calmBlue-500/10 hover:bg-calmBlue-500/20 text-calmBlue-600 dark:text-calmBlue-400 text-xs font-semibold flex items-center gap-1 min-h-[36px]"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        <span>{toM?.upiQrDataUrl ? 'UPI QR' : 'UPI Pay'}</span>
                      </button>
                    )}

                    {!isClosed && (
                      <button
                        type="button"
                        onClick={() =>
                          setPartialModal({
                            fromId: t.fromId,
                            toId: t.toId,
                            fromName: fromM?.displayName ?? 'Member',
                            toName: toM?.displayName ?? 'Member',
                            maxMinor: t.amountMinor,
                            amountStr: String(Number((t.amountMinor / 100).toFixed(2))),
                            note: 'Partial settlement (Cash/UPI)',
                            error: null,
                          })
                        }
                        className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-obsidian-800 hover:border-coral-400 border border-slate-200/80 dark:border-white/10 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-1 min-h-[36px]"
                      >
                        <Wallet className="w-3.5 h-3.5 text-coral-500" />
                        <span>Custom / Partial</span>
                      </button>
                    )}

                    {!isClosed && (
                      <button
                        type="button"
                        disabled={submittingPaymentKey !== null}
                        onClick={async () => {
                          const key = `${t.fromId}->${t.toId}`;
                          setSubmittingPaymentKey(key);
                          try {
                            await recordPayment(t.fromId, t.toId, t.amountMinor, 'Marked settled');
                          } catch {
                            // Handled gracefully
                          } finally {
                            setSubmittingPaymentKey(null);
                          }
                        }}
                        className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1 min-h-[36px]"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{submittingPaymentKey === `${t.fromId}->${t.toId}` ? 'Saving...' : 'Mark Paid'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Recorded Payments History */}
      {tripState.settlements.length > 0 && (
        <div className="p-4 sm:p-5 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 space-y-2.5">
          <div className="text-xs font-heading font-bold text-slate-800 dark:text-white">
            Recorded Settlement Payments ({tripState.settlements.length})
          </div>
          <div className="space-y-1.5">
            {tripState.settlements.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20"
              >
                <span>
                  <strong>{memberById.get(s.fromId)?.displayName}</strong> →{' '}
                  <strong>{memberById.get(s.toId)?.displayName}</strong>{' '}
                  <span className="text-slate-500">({s.note || 'Settled'})</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                    {formatCurrencyMinor(s.amountMinor, currency, { hideZeroDecimals: true })}
                  </span>
                  {isCurrentUserAdmin && !isClosed && (
                    <button
                      type="button"
                      disabled={deletingPaymentId === s.id}
                      onClick={async () => {
                        if (deletingPaymentId) return;
                        setDeletingPaymentId(s.id);
                        try {
                          await deleteSettlement(s.id);
                        } catch {
                          // Handled gracefully
                        } finally {
                          setDeletingPaymentId(null);
                        }
                      }}
                      aria-label="Remove recorded payment"
                      title="Remove recorded payment"
                      className="p-1 rounded-lg text-slate-400 hover:text-red-500 disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Ask SplitBot Shortcut */}
      <div className="p-4 rounded-2xl glass-card border border-coral-500/20 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <Sparkles className="w-4 h-4 text-coral-500 shrink-0" />
          <span>Need SplitBot to explain why someone owes less or owes from a specific date?</span>
        </div>
        <button
          type="button"
          onClick={() => setActiveTab('splitbot')}
          className="px-3.5 py-2 rounded-xl bg-coral-500 hover:bg-coral-600 text-white text-xs font-semibold flex items-center gap-1"
        >
          <span>Ask SplitBot</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* UPI Deep-Link Modal */}
      <AnimatePresence>
        {upiModal && (() => {
          const liveTo = memberById.get(upiModal.toId);
          const liveTransfer = settlementsPlan.find(
            (s) => s.fromId === upiModal.fromId && s.toId === upiModal.toId
          );
          const resolvedToName = liveTo?.displayName ?? upiModal.toName;
          const resolvedToVpa = liveTo?.upiVpa ?? upiModal.toVpa;
          const resolvedToQr = liveTo?.upiQrDataUrl ?? upiModal.toQrDataUrl;
          const hasLiveTransfer = Boolean(liveTransfer && liveTransfer.amountMinor > 0);
          const resolvedAmountMinor = liveTransfer?.amountMinor ?? upiModal.amountMinor;
          return (
          <ModalPortal>
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-sm p-6 rounded-3xl bg-white dark:bg-obsidian-900 border border-slate-200 dark:border-white/10 shadow-2xl space-y-4 relative text-center my-auto"
            >
              <button
                type="button"
                onClick={() => setUpiModal(null)}
                aria-label="Close UPI payment dialog"
                className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>

              <h3 className="text-base font-heading font-bold text-slate-900 dark:text-white">
                Pay {resolvedToName} via UPI
              </h3>
              <div className="flex items-center justify-center gap-2">
                <div className="text-2xl font-mono font-bold text-coral-500">
                  {formatCurrencyMinor(resolvedAmountMinor, currency)}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void safeCopy((resolvedAmountMinor / 100).toFixed(2), () => {
                      setCopiedAmount(true);
                      trackResetTimer(() => setCopiedAmount(false), 1800);
                    });
                  }}
                  className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-[10px] font-mono font-bold flex items-center gap-1 hover:text-coral-500"
                >
                  {copiedAmount ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedAmount ? 'Copied' : 'Copy Amt'}</span>
                </button>
              </div>

              {resolvedToQr ? (
                <div className="space-y-1.5">
                  <div className="p-3 rounded-2xl bg-white border border-slate-200 inline-flex flex-col items-center gap-1.5 mx-auto shadow-sm">
                    <img
                      src={resolvedToQr}
                      alt={`${resolvedToName} UPI QR code`}
                      className="w-48 h-48 object-contain rounded-lg"
                    />
                    <span className="text-[10px] font-mono text-slate-500">
                      Scan with GPay / PhonePe / Paytm
                    </span>
                  </div>
                  {resolvedAmountMinor > 200_000 && (
                    <p className="text-[10px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 px-2.5 py-1.5 rounded-xl">
                      Note: NPCI caps phone gallery QR scans at ₹2,000. For {formatCurrencyMinor(resolvedAmountMinor, currency)}, scan from another screen or Copy UPI ID + Amount.
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-slate-400 bg-slate-50 dark:bg-obsidian-800 px-3 py-2 rounded-xl border border-slate-200/70 dark:border-white/10">
                  No custom QR uploaded — {resolvedToName} can upload their UPI QR image in the Crew tab.
                </p>
              )}

              {resolvedToVpa ? (
                <>
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-2 text-xs font-mono">
                    <span className="truncate text-slate-700 dark:text-slate-200">
                      VPA: {resolvedToVpa}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void safeCopy(resolvedToVpa, () => {
                          setCopiedUpi(true);
                          trackResetTimer(() => setCopiedUpi(false), 1800);
                        });
                      }}
                      className="px-2 py-1 rounded-lg bg-white dark:bg-obsidian-900 border border-slate-200 dark:border-white/10 text-[10px] font-bold flex items-center gap-1 shrink-0 hover:text-coral-500"
                    >
                      {copiedUpi ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedUpi ? 'Copied' : 'Copy UPI'}</span>
                    </button>
                  </div>

                  {buildUpiUrl(resolvedToVpa, resolvedToName, resolvedAmountMinor, true) && (
                    <div className="space-y-1.5">
                      <a
                        href={buildUpiUrl(resolvedToVpa, resolvedToName, resolvedAmountMinor, true)!}
                        className="w-full py-3 rounded-xl bg-coral-500 hover:bg-coral-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <ExternalLink className="w-4 h-4" />
                        <span>Open UPI App ({formatCurrencyMinor(resolvedAmountMinor, currency, { hideZeroDecimals: true })})</span>
                      </a>
                      <a
                        href={buildUpiUrl(resolvedToVpa, resolvedToName, resolvedAmountMinor, false)!}
                        className="block text-[10px] font-mono text-calmBlue-600 dark:text-calmBlue-400 hover:underline"
                      >
                        P2P bank limit error? Open UPI app without pre-filled amount →
                      </a>
                    </div>
                  )}
                </>
              ) : (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-700 dark:text-amber-300 space-y-2">
                  <div>{resolvedToName} has not added a UPI ID yet.</div>
                  <button
                    type="button"
                    onClick={() => {
                      setUpiModal(null);
                      setActiveTab('crew');
                    }}
                    className="px-3 py-1 rounded-lg bg-white dark:bg-obsidian-900 border border-amber-500/30 text-[11px] font-semibold"
                  >
                    Add UPI ID in Crew Tab →
                  </button>
                </div>
              )}

              {!isClosed && hasLiveTransfer && (
                <button
                  type="button"
                  disabled={submittingPaymentKey !== null}
                  onClick={async () => {
                    setSubmittingPaymentKey('modal');
                    try {
                      await recordPayment(upiModal.fromId, upiModal.toId, resolvedAmountMinor, 'Paid via UPI');
                      setUpiModal(null);
                    } catch {
                      // Handled gracefully
                    } finally {
                      setSubmittingPaymentKey(null);
                    }
                  }}
                  className="w-full py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold"
                >
                  {submittingPaymentKey === 'modal' ? 'Recording...' : 'Confirm Payment Manually'}
                </button>
              )}
              {!hasLiveTransfer && (
                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
                  This transfer is already settled — no pending balance remains.
                </div>
              )}
              <p className="text-[10px] text-slate-400">
                Mobile browsers launch your UPI app; on desktop, copy the UPI ID or scan QR from your phone, then confirm manually.
              </p>
            </motion.div>
          </ModalPortal>
          );
        })()}
      </AnimatePresence>

      {/* Custom / Partial Payment Modal */}
      <AnimatePresence>
        {partialModal && (
          <ModalPortal>
            <motion.form
              onSubmit={async (e) => {
                e.preventDefault();
                if (submittingPaymentKey) return;
                const rawMajor = Number(partialModal.amountStr);
                const minor = toMinorUnits(rawMajor);
                if (!Number.isFinite(rawMajor) || !Number.isInteger(minor) || minor <= 0) {
                  setPartialModal((prev) =>
                    prev ? { ...prev, error: 'Enter a valid positive amount.' } : null
                  );
                  return;
                }
                if (minor > MAX_AMOUNT_MINOR) {
                  setPartialModal((prev) =>
                    prev ? { ...prev, error: 'Amount exceeds single-payment safety limit.' } : null
                  );
                  return;
                }
                setSubmittingPaymentKey('partial');
                try {
                  await recordPayment(
                    partialModal.fromId,
                    partialModal.toId,
                    minor,
                    partialModal.note || 'Partial settlement'
                  );
                  setPartialModal(null);
                } catch {
                  setPartialModal((prev) =>
                    prev ? { ...prev, error: 'Could not record payment. Please retry.' } : null
                  );
                } finally {
                  setSubmittingPaymentKey(null);
                }
              }}
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-sm p-6 rounded-3xl bg-white dark:bg-obsidian-900 border border-slate-200 dark:border-white/10 shadow-2xl space-y-4 relative my-auto"
            >
              <button
                type="button"
                onClick={() => setPartialModal(null)}
                aria-label="Close partial payment dialog"
                className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>

              <div>
                <h3 className="text-base font-heading font-bold text-slate-900 dark:text-white">
                  Record Partial / Custom Payment
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {partialModal.fromName} → {partialModal.toName} (Suggested:{' '}
                  {formatCurrencyMinor(partialModal.maxMinor, currency, { hideZeroDecimals: true })})
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Amount Paid ({currency})</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={partialModal.amountStr}
                  onChange={(e) =>
                    setPartialModal((prev) =>
                      prev ? { ...prev, amountStr: e.target.value, error: null } : null
                    )
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-base font-mono font-bold"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium">Method / Note</label>
                <div className="flex flex-wrap gap-1.5">
                  {['UPI', 'Cash', 'Bank Transfer'].map((method) => (
                    <button
                      key={method}
                      type="button"
                      onClick={() =>
                        setPartialModal((prev) =>
                          prev ? { ...prev, note: `Paid via ${method}` } : null
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border ${
                        partialModal.note === `Paid via ${method}`
                          ? 'bg-coral-500 text-white border-coral-500'
                          : 'bg-slate-50 dark:bg-obsidian-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/10'
                      }`}
                    >
                      {method}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  maxLength={120}
                  value={partialModal.note}
                  onChange={(e) =>
                    setPartialModal((prev) => (prev ? { ...prev, note: e.target.value } : null))
                  }
                  placeholder="Optional payment note"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs"
                />
              </div>

              {partialModal.error && (
                <div className="text-xs text-red-600 dark:text-red-400 bg-red-500/10 px-3 py-2 rounded-xl">
                  {partialModal.error}
                </div>
              )}

              <button
                type="submit"
                disabled={submittingPaymentKey !== null}
                className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-60 text-white text-xs font-semibold"
              >
                {submittingPaymentKey === 'partial' ? 'Saving...' : 'Save Payment'}
              </button>
            </motion.form>
          </ModalPortal>
        )}
      </AnimatePresence>
    </div>
  );
};

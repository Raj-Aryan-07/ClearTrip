import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  Copy,
  Link2,
  QrCode,
  Shield,
  Trash2,
  Upload,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { useTrip } from '../../context/TripContext';
import { formatCurrencyMinor, formatLocalDate, getTripDayLabel } from '../../engine';
import { formatFirebaseError } from '../../data/firebase';
import { sanitizeUpiVpa } from '../../utils/sanitize';

export const CrewTab: React.FC = () => {
  const {
    tripState,
    currentMember,
    isCurrentUserAdmin,
    balances,
    totalTripMinor,
    switchDemoPersona,
    addPlaceholderMember,
    markMemberLeft,
    rejoinMember,
    toggleAdminRole,
    removeMember,
    updateMemberUpi,
  } = useTrip();

  const [newName, setNewName] = useState('');
  const [newJoinDate, setNewJoinDate] = useState(formatLocalDate());
  const tripStart = tripState?.trip.startDate || '';
  useEffect(() => {
    const today = formatLocalDate();
    const clamped = tripStart && tripStart > today ? tripStart : today;
    setNewJoinDate((prev) => (!prev || (tripStart && prev < tripStart) ? clamped : prev));
  }, [tripState?.trip.id, tripStart]);
  const [newUpi, setNewUpi] = useState('');
  const [copiedWhich, setCopiedWhich] = useState<'code' | 'link' | null>(null);
  const [editingUpiId, setEditingUpiId] = useState<string | null>(null);
  const [upiDraft, setUpiDraft] = useState('');
  const [upiError, setUpiError] = useState<string | null>(null);
  const [savingUpiId, setSavingUpiId] = useState<string | null>(null);
  const [uploadingQrId, setUploadingQrId] = useState<string | null>(null);
  const [qrUploadError, setQrUploadError] = useState<string | null>(null);
  const [actionDates, setActionDates] = useState<Record<string, string>>({});
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [addingMember, setAddingMember] = useState(false);
  const [addMemberError, setAddMemberError] = useState<string | null>(null);

  if (!tripState) return null;

  const compressQrFileToDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const normalizedType =
        file.type === 'image/jpg'
          ? 'image/jpeg'
          : file.type ||
            (/\.(jpe?g)$/i.test(file.name)
              ? 'image/jpeg'
              : /\.webp$/i.test(file.name)
              ? 'image/webp'
              : /\.png$/i.test(file.name)
              ? 'image/png'
              : '');
      const allowedTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
      if (!allowedTypes.has(normalizedType)) {
        reject(new Error('Only PNG, JPEG, or WebP images are allowed.'));
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        reject(new Error('QR image must be 5 MB or smaller.'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read image file.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image file.'));
        img.onload = () => {
          const maxBytes = 135_000;
          const sides = [480, 360, 280];
          for (const maxSide of sides) {
            const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
            const w = Math.max(1, Math.round((img.width || maxSide) * scale));
            const h = Math.max(1, Math.round((img.height || maxSide) * scale));
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              reject(new Error('Canvas unavailable.'));
              return;
            }
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, w, h);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, w, h);

            const candidates = [
              canvas.toDataURL('image/png'),
              canvas.toDataURL('image/webp', 0.85),
              canvas.toDataURL('image/webp', 0.7),
              canvas.toDataURL('image/jpeg', 0.86),
              canvas.toDataURL('image/jpeg', 0.72),
              canvas.toDataURL('image/jpeg', 0.56),
            ];
            const fit = candidates.find((c) => c.length <= maxBytes);
            if (fit) {
              resolve(fit);
              return;
            }
          }
          reject(new Error('QR image is still too large after compression. Try a cropped QR screenshot.'));
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });

  const isClosed = tripState.trip.status === 'closed';
  const isDemoTrip = tripState.trip.id === 'demo-rajasthan-2026';
  const shareUrl = `${window.location.origin}/?join=${tripState.trip.joinCode}`;

  const copyShare = async (text: string, which: 'code' | 'link') => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedWhich(which);
      setTimeout(() => setCopiedWhich(null), 2000);
    } catch {
      // Clipboard restricted
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addingMember) return;
    const cleanName = newName.trim();
    if (!cleanName) {
      setAddMemberError('Enter a member display name.');
      return;
    }
    if (
      tripState.members.some(
        (m) => m.displayName.trim().toLowerCase() === cleanName.toLowerCase()
      )
    ) {
      setAddMemberError(`"${cleanName}" is already in this trip — use unique initials.`);
      return;
    }
    if (newUpi.trim() && !sanitizeUpiVpa(newUpi)) {
      setAddMemberError('Enter a valid UPI ID (e.g. neha@upi) without spaces.');
      return;
    }
    setAddMemberError(null);
    setAddingMember(true);
    try {
      await addPlaceholderMember(cleanName, newJoinDate, newUpi);
      setNewName('');
      setNewUpi('');
    } catch (err) {
      setAddMemberError(formatFirebaseError(err));
    } finally {
      setAddingMember(false);
    }
  };

  return (
    <div className="space-y-5 pb-4">
      {/* Header + Share Invite */}
      <div className="p-4 sm:p-5 rounded-3xl glass-card ambient-glow-card border border-slate-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-coral-500" />
            <h2 className="text-lg font-heading font-bold text-slate-900 dark:text-white">
              Crew &amp; Membership Windows ({tripState.members.length})
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Track exact join/leave periods, Admin roles, UPI IDs, and trip invite links.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => copyShare(tripState.trip.joinCode, 'code')}
            className="px-3 py-2 rounded-xl bg-coral-500/10 hover:bg-coral-500/20 text-coral-600 dark:text-coral-400 border border-coral-500/25 font-mono text-xs font-bold flex items-center gap-1.5 min-h-[40px]"
          >
            <span>Code: {tripState.trip.joinCode}</span>
            {copiedWhich === 'code' ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => copyShare(shareUrl, 'link')}
            className="px-3 py-2 rounded-xl bg-white/90 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 hover:border-coral-400 text-xs font-semibold flex items-center gap-1.5 min-h-[40px]"
          >
            <Link2 className="w-3.5 h-3.5 text-coral-500" />
            <span>{copiedWhich === 'link' ? 'Link Copied!' : 'Copy Invite Link'}</span>
          </button>
        </div>
      </div>

      {qrUploadError && (
        <div className="px-3.5 py-2.5 rounded-2xl bg-red-500/10 border border-red-500/25 text-xs text-red-600 dark:text-red-400">
          {qrUploadError}
        </div>
      )}

      {/* Active Identity & Quick Demo Switcher */}
      <div className="p-4 rounded-2xl glass-card border border-coral-500/25 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-coral-500/15 text-coral-500 flex items-center justify-center shrink-0">
            <Shield className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-heading font-bold text-slate-900 dark:text-white">
              {isDemoTrip ? 'Demo Persona:' : 'Active Trip Member:'}{' '}
              {currentMember?.displayName ?? 'Guest'}{' '}
              <span className="ml-1 text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-coral-500/15 text-coral-600 dark:text-coral-400">
                {isCurrentUserAdmin ? 'Trip Admin' : 'Member'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {isDemoTrip
                ? 'Demo sandbox: switch between Aman, Riya, Karan, and Neha to preview Admin vs Member views.'
                : isCurrentUserAdmin
                ? 'You are Trip Admin: you can manage members, overrides, budget, settings, and close the trip.'
                : 'Member view: you can add stops, log expenses, and record settlements.'}
            </p>
          </div>
        </div>

        {isDemoTrip && (
          <div className="flex flex-wrap gap-1.5">
          {tripState.members.map((m) => {
            const active = m.id === currentMember?.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => switchDemoPersona(m.id)}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-mono font-semibold border transition-all ${
                  active
                    ? 'bg-coral-500 text-white border-coral-500 shadow-sm'
                    : 'bg-white/80 dark:bg-obsidian-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/10 hover:border-coral-400'
                }`}
              >
                {m.displayName}
                {m.role === 'admin' ? ' ★' : ''}
              </button>
            );
          })}
        </div>
        )}
      </div>

      {/* Member Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {tripState.members.map((m) => {
          const activeLabel = m.periods
            .map((p) => {
              const fromDay = getTripDayLabel(tripState.trip.startDate, p.from);
              if (!p.to) return `${fromDay} (${p.from}) → Active`;
              const toDay = getTripDayLabel(tripState.trip.startDate, p.to);
              return `${fromDay} → ${toDay} (${p.to})`;
            })
            .join(' · ');

          const lastPeriod = m.periods[m.periods.length - 1];
          const minActionDate = m.isActive
            ? lastPeriod?.from || tripState.trip.startDate
            : lastPeriod?.to || tripState.trip.startDate;
          const todayDate = formatLocalDate();
          const defaultMemberDate = todayDate >= minActionDate ? todayDate : minActionDate;
          const memberDate =
            actionDates[m.id] && actionDates[m.id] >= minActionDate
              ? actionDates[m.id]
              : defaultMemberDate;

          return (
            <div
              key={m.id}
              className="p-4 rounded-2xl glass-card border border-slate-200/80 dark:border-white/10 shadow-soft space-y-3"
            >
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className="w-10 h-10 rounded-2xl flex items-center justify-center text-white font-heading font-bold text-sm shrink-0 shadow-sm"
                  style={{ backgroundColor: m.colorToken }}
                >
                  {m.displayName.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-heading font-bold text-slate-900 dark:text-white truncate">
                      {m.displayName}
                    </span>
                    <span
                      className={`text-[9px] font-mono font-bold uppercase px-2 py-0.5 rounded-full ${
                        m.role === 'admin'
                          ? 'bg-coral-500/15 text-coral-600 dark:text-coral-400'
                          : 'bg-slate-100 dark:bg-obsidian-800 text-slate-500'
                      }`}
                    >
                      {m.role}
                    </span>
                    {!m.isActive && (
                      <span className="text-[9px] font-mono font-bold uppercase px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
                        Left
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                    {activeLabel}
                  </div>
                  {(() => {
                    const bal = balances.find((b) => b.memberId === m.id);
                    const paid = bal?.paidMinor ?? 0;
                    const used = bal?.consumedMinor ?? 0;
                    const pct = totalTripMinor > 0 ? Math.min(100, Math.round((paid / totalTripMinor) * 100)) : 0;
                    const currency = tripState.trip.baseCurrency || 'INR';
                    return (
                      <div className="mt-2 space-y-1">
                        <div className="flex justify-between text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          <span>Paid {formatCurrencyMinor(paid, currency, { hideZeroDecimals: true })} ({pct}%)</span>
                          <span>Share {formatCurrencyMinor(used, currency, { hideZeroDecimals: true })}</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-obsidian-800 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{ width: `${pct}%`, backgroundColor: m.colorToken }}
                          />
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* UPI & Admin Actions */}
              <div className="flex flex-col gap-2 pt-2.5 border-t border-slate-200/60 dark:border-white/5 text-[11px]">
                <div className="flex items-center gap-2">
                  {editingUpiId === m.id ? (
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1">
                        <input
                          type="text"
                          value={upiDraft}
                          onChange={(e) => {
                            setUpiDraft(e.target.value);
                            setUpiError(null);
                          }}
                          placeholder="name@upi"
                          className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-mono w-32 focus:outline-none focus:ring-2 focus:ring-coral-500/40"
                        />
                        <button
                          type="button"
                          disabled={savingUpiId === m.id}
                          onClick={async () => {
                            if (upiDraft.trim() && !sanitizeUpiVpa(upiDraft)) {
                              setUpiError('Enter valid UPI ID (e.g. name@upi)');
                              return;
                            }
                            setUpiError(null);
                            setSavingUpiId(m.id);
                            try {
                              await updateMemberUpi(m.id, upiDraft);
                              setEditingUpiId(null);
                            } catch (err) {
                              setUpiError(formatFirebaseError(err));
                            } finally {
                              setSavingUpiId(null);
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-500 disabled:opacity-60 text-white font-semibold"
                        >
                          {savingUpiId === m.id ? 'Saving...' : 'Save'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingUpiId(null);
                            setUpiError(null);
                          }}
                          className="px-2 py-1 rounded-lg border border-slate-200 dark:border-white/10 text-slate-500"
                        >
                          Cancel
                        </button>
                      </div>
                      {upiError && <p className="text-[10px] text-rose-500 font-medium">{upiError}</p>}
                    </div>
                  ) : !isClosed && (isCurrentUserAdmin || m.id === currentMember?.id) ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingUpiId(m.id);
                          setUpiDraft(m.upiVpa || '');
                          setUpiError(null);
                        }}
                        className="font-mono text-slate-500 hover:text-coral-500"
                      >
                        UPI: {m.upiVpa || '+ Add UPI ID'}
                      </button>
                      <label className="cursor-pointer inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-calmBlue-500/10 hover:bg-calmBlue-500/20 text-calmBlue-600 dark:text-calmBlue-400 font-mono text-[10px] font-semibold">
                        <Upload className="w-2.5 h-2.5" />
                        <span>
                          {uploadingQrId === m.id
                            ? 'Saving QR...'
                            : m.upiQrDataUrl
                            ? 'Change QR'
                            : '+ Upload QR'}
                        </span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="sr-only"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            setUploadingQrId(m.id);
                            setQrUploadError(null);
                            try {
                              const dataUrl = await compressQrFileToDataUrl(file);
                              await updateMemberUpi(m.id, m.upiVpa || '', dataUrl);
                            } catch (uploadErr: unknown) {
                              setQrUploadError(
                                uploadErr instanceof Error
                                  ? uploadErr.message
                                  : 'Could not upload QR image.'
                              );
                            } finally {
                              setUploadingQrId(null);
                            }
                          }}
                        />
                      </label>
                      {m.upiQrDataUrl && (
                        <button
                          type="button"
                          disabled={uploadingQrId === m.id}
                          onClick={async () => {
                            if (uploadingQrId === m.id) return;
                            setUploadingQrId(m.id);
                            setQrUploadError(null);
                            try {
                              await updateMemberUpi(m.id, m.upiVpa || '', null);
                            } catch (err) {
                              setQrUploadError(formatFirebaseError(err));
                            } finally {
                              setUploadingQrId(null);
                            }
                          }}
                          title="Remove uploaded QR image"
                          className="text-[10px] font-mono text-slate-400 hover:text-red-500 disabled:opacity-40"
                        >
                          Remove QR
                        </button>
                      )}
                    </div>
                  ) : (
                    <span className="font-mono text-slate-400 flex items-center gap-1.5">
                      <span>UPI: {m.upiVpa || 'Not set'}</span>
                      {m.upiQrDataUrl && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-600 dark:text-emerald-400">
                          <QrCode className="w-3 h-3" /> QR ready
                        </span>
                      )}
                    </span>
                  )}
                </div>

                {isCurrentUserAdmin && !isClosed && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="date"
                      min={minActionDate}
                      value={memberDate}
                      onChange={(e) =>
                        setActionDates((prev) => ({ ...prev, [m.id]: e.target.value }))
                      }
                      title="Date for leaving or rejoining"
                      aria-label="Leave or rejoin date"
                      className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-[10px] font-mono"
                    />
                    {m.isActive ? (
                      <button
                        type="button"
                        disabled={busyMemberId === m.id}
                        onClick={async () => {
                          setBusyMemberId(m.id);
                          try {
                            await markMemberLeft(m.id, memberDate);
                          } catch (err) {
                            setQrUploadError(formatFirebaseError(err));
                          } finally {
                            setBusyMemberId(null);
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 disabled:opacity-50 text-amber-700 dark:text-amber-300 font-medium flex items-center gap-1"
                      >
                        <UserMinus className="w-3 h-3" />
                        <span>Mark Left</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyMemberId === m.id}
                        onClick={async () => {
                          setBusyMemberId(m.id);
                          try {
                            await rejoinMember(m.id, memberDate);
                          } catch (err) {
                            setQrUploadError(formatFirebaseError(err));
                          } finally {
                            setBusyMemberId(null);
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 text-emerald-700 dark:text-emerald-300 font-medium flex items-center gap-1"
                      >
                        <UserCheck className="w-3 h-3" />
                        <span>Rejoin</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busyMemberId === m.id}
                      onClick={async () => {
                        setBusyMemberId(m.id);
                        try {
                          await toggleAdminRole(m.id);
                        } catch (err) {
                          setQrUploadError(formatFirebaseError(err));
                        } finally {
                          setBusyMemberId(null);
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-obsidian-800 hover:bg-coral-500/15 disabled:opacity-50 text-slate-600 dark:text-slate-300 font-medium flex items-center gap-1"
                    >
                      <Shield className="w-3 h-3 text-coral-500" />
                      <span>{m.role === 'admin' ? 'Member' : 'Admin'}</span>
                    </button>

                    {m.id !== currentMember?.id && (
                      <button
                        type="button"
                        disabled={busyMemberId === m.id}
                        onClick={async () => {
                          setBusyMemberId(m.id);
                          try {
                            await removeMember(m.id);
                          } catch (err) {
                            setQrUploadError(formatFirebaseError(err));
                          } finally {
                            setBusyMemberId(null);
                          }
                        }}
                        title={`Remove ${m.displayName} from trip`}
                        aria-label={`Remove ${m.displayName}`}
                        className="px-2.5 py-1 rounded-lg bg-red-500/10 hover:bg-red-500/20 disabled:opacity-50 text-red-600 dark:text-red-400 font-medium flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Admin: Add Placeholder / Late Joiner */}
      {isCurrentUserAdmin && !isClosed && (
        <form
          onSubmit={handleAddMember}
          className="p-4 sm:p-5 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 space-y-3"
        >
          <div className="flex items-center gap-2 text-xs font-heading font-bold text-slate-800 dark:text-white">
            <UserPlus className="w-4 h-4 text-coral-500" />
            <span>Admin: Add Member or Late Joiner</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              required
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Display Name (e.g. Neha)"
              className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs focus:outline-none focus:ring-2 focus:ring-coral-500/40"
            />
            <input
              type="date"
              min={tripState.trip.startDate}
              value={newJoinDate}
              onChange={(e) => setNewJoinDate(e.target.value)}
              className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-coral-500/40"
            />
            <input
              type="text"
              value={newUpi}
              onChange={(e) => setNewUpi(e.target.value)}
              placeholder="Optional UPI (neha@upi)"
              className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-coral-500/40"
            />
          </div>
          {addMemberError && <p className="text-xs text-rose-500 font-medium">{addMemberError}</p>}
          <motion.button
            whileTap={{ scale: 0.97 }}
            type="submit"
            disabled={addingMember}
            className="px-4 py-2.5 rounded-xl bg-coral-500 hover:bg-coral-600 disabled:opacity-60 text-white text-xs font-semibold shadow-sm min-h-[40px]"
          >
            {addingMember ? 'Adding Member...' : '+ Add Member with Join Date'}
          </motion.button>
        </form>
      )}
    </div>
  );
};

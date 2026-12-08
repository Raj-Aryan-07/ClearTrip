/**
 * Timezone-safe calendar date helpers (YYYY-MM-DD) & Indian rupee formatting.
 * Avoids UTC midnight drift when comparing join/leave/expense dates.
 */

export function formatLocalDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseLocalDate(dateStr: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return new Date(dateStr);
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(year, monthIdx, day);
  if (d.getFullYear() !== year || d.getMonth() !== monthIdx || d.getDate() !== day) {
    return new Date(NaN);
  }
  return d;
}

export function addDays(dateStr: string, days: number): string {
  const d = parseLocalDate(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  d.setDate(d.getDate() + days);
  return formatLocalDate(d);
}

export function diffDays(startStr: string, endStr: string): number {
  const a = parseLocalDate(startStr);
  const b = parseLocalDate(endStr);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return NaN;
  const msPerDay = 24 * 60 * 60 * 1000;
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / msPerDay);
}

export function getTripDayNumber(tripStartDate: string, targetDate: string): number {
  return diffDays(tripStartDate, targetDate) + 1;
}

export function getTripDayLabel(tripStartDate: string, targetDate: string): string {
  const dayNum = getTripDayNumber(tripStartDate, targetDate);
  if (dayNum >= 1) return `Day ${dayNum}`;
  return targetDate;
}

export function formatShortDate(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function formatCurrencyMinor(
  amountMinor: number,
  currency: string = 'INR',
  options?: { showSign?: boolean; hideZeroDecimals?: boolean }
): string {
  const rawRounded = Number.isFinite(amountMinor) ? Math.round(amountMinor) : 0;
  const safeMinor = rawRounded === 0 ? 0 : rawRounded;
  const sign = safeMinor < 0 ? '-' : options?.showSign && safeMinor > 0 ? '+' : '';
  const absMinor = Math.abs(safeMinor);
  const absMajor = absMinor / 100;
  const isWhole = absMinor % 100 === 0;
  const cur = (currency || 'INR').trim().toUpperCase();
  const locale = cur === 'INR' ? 'en-IN' : 'en-US';
  const symbol =
    cur === 'INR' ? '₹' : cur === 'USD' ? '$' : cur === 'EUR' ? '€' : cur === 'GBP' ? '£' : `${cur} `;

  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: options?.hideZeroDecimals && isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(absMajor);

  return `${sign}${symbol}${formatted}`;
}

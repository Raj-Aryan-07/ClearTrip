import type { RouteLeg, Stop, TravelMode } from '../types';

export const TRAVEL_MODES: Array<{ id: TravelMode; label: string }> = [
  { id: 'car', label: 'Car / Cab' },
  { id: 'bus', label: 'Bus' },
  { id: 'train', label: 'Train' },
  { id: 'flight', label: 'Flight' },
  { id: 'bike', label: 'Bike / Two-wheeler' },
  { id: 'walk', label: 'Walking' },
];

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/**
 * Generates a lexicographically sortable string key strictly between prevKey and nextKey.
 * Enables concurrent mid-route stop insertions without rewriting unrelated stops.
 */
export function generateOrderKeyBetween(
  prevKey: string | null,
  nextKey: string | null
): string {
  const left = prevKey ?? '';
  const right = nextKey ?? '';

  if (!left && !right) return 'V';
  if (left && right && left >= right) {
    return `${left}V`;
  }

  let prefix = '';
  const maxLen = Math.max(left.length, right.length) + 1;

  for (let i = 0; i < maxLen; i++) {
    const leftIdx = i < left.length ? ALPHABET.indexOf(left[i]) : 0;
    const rightIdx = i < right.length ? ALPHABET.indexOf(right[i]) : ALPHABET.length;

    const safeLeft = leftIdx >= 0 ? leftIdx : 0;
    const safeRight = rightIdx >= 0 ? rightIdx : ALPHABET.length;

    if (safeRight - safeLeft > 1) {
      const mid = Math.floor((safeLeft + safeRight) / 2);
      return prefix + ALPHABET[mid];
    }

    const ch = i < left.length ? left[i] : ALPHABET[0];
    prefix += ch;
  }

  return `${prefix}V`;
}

export function sortStops(stops: Stop[]): Stop[] {
  return [...stops].sort((a, b) => {
    if (a.orderKey !== b.orderKey) {
      return a.orderKey < b.orderKey ? -1 : 1;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/**
 * Generates strictly increasing codepoint-ordered keys for an ordered list of stops.
 * Prevents locale-sorting mismatches and repairs any collided order keys.
 */
export function buildSequentialOrderKeys(count: number): string[] {
  if (count <= 0) return [];
  // Avoid trailing '0' (ALPHABET[0]) because generateOrderKeyBetween requires keys strictly above '0'
  // Reserve 'z' (ALPHABET[61]) strictly as an overflow extension prefix so ordering holds for any count.
  const nonZeroAlphabet = ALPHABET.slice(1); // '1'..'z' (61 chars)
  const headAlphabet = ALPHABET.slice(0, ALPHABET.length - 1); // '0'..'y' (61 chars)
  const base = nonZeroAlphabet.length; // 61
  const encodeHeader = (hi: number): string => {
    if (hi < headAlphabet.length) return headAlphabet[hi];
    return `z${encodeHeader(hi - headAlphabet.length)}`;
  };
  const keys: string[] = [];
  for (let i = 0; i < count; i++) {
    const scaled = i * 4 + 3;
    const hi = Math.floor(scaled / base);
    const lo = scaled % base;
    keys.push(`${encodeHeader(hi)}${nonZeroAlphabet[lo]}`);
  }
  return keys;
}

export function deriveRouteLegs(stops: Stop[]): RouteLeg[] {
  const ordered = sortStops(stops);
  const legs: RouteLeg[] = [];
  for (let i = 1; i < ordered.length; i++) {
    const fromStop = ordered[i - 1];
    const toStop = ordered[i];
    legs.push({
      id: `${fromStop.id}__${toStop.id}`,
      fromStop,
      toStop,
      mode: toStop.modeFromPrevious ?? 'car',
    });
  }
  return legs;
}

export function computeStayMinutes(arrivalAt?: string, departureAt?: string): number | undefined {
  if (!arrivalAt || !departureAt) return undefined;
  const a = new Date(arrivalAt).getTime();
  const d = new Date(departureAt).getTime();
  if (Number.isNaN(a) || Number.isNaN(d) || d <= a) return undefined;
  return Math.round((d - a) / 60000);
}

/**
 * Validates per-stop departure > arrival and warns if next arrival precedes previous departure.
 */
export function validateRouteTimes(stops: Stop[]): Record<string, string[]> {
  const ordered = sortStops(stops);
  const warnings: Record<string, string[]> = {};

  const pushWarn = (stopId: string, msg: string) => {
    if (!warnings[stopId]) warnings[stopId] = [];
    warnings[stopId].push(msg);
  };

  for (let i = 0; i < ordered.length; i++) {
    const cur = ordered[i];
    if (cur.arrivalAt && cur.departureAt) {
      const a = new Date(cur.arrivalAt).getTime();
      const d = new Date(cur.departureAt).getTime();
      if (!Number.isNaN(a) && !Number.isNaN(d) && d < a) {
        pushWarn(cur.id, 'Departure time is earlier than arrival time.');
      }
    }

    if (i > 0) {
      const prev = ordered[i - 1];
      const prevTimeStr = prev.departureAt || prev.arrivalAt;
      const curTimeStr = cur.arrivalAt || cur.departureAt;
      if (prevTimeStr && curTimeStr) {
        const pt = new Date(prevTimeStr).getTime();
        const ct = new Date(curTimeStr).getTime();
        if (!Number.isNaN(pt) && !Number.isNaN(ct) && ct < pt) {
          pushWarn(cur.id, `Arrives before previous stop (${prev.name}) departure.`);
        }
      }
    }
  }

  return warnings;
}

/**
 * Applies a stop update using optimistic version checking so concurrent edits
 * never silently overwrite newer stop changes.
 */
export function applyStopUpdateWithVersion(
  stops: Stop[],
  incoming: Stop,
  expectedVersion?: number
): { ok: boolean; stops: Stop[]; conflictMessage?: string } {
  const idx = stops.findIndex((s) => s.id === incoming.id);
  if (idx !== -1) {
    const existing = stops[idx];
    if (expectedVersion !== undefined && existing.version !== expectedVersion) {
      return {
        ok: false,
        stops,
        conflictMessage: `Updated by ${existing.updatedBy || 'teammate'} — reloaded latest`,
      };
    }
    const nextStops = [...stops];
    nextStops[idx] = { ...incoming, version: existing.version + 1 };
    return { ok: true, stops: nextStops };
  }
  if (expectedVersion !== undefined) {
    return {
      ok: false,
      stops,
      conflictMessage: 'Stop was deleted or reordered by a teammate — reloaded latest',
    };
  }
  return { ok: true, stops: [...stops, incoming] };
}

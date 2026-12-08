import type { ExpenseCategory, MemberExplainPacket, TravelMode } from '../types';

export interface ParsedExpenseSuggestion {
  title: string;
  amountRupees: number | null;
  category: ExpenseCategory;
  payerName: string | null;
  splitAll: boolean;
  source: 'gemini-api' | 'local-parser';
}

export interface StopTipsSuggestion {
  estimatedTravelNote: string;
  placesToVisit: string[];
  localFood: string[];
  source: 'gemini-api' | 'local-fallback';
}

const STOP_FALLBACKS: Record<string, { places: string[]; food: string[] }> = {
  jaipur: {
    places: ['Amer Fort', 'Hawa Mahal', 'City Palace'],
    food: ['Dal Baati Churma', 'Pyaaz Kachori', 'Lassi at MI Road'],
  },
  ajmer: {
    places: ['Ajmer Sharif Dargah', 'Ana Sagar Lake', 'Adhai Din Ka Jhonpra'],
    food: ['Kadhi Kachori', 'Sohan Halwa', 'Mawa Kachori'],
  },
  pushkar: {
    places: ['Pushkar Lake Ghats', 'Brahma Temple', 'Savitri Mata Ropeway'],
    food: ['Malpua', 'Rooftop Falafel Thali', 'Rose Gulkand Lassi'],
  },
  udaipur: {
    places: ['City Palace', 'Lake Pichola Boat Ride', 'Fateh Sagar Lake'],
    food: ['Gatte ki Sabzi', 'Mirchi Bada', 'Dabeli by the Ghat'],
  },
  delhi: {
    places: ['India Gate', 'Humayun Tomb', 'Qutub Minar'],
    food: ['Chole Bhature', 'Paranthe Wali Gali', 'Aloo Chaat'],
  },
};

const API_BASE = ((import.meta as { env?: Record<string, string> }).env?.VITE_API_BASE_URL || '').replace(/\/+$/, '');
const apiUrl = (path: string) => `${API_BASE}${path}`;

/**
 * Deterministic regex fallback for natural-language expense pre-fill.
 * Never computes splits or balances; only suggests form fields for user review.
 */
export function parseExpenseLocally(text: string, memberNames: string[]): ParsedExpenseSuggestion {
  const clean = text.trim();
  const lower = clean.toLowerCase();

  // Strip calendar dates and "Day N" references before scanning numeric expense amounts
  const amountScan = clean
    .replace(/\bday\s*\d{1,2}\b/gi, ' ')
    .replace(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/g, ' ');

  const explicitCurrencyMatch =
    /(?:rs\.?|inr|₹)\s*(\d[\d,]*(?:\.\d+)?)\s*(k)?\b/i.exec(amountScan);
  const kAmountMatch = /\b(\d[\d,]*(?:\.\d+)?)\s*k\b/i.exec(amountScan);
  const numAmountMatch = /\b(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\b/.exec(
    amountScan
  );
  let amountRupees: number | null = null;
  if (explicitCurrencyMatch) {
    const parsed = Number(explicitCurrencyMatch[1].replace(/,/g, ''));
    if (Number.isFinite(parsed) && parsed > 0) {
      amountRupees = explicitCurrencyMatch[2]
        ? Math.round(parsed * 1000 * 100) / 100
        : parsed;
    }
  } else if (kAmountMatch) {
    const parsed = Number(kAmountMatch[1].replace(/,/g, ''));
    if (Number.isFinite(parsed) && parsed > 0) amountRupees = Math.round(parsed * 1000 * 100) / 100;
  } else if (numAmountMatch) {
    const parsed = Number(numAmountMatch[1].replace(/,/g, ''));
    if (Number.isFinite(parsed) && parsed > 0) amountRupees = parsed;
  }

  let payerName: string | null = null;
  for (const name of memberNames) {
    const escaped = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (
      escaped &&
      new RegExp(`(?:^|[^\\p{L}\\p{N}_])${escaped}(?=$|[^\\p{L}\\p{N}_])`, 'iu').test(clean)
    ) {
      payerName = name;
      break;
    }
  }

  let category: ExpenseCategory = 'other';
  if (/(hotel|stay|room|hostel|resort|villa|airbnb)/i.test(lower)) category = 'stay';
  else if (/(dinner|lunch|breakfast|food|cafe|chai|tea|meal|snack|restaurant)/i.test(lower)) category = 'food';
  else if (/(cab|taxi|uber|ola|bus|train|flight|scooter|bike|auto|fuel|ticket|metro)/i.test(lower)) category = 'transport';
  else if (/(fort|palace|boating|safari|museum|entry|show|activity|ride)/i.test(lower)) category = 'activities';
  else if (/(shop|market|souvenir|gift|clothes)/i.test(lower)) category = 'shopping';

  // Extract a crisp title
  const forMatch = /\bfor\s+([\p{L}\p{N}\s&-]{2,40}?)(?:\s+(?:on|in|by|split|among|with)\b|$)/iu.exec(clean);
  const title = forMatch
    ? forMatch[1].trim().replace(/\b\w/g, (c) => c.toUpperCase())
    : clean.slice(0, 42);

  return {
    title: title || 'Shared Expense',
    amountRupees,
    category,
    payerName,
    splitAll: !/\bonly\b/i.test(lower),
    source: 'local-parser',
  };
}

export async function parseExpenseWithOptionalAI(
  text: string,
  memberNames: string[]
): Promise<ParsedExpenseSuggestion> {
  const aiEnabled = import.meta.env.VITE_ENABLE_AI_SUGGESTIONS !== 'false';
  if (aiEnabled) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      try {
        const res = await fetch(apiUrl('/api/ai/parse-expense'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, memberNames }),
          signal: controller.signal,
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.ok && data.suggestion && data.suggestion.title) {
            return { ...data.suggestion, source: 'gemini-api' };
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // Silent deterministic fallback
    }
  }
  return parseExpenseLocally(text, memberNames);
}

export async function narratePacketWithOptionalAI(
  question: string,
  packet: MemberExplainPacket,
  tripOverview?: Record<string, unknown>,
  chatHistory?: Array<{ role: 'user' | 'bot'; text: string }>
): Promise<string | null> {
  const aiEnabled = import.meta.env.VITE_ENABLE_AI_SUGGESTIONS !== 'false';
  if (!aiEnabled) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 24000);
    try {
      const res = await fetch(apiUrl('/api/ai/narrate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question,
          verifiedPacket: packet,
          tripOverview,
          chatHistory: (chatHistory || []).slice(-6).map((m) => ({ role: m.role, text: m.text })),
        }),
        signal: controller.signal,
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.ok && typeof data.text === 'string' && data.text.trim()) {
          return data.text.trim();
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Silent fallback
  }
  return null;
}

export type BudgetStyle = 'budget' | 'balanced' | 'experience';

export interface AiTripPlanResult {
  title: string;
  practicalAdvice?: string;
  intermediateStops: Array<{ name: string; mode: TravelMode; note?: string }>;
  destinationMode: TravelMode;
  costSaverTips: string[];
  enjoymentBoosters: string[];
  source: 'openrouter-ai' | 'local-planner';
}

export interface AiHealthStatus {
  aiConfigured: boolean;
  provider: string;
  model: string;
}

export async function fetchAiHealth(): Promise<AiHealthStatus> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    try {
      const res = await fetch(apiUrl('/api/health'), { signal: controller.signal });
      if (res.ok) {
        const data = await res.json();
        return {
          aiConfigured: Boolean(data?.aiConfigured),
          provider: String(data?.provider || 'none'),
          model: String(data?.model || 'none'),
        };
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Backend optional
  }
  return { aiConfigured: false, provider: 'none', model: 'none' };
}

export async function planTripWithOptionalAI(params: {
  origin: string;
  destination: string;
  days: number;
  budgetStyle: BudgetStyle;
  budgetRupees?: number;
}): Promise<AiTripPlanResult> {
  const aiEnabled = import.meta.env.VITE_ENABLE_AI_SUGGESTIONS !== 'false';
  if (aiEnabled) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 32000);
      try {
        const res = await fetch(apiUrl('/api/ai/plan-trip'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
          signal: controller.signal,
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.ok && data.plan) {
            return { ...data.plan, source: 'openrouter-ai' };
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // Graceful offline fallback below
    }
  }

  const orig = params.origin.trim() || 'Origin';
  const dest = params.destination.trim() || 'Destination';
  const combined = `${orig} ${dest}`.toLowerCase();
  const style = params.budgetStyle;

  let stops: Array<{ name: string; mode: TravelMode; note?: string }>;
  let destMode: TravelMode;

  const origLow = orig.toLowerCase();
  const destLow = dest.toLowerCase();

  if (combined.includes('goa')) {
    if (style === 'budget') {
      stops = [
        { name: 'Mumbai', mode: 'train', note: 'Major rail hub with frequent overnight connections west' },
        { name: 'Pune', mode: 'bus', note: 'Shared intercity bus or rail jump down the Sahyadri corridor' },
      ];
      if (params.days >= 5) {
        stops.push({
          name: 'North Goa (Mapusa)',
          mode: 'bus',
          note: 'Affordable hostel & scooter hub before heading south',
        });
      }
      destMode = params.days >= 5 ? 'bike' : 'bus';
    } else if (style === 'experience') {
      stops = [
        { name: 'Mumbai', mode: 'flight', note: 'Coastal promenade & heritage Fort walk' },
        { name: 'Pune', mode: 'car', note: 'Sahyadri ghat drive & café pitstop' },
        { name: 'Ratnagiri', mode: 'car', note: 'Scenic Konkan sea-cliff drive toward Goa' },
      ];
      destMode = 'car';
    } else {
      stops = [
        { name: 'Mumbai', mode: 'train', note: 'Fast rail hub connecting to the Konkan coast' },
        { name: 'Ratnagiri', mode: 'car', note: 'Midway scenic coastal halt & Malvani thali stop' },
      ];
      destMode = 'car';
    }
  } else if (combined.includes('manali') || combined.includes('shimla')) {
    if (style === 'budget') {
      stops = [
        { name: 'Chandigarh', mode: 'train', note: 'Low-fare express rail hub before the hills' },
        { name: 'Mandi', mode: 'bus', note: 'State highway bus hub along the Beas valley' },
      ];
      destMode = 'bus';
    } else if (style === 'experience') {
      stops = [
        { name: 'Rishikesh', mode: 'car', note: 'Ganga aarti & river-rafting halt' },
        { name: 'Kasol', mode: 'bike', note: 'Pine valley café trail along Parvati river' },
        { name: 'Kullu', mode: 'car', note: 'Valley orchards & riverside viewpoint' },
      ];
      destMode = 'car';
    } else {
      stops = [
        { name: 'Chandigarh', mode: 'train', note: 'Relaxed rail leg before mountain ascent' },
        { name: 'Kullu', mode: 'bus', note: 'Overnight Volvo valley transit halt' },
      ];
      destMode = 'bus';
    }
  } else if (combined.includes('udaipur') || combined.includes('jaipur') || combined.includes('rajasthan')) {
    if (style === 'budget') {
      stops = [
        { name: 'Jaipur', mode: 'train', note: 'Low-cost rail hub & Pink City heritage markets' },
        { name: 'Ajmer', mode: 'bus', note: 'Midway transit junction close to Pushkar' },
      ];
      destMode = 'bus';
    } else if (style === 'experience') {
      stops = [
        { name: 'Jaipur', mode: 'train', note: 'Amber Fort & Nahargarh sunset viewpoint' },
        { name: 'Pushkar', mode: 'bike', note: 'Lakeside café trail & desert hills' },
        { name: 'Jodhpur', mode: 'car', note: 'Blue City stepwells & Mehrangarh overlook' },
      ];
      destMode = 'car';
    } else {
      stops = [
        { name: 'Jaipur', mode: 'train', note: 'Pink City cultural half-day halt' },
        { name: 'Ajmer', mode: 'car', note: 'Shared group cab across Aravalli corridor' },
      ];
      destMode = 'car';
    }
  } else if (combined.includes('patna') || combined.includes('guwahati') || combined.includes('assam') || combined.includes('siliguri')) {
    if (style === 'budget') {
      stops =
        params.days >= 4
          ? [{ name: 'New Jalpaiguri (Siliguri)', mode: 'train', note: 'Primary Northeast rail gateway & budget food stop' }]
          : [];
      destMode = 'train';
    } else if (style === 'experience') {
      stops = [
        { name: 'New Jalpaiguri (Siliguri)', mode: 'train', note: 'Eastern corridor rail junction into Assam' },
        { name: 'Shillong', mode: 'car', note: 'Meghalaya pine hills detour near Guwahati' },
        { name: 'Kaziranga', mode: 'car', note: 'Grassland sanctuary & local homestay stop' },
      ];
      destMode = 'car';
    } else {
      stops = [
        { name: 'New Jalpaiguri (Siliguri)', mode: 'train', note: 'Major rail junction on the eastern corridor' },
        { name: 'Kolkata', mode: 'flight', note: 'Regional air/rail transit hub connecting eastern India' },
      ];
      destMode = 'flight';
    }
  } else {
    if (style === 'experience') {
      stops = [
        { name: `${orig} Scenic Outskirts`, mode: 'car', note: 'Morning cultural or heritage stop' },
        { name: `${dest} Old Town`, mode: 'bus', note: 'Local bazaar & street-food walking leg' },
      ];
      destMode = 'car';
    } else {
      stops = [];
      destMode = 'train';
    }
  }

  // Never repeat exact origin or destination city as an intermediate stop (preserve explicit sub-hubs like "North Goa (Mapusa)")
  stops = stops.filter((s) => {
    const n = s.name.trim().toLowerCase();
    const isSubHub =
      n.includes('outskirts') ||
      n.includes('old town') ||
      /\([^)]+\)/.test(n) ||
      /^(?:north|south|east|west)\s+/i.test(n);
    const matchesOrig =
      n === origLow ||
      origLow.includes(n) ||
      (!isSubHub && origLow.length >= 3 && n.includes(origLow));
    const matchesDest =
      n === destLow ||
      destLow.includes(n) ||
      (!isSubHub && destLow.length >= 3 && n.includes(destLow));
    return !matchesOrig && !matchesDest;
  });

  const practicalAdvice =
    combined.includes('patna') && combined.includes('guwahati')
      ? style === 'budget'
        ? 'Direct rail corridor selected to keep stops and group transfers minimal.'
        : style === 'balanced'
        ? 'Suggested major transit hub for balanced travel flow; customize or skip any stop after creating the trip.'
        : `Suggested scenic regional halts along the ${orig} → ${dest} corridor.`
      : stops.length === 0
      ? `Direct ${destMode} leg from ${orig} to ${dest}; add or insert intermediate halts anytime.`
      : undefined;

  const tipsByStyle: Record<BudgetStyle, { costs: string[]; fun: string[] }> = {
    budget: {
      costs: [
        'Choose overnight sleeper trains or state buses to skip 1 night of stay spend.',
        'Split fixed group bookings up-front and auto-exclude late joiners from earlier days.',
        'Use shared transit from arrival hubs instead of solo airport cabs.',
      ],
      fun: [
        `Free sunset walk & heritage bazaar trail near ${dest} center`,
        'Street-food hopping logged in 3 taps per stop',
        'Sunset viewpoint picnic with shared snacks',
      ],
    },
    balanced: {
      costs: [
        'Combine 1 fast train leg with 1 shared group cab for the last scenic stretch.',
        'Track per-leg fuel & tolls cleanly in Spend so nobody double-pays.',
        'Use Exact Bitmask DP in Settle to trim payments down to fewest transfers.',
      ],
      fun: [
        `Half-day iconic landmark loop in ${stops[0]?.name ?? dest}`,
        'Curated regional thali dinner + night market browse',
        'Morning café & boat/viewpoint group outing',
      ],
    },
    experience: {
      costs: [
        'Split multi-stop cab or scooter rentals only among active riders on each day.',
        'Pre-lock major experience tickets as Fixed Costs so per-person averages stay clear.',
        'Use SplitBot to inspect high-spend categories before closing the trip.',
      ],
      fun: [
        `Scenic detour through ${stops.map((s) => s.name).join(' & ')} with golden-hour stops`,
        'Two-wheeler exploration + signature local dinner spot',
        `Top cultural show, watersport, or ridge sunset in ${dest}`,
      ],
    },
  };

  const titleLabel =
    style === 'budget' ? 'Cost Saver' : style === 'experience' ? 'Explorer' : 'Balanced';

  return {
    title: `${orig} → ${dest} (${params.days}d ${titleLabel})`,
    practicalAdvice,
    intermediateStops: stops,
    destinationMode: destMode,
    costSaverTips: tipsByStyle[style].costs,
    enjoymentBoosters: tipsByStyle[style].fun,
    source: 'local-planner',
  };
}

export async function fetchStopTipsWithFallback(
  stopName: string,
  previousStop?: string,
  travelMode?: TravelMode | null
): Promise<StopTipsSuggestion> {
  const aiEnabled = import.meta.env.VITE_ENABLE_AI_SUGGESTIONS !== 'false';
  if (aiEnabled) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      try {
        const res = await fetch(apiUrl('/api/ai/stop-tips'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stopName, previousStop, travelMode }),
          signal: controller.signal,
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.ok && data.tips) {
            return { ...data.tips, source: 'gemini-api' };
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // Graceful fallback below
    }
  }

  const key = stopName.trim().toLowerCase();
  const known = Object.entries(STOP_FALLBACKS).find(([city]) => key.includes(city))?.[1];
  return {
    estimatedTravelNote: previousStop
      ? `${previousStop} → ${stopName} via ${travelMode || 'planned mode'} (verify local schedule)`
      : `Starting point at ${stopName}`,
    placesToVisit: known?.places ?? [`${stopName} Heritage Walk`, `${stopName} Central Market`, `${stopName} Sunset Point`],
    localFood: known?.food ?? ['Regional Thali', 'Street Chai & Snacks', 'Local Sweet Specialty'],
    source: 'local-fallback',
  };
}

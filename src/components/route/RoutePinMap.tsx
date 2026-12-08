import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Bike,
  Bus,
  Car,
  Compass,
  Expand,
  Footprints,
  MapPin,
  Minimize2,
  Plane,
  Plus,
  Train,
  Trash2,
  X,
} from 'lucide-react';
import type { Stop, TravelMode } from '../../types';
import { ModalPortal } from '../ui/ModalPortal';
import {
  PinboardDefs,
  RedPushpin,
  TautRedString,
} from './PinboardPrimitives';

interface RoutePinMapProps {
  stops: Stop[];
  tripName: string;
  isClosed: boolean;
  onAddStop?: (name: string, mode: TravelMode) => Promise<void>;
  onRemoveStop?: (stopId: string) => Promise<void>;
}

interface PinPoint {
  stop: Stop;
  index: number;
  x: number;
  y: number;
}

const KNOWN_CITY_COORDS: Record<string, [number, number]> = {
  // Normalized [0..1, 0..1] map coordinates (North up, West left)
  leh: [0.38, 0.14],
  srinagar: [0.33, 0.16],
  manali: [0.40, 0.22],
  shimla: [0.41, 0.25],
  amritsar: [0.33, 0.24],
  chandigarh: [0.39, 0.27],
  rishikesh: [0.44, 0.27],
  dehradun: [0.43, 0.26],
  delhi: [0.42, 0.34],
  'new delhi': [0.42, 0.34],
  noida: [0.44, 0.35],
  gurgaon: [0.40, 0.35],
  agra: [0.45, 0.39],
  jaipur: [0.36, 0.39],
  ajmer: [0.31, 0.42],
  pushkar: [0.30, 0.41],
  jodhpur: [0.23, 0.41],
  jaisalmer: [0.16, 0.38],
  udaipur: [0.27, 0.49],
  ahmedabad: [0.25, 0.54],
  varanasi: [0.58, 0.42],
  lucknow: [0.52, 0.38],
  patna: [0.64, 0.42],
  muzaffarpur: [0.64, 0.39],
  katihar: [0.69, 0.41],
  siliguri: [0.73, 0.37],
  'new jalpaiguri': [0.73, 0.38],
  darjeeling: [0.72, 0.35],
  gangtok: [0.74, 0.33],
  'cooch behar': [0.77, 0.38],
  bongaigaon: [0.80, 0.39],
  barpeta: [0.82, 0.39],
  guwahati: [0.86, 0.40],
  shillong: [0.86, 0.43],
  tezpur: [0.89, 0.38],
  kaziranga: [0.91, 0.39],
  kolkata: [0.74, 0.50],
  bhubaneswar: [0.66, 0.60],
  puri: [0.67, 0.62],
  ranchi: [0.64, 0.49],
  nagpur: [0.46, 0.57],
  bhopal: [0.40, 0.49],
  indore: [0.34, 0.51],
  mumbai: [0.26, 0.65],
  pune: [0.30, 0.68],
  goa: [0.30, 0.77],
  panaji: [0.30, 0.77],
  hyderabad: [0.46, 0.71],
  bengaluru: [0.44, 0.83],
  bangalore: [0.44, 0.83],
  mysuru: [0.41, 0.85],
  chennai: [0.53, 0.83],
  pondicherry: [0.52, 0.86],
  kochi: [0.39, 0.90],
  munnar: [0.42, 0.89],
};

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function computePinPositions(stops: Stop[], width = 800, height = 380): PinPoint[] {
  const padX = 88;
  const padY = 66;
  const usableW = width - padX * 2;
  const usableH = height - padY * 2;

  // Check if stops match known cities and stretch them proportionally to fill canvas nicely
  const matched = stops.map((s) => {
    const key = s.name.trim().toLowerCase();
    for (const [city, coords] of Object.entries(KNOWN_CITY_COORDS)) {
      const escapedCity = city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
      if (new RegExp(`\\b${escapedCity}\\b`, 'i').test(key)) return coords;
    }
    return null;
  });

  const knownCount = matched.filter(Boolean).length;
  let points: { x: number; y: number }[];

  if (knownCount >= Math.max(2, Math.ceil(stops.length * 0.6))) {
    // Normalize bounding box of known points centered around midpoint so narrow corridors sit evenly on the pinboard
    const valid = matched.filter((m): m is [number, number] => Boolean(m));
    const minX = Math.min(...valid.map((v) => v[0]));
    const maxX = Math.max(...valid.map((v) => v[0]));
    const minY = Math.min(...valid.map((v) => v[1]));
    const maxY = Math.max(...valid.map((v) => v[1]));
    const spanX = Math.max(0.14, maxX - minX);
    const spanY = Math.max(0.12, maxY - minY);
    const effMinX = (minX + maxX) / 2 - spanX / 2;
    const effMinY = (minY + maxY) / 2 - spanY / 2;

    // Separate stops that share the same city coordinates (e.g. multiple terminals in one city)
    const cityCounts = new Map<string, number>();
    points = stops.map((s, i) => {
      const m = matched[i];
      if (m) {
        const key = `${m[0]},${m[1]}`;
        const dupIdx = cityCounts.get(key) ?? 0;
        cityCounts.set(key, dupIdx + 1);
        const spreadX = dupIdx * 42;
        const spreadY = dupIdx === 0 ? 0 : (dupIdx % 2 === 1 ? -34 : 34);
        return {
          x: padX + ((m[0] - effMinX) / spanX) * usableW + spreadX,
          y: padY + ((m[1] - effMinY) / spanY) * usableH + spreadY,
        };
      }
      // Interpolate custom stop smoothly from nearest known neighbors
      let prevKnown: [number, number] | null = null;
      for (let k = i - 1; k >= 0; k--) {
        if (matched[k]) {
          prevKnown = matched[k];
          break;
        }
      }
      let nextKnown: [number, number] | null = null;
      for (let k = i + 1; k < stops.length; k++) {
        if (matched[k]) {
          nextKnown = matched[k];
          break;
        }
      }
      const base: [number, number] =
        prevKnown && nextKnown
          ? [(prevKnown[0] + nextKnown[0]) / 2, (prevKnown[1] + nextKnown[1]) / 2]
          : prevKnown
          ? [prevKnown[0] + 0.06, prevKnown[1] + 0.03]
          : nextKnown
          ? [nextKnown[0] - 0.06, nextKnown[1] - 0.03]
          : [0.5, 0.5];
      const h = hashString(s.name + s.id);
      const jx = ((h % 90) - 45) * 0.9;
      const jy = (((h >> 4) % 70) - 35) * 0.9;
      return {
        x: padX + ((base[0] - effMinX) / spanX) * usableW + jx,
        y: padY + ((base[1] - effMinY) / spanY) * usableH + jy,
      };
    });
  } else {
    // Clean scenic S-curve route layout for any custom stop names
    points = stops.map((s, i) => {
      const ratio = stops.length <= 1 ? 0.5 : i / (stops.length - 1);
      const h = hashString(s.name);
      const waveY = Math.sin(ratio * Math.PI * 2 + (h % 3) * 0.35) * (usableH * 0.34);
      return {
        x: padX + ratio * usableW,
        y: height / 2 + waveY + ((h % 36) - 18),
      };
    });
  }

  // Gentle repulsion pass so no two red pins overlap even when stops are close together
  for (let pass = 0; pass < 14; pass++) {
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        const dx = points[j].x - points[i].x;
        const dy = points[j].y - points[i].y;
        const rawDist = Math.hypot(dx, dy);
        const minDist = 118;
        if (rawDist < minDist) {
          const push = (minDist - rawDist) / 2;
          let ux: number;
          let uy: number;
          if (rawDist < 0.5) {
            const angle = (i * 1.3 + j * 0.7) % (Math.PI * 2);
            ux = Math.cos(angle);
            uy = Math.sin(angle);
          } else {
            ux = dx / rawDist;
            uy = dy / rawDist;
          }
          points[i].x -= ux * push;
          points[i].y -= uy * push;
          points[j].x += ux * push;
          points[j].y += uy * push;
        }
      }
      points[i].x = Math.max(padX, Math.min(width - padX, points[i].x));
      points[i].y = Math.max(padY, Math.min(height - padY, points[i].y));
    }
  }

  return stops.map((stop, index) => ({
    stop,
    index,
    x: Math.round(points[index].x),
    y: Math.round(points[index].y),
  }));
}

function ModeGlyph({ mode }: { mode: TravelMode | null }) {
  switch (mode) {
    case 'car':
      return <Car className="w-3 h-3" />;
    case 'bus':
      return <Bus className="w-3 h-3" />;
    case 'train':
      return <Train className="w-3 h-3" />;
    case 'flight':
      return <Plane className="w-3 h-3" />;
    case 'bike':
      return <Bike className="w-3 h-3" />;
    case 'walk':
      return <Footprints className="w-3 h-3" />;
    default:
      return <MapPin className="w-3 h-3" />;
  }
}

export const RoutePinMap: React.FC<RoutePinMapProps> = ({
  stops,
  tripName,
  isClosed,
  onAddStop,
  onRemoveStop,
}) => {
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [fullPageOpen, setFullPageOpen] = useState(false);
  const [quickCity, setQuickCity] = useState('');
  const [quickMode, setQuickMode] = useState<TravelMode>('car');
  const [addingPin, setAddingPin] = useState(false);

  const pins = useMemo(() => computePinPositions(stops), [stops]);
  const selectedPin = pins.find((p) => p.stop.id === selectedStopId) ?? pins[0] ?? null;

  const segments = useMemo(() => {
    const out: Array<{
      id: string;
      from: PinPoint;
      to: PinPoint;
      pathD: string;
      midX: number;
      midY: number;
      mode: TravelMode | null;
    }> = [];

    for (let i = 0; i < pins.length - 1; i++) {
      const a = pins[i];
      const b = pins[i + 1];
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2 - 5;

      out.push({
        id: `${a.stop.id}-${b.stop.id}`,
        from: a,
        to: b,
        pathD: `M ${a.x} ${a.y - 5} L ${b.x} ${b.y - 5}`,
        midX,
        midY,
        mode: b.stop.modeFromPrevious,
      });
    }
    return out;
  }, [pins]);

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addingPin || !quickCity.trim() || !onAddStop) return;
    setAddingPin(true);
    try {
      await onAddStop(quickCity.trim(), quickMode);
      setQuickCity('');
    } catch {
      // Action errors are surfaced via TripContext toast
    } finally {
      setAddingPin(false);
    }
  };

  const renderSvgCanvas = (tall: boolean) => {
    const defsPrefix = tall ? 'routepin-full' : 'routepin-mini';
    return (
      <div
        className={`relative w-full overflow-x-auto md:overflow-hidden rounded-2xl border border-slate-300/60 dark:border-white/10 bg-[#F7F6F2] dark:bg-[#111520] shadow-inner ${
          tall ? 'h-[320px] sm:h-[400px]' : 'h-[230px] md:h-[250px]'
        }`}
      >
        <svg
          viewBox="0 0 800 380"
          preserveAspectRatio="xMidYMid meet"
          className="w-full min-w-[580px] md:min-w-0 h-full select-none"
        >
          <PinboardDefs prefix={defsPrefix} />

          {/* Clean Paper Grid Backdrop */}
          <rect width="800" height="380" fill={`url(#${defsPrefix}-paper-grid)`} className="text-amber-900/70 dark:text-slate-300" />
          <g fill="none" stroke="currentColor" strokeOpacity="0.06" className="text-amber-900 dark:text-slate-400">
            <ellipse cx="210" cy="150" rx="180" ry="95" strokeDasharray="6 6" />
            <ellipse cx="590" cy="240" rx="190" ry="110" strokeDasharray="8 6" />
          </g>

          {/* Compass Watermark */}
          <g transform="translate(768, 28)" opacity="0.28" className="text-slate-700 dark:text-slate-300">
            <circle cx="0" cy="0" r="13" fill="none" stroke="currentColor" strokeWidth="1.2" />
            <path d="M 0 -10 L 3 0 L 0 10 L -3 0 Z" fill="currentColor" />
            <text x="0" y="-15" textAnchor="middle" fontSize="8" fontFamily="monospace" fill="currentColor" fontWeight="bold">
              N
            </text>
          </g>

          {/* Taut Straight Red Yarn Strings Wrapped Pin-to-Pin */}
          {segments.map((seg, i) => (
            <TautRedString
              key={seg.id}
              x1={seg.from.x}
              y1={seg.from.y}
              x2={seg.to.x}
              y2={seg.to.y}
              delay={i * 0.08}
              strokeWidth={2.8}
              filterId={`${defsPrefix}-string-shadow`}
            />
          ))}

        {/* Travel Mode Badges at Segment Midpoints (lifted slightly so labels below pins never overlap) */}
        {segments.map((seg) => (
          <g key={`badge-${seg.id}`} transform={`translate(${seg.midX}, ${seg.midY - 12})`}>
            <rect
              x="-20"
              y="-8"
              width="40"
              height="16"
              rx="8"
              className="fill-white/95 dark:fill-obsidian-900/95 stroke-red-500/45"
              strokeWidth="1"
            />
            <text
              x="0"
              y="3"
              textAnchor="middle"
              fontSize="8"
              fontFamily="monospace"
              fontWeight="bold"
              className="fill-red-600 dark:fill-red-400 uppercase"
            >
              {seg.mode || 'leg'}
            </text>
          </g>
        ))}

        {/* 3D Red Pushpin Markers */}
        <AnimatePresence>
          {pins.map((pin) => {
            const isSel = selectedPin?.stop.id === pin.stop.id;
            const roleTag =
              pin.index === 0 ? 'START' : pin.index === pins.length - 1 ? 'END' : `#${pin.index + 1}`;
            return (
              <motion.g
                key={pin.stop.id}
                initial={{ scale: 0, y: -22, opacity: 0 }}
                animate={{ scale: 1, y: 0, opacity: 1 }}
                exit={{ scale: 0, opacity: 0 }}
                transition={{ type: 'spring', stiffness: 280, damping: 18 }}
                style={{ cursor: 'pointer', transformOrigin: `${pin.x}px ${pin.y}px` }}
                onClick={() => setSelectedStopId(pin.stop.id)}
              >
                {isSel && (
                  <circle
                    cx={pin.x}
                    cy={pin.y}
                    r="15"
                    fill="none"
                    stroke="#DC2626"
                    strokeWidth="1.8"
                    strokeDasharray="4 3"
                    opacity="0.75"
                  />
                )}

                <RedPushpin
                  x={pin.x}
                  y={pin.y}
                  prefix={defsPrefix}
                  labelNumber={pin.index + 1}
                  isSelected={isSel}
                />

                {/* City Name Tag Below Pin */}
                <g transform={`translate(${pin.x}, ${pin.y + 18})`}>
                  <rect
                    x="-48"
                    y="-10"
                    width="96"
                    height="22"
                    rx="7"
                    className={`${
                      isSel
                        ? 'fill-red-600 stroke-red-700'
                        : 'fill-white/95 dark:fill-obsidian-850/95 stroke-slate-300/80 dark:stroke-white/15'
                    }`}
                    strokeWidth="1"
                  />
                  <text
                    x="0"
                    y="3.5"
                    textAnchor="middle"
                    fontSize="10"
                    fontFamily="sans-serif"
                    fontWeight="bold"
                    className={isSel ? 'fill-white' : 'fill-slate-800 dark:fill-white'}
                  >
                    {pin.stop.name.length > 13 ? pin.stop.name.slice(0, 12) + '…' : pin.stop.name}
                  </text>
                  <text
                    x="0"
                    y="19"
                    textAnchor="middle"
                    fontSize="8"
                    fontFamily="monospace"
                    className="fill-red-600 dark:fill-red-400 font-bold"
                  >
                    {roleTag}
                  </text>
                </g>
              </motion.g>
            );
          })}
        </AnimatePresence>
      </svg>

      {/* Top Left Floating Stamp */}
      <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full bg-white/90 dark:bg-obsidian-900/90 border border-slate-200/80 dark:border-white/10 text-[10px] font-mono font-bold text-red-600 dark:text-red-400 flex items-center gap-1.5 shadow-sm">
        <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
        <span>Live Red-Pin Route ({stops.length} pins)</span>
      </div>
    </div>
    );
  };

  return (
    <>
      {/* Inline Compact Map Card inside RouteTab */}
      <div className="p-3.5 sm:p-4 rounded-3xl glass-card ambient-glow-card border border-slate-200/80 dark:border-white/10 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-red-500" />
            <div>
              <h3 className="text-xs sm:text-sm font-heading font-bold text-slate-900 dark:text-white">
                Interactive Pinboard Route Map
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Updates live as stops are added, removed, or reordered — pure vector SVG.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setFullPageOpen(true)}
            className="px-3 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/25 text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Expand className="w-3.5 h-3.5" />
            <span>Open Full Map Page</span>
          </button>
        </div>

        {renderSvgCanvas(false)}

        {selectedPin && (
          <div className="px-3 py-2 rounded-xl bg-slate-50/90 dark:bg-obsidian-800/80 border border-slate-200/70 dark:border-white/5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-red-600 text-white text-[10px] font-mono font-bold flex items-center justify-center">
                {selectedPin.index + 1}
              </span>
              <span className="font-heading font-bold text-slate-900 dark:text-white">
                {selectedPin.stop.name}
              </span>
              {selectedPin.stop.modeFromPrevious && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-500/10 text-red-600 dark:text-red-400 font-mono text-[10px]">
                  <ModeGlyph mode={selectedPin.stop.modeFromPrevious} />
                  <span>via {selectedPin.stop.modeFromPrevious}</span>
                </span>
              )}
            </div>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {selectedPin.stop.arrivalAt
                ? `Arr: ${selectedPin.stop.arrivalAt.replace('T', ' ')}`
                : selectedPin.stop.notes || 'Click any red pin above to inspect'}
            </span>
          </div>
        )}
      </div>

      {/* Dedicated Full Pinboard Map Page Modal */}
      <AnimatePresence>
        {fullPageOpen && (
          <ModalPortal>
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-4xl max-h-[88vh] overflow-y-auto p-5 sm:p-6 rounded-3xl bg-white dark:bg-obsidian-900 border border-slate-200 dark:border-white/10 shadow-2xl space-y-4 my-auto"
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between gap-2 border-b border-slate-200/70 dark:border-white/10 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-red-600 text-white flex items-center justify-center shadow-sm">
                    <MapPin className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-heading font-bold text-slate-900 dark:text-white">
                      {tripName} — Red-Pin Route Pinboard
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Every pin and red string updates immediately when stops are added or removed.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setFullPageOpen(false)}
                  aria-label="Close full map"
                  className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-obsidian-800 hover:bg-red-500/10 hover:text-red-500 text-xs font-semibold flex items-center gap-1"
                >
                  <Minimize2 className="hidden sm:inline w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Close Map</span>
                  <X className="w-4 h-4 sm:hidden" />
                </button>
              </div>

              {/* Large Interactive Pinboard Canvas */}
              {renderSvgCanvas(true)}

              {/* Quick Pin Drop Bar right on the Map Page */}
              {!isClosed && onAddStop && (
                <form
                  onSubmit={handleQuickAdd}
                  className="p-3 rounded-2xl bg-slate-50 dark:bg-obsidian-800/90 border border-slate-200/80 dark:border-white/10 flex flex-wrap items-center gap-2"
                >
                  <input
                    type="text"
                    value={quickCity}
                    onChange={(e) => setQuickCity(e.target.value)}
                    placeholder="Drop a new red pin stop (e.g. Pushkar, Jodhpur, Goa)..."
                    className="flex-1 min-w-[180px] px-3.5 py-2 rounded-xl bg-white dark:bg-obsidian-900 border border-slate-200 dark:border-white/10 text-xs"
                  />
                  <select
                    value={quickMode}
                    onChange={(e) => setQuickMode(e.target.value as TravelMode)}
                    className="px-3 py-2 rounded-xl bg-white dark:bg-obsidian-900 border border-slate-200 dark:border-white/10 text-xs font-mono"
                  >
                    <option value="car">Car</option>
                    <option value="bus">Bus</option>
                    <option value="train">Train</option>
                    <option value="flight">Flight</option>
                    <option value="bike">Bike</option>
                    <option value="walk">Walk</option>
                  </select>
                  <button
                    type="submit"
                    disabled={addingPin || !quickCity.trim()}
                    className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{addingPin ? 'Pinning...' : 'Pin Stop'}</span>
                  </button>
                </form>
              )}

              {/* Complete Stop-by-Stop String Summary List */}
              <div className="space-y-2">
                <div className="text-xs font-mono font-bold uppercase text-slate-400">
                  All Pinned Stops &amp; Connecting Legs ({stops.length})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {pins.map((pin) => {
                    const isSel = selectedPin?.stop.id === pin.stop.id;
                    return (
                      <div
                        key={pin.stop.id}
                        onClick={() => setSelectedStopId(pin.stop.id)}
                        className={`p-3 rounded-2xl border cursor-pointer transition-all flex items-start justify-between gap-2 ${
                          isSel
                            ? 'bg-red-500/10 border-red-500/40'
                            : 'bg-slate-50/80 dark:bg-obsidian-800/70 border-slate-200/70 dark:border-white/5 hover:border-red-400/50'
                        }`}
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="w-5 h-5 rounded-full bg-red-600 text-white text-[10px] font-mono font-bold flex items-center justify-center shrink-0">
                              {pin.index + 1}
                            </span>
                            <span className="text-xs sm:text-sm font-heading font-bold text-slate-900 dark:text-white truncate">
                              {pin.stop.name}
                            </span>
                            {pin.stop.modeFromPrevious && (
                              <span className="text-[10px] font-mono text-red-600 dark:text-red-400">
                                ({pin.stop.modeFromPrevious})
                              </span>
                            )}
                          </div>
                          {(pin.stop.arrivalAt || pin.stop.notes) && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 pl-7 truncate">
                              {pin.stop.arrivalAt
                                ? `Arr ${pin.stop.arrivalAt.replace('T', ' ')}`
                                : pin.stop.notes}
                            </div>
                          )}
                        </div>

                        {!isClosed && onRemoveStop && stops.length > 2 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveStop(pin.stop.id);
                            }}
                            aria-label={`Remove pin ${pin.stop.name}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          </ModalPortal>
        )}
      </AnimatePresence>
    </>
  );
};

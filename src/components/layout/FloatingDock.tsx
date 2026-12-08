import React, { useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  MotionValue,
  useMotionValue,
  useSpring,
  useTransform,
  type SpringOptions,
} from 'framer-motion';
import { MapPin, Receipt, Users, Scale, PieChart } from 'lucide-react';
import { useTrip, type ActiveTab } from '../../context/TripContext';

interface DockTabItem {
  id: Exclude<ActiveTab, 'landing'>;
  label: string;
  icon: React.ReactNode;
}

const SplitBotDockGlyph: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <circle cx="12" cy="2.8" r="0.9" fill="currentColor" stroke="none" />
    <path d="M12 3.8v2" />
    <rect x="4.5" y="5.8" width="15" height="9.4" rx="4.7" />
    <path d="M3.2 9.4v2.2M20.8 9.4v2.2" />
    <circle cx="9.2" cy="10.2" r="1" fill="currentColor" stroke="none" />
    <circle cx="14.8" cy="10.2" r="1" fill="currentColor" stroke="none" />
    <path d="M10.4 12.6c.5.5 2.7.5 3.2 0" strokeWidth="1.6" />
    <path d="M7.6 15.2c-.6 3.2.8 5.8 4.4 5.8s5-2.6 4.4-5.8" />
    <circle cx="12" cy="18.2" r="1" fill="currentColor" stroke="none" />
  </svg>
);

interface SpringDockButtonProps {
  item: DockTabItem;
  isActive: boolean;
  isTouchPreview: boolean;
  align: 'left' | 'center' | 'right';
  compact: boolean;
  onSelect: () => void;
  mouseX: MotionValue<number>;
  baseSize: number;
  magnifiedSize: number;
  distance: number;
  spring: SpringOptions;
}

const SpringDockButton: React.FC<SpringDockButtonProps> = ({
  item,
  isActive,
  isTouchPreview,
  align,
  compact,
  onSelect,
  mouseX,
  baseSize,
  magnifiedSize,
  distance,
  spring,
}) => {
  const ref = useRef<HTMLButtonElement>(null);
  const [hovered, setHovered] = useState(false);

  const deltaX = useTransform(mouseX, (val) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return 9999;
    return val - (rect.left + rect.width / 2);
  });

  const rawSize = useTransform(
    deltaX,
    [-distance, 0, distance],
    [isActive && compact ? baseSize + 4 : baseSize, magnifiedSize, isActive && compact ? baseSize + 4 : baseSize]
  );
  const rawLift = useTransform(
    deltaX,
    [-distance, 0, distance],
    [isActive ? (compact ? -2 : -4) : 0, compact ? -6 : -8, isActive ? (compact ? -2 : -4) : 0]
  );
  const size = useSpring(rawSize, spring);
  const liftY = useSpring(rawLift, spring);

  const showLabel = compact ? isTouchPreview : hovered;
  const alignClass =
    align === 'left'
      ? 'left-0'
      : align === 'right'
      ? 'right-0'
      : 'left-1/2 -translate-x-1/2';

  return (
    <motion.button
      ref={ref}
      type="button"
      data-dock-id={item.id}
      style={{ width: size, height: size, y: liftY }}
      onClick={onSelect}
      onHoverStart={() => setHovered(true)}
      onHoverEnd={() => setHovered(false)}
      onFocus={(e) => {
        setHovered(true);
        if (compact && !e.currentTarget.matches(':focus-visible')) {
          setTimeout(() => setHovered(false), 900);
        }
      }}
      onBlur={() => setHovered(false)}
      whileTap={{ scale: 0.92 }}
      aria-label={item.label}
      aria-current={isActive ? 'page' : undefined}
      className={`relative shrink-0 inline-flex items-center justify-center rounded-2xl transition-colors cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-coral-500 ${
        isActive
          ? 'bg-coral-500 text-white shadow-glow-coral'
          : 'bg-white/85 dark:bg-obsidian-850/90 text-slate-600 dark:text-slate-300 hover:text-coral-500 dark:hover:text-coral-400 border border-slate-200/80 dark:border-white/10 shadow-sm'
      }`}
    >
      <AnimatePresence>
        {showLabel && (
          <motion.span
            initial={{ opacity: 0, y: 2, scale: 0.9 }}
            animate={{ opacity: 1, y: -12, scale: 1 }}
            exit={{ opacity: 0, y: 2, scale: 0.9 }}
            transition={{ duration: 0.14 }}
            className={`absolute -top-7 ${alignClass} whitespace-nowrap rounded-xl border border-slate-200/80 dark:border-white/10 bg-white/95 dark:bg-obsidian-850/95 px-2.5 py-1 text-[11px] font-heading font-semibold text-slate-800 dark:text-slate-100 shadow-md backdrop-blur-md pointer-events-none z-50`}
          >
            {item.label}
          </motion.span>
        )}
      </AnimatePresence>

      {item.icon}

      {isActive && (
        <span className="absolute -bottom-1.5 w-1.5 h-1.5 rounded-full bg-coral-500 ring-2 ring-white dark:ring-obsidian-900 pointer-events-none" />
      )}
    </motion.button>
  );
};

export const FloatingDock: React.FC = () => {
  const { activeTab, setActiveTab } = useTrip();
  const mouseX = useMotionValue(Infinity);
  const [compact, setCompact] = useState(false);
  const [touchPreviewId, setTouchPreviewId] = useState<Exclude<ActiveTab, 'landing'> | null>(null);
  const touchMovedRef = useRef(false);

  useEffect(() => {
    const syncSize = () => setCompact(window.innerWidth < 768);
    syncSize();
    window.addEventListener('resize', syncSize, { passive: true });
    return () => window.removeEventListener('resize', syncSize);
  }, []);

  const items: DockTabItem[] = [
    { id: 'route', label: 'Route', icon: <MapPin className="w-5 h-5" /> },
    { id: 'spend', label: 'Spend', icon: <Receipt className="w-5 h-5" /> },
    { id: 'crew', label: 'Crew & Invites', icon: <Users className="w-5 h-5" /> },
    { id: 'settle', label: 'Balances & Settle', icon: <Scale className="w-5 h-5" /> },
    { id: 'splitbot', label: 'SplitBot AI', icon: <SplitBotDockGlyph className="w-5 h-5" /> },
    { id: 'summary', label: 'Summary & Audit', icon: <PieChart className="w-5 h-5" /> },
  ];

  const baseSize = compact ? 38 : 48;
  const magnifiedSize = compact ? 54 : 68;
  const spring: SpringOptions = { mass: 0.12, stiffness: 170, damping: 14 };

  const resolveDockItemAtPoint = (clientX: number, clientY: number) => {
    const el = document.elementFromPoint(clientX, clientY)?.closest('[data-dock-id]');
    const id = el?.getAttribute('data-dock-id') as Exclude<ActiveTab, 'landing'> | null;
    setTouchPreviewId(id ?? null);
  };

  return (
    <nav
      aria-label="ClearTrip navigation"
      className="no-print fixed bottom-2.5 md:bottom-3 left-0 right-0 z-40 flex flex-col items-center pointer-events-none px-2"
    >
      <motion.div
        onMouseMove={(e) => mouseX.set(e.clientX)}
        onMouseLeave={() => mouseX.set(Infinity)}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse') mouseX.set(e.clientX);
        }}
        onPointerLeave={() => {
          mouseX.set(Infinity);
          setTouchPreviewId(null);
        }}
        onTouchStart={(e) => {
          const t = e.touches[0];
          if (!t) return;
          touchMovedRef.current = false;
          mouseX.set(t.clientX);
          resolveDockItemAtPoint(t.clientX, t.clientY);
        }}
        onTouchMove={(e) => {
          const t = e.touches[0];
          if (!t) return;
          touchMovedRef.current = true;
          mouseX.set(t.clientX);
          resolveDockItemAtPoint(t.clientX, t.clientY);
        }}
        onTouchEnd={() => {
          if (touchMovedRef.current && touchPreviewId) {
            setActiveTab(touchPreviewId);
          }
          touchMovedRef.current = false;
          setTouchPreviewId(null);
          mouseX.set(Infinity);
        }}
        onTouchCancel={() => {
          touchMovedRef.current = false;
          setTouchPreviewId(null);
          mouseX.set(Infinity);
        }}
        className="pointer-events-auto touch-none flex items-end gap-1.5 sm:gap-2.5 px-2.5 sm:px-3.5 py-2 rounded-3xl border border-slate-200/80 dark:border-white/10 bg-white/85 dark:bg-obsidian-900/85 backdrop-blur-2xl shadow-2xl"
        style={{ height: compact ? 54 : 66 }}
      >
        {items.map((item, idx) => (
          <SpringDockButton
            key={item.id}
            item={item}
            isActive={activeTab === item.id}
            isTouchPreview={touchPreviewId === item.id}
            align={idx === 0 ? 'left' : idx === items.length - 1 ? 'right' : 'center'}
            compact={compact}
            onSelect={() => setActiveTab(item.id)}
            mouseX={mouseX}
            baseSize={baseSize}
            magnifiedSize={magnifiedSize}
            distance={compact ? 145 : 170}
            spring={spring}
          />
        ))}
      </motion.div>
    </nav>
  );
};

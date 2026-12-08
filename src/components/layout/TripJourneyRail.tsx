import React, { useCallback, useEffect, useRef } from 'react';
import { motion, useScroll, useSpring } from 'framer-motion';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { TRIP_PAGE_ORDER, useTrip, type ActiveTab } from '../../context/TripContext';

const PAGE_LABELS: Record<ActiveTab, string> = {
  landing: 'Overview',
  route: 'Route & Map',
  spend: 'Shared Spend',
  crew: 'Crew & Windows',
  settle: 'Balances & Settle',
  splitbot: 'SplitBot AI',
  summary: 'Summary & Audit',
};

function isInsideScrollableContainer(target: HTMLElement | null): boolean {
  let el: HTMLElement | null = target;
  while (el && el !== document.body && el !== document.documentElement) {
    const style = window.getComputedStyle(el);
    const canScrollY =
      (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
      el.scrollHeight > el.clientHeight + 2;
    const canScrollX =
      (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
      el.scrollWidth > el.clientWidth + 2;
    if (canScrollY || canScrollX) return true;
    el = el.parentElement;
  }
  return false;
}

export const TripJourneyRail: React.FC = () => {
  const { activeTab, setActiveTab, tripState } = useTrip();

  const downAccRef = useRef(0);
  const upAccRef = useRef(0);
  const decayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastJumpRef = useRef(0);

  const { scrollYProgress } = useScroll();
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 140,
    damping: 24,
    restDelta: 0.001,
  });

  const idx = TRIP_PAGE_ORDER.indexOf(activeTab);
  const nextPage = tripState && idx >= 0 && idx < TRIP_PAGE_ORDER.length - 1 ? TRIP_PAGE_ORDER[idx + 1] : null;
  const prevPage = tripState && idx > 0 ? TRIP_PAGE_ORDER[idx - 1] : null;

  const goNext = useCallback(() => {
    if (!nextPage) return;
    const now = Date.now();
    if (now - lastJumpRef.current < 1100) return;
    lastJumpRef.current = now;
    downAccRef.current = 0;
    upAccRef.current = 0;
    setActiveTab(nextPage);
  }, [nextPage, setActiveTab]);

  const goPrev = useCallback(() => {
    if (!prevPage) return;
    const now = Date.now();
    if (now - lastJumpRef.current < 1100) return;
    lastJumpRef.current = now;
    downAccRef.current = 0;
    upAccRef.current = 0;
    setActiveTab(prevPage);
  }, [prevPage, setActiveTab]);

  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (!tripState) return;
      if (
        document.body.style.overflow === 'hidden' ||
        document.querySelector('[role="dialog"]') ||
        isInsideScrollableContainer(e.target as HTMLElement | null)
      ) {
        return;
      }
      const doc = document.documentElement;
      const scrollTop = window.scrollY || doc.scrollTop;
      const threshold = activeTab === 'landing' ? 700 : 520;

      if (e.deltaY > 0) {
        upAccRef.current = 0;
        const atBottom = scrollTop + window.innerHeight >= doc.scrollHeight - 4;
        if (atBottom && nextPage) {
          downAccRef.current += Math.abs(e.deltaY);
          if (decayTimerRef.current) clearTimeout(decayTimerRef.current);
          decayTimerRef.current = setTimeout(() => {
            downAccRef.current = 0;
          }, 420);
          if (downAccRef.current >= threshold) goNext();
        } else {
          downAccRef.current = 0;
        }
      } else if (e.deltaY < 0) {
        downAccRef.current = 0;
        const atTop = scrollTop <= 2;
        if (atTop && prevPage) {
          upAccRef.current += Math.abs(e.deltaY);
          if (decayTimerRef.current) clearTimeout(decayTimerRef.current);
          decayTimerRef.current = setTimeout(() => {
            upAccRef.current = 0;
          }, 420);
          if (upAccRef.current >= threshold) goPrev();
        } else {
          upAccRef.current = 0;
        }
      }
    };

    window.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      window.removeEventListener('wheel', onWheel);
      if (decayTimerRef.current) clearTimeout(decayTimerRef.current);
    };
  }, [tripState, activeTab, nextPage, prevPage, goNext, goPrev]);

  if (!tripState) return null;

  return (
    <div className="no-print fixed right-2.5 top-20 bottom-24 w-1 hidden xl:flex flex-col items-center pointer-events-none z-20 select-none">
      <div className="absolute top-0 bottom-0 w-[1.5px] bg-slate-200/50 dark:bg-white/10 rounded-full" />
      <motion.div
        className="w-[2px] h-full origin-top rounded-full bg-gradient-to-b from-coral-500 via-amber-400 to-emerald-500"
        style={{ scaleY: smoothProgress }}
      />
    </div>
  );
};

export const TripPagePager: React.FC = () => {
  const { activeTab, setActiveTab, tripState } = useTrip();
  if (!tripState || activeTab === 'landing') return null;

  const idx = TRIP_PAGE_ORDER.indexOf(activeTab);
  const prevPage = idx > 0 ? TRIP_PAGE_ORDER[idx - 1] : null;
  const nextPage = idx >= 0 && idx < TRIP_PAGE_ORDER.length - 1 ? TRIP_PAGE_ORDER[idx + 1] : null;

  return (
    <div className="no-print max-w-4xl w-full mx-auto px-3 sm:px-4 mt-5 pb-28 relative z-10">
      <div className="p-3 rounded-2xl glass-card border border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-2 text-xs">
        {prevPage ? (
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() => setActiveTab(prevPage)}
            className="min-w-0 max-w-[46%] px-3 py-2 rounded-xl bg-white/80 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 hover:border-coral-400 font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-coral-500 shrink-0" />
            <span className="truncate">{PAGE_LABELS[prevPage]}</span>
          </motion.button>
        ) : (
          <span />
        )}

        <span className="text-[10px] font-mono text-slate-400 uppercase tracking-wider hidden sm:inline shrink-0">
          Page {idx + 1} / {TRIP_PAGE_ORDER.length}
        </span>

        {nextPage ? (
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() => setActiveTab(nextPage)}
            className="min-w-0 max-w-[46%] px-3.5 py-2 rounded-xl bg-coral-500 hover:bg-coral-600 text-white font-semibold shadow-sm flex items-center gap-1.5 transition-colors"
          >
            <span className="truncate">{PAGE_LABELS[nextPage]}</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </motion.button>
        ) : (
          <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400 font-bold px-2">
            End of Trip Flow ✓
          </span>
        )}
      </div>
    </div>
  );
};

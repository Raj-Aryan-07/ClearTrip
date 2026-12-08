import React, { Component, Suspense, lazy, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Loader2, WifiOff, X } from 'lucide-react';
import { TripProvider, useTrip } from './context/TripContext';
import {
  ScrollParallax,
  ScrollProgressBar,
  ScrollToTopButton,
} from './components/ui/MotionPrimitives';
import { TopHeader } from './components/layout/TopHeader';
import { FloatingDock } from './components/layout/FloatingDock';
import { TripJourneyRail, TripPagePager } from './components/layout/TripJourneyRail';
import { LandingView } from './components/landing/LandingView';
import { RouteTab } from './components/route/RouteTab';
import { SpendTab } from './components/spend/SpendTab';
import { CrewTab } from './components/crew/CrewTab';
import { SettleTab } from './components/settle/SettleTab';
import { TripEntryModal } from './components/auth/TripEntryModal';
import { TripSettingsModal } from './components/settings/TripSettingsModal';

const SummaryTab = lazy(() =>
  import('./components/summary/SummaryTab').then((m) => ({ default: m.SummaryTab }))
);
const SplitBotPage = lazy(() =>
  import('./components/splitbot/SplitBotPage').then((m) => ({ default: m.SplitBotPage }))
);

let prefetchedLazyTabs = false;

const TabFallback: React.FC = () => (
  <div className="min-h-[360px] flex flex-col items-center justify-center gap-2 text-xs font-mono text-slate-400">
    <Loader2 className="w-6 h-6 animate-spin text-coral-500" />
    <span>Loading Trip Workspace...</span>
  </div>
);

const pageTransitionVariants = {
  enter: (dir: 1 | -1) => ({
    opacity: 0,
    y: dir * 16,
    scale: 0.99,
  }),
  center: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.28, ease: [0.16, 1, 0.3, 1] as const },
  },
  exit: (dir: 1 | -1) => ({
    opacity: 0,
    y: dir * -12,
    scale: 0.992,
    transition: { duration: 0.16, ease: 'easeIn' as const },
  }),
};

const WorkspaceShell: React.FC = () => {
  const { activeTab, navDirection, isOnline, tripState, toast, dismissToast } = useTrip();

  useEffect(() => {
    if (prefetchedLazyTabs) return;
    const timer = setTimeout(() => {
      prefetchedLazyTabs = true;
      import('./components/summary/SummaryTab');
      import('./components/splitbot/SplitBotPage');
    }, 2200);
    return () => clearTimeout(timer);
  }, []);

  const renderScreen = () => {
    if (!tripState || activeTab === 'landing') return <LandingView />;
    switch (activeTab) {
      case 'route':
        return <RouteTab />;
      case 'spend':
        return <SpendTab />;
      case 'crew':
        return <CrewTab />;
      case 'settle':
        return <SettleTab />;
      case 'splitbot':
        return (
          <Suspense fallback={<TabFallback />}>
            <SplitBotPage />
          </Suspense>
        );
      case 'summary':
        return (
          <Suspense fallback={<TabFallback />}>
            <SummaryTab />
          </Suspense>
        );
      default:
        return <RouteTab />;
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between relative">
      <ScrollProgressBar />

      {/* Ambient Parallax Aura Orbs */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
        <ScrollParallax
          speed={-0.08}
          className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-coral-400/12 dark:bg-coral-500/8 blur-3xl"
        />
        <ScrollParallax
          speed={0.06}
          className="absolute top-1/2 -right-32 w-80 h-80 rounded-full bg-calmBlue-400/12 dark:bg-calmBlue-500/8 blur-3xl"
        />
      </div>

      {!isOnline && (
        <div className="no-print bg-amber-500/15 border-b border-amber-500/30 px-4 py-1.5 text-center text-[11px] font-mono text-amber-700 dark:text-amber-300 flex items-center justify-center gap-1.5 z-10">
          <WifiOff className="w-3.5 h-3.5" />
          <span>Offline Mode — Core splitting, route editing &amp; local ledger stay 100% functional.</span>
        </div>
      )}

      <TopHeader />

      <main
        className={`flex-1 ${
          activeTab === 'landing' || !tripState ? 'max-w-5xl' : 'max-w-4xl'
        } w-full mx-auto px-3 sm:px-4 pt-4 pb-28 md:pb-0 relative z-10`}
      >
        <AnimatePresence mode="wait" custom={navDirection}>
          <motion.div
            key={tripState ? activeTab : 'landing'}
            custom={navDirection}
            variants={pageTransitionVariants}
            initial="enter"
            animate="center"
            exit="exit"
            style={{ willChange: 'transform, opacity' }}
          >
            {renderScreen()}
          </motion.div>
        </AnimatePresence>
      </main>

      <TripPagePager />
      <ScrollToTopButton />
      <TripJourneyRail />

      <AnimatePresence>
        {tripState && activeTab !== 'landing' && (
          <motion.div
            initial={{ opacity: 0, y: 32 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 32 }}
            transition={{ type: 'spring', stiffness: 280, damping: 24 }}
          >
            <FloatingDock />
          </motion.div>
        )}
      </AnimatePresence>

      <TripEntryModal />
      <TripSettingsModal />

      {/* Toast Notification (top-centered on mobile, top-right on desktop to never cover dock or footer) */}
      <AnimatePresence>
        {toast && (
          <div className="no-print fixed top-16 inset-x-3 sm:inset-x-auto sm:right-4 sm:left-auto sm:translate-x-0 z-50 flex justify-center sm:justify-end pointer-events-none">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              className="pointer-events-auto px-4 py-2.5 rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-obsidian-950 text-xs font-medium shadow-2xl flex items-center gap-3 max-w-full sm:max-w-md"
            >
              <span className="truncate">{toast.text}</span>
              {toast.undoAction && (
                <button
                  type="button"
                  onClick={async (e) => {
                    const btn = e.currentTarget;
                    const toastId = toast.id;
                    btn.disabled = true;
                    try {
                      await toast.undoAction?.();
                    } catch {
                      // Error surfaced by action/repo layer
                    } finally {
                      dismissToast(toastId);
                    }
                  }}
                  className="font-mono font-bold text-coral-400 dark:text-coral-600 underline shrink-0 disabled:opacity-50"
                >
                  UNDO
                </button>
              )}
              <button type="button" onClick={() => dismissToast()} aria-label="Dismiss notification" className="shrink-0">
                <X className="w-3.5 h-3.5 opacity-70" />
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

class AppErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string; resetKey: number; lastErrorAt: number }
> {
  state = { hasError: false, message: '', resetKey: 0, lastErrorAt: 0 };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected error' };
  }

  render() {
    if (this.state.hasError) {
      const isHmrContextError = this.state.message.includes('TripProvider');
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-cream-200 dark:bg-obsidian-900">
          <div className="max-w-md w-full p-6 rounded-3xl glass-card text-center space-y-3 border border-coral-500/30 shadow-elevated">
            <div className="text-sm font-heading font-bold text-slate-900 dark:text-white">
              ClearTrip Encountered a Glitch
            </div>
            <p className="text-xs text-slate-500">
              {import.meta.env.DEV
                ? this.state.message
                : 'An unexpected glitch occurred. Use Recover Workspace or Reload to continue safely.'}
            </p>
            <div className="flex justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  const now = Date.now();
                  if (isHmrContextError || now - this.state.lastErrorAt < 2000) {
                    window.location.reload();
                    return;
                  }
                  this.setState((prev) => ({
                    hasError: false,
                    message: '',
                    resetKey: prev.resetKey + 1,
                    lastErrorAt: now,
                  }));
                }}
                className="px-4 py-2 rounded-xl bg-coral-500 text-white text-xs font-semibold"
              >
                Recover Workspace
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs"
              >
                Reload
              </button>
            </div>
          </div>
        </div>
      );
    }
    return <React.Fragment key={this.state.resetKey}>{this.props.children}</React.Fragment>;
  }
}

export function App() {
  return (
    <AppErrorBoundary>
      <TripProvider>
        <WorkspaceShell />
      </TripProvider>
    </AppErrorBoundary>
  );
}

export default App;

import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sun,
  Moon,
  Share2,
  RefreshCw,
  Copy,
  Check,
  UserCheck,
  Shield,
  LogOut,
  X,
  PlusCircle,
  Settings,
  MoreHorizontal,
} from 'lucide-react';
import { useTrip } from '../../context/TripContext';
import { ModalPortal } from '../ui/ModalPortal';

export const TopHeader: React.FC = () => {
  const {
    theme,
    toggleTheme,
    tripState,
    currentMember,
    isCurrentUserAdmin,
    activeTab,
    setActiveTab,
    refreshTrip,
    switchDemoPersona,
    setShowAuthModal,
    setShowSettingsModal,
    authEmail,
    authName,
    exitActiveTrip,
    signOutAccount,
    firebaseEnabled,
    syncStatus,
  } = useTrip();

  const isDemoTrip = tripState?.trip.id === 'demo-rajasthan-2026';

  const [showShare, setShowShare] = useState(false);
  const [showPersonaMenu, setShowPersonaMenu] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const menusRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setShowMobileMenu(false);
    setShowPersonaMenu(false);
  }, [activeTab, tripState?.trip.id]);

  useEffect(() => {
    if (!showMobileMenu && !showPersonaMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menusRef.current && !menusRef.current.contains(e.target as Node)) {
        setShowMobileMenu(false);
        setShowPersonaMenu(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowMobileMenu(false);
        setShowPersonaMenu(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [showMobileMenu, showPersonaMenu]);

  const shareUrl = tripState
    ? `${window.location.origin}/?join=${tripState.trip.joinCode}`
    : window.location.origin;

  const copyText = async (text: string, which: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard fallback ignored if denied
    }
    if (which === 'code') {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } else {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  return (
    <>
      <header className="no-print sticky top-0 z-50 w-full glass-card border-b border-slate-200/80 dark:border-white/10 px-2.5 sm:px-4 py-2 sm:py-2.5">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-1.5 sm:gap-2">
          {/* Brand + Active Trip */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1 overflow-hidden">
            <button
              type="button"
              onClick={() => setActiveTab('landing')}
              className="flex items-center gap-2 text-left group shrink-0"
              title="ClearTrip Home & Switch Trips"
            >
              <motion.div
                whileTap={{ scale: 0.94 }}
                className="w-8 h-8 rounded-xl bg-gradient-to-tr from-coral-500 to-amber-500 flex items-center justify-center text-white shadow-glow-coral font-heading font-bold text-xs"
              >
                CT
              </motion.div>
              <div className="hidden sm:block">
                <span className="block text-sm font-heading font-bold text-slate-900 dark:text-white leading-none group-hover:text-coral-500 transition-colors">
                  ClearTrip
                </span>
                <span className="block text-[10px] font-mono text-slate-400">
                  {isDemoTrip ? 'Demo Sandbox' : firebaseEnabled ? 'Cloud Sync' : 'Local Multi-Tab'}
                </span>
              </div>
            </button>

            {tripState && (
              <div className="min-w-0 flex-1 sm:flex-initial pl-1.5 sm:pl-2 border-l border-slate-200 dark:border-white/10 flex items-center gap-1.5 overflow-hidden">
                <span className="text-xs sm:text-sm font-heading font-semibold text-slate-800 dark:text-slate-100 truncate min-w-0 sm:max-w-[200px]">
                  {tripState.trip.name}
                </span>
                {isDemoTrip && (
                  <span className="hidden sm:inline-flex text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded-full shrink-0 bg-amber-500/15 text-amber-600 dark:text-amber-400">
                    Demo
                  </span>
                )}
                <span
                  className={`${
                    tripState.trip.status === 'open' ? 'hidden sm:inline-flex' : 'inline-flex'
                  } text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded-full shrink-0 ${
                    tripState.trip.status === 'open'
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {tripState.trip.status}
                </span>
              </div>
            )}
          </div>

          {/* Right Controls */}
          <div ref={menusRef} className="flex items-center gap-1.5 md:gap-2 shrink-0">
            {tripState && (
              <>
                <button
                  type="button"
                  disabled={syncStatus === 'syncing'}
                  onClick={() => refreshTrip()}
                  title="Sync & refresh latest trip data"
                  aria-label="Sync and refresh trip"
                  className={`hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-mono font-semibold transition-colors disabled:opacity-60 ${
                    syncStatus === 'error'
                      ? 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/25'
                      : syncStatus === 'offline'
                      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25'
                      : syncStatus === 'syncing'
                      ? 'bg-calmBlue-500/10 text-calmBlue-600 dark:text-calmBlue-300 border-calmBlue-500/25'
                      : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20 hover:bg-emerald-500/15'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      syncStatus === 'error'
                        ? 'bg-red-500'
                        : syncStatus === 'offline'
                        ? 'bg-amber-500'
                        : syncStatus === 'syncing'
                        ? 'bg-calmBlue-500 animate-ping'
                        : 'bg-emerald-500 animate-pulse'
                    }`}
                  />
                  <span>
                    {syncStatus === 'error'
                      ? 'Retry Sync'
                      : syncStatus === 'offline'
                      ? 'Offline'
                      : syncStatus === 'syncing'
                      ? 'Syncing'
                      : 'Synced'}
                  </span>
                  <RefreshCw className={`w-3 h-3 opacity-75 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                </button>

                <motion.button
                  whileTap={{ scale: 0.94 }}
                  type="button"
                  onClick={() => setShowShare(true)}
                  aria-label="Share trip invite code and link"
                  className="hidden md:flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-coral-500/10 hover:bg-coral-500/20 text-coral-600 dark:text-coral-400 border border-coral-500/25 text-xs font-semibold transition-colors min-h-[36px]"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Invite</span>
                </motion.button>
              </>
            )}

            <motion.button
              whileTap={{ scale: 0.94 }}
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="hidden md:inline-flex p-2 rounded-xl bg-white/80 dark:bg-obsidian-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-white/10 hover:text-coral-500 transition-colors"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </motion.button>

            <motion.button
              whileTap={{ scale: 0.94 }}
              type="button"
              onClick={() => setShowSettingsModal(true)}
              aria-label="Open app and trip settings"
              title="App & Trip Settings"
              className="hidden md:inline-flex p-2 rounded-xl bg-white/80 dark:bg-obsidian-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-white/10 hover:text-coral-500 transition-colors"
            >
              <Settings className="w-4 h-4" />
            </motion.button>

            {/* Mobile Overflow Menu (< 768px) */}
            <div className="relative md:hidden">
              <motion.button
                whileTap={{ scale: 0.94 }}
                type="button"
                onClick={() => {
                  setShowMobileMenu((v) => !v);
                  setShowPersonaMenu(false);
                }}
                aria-label="Open trip actions menu"
                className="p-2 rounded-xl bg-white/85 dark:bg-obsidian-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-white/10 min-h-[34px] min-w-[34px] flex items-center justify-center"
              >
                <MoreHorizontal className="w-4 h-4" />
              </motion.button>

              <AnimatePresence>
                {showMobileMenu && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.96 }}
                    className="absolute right-0 mt-2 w-[min(14rem,calc(100vw-1.25rem))] p-2 rounded-2xl bg-white dark:bg-obsidian-900 border border-slate-200 dark:border-white/15 shadow-2xl z-50 space-y-1"
                  >
                    {tripState && (
                      <>
                        <button
                          type="button"
                          disabled={syncStatus === 'syncing'}
                          onClick={() => {
                            refreshTrip();
                            setShowMobileMenu(false);
                          }}
                          className="w-full px-2.5 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-obsidian-800 flex items-center justify-between disabled:opacity-60"
                        >
                          <span className="flex items-center gap-2">
                            <span
                              className={`w-2 h-2 rounded-full ${
                                syncStatus === 'error'
                                  ? 'bg-red-500'
                                  : syncStatus === 'offline'
                                  ? 'bg-amber-500'
                                  : syncStatus === 'syncing'
                                  ? 'bg-calmBlue-500 animate-ping'
                                  : 'bg-emerald-500'
                              }`}
                            />
                            <span>
                              {syncStatus === 'error'
                                ? 'Retry Sync'
                                : syncStatus === 'offline'
                                ? 'Offline'
                                : syncStatus === 'syncing'
                                ? 'Syncing...'
                                : 'Synced · Refresh'}
                            </span>
                          </span>
                          <RefreshCw className={`w-3.5 h-3.5 opacity-70 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setShowMobileMenu(false);
                            setShowShare(true);
                          }}
                          className="w-full px-2.5 py-2 rounded-xl text-xs font-semibold text-coral-600 dark:text-coral-400 hover:bg-coral-500/10 flex items-center gap-2"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>Invite &amp; Share Code</span>
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        toggleTheme();
                        setShowMobileMenu(false);
                      }}
                      className="w-full px-2.5 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-obsidian-800 flex items-center gap-2"
                    >
                      {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
                      <span>{theme === 'light' ? 'Dark Mode' : 'Light Mode'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowMobileMenu(false);
                        setShowSettingsModal(true);
                      }}
                      className="w-full px-2.5 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-obsidian-800 flex items-center gap-2"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      <span>App &amp; Trip Settings</span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {currentMember ? (
              <div className="relative">
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  type="button"
                  onClick={() => {
                    setShowPersonaMenu((v) => !v);
                    setShowMobileMenu(false);
                  }}
                  className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl border text-xs font-medium min-h-[34px] sm:min-h-0 ${
                    isDemoTrip
                      ? 'bg-amber-500/10 border-amber-500/35 text-amber-800 dark:text-amber-200'
                      : 'bg-white/90 dark:bg-obsidian-800 border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: currentMember.colorToken }}
                  />
                  <span className="max-w-[58px] sm:max-w-[95px] truncate font-semibold">
                    {isDemoTrip && <span className="hidden sm:inline">Demo: </span>}
                    {currentMember.displayName}
                  </span>
                  {isCurrentUserAdmin && !isDemoTrip && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-coral-500/15 text-coral-600 dark:text-coral-400 text-[9px] font-mono font-bold uppercase">
                      <Shield className="w-2.5 h-2.5" />
                      <span>Admin</span>
                    </span>
                  )}
                </motion.button>

                <AnimatePresence>
                  {showPersonaMenu && tripState && (
                    <motion.div
                      initial={{ opacity: 0, y: 6, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.96 }}
                      className="absolute right-0 mt-2 w-[min(16rem,calc(100vw-1.25rem))] p-3 rounded-2xl glass-card bg-white/95 dark:bg-obsidian-900/95 border border-slate-200 dark:border-white/10 shadow-elevated z-50 space-y-2.5"
                    >
                      <div className="pb-2 border-b border-slate-200/70 dark:border-white/10 space-y-0.5">
                        <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                          {isDemoTrip
                            ? 'Demo Sandbox Persona'
                            : `Active Trip Member (${currentMember.role})`}
                        </div>
                        <div className="text-xs font-heading font-bold text-slate-800 dark:text-white truncate">
                          {currentMember.displayName}
                        </div>
                        {isDemoTrip ? (
                          <div className="text-[10px] text-amber-600 dark:text-amber-400">
                            Sample trip · separate from personal login
                          </div>
                        ) : authEmail ? (
                          <div className="text-[10px] text-emerald-600 dark:text-emerald-400 truncate">
                            Account: {authName || authEmail.split('@')[0]} ({authEmail})
                          </div>
                        ) : (
                          <div className="text-[10px] text-slate-400 truncate">
                            Guest session · Sign in to link account
                          </div>
                        )}
                      </div>

                      {isDemoTrip && authEmail && (
                        <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/25 space-y-1.5">
                          <div className="text-[10px] font-mono uppercase text-emerald-700 dark:text-emerald-300 font-bold">
                            Your Signed-In Account
                          </div>
                          <div className="text-[11px] font-semibold text-slate-800 dark:text-white truncate">
                            {authName || authEmail.split('@')[0]} · {authEmail}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setShowPersonaMenu(false);
                              exitActiveTrip();
                            }}
                            className="w-full py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                          >
                            Exit Demo to My Account
                          </button>
                        </div>
                      )}

                      {isDemoTrip && (
                        <div className="space-y-1">
                          <div className="text-[10px] font-mono uppercase text-slate-400">
                            Preview Demo As
                          </div>
                          {tripState.members.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                switchDemoPersona(m.id);
                                setShowPersonaMenu(false);
                              }}
                              className={`w-full px-2.5 py-1.5 rounded-xl text-xs flex items-center justify-between transition-colors ${
                                m.id === currentMember.id
                                  ? 'bg-coral-500/15 text-coral-600 dark:text-coral-300 font-semibold'
                                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-obsidian-800'
                              }`}
                            >
                              <span className="flex items-center gap-2 truncate">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: m.colorToken }}
                                />
                                <span className="truncate">{m.displayName}</span>
                              </span>
                              <span
                                className={`text-[10px] font-mono uppercase font-bold ${
                                  m.role === 'admin' ? 'text-coral-500' : 'opacity-70'
                                }`}
                              >
                                {m.role}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="pt-2 border-t border-slate-200/70 dark:border-white/10 space-y-1">
                        <button
                          type="button"
                          onClick={() => {
                            setShowPersonaMenu(false);
                            setShowAuthModal(true);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-xl text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-obsidian-800 flex items-center gap-2"
                        >
                          <PlusCircle className="w-3.5 h-3.5 text-coral-500" />
                          <span>Login / Join / New Trip</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowPersonaMenu(false);
                            exitActiveTrip();
                          }}
                          className="w-full px-2.5 py-1.5 rounded-xl text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-obsidian-800 flex items-center gap-2"
                        >
                          <LogOut className="w-3.5 h-3.5 text-amber-500" />
                          <span>{isDemoTrip ? 'Exit Demo & Return Home' : 'Exit Trip to Home'}</span>
                        </button>
                        {authEmail && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowPersonaMenu(false);
                              signOutAccount();
                            }}
                            className="w-full px-2.5 py-1.5 rounded-xl text-xs text-red-600 dark:text-red-400 hover:bg-red-500/10 flex items-center gap-2"
                          >
                            <LogOut className="w-3.5 h-3.5" />
                            <span>Sign Out ({authName || authEmail.split('@')[0]})</span>
                          </button>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  type="button"
                  onClick={() => setShowAuthModal(true)}
                  className="px-3.5 py-1.5 rounded-xl bg-coral-500 hover:bg-coral-600 text-white text-xs font-semibold shadow-glow-coral flex items-center gap-1.5"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>{authName || (authEmail ? authEmail.split('@')[0] : 'Login / Sign In')}</span>
                </motion.button>
                {authEmail && (
                  <motion.button
                    whileTap={{ scale: 0.95 }}
                    type="button"
                    onClick={signOutAccount}
                    title="Sign Out"
                    className="p-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white/90 dark:bg-obsidian-800 text-slate-500 hover:text-red-500 transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </motion.button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Invite Share Modal */}
      <AnimatePresence>
        {showShare && tripState && (
          <ModalPortal>
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md p-6 rounded-3xl bg-white dark:bg-obsidian-900 border border-slate-200 dark:border-white/10 shadow-2xl space-y-4 relative my-auto"
            >
              <button
                type="button"
                onClick={() => setShowShare(false)}
                aria-label="Close invite modal"
                className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>

              <div>
                <span className="text-[10px] font-mono uppercase tracking-wider text-coral-500 font-bold">
                  Invite Friends Anytime
                </span>
                <h3 className="text-lg font-heading font-bold text-slate-900 dark:text-white mt-0.5">
                  Share "{tripState.trip.name}"
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Anyone joining mid-trip gets their join timestamp recorded automatically and is excluded from earlier expenses by default.
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-cream-200 dark:bg-obsidian-800 border border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] font-mono uppercase text-slate-400">Join Code</div>
                  <div className="text-xl font-mono font-bold tracking-widest text-slate-900 dark:text-white">
                    {tripState.trip.joinCode}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(tripState.trip.joinCode, 'code')}
                  className="px-3.5 py-2 rounded-xl bg-coral-500 hover:bg-coral-600 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
                </button>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200/80 dark:border-white/10 space-y-2">
                <div className="text-[10px] font-mono uppercase text-slate-400">Shareable Invite Link</div>
                <div className="text-xs font-mono text-slate-700 dark:text-slate-300 break-all">
                  {shareUrl}
                </div>
                <button
                  type="button"
                  onClick={() => copyText(shareUrl, 'link')}
                  className="w-full py-2 rounded-xl border border-slate-200 dark:border-white/10 hover:border-coral-400 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? 'Invite Link Copied!' : 'Copy Shareable Link'}</span>
                </button>
              </div>
            </motion.div>
          </ModalPortal>
        )}
      </AnimatePresence>
    </>
  );
};

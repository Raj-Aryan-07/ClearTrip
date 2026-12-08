import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Send,
  Volume2,
  VolumeX,
  Sparkles,
  CheckCircle2,
  XCircle,
  ArrowRight,
  Clock,
  History,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Copy,
  Check,
  Square,
  Download,
  ShieldCheck,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
} from 'recharts';
import { useTrip } from '../../context/TripContext';
import {
  answerTripQuestionDeterministic,
  buildCategoryTotals,
  buildTripOverviewForAI,
  formatCurrencyMinor,
  getTripDayNumber,
  type ExplainerReply,
} from '../../engine';
import { narratePacketWithOptionalAI } from '../../utils/aiClient';
import type { ExplainGraphMode } from '../../types';

type BotMood = 'idle' | 'listening' | 'drawing' | 'talking';

interface ChatLogEntry {
  id: string;
  role: 'user' | 'bot';
  text: string;
  timestamp: number;
}

interface SplitBotAvatarProps {
  mood: BotMood;
  mouthOpenness: number;
  onTap: () => void;
}

const SplitBotAvatar: React.FC<SplitBotAvatarProps> = ({ mood, mouthOpenness, onTap }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [look, setLook] = useState({ x: 0, y: 0 });
  const [blink, setBlink] = useState(false);

  useEffect(() => {
    let ticking = false;
    const onMove = (e: MouseEvent) => {
      if (!containerRef.current || ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        if (!containerRef.current) {
          ticking = false;
          return;
        }
        const rect = containerRef.current.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const rx = Math.max(-1, Math.min(1, (e.clientX - cx) / (window.innerWidth * 0.55)));
        const ry = Math.max(-1, Math.min(1, (e.clientY - cy) / (window.innerHeight * 0.55)));
        setLook({ x: rx * 3.8, y: ry * 2.8 });
        ticking = false;
      });
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMove);
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let blinkOffTimer: ReturnType<typeof setTimeout> | null = null;
    let active = true;
    const loop = () => {
      timer = setTimeout(() => {
        if (!active) return;
        setBlink(true);
        blinkOffTimer = setTimeout(() => {
          if (!active) return;
          setBlink(false);
          loop();
        }, 150);
      }, 2600 + Math.random() * 2400);
    };
    loop();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      if (blinkOffTimer) clearTimeout(blinkOffTimer);
    };
  }, []);

  const accent =
    mood === 'drawing'
      ? '#3B82F6'
      : mood === 'talking'
      ? '#10B981'
      : mood === 'listening'
      ? '#F59E0B'
      : '#E86C4A';

  return (
    <motion.div
      ref={containerRef}
      onClick={onTap}
      whileHover={{ scale: 1.04 }}
      whileTap={{ scale: 0.96 }}
      title="Tap SplitBot"
      className="w-52 h-56 sm:w-60 sm:h-64 shrink-0 select-none cursor-pointer relative"
    >
      {/* Subtle Ambient Aura Behind Robot */}
      <div
        className="absolute inset-4 rounded-full blur-2xl opacity-35 pointer-events-none transition-colors duration-500"
        style={{ background: `radial-gradient(circle, ${accent}55 0%, transparent 70%)` }}
      />

      <svg viewBox="0 0 220 245" className="w-full h-full overflow-visible relative z-10">
        <defs>
          {/* Realistic 3D Porcelain Sphere & Torso Gradients */}
          <radialGradient id="sb3DHead" cx="34%" cy="24%" r="72%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="45%" stopColor="#F8FAFC" />
            <stop offset="78%" stopColor="#DDE5F0" />
            <stop offset="94%" stopColor="#BAC6D8" />
            <stop offset="100%" stopColor="#E2E8F0" />
          </radialGradient>

          <radialGradient id="sb3DTorso" cx="35%" cy="22%" r="76%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="50%" stopColor="#EEF2F7" />
            <stop offset="84%" stopColor="#CBD5E1" />
            <stop offset="100%" stopColor="#B0BEC5" />
          </radialGradient>

          <linearGradient id="sb3DMetal" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#E2E8F0" />
            <stop offset="45%" stopColor="#94A3B8" />
            <stop offset="100%" stopColor="#475569" />
          </linearGradient>

          <linearGradient id="sb3DVisor" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#1E293B" />
            <stop offset="45%" stopColor="#0B1120" />
            <stop offset="100%" stopColor="#020617" />
          </linearGradient>

          <linearGradient id="sbVisorSheen" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.28)" />
            <stop offset="55%" stopColor="rgba(255,255,255,0.04)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0)" />
          </linearGradient>

          <radialGradient id="sbGroundBlur" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(15, 23, 42, 0.30)" />
            <stop offset="70%" stopColor="rgba(15, 23, 42, 0.10)" />
            <stop offset="100%" stopColor="rgba(15, 23, 42, 0)" />
          </radialGradient>

          <filter id="sbAccentGlow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="3.8" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          <filter id="sbSoftDrop" x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="8" stdDeviation="6" floodColor="#0F172A" floodOpacity="0.16" />
          </filter>
        </defs>

        {/* Realistic Soft Radial Ground Shadow */}
        <motion.ellipse
          cx="110"
          cy="226"
          rx="54"
          ry="12"
          fill="url(#sbGroundBlur)"
          animate={{ scaleX: [1, 0.84, 1], opacity: [0.85, 0.5, 0.85] }}
          transition={{ repeat: Infinity, duration: 3.2, ease: 'easeInOut' }}
          style={{ transformOrigin: '110px 226px' }}
        />

        {/* Floating Body + Head Assembly */}
        <motion.g
          animate={{ y: [-6, 5, -6] }}
          transition={{ repeat: Infinity, duration: 3.2, ease: 'easeInOut' }}
          filter="url(#sbSoftDrop)"
        >
          {/* Sculpted Metallic Neck Shadow Collar */}
          <ellipse cx="110" cy="140" rx="22" ry="7" fill="#64748B" />
          <ellipse cx="110" cy="138" rx="19" ry="5.5" fill="#1E293B" />

          {/* Plump 3D Chibi Torso */}
          <path
            d="M 70 142 Q 110 132 150 142 Q 164 176 149 199 Q 110 214 71 199 Q 56 176 70 142 Z"
            fill="url(#sb3DTorso)"
          />
          {/* Top-left Ceramic Specular Highlight on Torso */}
          <ellipse cx="86" cy="160" rx="10" ry="16" transform="rotate(-14 86 160)" fill="rgba(255,255,255,0.55)" />
          {/* Ambient Under-chin Shadow on Upper Chest */}
          <ellipse cx="110" cy="145" rx="34" ry="8" fill="rgba(15, 23, 42, 0.14)" />

          {/* Layered 3D Chest Core Reactor */}
          <circle cx="110" cy="172" r="14" fill="url(#sb3DMetal)" />
          <circle cx="110" cy="172" r="11" fill="#0F172A" />
          <circle cx="110" cy="172" r="8.5" fill="none" stroke={accent} strokeWidth="1" opacity="0.45" />
          <motion.circle
            cx="110"
            cy="172"
            r="6"
            fill={accent}
            filter="url(#sbAccentGlow)"
            animate={{ scale: [0.92, 1.12, 0.92], opacity: [0.8, 1, 0.8] }}
            transition={{ repeat: Infinity, duration: 1.9 }}
            style={{ transformOrigin: '110px 172px' }}
          />
          <circle cx="108" cy="170" r="2" fill="rgba(255,255,255,0.75)" />

          {/* Left Sculpted Floating Arm */}
          <motion.g
            animate={{ rotate: [-3, 5, -3] }}
            transition={{ repeat: Infinity, duration: 3.1, ease: 'easeInOut' }}
            style={{ transformOrigin: '64px 154px' }}
          >
            <ellipse cx="52" cy="166" rx="11" ry="18" transform="rotate(14 52 166)" fill="url(#sb3DTorso)" />
            <ellipse cx="48" cy="158" rx="4" ry="7" transform="rotate(14 48 158)" fill="rgba(255,255,255,0.65)" />
          </motion.g>

          {/* Right Expressive Floating Arm */}
          <motion.g
            animate={{
              rotate:
                mood === 'drawing'
                  ? [-22, -46, -22]
                  : mood === 'talking'
                  ? [-6, 18, -6]
                  : [0, 14, 0],
            }}
            transition={{ repeat: Infinity, duration: mood === 'drawing' ? 0.75 : 2.3, ease: 'easeInOut' }}
            style={{ transformOrigin: '154px 154px' }}
          >
            <ellipse cx="168" cy="164" rx="11" ry="18" transform="rotate(-16 168 164)" fill="url(#sb3DTorso)" />
            <ellipse cx="164" cy="156" rx="4" ry="7" transform="rotate(-16 164 156)" fill="rgba(255,255,255,0.65)" />
          </motion.g>

          {/* Articulated Head Assembly */}
          <motion.g
            animate={{ rotate: look.x * 1.15 }}
            transition={{ type: 'spring', stiffness: 90, damping: 16 }}
            style={{ transformOrigin: '110px 92px' }}
          >
            {/* 3D Chrome Antenna + Glowing Orb */}
            <rect x="107.5" y="20" width="5" height="22" rx="2.5" fill="url(#sb3DMetal)" />
            <circle cx="110" cy="40" r="8" fill="url(#sb3DMetal)" />
            <motion.circle
              cx="110"
              cy="17"
              r="8"
              fill={accent}
              filter="url(#sbAccentGlow)"
              animate={{ scale: mood === 'drawing' ? [1, 1.32, 1] : [1, 1.12, 1] }}
              transition={{ repeat: Infinity, duration: mood === 'drawing' ? 0.85 : 2.2 }}
              style={{ transformOrigin: '110px 17px' }}
            />
            <circle cx="107.5" cy="14.5" r="2.6" fill="rgba(255,255,255,0.8)" />

            {/* Sculpted 3D Headphone Ear Cups with Accent Ring */}
            <g>
              <rect x="37" y="75" width="15" height="34" rx="7.5" fill="url(#sb3DMetal)" />
              <rect x="40" y="81" width="4" height="22" rx="2" fill={accent} filter="url(#sbAccentGlow)" opacity="0.85" />
              <rect x="168" y="75" width="15" height="34" rx="7.5" fill="url(#sb3DMetal)" />
              <rect x="176" y="81" width="4" height="22" rx="2" fill={accent} filter="url(#sbAccentGlow)" opacity="0.85" />
            </g>

            {/* Plump 3D Porcelain Head Dome */}
            <ellipse cx="110" cy="92" rx="64" ry="53" fill="url(#sb3DHead)" />
            {/* Forehead Ceramic Specular Highlight */}
            <ellipse cx="82" cy="58" rx="24" ry="10" transform="rotate(-18 82 58)" fill="rgba(255,255,255,0.72)" />

            {/* Visor Recessed Frame + Deep Obsidian Glass */}
            <rect x="54" y="67" width="112" height="52" rx="25" fill="url(#sb3DMetal)" opacity="0.45" />
            <rect x="56" y="69" width="108" height="48" rx="23" fill="url(#sb3DVisor)" />

            {/* Glossy Studio Glass Reflection on Visor */}
            <path
              d="M 66 73 Q 110 68 154 73 Q 158 84 148 87 Q 108 79 68 87 Q 60 84 66 73 Z"
              fill="url(#sbVisorSheen)"
            />

            {/* Soft Kawaii Cheek Blushes Inside Visor */}
            <ellipse cx="72" cy="103" rx="7" ry="3.5" fill="#FB7185" opacity="0.28" />
            <ellipse cx="148" cy="103" rx="7" ry="3.5" fill="#FB7185" opacity="0.28" />

            {/* Expressive 3D Kawaii Eyes */}
            {blink ? (
              <>
                <path d="M 74 93 Q 85 82 96 93" fill="none" stroke={accent} strokeWidth="3.8" strokeLinecap="round" filter="url(#sbAccentGlow)" />
                <path d="M 124 93 Q 135 82 146 93" fill="none" stroke={accent} strokeWidth="3.8" strokeLinecap="round" filter="url(#sbAccentGlow)" />
              </>
            ) : (
              <>
                {/* Left Eye */}
                <circle cx={85 + look.x} cy={92 + look.y} r="10.5" fill={accent} filter="url(#sbAccentGlow)" />
                <circle cx={85 + look.x} cy={92 + look.y} r="6.5" fill="#020617" />
                <circle cx={88 + look.x} cy={88.5 + look.y} r="3.1" fill="#FFFFFF" />
                <circle cx={82.5 + look.x} cy={94.5 + look.y} r="1.4" fill="rgba(255,255,255,0.7)" />

                {/* Right Eye */}
                <circle cx={135 + look.x} cy={92 + look.y} r="10.5" fill={accent} filter="url(#sbAccentGlow)" />
                <circle cx={135 + look.x} cy={92 + look.y} r="6.5" fill="#020617" />
                <circle cx={138 + look.x} cy={88.5 + look.y} r="3.1" fill="#FFFFFF" />
                <circle cx={132.5 + look.x} cy={94.5 + look.y} r="1.4" fill="rgba(255,255,255,0.7)" />
              </>
            )}

            {/* Expressive Mouth */}
            {mood === 'talking' || mouthOpenness > 0.1 ? (
              <ellipse
                cx="110"
                cy="107"
                rx={7.5 + mouthOpenness * 2}
                ry={2.8 + mouthOpenness * 4.5}
                fill={accent}
                filter="url(#sbAccentGlow)"
              />
            ) : (
              <path
                d="M 102 104.5 Q 110 111.5 118 104.5"
                fill="none"
                stroke={accent}
                strokeWidth="3"
                strokeLinecap="round"
                filter="url(#sbAccentGlow)"
              />
            )}
          </motion.g>
        </motion.g>
      </svg>
    </motion.div>
  );
};

export const SplitBotPage: React.FC = () => {
  const { tripState, currentMember, balances, settlementsPlan, invariants } = useTrip();

  const [question, setQuestion] = useState('');
  const [lastAsked, setLastAsked] = useState<string | null>(null);
  const [mood, setMood] = useState<BotMood>('idle');
  const [mouthOpen, setMouthOpen] = useState(0);
  const [voiceOn, setVoiceOn] = useState(true);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [copiedReply, setCopiedReply] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [visibleChars, setVisibleChars] = useState(0);

  const [reply, setReply] = useState<ExplainerReply | null>(null);
  const [activeGraph, setActiveGraph] = useState<ExplainGraphMode>('settlement-morph');
  const [chatLog, setChatLog] = useState<ChatLogEntry[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const boundaryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const replyPlayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const askReqIdRef = useRef(0);
  const autoReadInitRef = useRef(false);
  const prevLedgerSigRef = useRef<string | null>(null);

  const activeExpenseSumMinor = tripState
    ? tripState.expenses.filter((e) => !e.isDeleted).reduce((s, e) => s + e.amountMinor, 0)
    : 0;
  const ledgerSig = tripState
    ? `${tripState.trip.id}:${currentMember?.id ?? ''}:${tripState.trip.startDate}:${tripState.trip.endDate}:${tripState.trip.initialBudgetMinor ?? ''}:${tripState.trip.returnReserveMinor ?? ''}:${tripState.expenses.length}:${activeExpenseSumMinor}:${tripState.settlements.length}:${tripState.members.length}:${balances.map((b) => b.netMinor).join(',')}`
    : '';

  useEffect(() => {
    if (prevLedgerSigRef.current === null) {
      prevLedgerSigRef.current = ledgerSig;
      return;
    }
    if (prevLedgerSigRef.current !== ledgerSig) {
      prevLedgerSigRef.current = ledgerSig;
      setReply(null);
      setLastAsked(null);
    }
  }, [ledgerSig]);

  useEffect(() => {
    return () => {
      askReqIdRef.current += 1;
      if (timerRef.current) clearInterval(timerRef.current);
      if (boundaryTimerRef.current) clearTimeout(boundaryTimerRef.current);
      if (replyPlayTimerRef.current) clearTimeout(replyPlayTimerRef.current);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (autoReadInitRef.current || !tripState || !currentMember || !voiceOn) return;
    autoReadInitRef.current = true;
    const initial = answerTripQuestionDeterministic(
      tripState,
      'What do I owe, to whom, and from when?',
      currentMember.id
    );
    const t = setTimeout(() => {
      playSynchronizedReply(initial.text, true);
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripState?.trip.id, currentMember?.id]);

  if (!tripState || !currentMember) return null;

  const currency = tripState.trip.baseCurrency || 'INR';
  const memberById = new Map(tripState.members.map((m) => [m.id, m]));

  const currentReply =
    reply ??
    answerTripQuestionDeterministic(
      tripState,
      'What do I owe, to whom, and from when?',
      currentMember.id
    );

  const isStreaming = Boolean(reply && visibleChars < currentReply.text.length);
  const displayedText = isStreaming
    ? currentReply.text.slice(0, visibleChars)
    : currentReply.text;

  const stopSpeech = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (boundaryTimerRef.current) {
      clearTimeout(boundaryTimerRef.current);
      boundaryTimerRef.current = null;
    }
    if (replyPlayTimerRef.current) {
      clearTimeout(replyPlayTimerRef.current);
      replyPlayTimerRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setMouthOpen(0);
    setIsSpeaking(false);
    setMood('idle');
  };

  const playSynchronizedReply = (text: string, enableVoice: boolean) => {
    stopSpeech();
    setVisibleChars(0);
    setMood('talking');

    if (enableVoice && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      setIsSpeaking(true);
      const utt = new SpeechSynthesisUtterance(text);
      utt.rate = 1.02;
      utt.onboundary = (e) => {
        setVisibleChars((prev) => Math.max(prev, e.charIndex + (e.charLength || 4)));
        setMouthOpen(0.75);
        if (boundaryTimerRef.current) clearTimeout(boundaryTimerRef.current);
        boundaryTimerRef.current = setTimeout(() => setMouthOpen(0.2), 110);
      };
      utt.onend = () => {
        if (boundaryTimerRef.current) {
          clearTimeout(boundaryTimerRef.current);
          boundaryTimerRef.current = null;
        }
        setVisibleChars(text.length);
        setMouthOpen(0);
        setIsSpeaking(false);
        setMood('idle');
      };
      utt.onerror = () => {
        if (boundaryTimerRef.current) {
          clearTimeout(boundaryTimerRef.current);
          boundaryTimerRef.current = null;
        }
        setIsSpeaking(false);
        setMouthOpen(0);
        if (!timerRef.current) setMood('idle');
      };
      window.speechSynthesis.speak(utt);
    }

    let idx = 0;
    timerRef.current = setInterval(() => {
      idx += 3;
      setVisibleChars(idx);
      setMouthOpen(Math.abs(Math.sin(idx * 0.3)) * 0.75);
      if (idx >= text.length) {
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setVisibleChars(text.length);
        setMouthOpen(0);
        if (
          !enableVoice ||
          typeof window === 'undefined' ||
          !('speechSynthesis' in window) ||
          !window.speechSynthesis.speaking
        ) {
          setIsSpeaking(false);
          setMood('idle');
        }
      }
    }, 24);
  };

  const askBot = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || mood === 'drawing') return;
    const reqId = ++askReqIdRef.current;
    stopSpeech();
    setLastAsked(trimmed);
    setMood('drawing');

    const recentHistory = chatLog.slice(-6).map((m) => ({ role: m.role, text: m.text }));
    const baseReply = answerTripQuestionDeterministic(
      tripState,
      trimmed,
      currentMember.id,
      recentHistory
    );
    setActiveGraph(baseReply.graphMode);

    let finalText = baseReply.text;
    try {
      const tripOverview = buildTripOverviewForAI(tripState);
      const aiText = await narratePacketWithOptionalAI(
        trimmed,
        baseReply.packet,
        tripOverview,
        recentHistory
      );
      if (askReqIdRef.current !== reqId) return;
      if (aiText) finalText = aiText;
    } catch {
      if (askReqIdRef.current !== reqId) return;
    }

    const fullReply: ExplainerReply = { ...baseReply, text: finalText };
    setReply(fullReply);
    const makeId = (prefix: string) =>
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `${prefix}-${crypto.randomUUID()}`
        : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setChatLog((prev) => [
      ...prev,
      { id: makeId('u'), role: 'user', text: trimmed, timestamp: Date.now() },
      { id: makeId('b'), role: 'bot', text: finalText, timestamp: Date.now() },
    ]);

    replyPlayTimerRef.current = setTimeout(() => {
      if (askReqIdRef.current !== reqId) return;
      playSynchronizedReply(finalText, voiceOn);
    }, 340);
  };

  const lateMember = tripState.members.find(
    (m) => m.periods[0]?.from && m.periods[0].from > tripState.trip.startDate
  );
  const otherMember = tripState.members.find((m) => m.id !== currentMember.id);

  const quickPrompts = [
    'What do I owe, to whom, and from when?',
    'With 12k budget, how much can we spend safely and still return?',
    lateMember
      ? `Why does ${lateMember.displayName} pay less?`
      : otherMember
      ? `How much does ${otherMember.displayName} owe or pay?`
      : `When am I active and what is included?`,
    'How did debts shrink?',
    'Which category cost the most?',
  ];

  const dynamicPlaceholder = lateMember
    ? `Ask SplitBot: e.g. "Why was ${lateMember.displayName} excluded?" or "What do I owe?"`
    : otherMember
    ? `Ask SplitBot: e.g. "How much does ${otherMember.displayName} owe?" or "What do I owe?"`
    : 'Ask SplitBot: e.g. "What do I owe, to whom, and from when?" or "Which category cost the most?"';

  const paidConsumedData = balances.map((b) => ({
    name: memberById.get(b.memberId)?.displayName ?? b.memberId,
    Paid: Number((b.paidMinor / 100).toFixed(2)),
    Consumed: Number((b.consumedMinor / 100).toFixed(2)),
    id: b.memberId,
  }));

  const categoryChartData = buildCategoryTotals(tripState.expenses).map((c) => ({
    name: c.category.toUpperCase(),
    Spent: Number((c.totalMinor / 100).toFixed(2)),
  }));

  const rawTripDays = getTripDayNumber(tripState.trip.startDate, tripState.trip.endDate);
  const totalTripDays = Number.isFinite(rawTripDays) ? Math.max(1, rawTripDays) : 1;

  return (
    <div className="w-full max-w-4xl mx-auto pb-4 space-y-4">
      {/* ================================================================ */}
      {/* TOP BAR (SEPARATE DEDICATED BOT HEADER)                          */}
      {/* ================================================================ */}
      <div className="p-3.5 rounded-2xl glass-card border border-slate-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-full bg-coral-500/15 text-coral-500 flex items-center justify-center">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-heading font-bold text-slate-900 dark:text-white">
                SplitBot • Visual Ledger Assistant
              </h2>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold uppercase tracking-wider">
                Reads Live Logs
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Deterministic Proof over Expenses, Join Windows &amp; Audit History
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              if (voiceOn) stopSpeech();
              setVoiceOn((v) => !v);
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium transition-colors border ${
              voiceOn
                ? 'bg-coral-500/15 text-coral-600 dark:text-coral-300 border-coral-500/30'
                : 'bg-slate-100 dark:bg-obsidian-800 text-slate-500 border-slate-200/70 dark:border-white/10'
            }`}
          >
            {voiceOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{voiceOn ? 'Voice On' : 'Muted'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowHistory((s) => !s)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium transition-colors ${
              showHistory
                ? 'bg-coral-500 text-white'
                : 'bg-slate-100 dark:bg-obsidian-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-obsidian-700'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Chat Log ({chatLog.length})</span>
            {showHistory ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>

          <button
            type="button"
            onClick={() => {
              askReqIdRef.current += 1;
              stopSpeech();
              setReply(null);
              setLastAsked(null);
              setChatLog([]);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-obsidian-800 text-slate-600 dark:text-slate-300 hover:text-coral-500 text-xs font-medium transition-colors"
            title="Reset SplitBot session"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        </div>
      </div>

      {/* Guardrail Note */}
      <div className="px-3 py-1.5 rounded-xl bg-slate-100/70 dark:bg-obsidian-850 text-center text-[11px] text-slate-500 dark:text-slate-400 border border-slate-200/60 dark:border-white/5">
        <ShieldCheck className="w-3.5 h-3.5 inline mr-1 text-emerald-500" />
        100% deterministic math: SplitBot reads your exact paise ledger and membership periods directly (never invents numbers).
      </div>

      {/* Member Spotlight Quick Inspector */}
      {tripState.members.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="font-mono text-slate-400 mr-1">Inspect member:</span>
          {tripState.members.map((m) => {
            const focused = m.id === currentReply.highlightMemberId;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => askBot(`What does ${m.displayName} owe, to whom, and from when?`)}
                className={`px-2.5 py-1 rounded-full font-mono font-semibold border transition-all ${
                  focused
                    ? 'bg-coral-500 text-white border-coral-500 shadow-sm'
                    : 'bg-white/80 dark:bg-obsidian-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/10 hover:border-coral-400'
                }`}
              >
                {m.displayName}
              </button>
            );
          })}
        </div>
      )}

      {/* ================================================================ */}
      {/* HERO COMPANION STAGE: ROBOT ON LEFT + SPEECH BUBBLE ON RIGHT     */}
      {/* ================================================================ */}
      <div className="relative w-full rounded-3xl bg-gradient-to-b from-white/80 via-slate-50/50 to-transparent dark:from-obsidian-850/85 dark:via-obsidian-900/65 dark:to-transparent border border-slate-200/80 dark:border-white/10 p-3.5 sm:p-6 flex flex-col md:flex-row items-center justify-center gap-4 sm:gap-6 overflow-hidden shadow-soft">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-coral-500/10 via-transparent to-transparent pointer-events-none" />

        {/* LEFT: Interactive Robot + Live Status Pill */}
        <div className="flex flex-col items-center shrink-0 relative z-10">
          <SplitBotAvatar
            mood={mood}
            mouthOpenness={mouthOpen}
            onTap={() => {
              if (mood === 'idle') {
                setMood('talking');
                setTimeout(() => setMood((cur) => (cur === 'talking' ? 'idle' : cur)), 1200);
              }
            }}
          />

          <div className="flex items-center gap-1.5 mt-1 px-3 py-1 rounded-full bg-white/90 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 shadow-sm text-[11px] font-mono">
            <span
              className={`w-2 h-2 rounded-full ${
                mood === 'drawing'
                  ? 'bg-calmBlue-500 animate-ping'
                  : mood === 'talking'
                  ? 'bg-emerald-500 animate-pulse'
                  : mood === 'listening'
                  ? 'bg-amber-500'
                  : 'bg-coral-500'
              }`}
            />
            <span className="text-slate-600 dark:text-slate-300 font-medium">
              {mood === 'drawing'
                ? 'Drawing graph from ledger...'
                : mood === 'talking'
                ? 'Explaining logs...'
                : mood === 'listening'
                ? 'Listening...'
                : `Ready · Viewing as ${currentReply.packet.memberName}`}
            </span>
          </div>
        </div>

        {/* RIGHT: Speech Bubble with Desktop Pointer */}
        <div className="w-full md:flex-1 max-w-xl relative z-10">
          <div className="hidden md:block absolute -left-3 top-14 w-0 h-0 border-y-[10px] border-y-transparent border-r-[14px] border-r-white dark:border-r-obsidian-800 z-20" />

          <motion.div
            layout
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            className="p-5 sm:p-6 rounded-3xl bg-white/95 dark:bg-obsidian-800/95 border border-slate-200/80 dark:border-white/10 shadow-elevated backdrop-blur-md space-y-3"
          >
            {/* Bubble Header */}
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 border-b border-slate-100 dark:border-white/5 pb-2">
              <span className="flex items-center gap-1.5 text-coral-600 dark:text-coral-400 font-bold">
                <Sparkles className="w-3.5 h-3.5" />
                SplitBot says:
              </span>
              <div className="flex items-center gap-2">
                {isSpeaking ? (
                  <button
                    type="button"
                    onClick={stopSpeech}
                    className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-coral-500/15 text-coral-600 dark:text-coral-400 text-[10px] font-mono"
                  >
                    <Square className="w-2.5 h-2.5 fill-current" />
                    <span>Stop</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard?.writeText(currentReply.text);
                          setCopiedReply(true);
                          setTimeout(() => setCopiedReply(false), 1800);
                        } catch {
                          // Clipboard unavailable
                        }
                      }}
                      className="flex items-center gap-1 px-2 py-0.5 rounded-lg text-slate-400 hover:text-coral-500 text-[10px] font-mono transition-colors"
                    >
                      {copiedReply ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedReply ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!voiceOn) setVoiceOn(true);
                        playSynchronizedReply(currentReply.text, true);
                      }}
                      className="flex items-center gap-1 px-2 py-0.5 rounded-lg text-slate-400 hover:text-coral-500 text-[10px] font-mono transition-colors"
                    >
                      <Volume2 className="w-3 h-3" />
                      <span>Read Aloud</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Bubble Response Text */}
            <div className="text-xs sm:text-sm text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap font-medium">
              {displayedText}
              {isStreaming && (
                <motion.span
                  animate={{ opacity: [1, 0, 1] }}
                  transition={{ duration: 0.5, repeat: Infinity }}
                  className="inline-block w-1.5 h-3.5 bg-coral-500 ml-1 rounded-sm align-middle"
                />
              )}
            </div>

            {/* Verified Active Window & Owe Chips */}
            <div className="flex flex-wrap gap-1.5 text-[11px] font-mono pt-1">
              <span className="px-2.5 py-1 rounded-lg bg-calmBlue-500/10 text-calmBlue-700 dark:text-calmBlue-300 flex items-center gap-1">
                <Clock className="w-3 h-3" />
                From: {currentReply.packet.activeWindowLabel}
              </span>
              {currentReply.packet.owesTo.map((o) => (
                <span
                  key={o.toId}
                  className="px-2.5 py-1 rounded-lg bg-coral-500/15 text-coral-700 dark:text-coral-300 font-bold"
                >
                  Owes {o.toName} {formatCurrencyMinor(o.amountMinor, currency, { hideZeroDecimals: true })}
                </span>
              ))}
              {currentReply.packet.owedBy.map((o) => (
                <span
                  key={o.fromId}
                  className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold"
                >
                  Owed {formatCurrencyMinor(o.amountMinor, currency, { hideZeroDecimals: true })} by {o.fromName}
                </span>
              ))}
            </div>

            {lastAsked && (
              <div className="pt-2 border-t border-slate-100 dark:border-white/5 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                <span className="truncate min-w-0 max-w-[190px] sm:max-w-[320px]">You asked: &ldquo;{lastAsked}&rdquo;</span>
                <span className="text-[10px] font-mono shrink-0">Verified</span>
              </div>
            )}
          </motion.div>
        </div>
      </div>

      {/* Expandable Chat History Log */}
      <AnimatePresence>
        {showHistory && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="p-4 rounded-2xl glass-card border border-slate-200 dark:border-white/10 max-h-60 overflow-y-auto space-y-2.5">
              <div className="flex items-center justify-between text-xs font-mono font-bold text-slate-500 border-b border-slate-200/60 dark:border-white/10 pb-1.5">
                <span>Conversation History</span>
                {chatLog.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const text = chatLog
                        .map((m) => `[${new Date(m.timestamp).toLocaleTimeString()}] ${m.role === 'user' ? 'You' : 'SplitBot'}: ${m.text}`)
                        .join('\n\n');
                      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `splitbot-log-${new Date().toISOString().split('T')[0]}.txt`;
                      document.body.appendChild(a);
                      a.click();
                      document.body.removeChild(a);
                      URL.revokeObjectURL(url);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-obsidian-800 text-[10px] hover:text-coral-500"
                  >
                    <Download className="w-3 h-3" /> Export .txt
                  </button>
                )}
              </div>

              {chatLog.length === 0 ? (
                <div className="text-xs text-slate-400 py-3 text-center">
                  Ask a question below to build a conversation log.
                </div>
              ) : (
                chatLog.map((msg) => (
                  <div key={msg.id} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[85%] p-3 rounded-2xl text-xs leading-relaxed ${
                        msg.role === 'user'
                          ? 'bg-coral-500 text-white rounded-br-none'
                          : 'bg-slate-100 dark:bg-obsidian-800 text-slate-800 dark:text-slate-200 rounded-bl-none'
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Quick Prompt Pills (single scrollable row on mobile, wrapped on desktop) */}
      <div className="flex flex-nowrap sm:flex-wrap overflow-x-auto gap-1.5 pb-1 sm:pb-0">
        {quickPrompts.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => askBot(p)}
            className="shrink-0 px-3 py-1.5 rounded-full glass-card border border-slate-200/80 dark:border-white/10 hover:border-coral-400 text-[11px] font-medium text-slate-700 dark:text-slate-200 transition-colors"
          >
            {p}
          </button>
        ))}
      </div>

      {/* Bottom Clean Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          askBot(question);
          setQuestion('');
        }}
        className="flex items-center gap-2"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => {
            setQuestion(e.target.value);
            if (e.target.value.trim() && mood === 'idle') {
              setMood('listening');
            } else if (!e.target.value.trim() && mood === 'listening') {
              setMood('idle');
            }
          }}
          placeholder={dynamicPlaceholder}
          className="flex-1 px-4 py-3.5 rounded-2xl glass-card text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-coral-500/45 shadow-sm"
        />
        <motion.button
          whileTap={{ scale: 0.94 }}
          type="submit"
          disabled={!question.trim() || mood === 'drawing'}
          className={`px-5 py-3.5 rounded-2xl transition-all flex items-center justify-center gap-1.5 text-xs font-semibold ${
            question.trim() && mood !== 'drawing'
              ? 'bg-coral-500 hover:bg-coral-600 text-white shadow-glow-coral'
              : 'bg-slate-200 dark:bg-obsidian-800 text-slate-400 dark:text-slate-600 cursor-not-allowed'
          }`}
        >
          <Send className="w-4 h-4" />
          <span>Ask</span>
        </motion.button>
      </form>

      {/* ================================================================ */}
      {/* SEPARATE VISUAL LEDGER PROOF & ANIMATED GRAPHS PANEL             */}
      {/* ================================================================ */}
      <div className="p-4 sm:p-5 rounded-3xl glass-card border border-slate-200/80 dark:border-white/10 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-heading font-bold text-slate-800 dark:text-white">
            Visual Ledger Proof &amp; Expense Logs
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'settlement-morph' as const, label: 'Settlement Flow' },
              { id: 'eligibility-timeline' as const, label: 'Join/Leave Timeline' },
              { id: 'paid-vs-consumed' as const, label: 'Paid vs Consumed' },
              { id: 'category-day' as const, label: 'Category Spend' },
            ].map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setActiveGraph(g.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold transition-colors ${
                  activeGraph === g.id
                    ? 'bg-coral-500 text-white'
                    : 'bg-slate-100 dark:bg-obsidian-800 text-slate-500 hover:text-slate-800 dark:hover:text-white'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>
        </div>

        <AnimatePresence mode="wait">
          {activeGraph === 'settlement-morph' && (
            <motion.div
              key="graph-settle"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="p-4 rounded-2xl bg-white/80 dark:bg-obsidian-800/80 border border-slate-200/70 dark:border-white/5 space-y-2"
            >
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
                <span>Minimised Settlement Flow ({invariants.solverUsed})</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                  {settlementsPlan.length} Payment(s)
                </span>
              </div>

              {settlementsPlan.length === 0 ? (
                <div className="py-5 text-center text-xs font-mono text-emerald-600">
                  Zero payments needed — all net balances are {formatCurrencyMinor(0, currency, { hideZeroDecimals: true })}!
                </div>
              ) : (
                <div className="space-y-2">
                  {settlementsPlan.map((t, i) => {
                    const fromM = memberById.get(t.fromId);
                    const toM = memberById.get(t.toId);
                    const isMine =
                      t.fromId === currentReply.highlightMemberId ||
                      t.toId === currentReply.highlightMemberId;
                    return (
                      <motion.div
                        key={`${t.fromId}-${t.toId}-${i}`}
                        initial={{ opacity: 0, x: -12 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: i * 0.08 }}
                        className={`p-2.5 rounded-xl border flex items-center justify-between text-xs ${
                          isMine
                            ? 'bg-coral-500/10 border-coral-500/40 font-semibold'
                            : 'bg-slate-50 dark:bg-obsidian-900 border-slate-200/70 dark:border-white/5'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-lg bg-coral-500/15 text-coral-600 dark:text-coral-300 font-mono">
                            {fromM?.displayName}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                          <span className="px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-mono">
                            {toM?.displayName}
                          </span>
                        </div>
                        <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                          {formatCurrencyMinor(t.amountMinor, currency, { hideZeroDecimals: true })}
                        </span>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}

          {activeGraph === 'eligibility-timeline' && (
            <motion.div
              key="graph-elig"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="p-4 rounded-2xl bg-white/80 dark:bg-obsidian-800/80 border border-slate-200/70 dark:border-white/5 space-y-3"
            >
              <div className="text-[11px] font-mono text-slate-500">
                Active Membership Periods vs. Trip Timeline (Days 1–{totalTripDays})
              </div>
              <div className="space-y-2">
                {tripState.members.map((m) => {
                  const rawPeriods = m.periods.length > 0 ? m.periods : [{ from: tripState.trip.startDate }];
                  const segments = rawPeriods.map((p) => {
                    const startDay = Math.min(
                      totalTripDays,
                      Math.max(1, getTripDayNumber(tripState.trip.startDate, p.from))
                    );
                    const endDay = p.to
                      ? Math.min(totalTripDays, getTripDayNumber(tripState.trip.startDate, p.to))
                      : totalTripDays;
                    return { startDay, endDay: Math.max(startDay, endDay), open: !p.to };
                  });
                  const windowText = segments
                    .map((seg) => `Day ${seg.startDay} → ${seg.open ? `Day ${totalTripDays}` : `Day ${seg.endDay}`}`)
                    .join(' · ');

                  return (
                    <div key={m.id} className="space-y-1">
                      <div className="flex justify-between text-[11px] font-mono">
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          {m.displayName}
                        </span>
                        <span className="text-slate-400">
                          {windowText}
                        </span>
                      </div>
                      <div className="w-full h-3 rounded-full bg-slate-100 dark:bg-obsidian-900 relative overflow-hidden">
                        {segments.map((seg, segIdx) => {
                          const leftPct = Math.min(92, Math.max(0, ((seg.startDay - 1) / totalTripDays) * 100));
                          const rawWidth = ((seg.endDay - seg.startDay + 1) / totalTripDays) * 100;
                          const widthPct = Math.min(100 - leftPct, Math.max(8, rawWidth));
                          return (
                            <motion.div
                              key={segIdx}
                              initial={{ width: 0 }}
                              animate={{ width: `${widthPct}%` }}
                              transition={{ duration: 0.6 }}
                              style={{ left: `${leftPct}%`, backgroundColor: m.colorToken }}
                              className="absolute top-0 bottom-0 rounded-full opacity-90"
                            />
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          )}

          {activeGraph === 'paid-vs-consumed' && (
            <motion.div
              key="graph-bars"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="p-4 rounded-2xl bg-white/80 dark:bg-obsidian-800/80 border border-slate-200/70 dark:border-white/5 h-56"
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={paidConsumedData}>
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'rgba(15, 23, 42, 0.92)',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '12px',
                      color: '#F8FAFC',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="Paid" radius={[6, 6, 0, 0]}>
                    {paidConsumedData.map((entry) => (
                      <Cell
                        key={entry.id}
                        fill={entry.id === currentReply.highlightMemberId ? '#E86C4A' : '#3B82F6'}
                      />
                    ))}
                  </Bar>
                  <Bar dataKey="Consumed" fill="#10B981" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </motion.div>
          )}

          {activeGraph === 'category-day' && (
            <motion.div
              key="graph-cats"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="p-4 rounded-2xl bg-white/80 dark:bg-obsidian-800/80 border border-slate-200/70 dark:border-white/5 h-56"
            >
              {categoryChartData.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  Log expenses to view category spend distribution.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={categoryChartData}>
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'rgba(15, 23, 42, 0.92)',
                        border: '1px solid rgba(255,255,255,0.12)',
                        borderRadius: '12px',
                        color: '#F8FAFC',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="Spent" fill="#E86C4A" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Included vs Excluded Expense Proof */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <div className="p-3 rounded-2xl bg-emerald-500/5 border border-emerald-500/20 space-y-1.5">
            <div className="font-mono text-[10px] uppercase font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Included ({currentReply.packet.includedExpenses.length})</span>
            </div>
            {currentReply.packet.includedExpenses.length === 0 ? (
              <div className="text-[11px] text-slate-400">No expenses charged.</div>
            ) : (
              currentReply.packet.includedExpenses.map((e) => (
                <div key={e.expenseId} className="flex justify-between text-[11px]">
                  <span className="truncate pr-2">
                    {e.dayLabel}: {e.title}
                  </span>
                  <span className="font-mono font-bold shrink-0">
                    {formatCurrencyMinor(e.shareMinor, currency, { hideZeroDecimals: true })}
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="p-3 rounded-2xl bg-slate-100/70 dark:bg-obsidian-800/70 border border-slate-200/70 dark:border-white/5 space-y-1.5">
            <div className="font-mono text-[10px] uppercase font-bold text-slate-500 flex items-center gap-1">
              <XCircle className="w-3.5 h-3.5" />
              <span>Excluded ({currentReply.packet.excludedExpenses.length})</span>
            </div>
            {currentReply.packet.excludedExpenses.length === 0 ? (
              <div className="text-[11px] text-slate-400">None excluded.</div>
            ) : (
              currentReply.packet.excludedExpenses.map((e) => (
                <div key={e.expenseId} className="text-[11px] text-slate-500">
                  <strong>{e.dayLabel}: {e.title}</strong> — {e.reason}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

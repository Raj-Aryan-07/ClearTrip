import React from 'react';
import { motion } from 'framer-motion';

interface PinboardDefsProps {
  prefix: string;
}

export const PinboardDefs: React.FC<PinboardDefsProps> = ({ prefix }) => (
  <defs>
    {/* Vivid 3D Thumbtack Cap & Stem Gradients */}
    <radialGradient id={`${prefix}-pin-cap`} cx="35%" cy="30%" r="70%">
      <stop offset="0%" stopColor="#FF7A59" />
      <stop offset="45%" stopColor="#EE2B1B" />
      <stop offset="100%" stopColor="#9B1111" />
    </radialGradient>
    <linearGradient id={`${prefix}-pin-stem`} x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stopColor="#B91C1C" />
      <stop offset="45%" stopColor="#EF4444" />
      <stop offset="100%" stopColor="#7F1D1D" />
    </linearGradient>
    <linearGradient id={`${prefix}-pin-needle`} x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stopColor="#64748B" />
      <stop offset="50%" stopColor="#E2E8F0" />
      <stop offset="100%" stopColor="#475569" />
    </linearGradient>
    <filter id={`${prefix}-string-shadow`} filterUnits="userSpaceOnUse" x="-80" y="-80" width="960" height="540">
      <feDropShadow dx="1" dy="3.5" stdDeviation="2" floodColor="#1E293B" floodOpacity="0.22" />
    </filter>
    <filter id={`${prefix}-pin-shadow`} x="-50%" y="-50%" width="200%" height="200%">
      <feDropShadow dx="3" dy="5" stdDeviation="2.2" floodColor="#0F172A" floodOpacity="0.28" />
    </filter>
    <pattern id={`${prefix}-paper-grid`} width="40" height="40" patternUnits="userSpaceOnUse">
      <path
        d="M 40 0 L 0 0 0 40"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.055"
        strokeWidth="0.9"
      />
    </pattern>
  </defs>
);

interface TautRedStringProps {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  delay?: number;
  strokeWidth?: number;
  filterId: string;
}

export const TautRedString: React.FC<TautRedStringProps> = ({
  x1,
  y1,
  x2,
  y2,
  delay = 0,
  strokeWidth = 2.6,
  filterId,
}) => {
  // Anchor slightly above each needle base (y - 5) for authentic thread-around-pin look
  const d = `M ${x1} ${y1 - 5} L ${x2} ${y2 - 5}`;
  return (
    <g filter={`url(#${filterId})`}>
      {/* Primary taut crimson string */}
      <motion.path
        d={d}
        fill="none"
        stroke="#DC2626"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        initial={{ pathLength: 0, opacity: 0.35 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 0.55, delay, ease: [0.16, 1, 0.3, 1] }}
      />
      {/* Crisp twisted-yarn fiber highlight along the taut thread */}
      <motion.path
        d={d}
        fill="none"
        stroke="#FB7185"
        strokeWidth={Math.max(0.8, strokeWidth * 0.3)}
        strokeDasharray="6 4"
        strokeLinecap="round"
        initial={{ opacity: 0 }}
        animate={{ opacity: 0.72 }}
        transition={{ duration: 0.45, delay: delay + 0.12, ease: [0.16, 1, 0.3, 1] }}
      />
    </g>
  );
};

interface RedPushpinProps {
  x: number;
  y: number;
  prefix: string;
  labelNumber?: number;
  isSelected?: boolean;
  scale?: number;
}

export const RedPushpin: React.FC<RedPushpinProps> = ({
  x,
  y,
  prefix,
  labelNumber,
  isSelected = false,
  scale = 1,
}) => (
  <g transform={`translate(${x}, ${y}) scale(${scale})`}>
    {/* Cast shadow on paper from needle + angled pushpin head */}
    <ellipse cx="6.5" cy="3" rx="9" ry="4" fill="rgba(15, 23, 42, 0.22)" />
    <line
      x1="0"
      y1="0"
      x2="8"
      y2="3.5"
      stroke="rgba(15, 23, 42, 0.26)"
      strokeWidth="2.2"
      strokeLinecap="round"
    />

    {/* Needle entry pinhole */}
    <circle cx="0" cy="0" r="1.8" fill="#475569" />

    {/* Metallic steel needle */}
    <line
      x1="0"
      y1="0"
      x2="1.6"
      y2="-14"
      stroke={`url(#${prefix}-pin-needle)`}
      strokeWidth="2.4"
      strokeLinecap="round"
    />

    {/* Tiny red yarn loop wrapped tightly around needle */}
    <ellipse cx="0.6" cy="-5" rx="3.4" ry="1.8" fill="none" stroke="#B91C1C" strokeWidth="2.2" />
    <ellipse cx="0.6" cy="-5.4" rx="2.6" ry="1.2" fill="none" stroke="#EF4444" strokeWidth="1.2" />

    {/* 3D Tilted Thumbtack Head (Collar + Stem + Gloss Cap) */}
    <g filter={`url(#${prefix}-pin-shadow)`} transform="translate(1.8, -14) rotate(8)">
      {/* Base plastic skirt/collar */}
      <ellipse cx="0" cy="0" rx="8.8" ry="4" fill="#B91C1C" />
      <ellipse cx="0" cy="-0.8" rx="8.4" ry="3.5" fill="#EF4444" />

      {/* Tapered thumbtack waist */}
      <path d="M -5.5 -2 L -4.2 -10.5 L 4.2 -10.5 L 5.5 -2 Z" fill={`url(#${prefix}-pin-stem)`} />

      {/* Top button cap */}
      <ellipse cx="0" cy="-11.5" rx={isSelected ? 11.2 : 9.8} ry={isSelected ? 5.6 : 4.8} fill="#991B1B" />
      <ellipse
        cx="0"
        cy="-13"
        rx={isSelected ? 11 : 9.6}
        ry={isSelected ? 5.2 : 4.5}
        fill={`url(#${prefix}-pin-cap)`}
      />
      {/* Specular highlight rim */}
      <ellipse cx="-2.8" cy="-14.4" rx="4.2" ry="1.5" fill="rgba(255,255,255,0.48)" />

      {labelNumber !== undefined && (
        <text
          x="0"
          y="-10.8"
          textAnchor="middle"
          fontSize="7.5"
          fontFamily="monospace"
          fontWeight="bold"
          fill="#FFFFFF"
        >
          {labelNumber}
        </text>
      )}
    </g>
  </g>
);

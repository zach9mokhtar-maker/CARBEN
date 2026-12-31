import React, {useId} from 'react';

interface CorbenLogoProps {
  size?: number;
  className?: string;
}

/**
 * Official CORBEN transparent vector emblem (no white background tile).
 */
export const CorbenLogo: React.FC<CorbenLogoProps> = ({size = 112, className = ''}) => {
  const uid = useId().replace(/:/g, '');
  const ringGradId = `corben-ring-${uid}`;
  const silverGradId = `corben-silver-${uid}`;
  const pearlGradId = `corben-pearl-${uid}`;
  const shadowId = `corben-shadow-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 200 200"
      fill="none"
      xmlns="http://w3.org"
      role="img"
      aria-label="CORBEN"
      className={`select-none overflow-visible ${className}`}
      style={{width: size, height: size}}
    >
      <defs>
        <radialGradient id={ringGradId} cx="35%" cy="30%" r="75%">
          <stop offset="0%" stopColor="#26325e" />
          <stop offset="65%" stopColor="#182042" />
          <stop offset="100%" stopColor="#101630" />
        </radialGradient>

        <linearGradient id={silverGradId} x1="40" y1="45" x2="150" y2="165" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="32%" stopColor="#e5eaf3" />
          <stop offset="68%" stopColor="#b8c2d4" />
          <stop offset="100%" stopColor="#8d99b2" />
        </linearGradient>

        <radialGradient id={pearlGradId} cx="38%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="55%" stopColor="#f8f2dc" />
          <stop offset="100%" stopColor="#dccba0" />
        </radialGradient>

        <filter id={shadowId} x="-15%" y="-15%" width="130%" height="135%">
          <feDropShadow dx="0" dy="8" stdDeviation="7" floodColor="#101630" floodOpacity="0.28" />
        </filter>
      </defs>

      {/* Deep Navy Circle Base (Transparent outside) */}
      <circle
        cx="96"
        cy="98"
        r="74"
        fill={`url(#${ringGradId})`}
        stroke="#2f3d70"
        strokeWidth="2.5"
        filter={`url(#${shadowId})`}
      />

      {/* Metallic Silver "C" Arc */}
      <path
        d="M 131 64 A 47 47 0 1 0 131 132"
        stroke={`url(#${silverGradId})`}
        strokeWidth="23"
        strokeLinecap="round"
        fill="none"
      />

      {/* Metallic Silver Bottom-Right Pointer Triangle */}
      <path
        d="M 122 135 L 154 156 L 143 119 Z"
        fill={`url(#${silverGradId})`}
      />

      {/* Warm Pearl Accent Dot */}
      <circle
        cx="131"
        cy="67"
        r="12.5"
        fill={`url(#${pearlGradId})`}
      />
    </svg>
  );
};

export const CorbenDotIcon: React.FC<{active?: boolean; dark?: boolean}> = ({active = false, dark = false}) => {
  const stroke = active
    ? dark
      ? '#f5f7fb'
      : '#161f3d'
    : dark
      ? 'rgba(203,213,225,0.34)'
      : 'rgba(22,31,61,0.28)';
  const size = active ? 18 : 13;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="transition-all duration-200">
      <path
        d="M 16.5 7.5 A 6.5 6.5 0 1 0 16.5 16.5 L 20 19.5 L 18.8 14.2"
        stroke={stroke}
        strokeWidth={active ? 3.2 : 2.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="16.8" cy="7.5" r={active ? 2.4 : 1.7} fill={active ? (dark ? '#f5ebca' : '#161f3d') : stroke} />
    </svg>
  );
};

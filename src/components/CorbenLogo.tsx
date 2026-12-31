import React, {useId} from 'react';

interface CorbenLogoProps {
  size?: number;
  className?: string;
}

/**
 * Official CORBEN Ultra-Sharp 3D Vector Emblem.
 * Renders at infinite Retina/4K resolution with realistic metallic brushing,
 * inner 3D drop shadows, full bottom-right pointer, and zero dark-mode halo.
 */
export const CorbenLogo: React.FC<CorbenLogoProps> = ({size = 112, className = ''}) => {
  const uid = useId().replace(/:/g, '');
  const navyGrad = `corben-navy-${uid}`;
  const navyInnerShadow = `corben-navy-in-${uid}`;
  const silverBody = `corben-silver-${uid}`;
  const silverRim = `corben-silver-rim-${uid}`;
  const pointerGrad = `corben-ptr-${uid}`;
  const pearlGrad = `corben-pearl-${uid}`;
  const drop3d = `corben-drop3d-${uid}`;
  const emblemShadow = `corben-emblem-sh-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 220 220"
      fill="none"
      xmlns="http://w3.org"
      role="img"
      aria-label="CORBEN"
      className={`select-none overflow-visible ${className}`}
      style={{width: size, height: size}}
    >
      <defs>
        {/* Deep 3D Navy Ring Gradient */}
        <linearGradient id={navyGrad} x1="36" y1="30" x2="168" y2="176" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2b3868" />
          <stop offset="48%" stopColor="#1c264b" />
          <stop offset="100%" stopColor="#121936" />
        </linearGradient>

        {/* Subtle Inner Depth on Navy Ring */}
        <radialGradient id={navyInnerShadow} cx="45%" cy="42%" r="58%">
          <stop offset="68%" stopColor="#1c264b" stopOpacity="0" />
          <stop offset="100%" stopColor="#0c1126" stopOpacity="0.48" />
        </radialGradient>

        {/* Brushed 3D Metallic Silver Gradient */}
        <linearGradient id={silverBody} x1="48" y1="54" x2="156" y2="164" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="22%" stopColor="#eef2f8" />
          <stop offset="48%" stopColor="#cfd6e4" />
          <stop offset="74%" stopColor="#eef2f8" />
          <stop offset="100%" stopColor="#a7b2c7" />
        </linearGradient>

        {/* Crisp Specular Edge Highlight on Silver */}
        <linearGradient id={silverRim} x1="45" y1="45" x2="165" y2="175" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="50%" stopColor="#d8e0ee" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#7f8ba3" stopOpacity="0.85" />
        </linearGradient>

        {/* 3D Metallic Pointer Gradient */}
        <linearGradient id={pointerGrad} x1="126" y1="130" x2="176" y2="180" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#b5bfd3" />
          <stop offset="45%" stopColor="#e6ebf4" />
          <stop offset="85%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#9aa5bc" />
        </linearGradient>

        {/* Warm Luminous Pearl Dot */}
        <radialGradient id={pearlGrad} cx="38%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="58%" stopColor="#fcf7e3" />
          <stop offset="100%" stopColor="#e5d7b0" />
        </radialGradient>

        {/* Realistic 3D Elevation Shadow Cast by Silver C onto Navy Ring */}
        <filter id={drop3d} x="-25%" y="-25%" width="150%" height="150%">
          <feDropShadow dx="0" dy="5" stdDeviation="4.5" floodColor="#090d1f" floodOpacity="0.52" />
        </filter>

        {/* Clean Outer Ambient Shadow (works on both Light & Dark mode) */}
        <filter id={emblemShadow} x="-20%" y="-20%" width="140%" height="145%">
          <feDropShadow dx="0" dy="8" stdDeviation="6" floodColor="#090d1f" floodOpacity="0.28" />
        </filter>
      </defs>

      <g filter={`url(#${emblemShadow})`}>
        {/* 1. Hollow Deep Navy 3D Ring */}
        <circle
          cx="104"
          cy="106"
          r="64"
          stroke={`url(#${navyGrad})`}
          strokeWidth="30"
          fill="none"
        />
        <circle
          cx="104"
          cy="106"
          r="64"
          stroke={`url(#${navyInnerShadow})`}
          strokeWidth="30"
          fill="none"
        />

        {/* 2. Bottom-Right 3D Silver Pointer (Full intact arrow extending cleanly outside ring) */}
        <g filter={`url(#${drop3d})`}>
          <path
            d="M 122 146 L 168 176 C 173 179 178 174 176 168 L 154 120 Z"
            fill={`url(#${pointerGrad})`}
            stroke={`url(#${silverRim})`}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </g>

        {/* 3. 3D Brushed Metallic Silver "C" Arc */}
        <g filter={`url(#${drop3d})`}>
          <path
            d="M 140 72 A 50 50 0 1 0 140 140"
            stroke={`url(#${silverBody})`}
            strokeWidth="25"
            strokeLinecap="round"
            fill="none"
          />
          {/* Subtle Metallic Bevel Highlight */}
          <path
            d="M 140 72 A 50 50 0 1 0 140 140"
            stroke={`url(#${silverRim})`}
            strokeWidth="25"
            strokeLinecap="round"
            fill="none"
            opacity="0.45"
          />
        </g>

        {/* 4. Warm Pearl Accent Sphere */}
        <g filter={`url(#${drop3d})`}>
          <circle
            cx="140"
            cy="73"
            r="12"
            fill={`url(#${pearlGrad})`}
            stroke="#ffffff"
            strokeWidth="1.2"
          />
        </g>
      </g>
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

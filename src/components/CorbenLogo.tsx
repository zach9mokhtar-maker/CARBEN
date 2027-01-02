import React from 'react';

interface CorbenLogoProps {
  size?: number;
  className?: string;
}

const LOGO_SRC = '/assets/corben-logo.png';

export const CorbenLogo: React.FC<CorbenLogoProps> = ({size = 112, className = ''}) => {
  return (
    <div
      className={`inline-flex items-center justify-center select-none ${className}`}
      style={{width: size, height: size}}
    >
      <img
        src={LOGO_SRC}
        alt="CORBEN"
        width={size}
        height={size}
        decoding="async"
        className="w-full h-full object-contain drop-shadow-[0_10px_22px_rgba(18,26,54,0.22)] transition-opacity duration-150 opacity-100"
      />
    </div>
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

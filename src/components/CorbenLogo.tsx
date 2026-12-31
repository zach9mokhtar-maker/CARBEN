import React, {useId} from 'react';

interface CorbenLogoProps {
  size?: number;
  className?: string;
}

const RAW_LOGO_SRC = '/assets/aistudio/74E0E6B6-2DCE-482F-B84C-E5031D96BF85_9f51a353.jpeg';

/**
 * Official CORBEN 3D emblem rendered directly from the original asset at native
 * maximum sharpness with a precision SVG clipPath (zero canvas downscaling,
 * zero white tile, zero dark-mode halo, zero refresh flash).
 */
export const CorbenLogo: React.FC<CorbenLogoProps> = ({size = 112, className = ''}) => {
  const uid = useId().replace(/:/g, '');
  const clipId = `corben-emblem-clip-${uid}`;

  return (
    <div
      className={`inline-flex items-center justify-center select-none ${className}`}
      style={{width: size, height: size}}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 200 200"
        className="w-full h-full overflow-visible drop-shadow-[0_10px_22px_rgba(8,12,28,0.35)]"
        role="img"
        aria-label="CORBEN"
      >
        <defs>
          {/* Precision contour matching the outer navy circle + bottom-right silver arrow tip */}
          <clipPath id={clipId}>
            <path d="M 97 22 A 75 75 0 1 0 135 162 L 171 176 L 160 138 A 75 75 0 0 0 97 22 Z" />
          </clipPath>
        </defs>

        <image
          href={RAW_LOGO_SRC}
          x="-24"
          y="-24"
          width="248"
          height="248"
          preserveAspectRatio="xMidYMid slice"
          clipPath={`url(#${clipId})`}
        />
      </svg>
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

import React, {useEffect, useState} from 'react';

interface CorbenLogoProps {
  size?: number;
  className?: string;
}

const RAW_LOGO_SRC = '/assets/aistudio/74E0E6B6-2DCE-482F-B84C-E5031D96BF85_9f51a353.jpeg';
let cachedTransparentLogo: string | null = null;

/**
 * Official CORBEN 3D emblem using the original high-res asset with automatic
 * background removal so the exact 3D metallic artwork renders transparently.
 */
export const CorbenLogo: React.FC<CorbenLogoProps> = ({size = 112, className = ''}) => {
  const [cleanSrc, setCleanSrc] = useState<string | null>(cachedTransparentLogo);

  useEffect(() => {
    if (cachedTransparentLogo) {
      setCleanSrc(cachedTransparentLogo);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || 512;
        const h = img.naturalHeight || 512;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);

        const imageData = ctx.getImageData(0, 0, w, h);
        const data = imageData.data;
        const cx = w / 2;
        const cy = h / 2;
        // Keep the center hollow area bright while keying out outer white squircle background
        const innerKeepRadius = w * 0.145;
        const outerCutRadius = w * 0.34;

        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = (y * w + x) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const dist = Math.hypot(x - cx, y - cy);

            if (dist > outerCutRadius) {
              data[idx + 3] = 0;
              continue;
            }

            if (dist > innerKeepRadius) {
              const brightness = (r + g + b) / 3;
              const saturation = Math.max(r, g, b) - Math.min(r, g, b);
              // Remove outer white/light-gray tile pixels smoothly while preserving metallic silver C
              if (brightness > 232 && saturation < 16) {
                data[idx + 3] = 0;
              } else if (brightness > 215 && saturation < 14) {
                const factor = Math.max(0, Math.min(1, (232 - brightness) / 17));
                data[idx + 3] = Math.round(data[idx + 3] * factor);
              }
            }
          }
        }

        ctx.putImageData(imageData, 0, 0);
        const dataUrl = canvas.toDataURL('image/png');
        cachedTransparentLogo = dataUrl;
        if (!cancelled) setCleanSrc(dataUrl);
      } catch {
        // Fallback handled via CSS blend
      }
    };
    img.src = RAW_LOGO_SRC;
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div
      className={`inline-flex items-center justify-center select-none ${className}`}
      style={{width: size, height: size}}
    >
      <img
        src={cleanSrc || RAW_LOGO_SRC}
        alt="CORBEN"
        width={size}
        height={size}
        referrerPolicy="no-referrer"
        className={`w-full h-full object-contain drop-shadow-[0_10px_22px_rgba(18,26,54,0.22)] ${
          cleanSrc ? 'scale-[1.42]' : 'rounded-full mix-blend-multiply'
        }`}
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

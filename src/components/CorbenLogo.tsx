import React, {useEffect, useState} from 'react';

interface CorbenLogoProps {
  size?: number;
  className?: string;
}

const RAW_LOGO_SRC = '/assets/aistudio/74E0E6B6-2DCE-482F-B84C-E5031D96BF85_9f51a353.jpeg';
const LOGO_CACHE_KEY = 'corben_hd_logo_v5';

let cachedTransparentLogo: string | null =
  typeof window !== 'undefined' ? window.localStorage.getItem(LOGO_CACHE_KEY) : null;

/**
 * Official CORBEN Ultra-HD 3D emblem with geometric outer-ring & pointer mask
 * so zero trapped shadow crescents or light rims ever appear in Dark Mode.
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
        const natW = img.naturalWidth || 512;
        const natH = img.naturalHeight || 512;
        const w = Math.max(1024, natW * 2);
        const h = Math.max(1024, natH * 2);

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);

        const imageData = ctx.getImageData(0, 0, w, h);
        const data = imageData.data;

        // First find the exact bounding box of the deep navy ring pixels
        let minX = w, maxX = 0, minY = h, maxY = 0;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const p = (y * w + x) * 4;
            const r = data[p], g = data[p + 1], b = data[p + 2];
            const brightness = (r + g + b) / 3;
            if (b - r > 18 && brightness < 115) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }

        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        const ringRadius = Math.max(maxX - minX, maxY - minY) / 2;

        // Strip anything outside the navy ring circle except the bottom-right silver pointer wedge
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const p = (y * w + x) * 4;
            const dx = x - cx;
            const dy = y - cy;
            const dist = Math.hypot(dx, dy);
            const angle = Math.atan2(dy, dx); // radians: bottom-right pointer is ~0.25 to 1.15 rad

            const inPointerSector = angle > 0.22 && angle < 1.18 && dist <= ringRadius * 1.16;

            if (!inPointerSector && dist > ringRadius * 0.985) {
              data[p + 3] = 0;
              continue;
            }

            if (inPointerSector && dist > ringRadius * 0.96) {
              const brightness = (data[p] + data[p + 1] + data[p + 2]) / 3;
              if (brightness > 226) {
                data[p + 3] = 0;
              }
            }
          }
        }

        // Smooth 2px anti-aliased edge feathering
        for (let pass = 0; pass < 2; pass++) {
          const toFade: number[] = [];
          for (let y = 1; y < h - 1; y++) {
            for (let x = 1; x < w - 1; x++) {
              const idx = y * w + x;
              const p = idx * 4;
              if (data[p + 3] === 0) continue;
              const hasTransparentNeighbor =
                data[(idx - 1) * 4 + 3] === 0 ||
                data[(idx + 1) * 4 + 3] === 0 ||
                data[(idx - w) * 4 + 3] === 0 ||
                data[(idx + w) * 4 + 3] === 0;
              if (hasTransparentNeighbor) {
                toFade.push(p);
              }
            }
          }
          for (const p of toFade) {
            data[p + 3] = Math.round(data[p + 3] * (pass === 0 ? 0.45 : 0.72));
          }
        }

        ctx.putImageData(imageData, 0, 0);
        const dataUrl = canvas.toDataURL('image/png', 1.0);
        cachedTransparentLogo = dataUrl;
        try {
          window.localStorage.removeItem('corben_hd_logo_v2');
          window.localStorage.removeItem('corben_hd_logo_v3');
          window.localStorage.removeItem('corben_hd_logo_v4');
          window.localStorage.setItem(LOGO_CACHE_KEY, dataUrl);
        } catch {
          // ignore storage quota
        }
        if (!cancelled) setCleanSrc(dataUrl);
      } catch {
        if (!cancelled) setCleanSrc(RAW_LOGO_SRC);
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
      {cleanSrc && (
        <img
          src={cleanSrc}
          alt="CORBEN"
          width={size}
          height={size}
          referrerPolicy="no-referrer"
          className="w-full h-full object-contain scale-[1.26] drop-shadow-[0_10px_22px_rgba(8,12,28,0.45)] transition-opacity duration-150 opacity-100"
        />
      )}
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

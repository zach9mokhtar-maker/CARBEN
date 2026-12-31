import React, {useEffect, useState} from 'react';

interface CorbenLogoProps {
  size?: number;
  className?: string;
}

const RAW_LOGO_SRC = '/assets/aistudio/74E0E6B6-2DCE-482F-B84C-E5031D96BF85_9f51a353.jpeg';
const LOGO_CACHE_KEY = 'corben_hd_logo_v4';

let cachedTransparentLogo: string | null =
  typeof window !== 'undefined' ? window.localStorage.getItem(LOGO_CACHE_KEY) : null;

/**
 * Official CORBEN Ultra-HD 3D emblem with aggressive outer shadow removal
 * and 6-pass boundary erosion for razor-sharp dark-mode edges.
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
        const visited = new Uint8Array(w * h);
        const queue = new Int32Array(w * h);
        let head = 0;
        let tail = 0;

        // Eat through white background AND dark-gray drop shadow until hitting the deep navy ring or silver pointer
        const isOuterShadowOrBg = (idx: number) => {
          const p = idx * 4;
          const r = data[p];
          const g = data[p + 1];
          const b = data[p + 2];
          const brightness = (r + g + b) / 3;
          const isNavy = b - r > 18 && brightness < 120;
          return !isNavy && brightness > 128;
        };

        const pushIfBg = (x: number, y: number) => {
          if (x < 0 || x >= w || y < 0 || y >= h) return;
          const idx = y * w + x;
          if (visited[idx]) return;
          visited[idx] = 1;
          if (isOuterShadowOrBg(idx)) {
            queue[tail++] = idx;
          }
        };

        for (let x = 0; x < w; x++) {
          pushIfBg(x, 0);
          pushIfBg(x, h - 1);
        }
        for (let y = 0; y < h; y++) {
          pushIfBg(0, y);
          pushIfBg(w - 1, y);
        }

        while (head < tail) {
          const idx = queue[head++];
          const p = idx * 4;
          data[p + 3] = 0;
          const x = idx % w;
          const y = (idx - x) / w;
          pushIfBg(x - 1, y);
          pushIfBg(x + 1, y);
          pushIfBg(x, y - 1);
          pushIfBg(x, y + 1);
        }

        // 6-pass outer boundary erosion to completely strip any remaining light halo in dark mode
        for (let pass = 0; pass < 6; pass++) {
          const toClear: number[] = [];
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
                const brightness = (data[p] + data[p + 1] + data[p + 2]) / 3;
                if (pass < 4 && brightness > 95) {
                  toClear.push(p);
                } else if (brightness > 80) {
                  toFade.push(p);
                }
              }
            }
          }
          for (const p of toClear) data[p + 3] = 0;
          for (const p of toFade) data[p + 3] = Math.round(data[p + 3] * 0.4);
        }

        ctx.putImageData(imageData, 0, 0);
        const dataUrl = canvas.toDataURL('image/png', 1.0);
        cachedTransparentLogo = dataUrl;
        try {
          window.localStorage.removeItem('corben_hd_logo_v2');
          window.localStorage.removeItem('corben_hd_logo_v3');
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


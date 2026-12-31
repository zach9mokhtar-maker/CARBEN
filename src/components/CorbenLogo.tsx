import React, {useEffect, useState} from 'react';

interface CorbenLogoProps {
  size?: number;
  className?: string;
}

const RAW_LOGO_SRC = '/assets/aistudio/74E0E6B6-2DCE-482F-B84C-E5031D96BF85_9f51a353.jpeg';
const LOGO_CACHE_KEY = 'corben_hd_logo_v9_exact';

let cachedTransparentLogo: string | null =
  typeof window !== 'undefined' ? window.localStorage.getItem(LOGO_CACHE_KEY) : null;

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
        const visited = new Uint8Array(w * h);
        const queue = new Int32Array(w * h);
        let head = 0;
        let tail = 0;

        // Exact edge flood-fill from Screenshot 130947 (preserves full 3D sharpness & arrow)
        const isOuterTilePixel = (idx: number) => {
          const p = idx * 4;
          const r = data[p];
          const g = data[p + 1];
          const b = data[p + 2];
          const brightness = (r + g + b) / 3;
          const saturation = Math.max(r, g, b) - Math.min(r, g, b);
          return brightness > 218 && saturation < 18;
        };

        const pushIfBg = (x: number, y: number) => {
          if (x < 0 || x >= w || y < 0 || y >= h) return;
          const idx = y * w + x;
          if (visited[idx]) return;
          visited[idx] = 1;
          if (isOuterTilePixel(idx)) {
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

        // Remove only the bottom-left outer shadow rim outside the navy circle so Dark Mode stays clean
        const cx = w / 2;
        const cy = h / 2;
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const idx = y * w + x;
            const p = idx * 4;
            if (data[p + 3] === 0) continue;
            const dist = Math.hypot(x - cx, y - cy);
            const r = data[p], g = data[p + 1], b = data[p + 2];
            const brightness = (r + g + b) / 3;
            const isNavy = b - r > 16 && brightness < 120;
            if (!isNavy && dist > w * 0.28 && x < cx + w * 0.02 && y > cy) {
              data[p + 3] = 0;
            }
          }
        }

        // Crisp 1px edge smoothing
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
              if (brightness > 195) {
                data[p + 3] = Math.round(data[p + 3] * 0.45);
              }
            }
          }
        }

        ctx.putImageData(imageData, 0, 0);
        const dataUrl = canvas.toDataURL('image/png', 1.0);
        cachedTransparentLogo = dataUrl;
        try {
          [
            'corben_hd_logo_v2',
            'corben_hd_logo_v3',
            'corben_hd_logo_v4',
            'corben_hd_logo_v5',
            'corben_hd_logo_v6',
            'corben_hd_logo_v7',
            'corben_hd_logo_v8_clean',
          ].forEach((k) => window.localStorage.removeItem(k));
          window.localStorage.setItem(LOGO_CACHE_KEY, dataUrl);
        } catch {
          // ignore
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
          className="w-full h-full object-contain scale-[1.42] drop-shadow-[0_10px_22px_rgba(18,26,54,0.22)] transition-opacity duration-150 opacity-100"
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

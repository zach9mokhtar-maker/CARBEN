import type {SharePayload} from '../types';

/**
 * Invokes the native OS Share Sheet (Web Share API Level 2 with file support)
 * when available. Returns true if handled natively, false if caller should
 * open the custom cross-app share sheet (WhatsApp / Telegram / Email / Copy).
 */
export async function tryNativeShare(payload: SharePayload): Promise<'shared' | 'cancelled' | 'fallback'> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return 'fallback';
  }

  try {
    if (payload.file && typeof navigator.canShare === 'function') {
      const res = await fetch(payload.file.url);
      if (res.ok) {
        const blob = await res.blob();
        const fileObj = new File([blob], payload.file.name, {type: payload.file.mimeType || blob.type});
        const fileData: ShareData = {
          title: payload.title,
          text: payload.text,
          files: [fileObj],
        };
        if (navigator.canShare(fileData)) {
          await navigator.share(fileData);
          return 'shared';
        }
      }
    }

    const shareData: ShareData = {
      title: payload.title,
      text: payload.text,
      ...(payload.url ? {url: payload.url} : {}),
    };
    await navigator.share(shareData);
    return 'shared';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled';
    }
    return 'fallback';
  }
}

export function buildExternalShareUrl(
  target: 'whatsapp' | 'telegram' | 'email',
  payload: SharePayload,
): string {
  const combined = [payload.text, payload.url].filter(Boolean).join('\n');
  if (target === 'whatsapp') {
    return `https://wa.me/?text=${encodeURIComponent(combined)}`;
  }
  if (target === 'telegram') {
    const u = payload.url ? encodeURIComponent(payload.url) : '';
    const t = encodeURIComponent(payload.text);
    return u ? `https://t.me/share/url?url=${u}&text=${t}` : `https://t.me/share/url?text=${t}`;
  }
  return `mailto:?subject=${encodeURIComponent(payload.title)}&body=${encodeURIComponent(combined)}`;
}

export function safeUrl(raw: string): string {
  try {
    const u = new URL(raw, window.location.origin);
    if (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'mailto:') {
      return u.toString();
    }
    return '#';
  } catch {
    return '#';
  }
}

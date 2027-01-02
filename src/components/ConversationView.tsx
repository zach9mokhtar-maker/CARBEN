import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCheck,
  CheckCircle2,
  Copy,
  CornerUpLeft,
  Download,
  FileText,
  Info,
  MoreVertical,
  Paperclip,
  Pause,
  Pencil,
  Play,
  Share2,
  Smile,
  Trash2,
  X,
} from 'lucide-react';
import {
  FluidCallsIcon,
  FluidMicIcon,
  FluidSendIcon,
  FluidShareIcon,
  FluidTrashAllIcon,
  FluidTrashIcon,
  FluidTrashOtherIcon,
  FluidVideoIcon,
} from './FluidIcons';
import {PresenceStatusIcon, getPresenceStatusMeta, normalizePresenceStatus} from './PresenceStatus';
import {api} from '../api';
import {Avatar} from './Avatar';
import {formatAppTime, type TranslationKeys} from '../i18n';
import type {CallType, Conversation, Message, PublicUser, SharePayload} from '../types';
import {safeUrl} from '../utils/share';
import {useHorizontalDismiss, useSwipeDownDismiss} from '../hooks/useSwipeGestures';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_CHAT_IMAGE_DIMENSION = 1280;
const CHAT_IMAGE_QUALITY = 0.82;
const QUICK_EMOJIS = ['😊', '👍', '❤️', '🔥', '🎉', '🙏', '😂', '👏', '✅', '💬'];
const VOICE_WAVEFORM = [6, 12, 9, 17, 13, 21, 15, 10, 18, 12, 22, 16, 8, 14, 19, 12, 23, 17, 10, 15, 20, 13, 9, 16, 11, 18, 12, 8];

// Keep local blob object URLs alive for sent media so images/audio never reload line-by-line from scratch
const localMediaUrlCache = new Map<string, string>();

function cacheLocalMediaUrl(keys: Array<string | undefined>, blobUrl: string) {
  for (const key of keys) {
    if (key) localMediaUrlCache.set(key, blobUrl);
  }
}

function resolveCachedMediaUrl(attachment: {id?: string; url: string}): string {
  const byUrl = localMediaUrlCache.get(attachment.url);
  if (byUrl) return byUrl;
  if (attachment.id) {
    const byId = localMediaUrlCache.get(attachment.id);
    if (byId) return byId;
  }
  if (attachment.url.startsWith('blob:')) return attachment.url;
  return safeUrl(attachment.url);
}

// Shared Web Audio API engine: unlocks iOS/mobile audio hardware synchronously on the FIRST tap,
// decodes voice notes lazily (zero freeze when opening a chat with many voice notes),
// and guarantees crisp loudspeaker playback even immediately after microphone recording.
let sharedAudioCtx: AudioContext | null = null;
let audioCtxUnlocked = false;
let activeVoiceStopFn: (() => void) | null = null;
const decodedAudioBufferCache = new Map<string, AudioBuffer>();
const localAudioArrayBufferCache = new Map<string, ArrayBuffer>();
const voiceAudioElementPool = new Map<string, HTMLAudioElement>();
const voiceBlobPreloadInFlight = new Map<string, Promise<string | null>>();

function cacheLocalAudioBuffer(keys: Array<string | undefined>, buffer: ArrayBuffer) {
  for (const key of keys) {
    if (key) localAudioArrayBufferCache.set(key, buffer);
  }
}

function getPooledVoiceAudioElement(poolKey: string, url?: string): HTMLAudioElement {
  let el = voiceAudioElementPool.get(poolKey);
  if (!el) {
    el = new Audio();
    el.preload = 'auto';
    (el as HTMLAudioElement & {playsInline?: boolean}).playsInline = true;
    el.setAttribute('playsinline', '');
    el.setAttribute('webkit-playsinline', '');
    el.muted = false;
    el.volume = 1;
    voiceAudioElementPool.set(poolKey, el);
  }
  if (url && el.getAttribute('data-src-key') !== url) {
    if (!el.paused && !el.ended) {
      return el;
    }
    el.setAttribute('data-src-key', url);
    el.src = url;
    try {
      el.load();
    } catch {
      // ignore load errors in unsupported environments
    }
  }
  return el;
}

function sniffAudioMime(buffer: ArrayBuffer, declaredMime?: string): string {
  const bytes = new Uint8Array(buffer);
  if (
    bytes.length >= 8 &&
    bytes[4] === 0x66 && // f
    bytes[5] === 0x74 && // t
    bytes[6] === 0x79 && // y
    bytes[7] === 0x70    // p
  ) {
    return 'audio/mp4';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return 'audio/webm';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x4f && // O
    bytes[1] === 0x67 && // g
    bytes[2] === 0x67 && // g
    bytes[3] === 0x53    // S
  ) {
    return 'audio/ogg';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46    // F
  ) {
    return 'audio/wav';
  }
  if (
    bytes.length >= 3 &&
    ((bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
      (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0))
  ) {
    return 'audio/mpeg';
  }
  const clean = (declaredMime || '').split(';', 1)[0].trim().toLowerCase();
  if (clean === 'audio/x-m4a') return 'audio/mp4';
  if (clean.startsWith('audio/')) return clean;
  return 'audio/mp4';
}

function preloadVoiceBlobUrl(
  poolKey: string,
  keys: Array<string | undefined>,
  sourceUrl: string,
  mimeType?: string,
): Promise<string | null> {
  if (!sourceUrl) return Promise.resolve(null);
  const existing = keys.map((k) => (k ? localMediaUrlCache.get(k) : undefined)).find(Boolean);
  if (existing) {
    getPooledVoiceAudioElement(poolKey, existing);
    return Promise.resolve(existing);
  }
  const inFlight = voiceBlobPreloadInFlight.get(poolKey);
  if (inFlight) return inFlight;

  const task = (async (): Promise<string | null> => {
    try {
      let blobUrl: string | null = null;
      if (sourceUrl.startsWith('blob:')) {
        blobUrl = sourceUrl;
      } else if (sourceUrl.startsWith('data:audio/')) {
        const buf = dataUrlToArrayBuffer(sourceUrl);
        if (buf && buf.byteLength > 0) {
          cacheLocalAudioBuffer(keys, buf);
          const comma = sourceUrl.indexOf(',');
          const header = comma > 5 ? sourceUrl.slice(5, comma) : '';
          const declared = header.split(';', 1)[0] || mimeType;
          const mime = sniffAudioMime(buf, declared);
          blobUrl = URL.createObjectURL(new Blob([buf], {type: mime}));
        }
      } else {
        const safe = safeUrl(sourceUrl);
        if (safe && safe !== '#') {
          const blob = await fetch(safe).then((r) => (r.ok ? r.blob() : null));
          if (blob && blob.size > 0) {
            const buf = await blob.arrayBuffer();
            if (buf.byteLength > 0) {
              cacheLocalAudioBuffer(keys, buf);
              const sniffed = sniffAudioMime(buf, blob.type || mimeType);
              blobUrl = URL.createObjectURL(new Blob([buf], {type: sniffed}));
            }
          }
        }
      }
      if (blobUrl) {
        cacheLocalMediaUrl(keys, blobUrl);
        getPooledVoiceAudioElement(poolKey, blobUrl);
      }
      return blobUrl;
    } catch {
      return null;
    } finally {
      voiceBlobPreloadInFlight.delete(poolKey);
    }
  })();

  voiceBlobPreloadInFlight.set(poolKey, task);
  return task;
}

function setAudioSessionType(type: 'playback' | 'play-and-record' | 'auto') {
  try {
    const session = (navigator as Navigator & {audioSession?: {type: string}}).audioSession;
    if (session && session.type !== type) {
      session.type = type;
    }
  } catch {
    // navigator.audioSession is optional (Safari 17+)
  }
}

function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctx();
    audioCtxUnlocked = false;
  }
  return sharedAudioCtx;
}

function unlockAudioContextSync(ctx: AudioContext) {
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    if (!audioCtxUnlocked) {
      const silent = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(ctx.destination);
      src.start(0);
      audioCtxUnlocked = true;
    }
  } catch {
    // ignore hardware unlock quirks
  }
}

function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer | null {
  try {
    const comma = dataUrl.indexOf(',');
    if (comma < 0) return null;
    const base64 = dataUrl.slice(comma + 1);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  } catch {
    return null;
  }
}

function dataUrlToBlobUrl(dataUrl: string, fallbackMime?: string): string | null {
  try {
    const comma = dataUrl.indexOf(',');
    if (comma < 0) return null;
    const header = dataUrl.slice(5, comma);
    const declared = header.split(';', 1)[0] || fallbackMime || 'audio/mp4';
    const buf = dataUrlToArrayBuffer(dataUrl);
    if (!buf) return null;
    const mime = sniffAudioMime(buf, declared);
    return URL.createObjectURL(new Blob([buf], {type: mime}));
  } catch {
    return null;
  }
}

function decodeAudioDataCompat(ctx: AudioContext, arrayBuffer: ArrayBuffer): Promise<AudioBuffer> {
  const copy = arrayBuffer.slice(0);
  return new Promise<AudioBuffer>((resolve, reject) => {
    try {
      const maybePromise = ctx.decodeAudioData(copy, resolve, reject);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(resolve, reject);
      }
    } catch (err) {
      reject(err);
    }
  });
}

async function loadVoiceAudioBuffer(
  ctx: AudioContext,
  keys: Array<string | undefined>,
  sourceUrl: string,
): Promise<AudioBuffer> {
  for (const key of keys) {
    if (key) {
      const cached = decodedAudioBufferCache.get(key);
      if (cached) return cached;
    }
  }

  let rawBuffer: ArrayBuffer | null = null;
  for (const key of keys) {
    if (key) {
      const stored = localAudioArrayBufferCache.get(key);
      if (stored) {
        rawBuffer = stored;
        break;
      }
    }
  }

  if (!rawBuffer) {
    const cachedBlobUrl = keys.map((k) => (k ? localMediaUrlCache.get(k) : undefined)).find(Boolean);
    if (cachedBlobUrl) {
      const res = await fetch(cachedBlobUrl);
      rawBuffer = await res.arrayBuffer();
    } else if (sourceUrl.startsWith('data:audio/')) {
      rawBuffer = dataUrlToArrayBuffer(sourceUrl);
    } else {
      const safe = safeUrl(sourceUrl);
      if (!safe || safe === '#') throw new Error('Invalid voice message URL');
      const res = await fetch(safe);
      if (!res.ok) throw new Error('Could not load voice message');
      rawBuffer = await res.arrayBuffer();
    }
  }

  if (!rawBuffer || rawBuffer.byteLength === 0) {
    throw new Error('Could not decode voice message');
  }
  const decoded = await decodeAudioDataCompat(ctx, rawBuffer);
  for (const key of keys) {
    if (key) decodedAudioBufferCache.set(key, decoded);
  }
  return decoded;
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  try {
    if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) return 'audio/webm;codecs=opus';
  } catch {
    // ignore unsupported check
  }
  try {
    if (MediaRecorder.isTypeSupported('audio/mp4')) return 'audio/mp4';
  } catch {
    // ignore unsupported check
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(blob);
  });
}

async function compressChatImage(file: File): Promise<{blob: Blob; mimeType: string; name: string}> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') {
    return {blob: file, mimeType: file.type || 'application/octet-stream', name: file.name};
  }
  if (typeof createImageBitmap !== 'function') {
    return {blob: file, mimeType: file.type, name: file.name};
  }
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const maxDim = Math.max(bitmap.width, bitmap.height);
    const scale = maxDim > MAX_CHAT_IMAGE_DIMENSION ? MAX_CHAT_IMAGE_DIMENSION / maxDim : 1;
    if (scale === 1 && file.size <= 350 * 1024 && (file.type === 'image/jpeg' || file.type === 'image/webp')) {
      return {blob: file, mimeType: file.type, name: file.name};
    }
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return {blob: file, mimeType: file.type, name: file.name};
    ctx.drawImage(bitmap, 0, 0, width, height);

    const outputMime = file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
    const ext = outputMime === 'image/webp' ? '.webp' : '.jpg';
    const compressed = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, outputMime, CHAT_IMAGE_QUALITY));
    if (!compressed || (scale === 1 && compressed.size >= file.size && file.size <= MAX_FILE_BYTES)) {
      return {blob: file, mimeType: file.type, name: file.name};
    }
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
    return {blob: compressed, mimeType: outputMime, name: `${baseName}${ext}`};
  } catch {
    return {blob: file, mimeType: file.type, name: file.name};
  } finally {
    bitmap?.close();
  }
}

function formatAudioDuration(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60).toString().padStart(2, '0')}:${(total % 60).toString().padStart(2, '0')}`;
}

function VoiceMessageBubble({message, mine, meta}: {message: Message; mine: boolean; meta?: React.ReactNode}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const activeWaveRef = useRef<HTMLDivElement>(null);
  const progressTrackRef = useRef<HTMLSpanElement>(null);
  const scrubberRef = useRef<HTMLSpanElement>(null);
  const timerRef = useRef<HTMLSpanElement>(null);

  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const fallbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioBufferRef = useRef<AudioBuffer | null>(null);
  const startedAtCtxRef = useRef(0);
  const offsetRef = useRef(0);
  const durationRef = useRef(message.durationSeconds || 0);
  const rateRef = useRef<1 | 1.5 | 2>(1);
  const playingRef = useRef(false);
  const usingFallbackRef = useRef(false);
  const unmountedRef = useRef(false);
  const lastLabelRef = useRef(formatAudioDuration(message.durationSeconds || 0));
  const lastAriaRef = useRef(0);

  const [playing, setPlaying] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [actualDuration, setActualDuration] = useState(message.durationSeconds || 0);
  const [playbackError, setPlaybackError] = useState('');
  const [rate, setRate] = useState<1 | 1.5 | 2>(1);

  const attachment = message.attachment!;
  const sourceUrl = attachment.url;
  const attachmentId = attachment.id;
  const duration = actualDuration || message.durationSeconds || 0;

  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);

  useEffect(() => {
    rateRef.current = rate;
  }, [rate]);

  const syncVisualProgress = useCallback((time: number) => {
    const dur = durationRef.current;
    const ratio = dur > 0 ? Math.max(0, Math.min(1, time / dur)) : 0;
    if (activeWaveRef.current) {
      activeWaveRef.current.style.clipPath = `inset(0 ${((1 - ratio) * 100).toFixed(3)}% 0 0)`;
    }
    if (progressTrackRef.current) {
      progressTrackRef.current.style.transform = `scaleX(${ratio.toFixed(4)})`;
    }
    if (scrubberRef.current && trackRef.current) {
      const width = trackRef.current.clientWidth;
      scrubberRef.current.style.opacity = ratio > 0 ? '1' : '0';
      scrubberRef.current.style.transform = `translate3d(${(ratio * width).toFixed(2)}px, -50%, 0)`;
    }
    if (timerRef.current) {
      const displaySec = playingRef.current || time > 0 ? time : dur;
      const label = formatAudioDuration(displaySec);
      if (label !== lastLabelRef.current) {
        lastLabelRef.current = label;
        timerRef.current.textContent = label;
      }
    }
    if (trackRef.current) {
      const rounded = Math.round(time);
      if (rounded !== lastAriaRef.current) {
        lastAriaRef.current = rounded;
        trackRef.current.setAttribute('aria-valuenow', String(rounded));
      }
    }
  }, []);

  const getCurrentPlaybackTime = useCallback((): number => {
    if (usingFallbackRef.current && fallbackAudioRef.current) {
      return fallbackAudioRef.current.currentTime;
    }
    if (!playingRef.current) return offsetRef.current;
    const ctx = getSharedAudioContext();
    if (!ctx) return offsetRef.current;
    const elapsed = Math.max(0, ctx.currentTime - startedAtCtxRef.current) * rateRef.current;
    const dur = durationRef.current;
    return dur > 0 ? Math.min(dur, offsetRef.current + elapsed) : offsetRef.current + elapsed;
  }, []);

  const stopInternal = useCallback((resetToStart = false) => {
    if (sourceNodeRef.current) {
      const src = sourceNodeRef.current;
      sourceNodeRef.current = null;
      src.onended = null;
      try {
        if (playingRef.current && !resetToStart) {
          const ctx = getSharedAudioContext();
          if (ctx) {
            offsetRef.current = Math.max(0, Math.min(durationRef.current, offsetRef.current + (ctx.currentTime - startedAtCtxRef.current) * rateRef.current));
          }
        }
        src.stop();
      } catch {
        // ignore if already stopped
      }
      try { src.disconnect(); } catch {}
    }
    if (fallbackAudioRef.current) {
      const el = fallbackAudioRef.current;
      el.pause();
      if (resetToStart) {
        el.currentTime = 0;
      } else if (usingFallbackRef.current) {
        offsetRef.current = el.currentTime;
      }
    }
    if (resetToStart) {
      offsetRef.current = 0;
    }
    playingRef.current = false;
    setPlaying(false);
    syncVisualProgress(offsetRef.current);
  }, [syncVisualProgress]);

  const stopInternalRef = useRef(stopInternal);
  stopInternalRef.current = stopInternal;

  const pauseThisBubble = useCallback(() => {
    stopInternalRef.current(false);
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (activeVoiceStopFn === pauseThisBubble) {
        activeVoiceStopFn = null;
      }
      stopInternalRef.current(false);
    };
  }, [pauseThisBubble]);

  const startWebAudioAt = useCallback((ctx: AudioContext, buffer: AudioBuffer, offsetSec: number) => {
    const safeOffset = Math.max(0, Math.min(buffer.duration - 0.01, offsetSec));
    if (sourceNodeRef.current) {
      const prev = sourceNodeRef.current;
      sourceNodeRef.current = null;
      prev.onended = null;
      try { prev.stop(); } catch {}
      try { prev.disconnect(); } catch {}
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rateRef.current;
    const gain = ctx.createGain();
    gain.gain.value = 1;
    source.connect(gain);
    gain.connect(ctx.destination);

    sourceNodeRef.current = source;
    usingFallbackRef.current = false;
    offsetRef.current = safeOffset;
    startedAtCtxRef.current = ctx.currentTime;
    playingRef.current = true;
    setPlaying(true);

    source.onended = () => {
      if (sourceNodeRef.current !== source) return;
      sourceNodeRef.current = null;
      try { source.disconnect(); } catch {}
      offsetRef.current = 0;
      playingRef.current = false;
      activeVoiceStopFn = null;
      if (!unmountedRef.current) {
        setPlaying(false);
        syncVisualProgress(0);
      }
    };

    source.start(0, safeOffset);
  }, [syncVisualProgress]);

  const poolKey = attachmentId || message.id || sourceUrl;
  const cacheKeys = useMemo(() => [attachmentId, message.id, sourceUrl], [attachmentId, message.id, sourceUrl]);

  const attachAudioListeners = useCallback((el: HTMLAudioElement) => {
    (el as HTMLAudioElement & {playsInline?: boolean}).playsInline = true;
    el.setAttribute('playsinline', '');
    el.setAttribute('webkit-playsinline', '');
    el.preload = 'auto';
    el.onended = () => {
      if (fallbackAudioRef.current !== el) return;
      offsetRef.current = 0;
      playingRef.current = false;
      activeVoiceStopFn = null;
      if (!unmountedRef.current) {
        setPlaying(false);
        syncVisualProgress(0);
      }
    };
    el.onpause = () => {
      if (fallbackAudioRef.current !== el) return;
      if (playingRef.current && usingFallbackRef.current) {
        offsetRef.current = el.currentTime;
        playingRef.current = false;
        if (!unmountedRef.current) setPlaying(false);
      }
    };
    el.onloadedmetadata = () => {
      if (fallbackAudioRef.current !== el) return;
      if (Number.isFinite(el.duration) && el.duration > 0) {
        durationRef.current = el.duration;
        if (!unmountedRef.current) setActualDuration(el.duration);
      }
    };
    fallbackAudioRef.current = el;
  }, [syncVisualProgress]);

  // Eagerly pre-buffer voice audio into the shared HTMLAudioElement cache on mount so first tap plays in 0ms
  useEffect(() => {
    if (!sourceUrl) return;
    let cancelled = false;
    let immediateUrl = cacheKeys.map((k) => (k ? localMediaUrlCache.get(k) : undefined)).find(Boolean);
    if (!immediateUrl && sourceUrl.startsWith('data:audio/')) {
      immediateUrl = dataUrlToBlobUrl(sourceUrl, attachment.mimeType) || undefined;
      if (immediateUrl) cacheLocalMediaUrl(cacheKeys, immediateUrl);
    } else if (!immediateUrl && !sourceUrl.startsWith('data:')) {
      const safe = safeUrl(sourceUrl);
      immediateUrl = safe === '#' ? undefined : safe;
    }
    if (immediateUrl) {
      const el = getPooledVoiceAudioElement(poolKey, immediateUrl);
      attachAudioListeners(el);
      if (Number.isFinite(el.duration) && el.duration > 0 && durationRef.current === 0) {
        durationRef.current = el.duration;
        setActualDuration(el.duration);
      }
    }
    void preloadVoiceBlobUrl(poolKey, cacheKeys, sourceUrl, attachment.mimeType).then((blobUrl) => {
      if (cancelled || !blobUrl) return;
      const el = getPooledVoiceAudioElement(poolKey, blobUrl);
      attachAudioListeners(el);
      if (Number.isFinite(el.duration) && el.duration > 0 && durationRef.current === 0) {
        durationRef.current = el.duration;
        setActualDuration(el.duration);
      }
      if (sharedAudioCtx && sharedAudioCtx.state === 'running') {
        void loadVoiceAudioBuffer(sharedAudioCtx, cacheKeys, sourceUrl)
          .then((buf) => {
            if (!cancelled) audioBufferRef.current = buf;
          })
          .catch(() => undefined);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [attachAudioListeners, attachment.mimeType, cacheKeys, poolKey, sourceUrl]);

  const startFallbackHtmlAudioSync = useCallback((offsetSec: number): Promise<void> => {
    let url = cacheKeys.map((k) => (k ? localMediaUrlCache.get(k) : undefined)).find(Boolean);
    if (!url) {
      if (sourceUrl.startsWith('data:audio/')) {
        url = dataUrlToBlobUrl(sourceUrl, attachment.mimeType) || undefined;
        if (url) cacheLocalMediaUrl(cacheKeys, url);
      } else {
        const safe = safeUrl(sourceUrl);
        url = safe === '#' ? undefined : safe;
      }
    }
    if (!url) return Promise.reject(new Error('Could not load voice message'));

    const el = getPooledVoiceAudioElement(poolKey, url);
    attachAudioListeners(el);
    el.muted = false;
    el.volume = 1;
    el.playbackRate = rateRef.current;
    if (offsetSec > 0 && Number.isFinite(offsetSec)) {
      try {
        el.currentTime = offsetSec;
      } catch {
        // ignore if metadata not yet seekable
      }
    }
    usingFallbackRef.current = true;
    playingRef.current = true;
    setPlaying(true);
    // MUST be called synchronously inside the user-gesture handler for iOS Safari!
    return el.play();
  }, [attachAudioListeners, attachment.mimeType, cacheKeys, poolKey, sourceUrl]);

  useEffect(() => {
    if (!playing) {
      syncVisualProgress(offsetRef.current);
      return;
    }
    let rafId = 0;
    const tick = () => {
      syncVisualProgress(getCurrentPlaybackTime());
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [getCurrentPlaybackTime, playing, syncVisualProgress]);

  const togglePlayback = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    setPlaybackError('');

    if (playingRef.current) {
      if (activeVoiceStopFn === pauseThisBubble) activeVoiceStopFn = null;
      stopInternal(false);
      return;
    }

    // Stop any other active voice bubble
    if (activeVoiceStopFn && activeVoiceStopFn !== pauseThisBubble) {
      activeVoiceStopFn();
    }
    activeVoiceStopFn = pauseThisBubble;

    // Trigger pre-buffered HTMLAudioElement.play() synchronously inside the direct onClick call stack (0ms first-tap audio)
    setAudioSessionType('playback');
    const startOffset = offsetRef.current >= Math.max(0.1, durationRef.current - 0.1) ? 0 : offsetRef.current;

    setLoadingAudio(false);
    const playPromise = startFallbackHtmlAudioSync(startOffset);
    playPromise
      .then(() => {
        if (!unmountedRef.current && activeVoiceStopFn === pauseThisBubble && usingFallbackRef.current) {
          playingRef.current = true;
          setPlaying(true);
        }
      })
      .catch(async () => {
        if (unmountedRef.current || activeVoiceStopFn !== pauseThisBubble) return;
        // Retry by fetching into a fresh local Blob URL with sniffed MIME type, then explicit audio/mp4 fallback for iOS Safari
        try {
          let rawBuf: ArrayBuffer | null = cacheKeys.map((k) => (k ? localAudioArrayBufferCache.get(k) : undefined)).find(Boolean) || null;
          let fetchedMime = attachment.mimeType;
          if (!rawBuf) {
            if (sourceUrl.startsWith('data:audio/')) {
              rawBuf = dataUrlToArrayBuffer(sourceUrl);
              const comma = sourceUrl.indexOf(',');
              if (comma > 5) fetchedMime = sourceUrl.slice(5, comma).split(';', 1)[0] || fetchedMime;
            } else {
              const safe = safeUrl(sourceUrl);
              if (safe && safe !== '#') {
                const fetchedBlob = await fetch(safe).then((r) => (r.ok ? r.blob() : null));
                if (fetchedBlob && fetchedBlob.size > 0) {
                  fetchedMime = fetchedBlob.type || fetchedMime;
                  rawBuf = await fetchedBlob.arrayBuffer();
                }
              }
            }
          }
          if (rawBuf && rawBuf.byteLength > 0 && !unmountedRef.current && activeVoiceStopFn === pauseThisBubble) {
            cacheLocalAudioBuffer(cacheKeys, rawBuf);
            const primaryMime = sniffAudioMime(rawBuf, fetchedMime);
            const candidateMimes = primaryMime === 'audio/mp4' ? ['audio/mp4'] : [primaryMime, 'audio/mp4'];
            for (const candidateMime of candidateMimes) {
              if (unmountedRef.current || activeVoiceStopFn !== pauseThisBubble) return;
              const retryBlobUrl = URL.createObjectURL(new Blob([rawBuf], {type: candidateMime}));
              const el = getPooledVoiceAudioElement(poolKey, retryBlobUrl);
              attachAudioListeners(el);
              el.muted = false;
              el.volume = 1;
              el.playbackRate = rateRef.current;
              if (startOffset > 0 && Number.isFinite(startOffset)) {
                try {
                  el.currentTime = startOffset;
                } catch {
                  // ignore
                }
              }
              try {
                await el.play();
                cacheLocalMediaUrl(cacheKeys, retryBlobUrl);
                usingFallbackRef.current = true;
                playingRef.current = true;
                setPlaying(true);
                return;
              } catch {
                URL.revokeObjectURL(retryBlobUrl);
              }
            }
          }
        } catch {
          // continue to Web Audio fallback
        }

        if (unmountedRef.current || activeVoiceStopFn !== pauseThisBubble) return;
        playingRef.current = false;
        setPlaying(false);
        const ctx = getSharedAudioContext();
        if (!ctx) {
          activeVoiceStopFn = null;
          setPlaybackError('Could not play voice message');
          return;
        }
        unlockAudioContextSync(ctx);
        const cachedBuf = audioBufferRef.current || cacheKeys.map((k) => (k ? decodedAudioBufferCache.get(k) : undefined)).find(Boolean);
        if (cachedBuf) {
          audioBufferRef.current = cachedBuf;
          if (durationRef.current !== cachedBuf.duration) {
            durationRef.current = cachedBuf.duration;
            setActualDuration(cachedBuf.duration);
          }
          startWebAudioAt(ctx, cachedBuf, startOffset);
          return;
        }
        setLoadingAudio(true);
        void loadVoiceAudioBuffer(ctx, cacheKeys, sourceUrl)
          .then((buffer) => {
            if (unmountedRef.current || activeVoiceStopFn !== pauseThisBubble) return;
            audioBufferRef.current = buffer;
            durationRef.current = buffer.duration;
            setActualDuration(buffer.duration);
            if (ctx.state === 'suspended') {
              void ctx.resume().catch(() => undefined);
            }
            startWebAudioAt(ctx, buffer, startOffset);
          })
          .catch((fallbackErr) => {
            activeVoiceStopFn = null;
            if (!unmountedRef.current) {
              setPlaybackError(fallbackErr instanceof Error ? fallbackErr.message : 'Could not play voice message');
            }
          })
          .finally(() => {
            if (!unmountedRef.current) setLoadingAudio(false);
          });
      });
  };

  const handleSeek = (event: React.MouseEvent<HTMLDivElement>) => {
    event.stopPropagation();
    const dur = durationRef.current;
    if (!dur) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const targetSec = ratio * dur;
    offsetRef.current = targetSec;
    syncVisualProgress(targetSec);

    if (playingRef.current) {
      if (usingFallbackRef.current && fallbackAudioRef.current) {
        fallbackAudioRef.current.currentTime = targetSec;
      } else {
        const ctx = getSharedAudioContext();
        const buf = audioBufferRef.current;
        if (ctx && buf) startWebAudioAt(ctx, buf, targetSec);
      }
    }
  };

  const cycleRate = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    const nextRate: 1 | 1.5 | 2 = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    if (playingRef.current) {
      if (usingFallbackRef.current && fallbackAudioRef.current) {
        fallbackAudioRef.current.playbackRate = nextRate;
      } else {
        const ctx = getSharedAudioContext();
        if (ctx) {
          offsetRef.current = getCurrentPlaybackTime();
          startedAtCtxRef.current = ctx.currentTime;
        }
        if (sourceNodeRef.current) {
          sourceNodeRef.current.playbackRate.value = nextRate;
        }
      }
    }
    rateRef.current = nextRate;
    setRate(nextRate);
  };

  return (
    <div className="min-w-[228px] max-w-[292px]" dir="ltr">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={togglePlayback}
          className={`corben-action-tap flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full shadow-sm ${
            loadingAudio ? 'opacity-80' : ''
          } ${
            mine
              ? 'bg-white text-[#182246] dark:bg-[#182246] dark:text-white'
              : 'bg-[#1f2c56] text-white dark:bg-white dark:text-[#141d3c]'
          }`}
          aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        >
          <span key={playing ? 'pause' : 'play'} className="corben-orb-morph flex items-center justify-center">
            {playing ? <Pause className="h-[17px] w-[17px] fill-current" /> : <Play className="h-[17px] w-[17px] translate-x-[1.5px] fill-current" />}
          </span>
        </button>

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div
            ref={trackRef}
            role="slider"
            tabIndex={0}
            aria-label="Voice message progress"
            aria-valuemin={0}
            aria-valuemax={Math.max(1, Math.round(duration))}
            aria-valuenow={0}
            onClick={handleSeek}
            className="relative flex h-7 w-full cursor-pointer items-center justify-between gap-[2.5px] select-none"
          >
            {/* Base muted waveform layer */}
            <div className="pointer-events-none flex h-full w-full items-center justify-between gap-[2.5px] opacity-30">
              {VOICE_WAVEFORM.map((height, index) => (
                <span
                  key={index}
                  className="w-[2.6px] shrink-0 rounded-full bg-current"
                  style={{height: Math.max(5, height)}}
                />
              ))}
            </div>
            {/* 60fps clipped active waveform layer driven by requestAnimationFrame */}
            <div
              ref={activeWaveRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex h-full w-full items-center justify-between gap-[2.5px]"
              style={{clipPath: 'inset(0 100% 0 0)', willChange: 'clip-path'}}
            >
              {VOICE_WAVEFORM.map((height, index) => (
                <span
                  key={index}
                  className="w-[2.6px] shrink-0 rounded-full bg-current"
                  style={{height: Math.max(5, height)}}
                />
              ))}
            </div>
            {/* Smooth GPU scaleX progress track */}
            <span
              ref={progressTrackRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] origin-left rounded-full bg-current opacity-35"
              style={{transform: 'scaleX(0)', willChange: 'transform'}}
            />
            {/* Smooth GPU-composited scrubber dot */}
            <span
              ref={scrubberRef}
              aria-hidden="true"
              className={`pointer-events-none absolute left-0 top-1/2 -ml-[5px] h-2.5 w-2.5 rounded-full shadow-sm ${
                mine ? 'bg-[#f5ebca] ring-2 ring-[#1f2c56]/40 dark:bg-[#1f2c56] dark:ring-white/40' : 'bg-[#1f2c56] ring-2 ring-white dark:bg-[#f5ebca] dark:ring-[#232d52]'
              }`}
              style={{opacity: 0, transform: 'translate3d(0px, -50%, 0)', willChange: 'transform'}}
            />
          </div>

          <div className="flex items-center justify-between gap-2 text-[10.5px] leading-none">
            <div className="flex items-center gap-1.5">
              <span ref={timerRef} className="font-semibold tabular-nums opacity-80">
                {formatAudioDuration(duration)}
              </span>
              {(playing || rate !== 1) && (
                <button
                  type="button"
                  onClick={cycleRate}
                  className={`corben-action-tap rounded-full px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums ${
                    mine ? 'bg-white/18 text-white dark:bg-black/12 dark:text-[#141d3c]' : 'bg-black/[0.07] text-[#141d3c] dark:bg-white/12 dark:text-white'
                  }`}
                >
                  {rate}x
                </button>
              )}
            </div>
            {meta}
          </div>
        </div>
      </div>
      {playbackError && <p role="alert" className="mt-1 px-1 text-[10px] text-rose-400">{playbackError}</p>}
    </div>
  );
}

interface MessageComposerHandle {
  getDraft: () => string;
  setDraft: (value: string) => void;
}

interface MessageComposerProps {
  conversationId: string;
  isBlocked: boolean;
  isEditing: boolean;
  isRtl: boolean;
  sending: boolean;
  uploading: boolean;
  t: TranslationKeys;
  onTyping: (active: boolean) => void;
  onSend: (text: string) => boolean;
  onFilePick: (file: File, draft: string) => Promise<boolean>;
  onAudioSend: (blob: Blob, mimeType: string, durationSeconds: number) => Promise<boolean>;
  onAudioError: (message: string) => void;
}

// Keep in-progress drafts safely keyed by conversation ID across re-renders / transient remounts
const composerDraftCache = new Map<string, string>();

export function clearComposerDraft(conversationId: string): void {
  if (!conversationId) return;
  composerDraftCache.delete(conversationId);
}

const MessageComposer = React.memo(React.forwardRef<MessageComposerHandle, MessageComposerProps>(
  function MessageComposer({conversationId, isBlocked, isEditing, isRtl, sending, uploading, t, onTyping, onSend, onFilePick, onAudioSend, onAudioError}, ref) {
    const [draft, setDraftState] = useState(() => composerDraftCache.get(conversationId) || '');
    const setDraft = useCallback((value: string) => {
      if (value) composerDraftCache.set(conversationId, value);
      else composerDraftCache.delete(conversationId);
      setDraftState(value);
    }, [conversationId]);
    const prevConvIdRef = useRef(conversationId);
    useEffect(() => {
      if (prevConvIdRef.current !== conversationId) {
        prevConvIdRef.current = conversationId;
        setDraftState(composerDraftCache.get(conversationId) || '');
      }
    }, [conversationId]);
    const [showEmoji, setShowEmoji] = useState(false);
    const [isRecording, setIsRecording] = useState(false);
    const [isSendingAudio, setIsSendingAudio] = useState(false);
    const [recordingSeconds, setRecordingSeconds] = useState(0);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const recorderRef = useRef<MediaRecorder | null>(null);
    const recordingStreamRef = useRef<MediaStream | null>(null);
    const recordingChunksRef = useRef<BlobPart[]>([]);
    const recordingStartedAtRef = useRef(0);
    const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const cancelRecordingRef = useRef(false);
    const startingRecordingRef = useRef(false);
    const micHoldingRef = useRef(false);
    const micDownAtRef = useRef(0);
    const micDownXRef = useRef(0);
    const micHoldCancelledRef = useRef(false);
    const pendingReleaseRef = useRef<'send' | 'cancel' | null>(null);
    const skipNextMicClickRef = useRef(false);
    const [holdCancelling, setHoldCancelling] = useState(false);

    React.useImperativeHandle(ref, () => ({
      getDraft: () => draft,
      setDraft,
    }), [draft]);

    useEffect(() => () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.stop();
      }
      recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
    }, []);

    useEffect(() => {
      if (!isRecording) return;
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds(Math.floor((Date.now() - recordingStartedAtRef.current) / 1000));
      }, 250);
      return () => {
        if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      };
    }, [isRecording]);

    const startVoiceRecording = async () => {
      if (startingRecordingRef.current || isRecording || isSendingAudio || sending || uploading) return;
      startingRecordingRef.current = true;
      try {
        if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
          throw new Error('Voice recording is not supported in this browser');
        }
        // Pause any playing voice note so it never leaks into or mutes the microphone capture
        if (activeVoiceStopFn) {
          activeVoiceStopFn();
          activeVoiceStopFn = null;
        }
        setAudioSessionType('play-and-record');

        const chosenMime = pickSupportedAudioMime();
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({audio: true});
        }

        const audioTrack = stream.getAudioTracks()[0];
        if (!audioTrack || audioTrack.readyState === 'ended') {
          stream.getTracks().forEach((track) => track.stop());
          throw new Error('Microphone track is unavailable');
        }
        audioTrack.enabled = true;

        recordingStreamRef.current = stream;
        let recorder: MediaRecorder;
        try {
          recorder = chosenMime
            ? new MediaRecorder(stream, {mimeType: chosenMime})
            : new MediaRecorder(stream);
        } catch {
          recorder = new MediaRecorder(stream);
        }
        const actualMime = (recorder.mimeType || chosenMime || 'audio/mp4').trim();
        recorderRef.current = recorder;
        recordingChunksRef.current = [];
        recordingStartedAtRef.current = Date.now();
        cancelRecordingRef.current = false;
        recorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) recordingChunksRef.current.push(event.data);
        };
        recorder.onerror = () => {
          cancelRecordingRef.current = true;
          onAudioError('Audio recording failed');
          if (recorder.state !== 'inactive') recorder.stop();
        };
        recorder.onstop = () => {
          const elapsedSeconds = Math.max(1, Math.round((Date.now() - recordingStartedAtRef.current) / 1000));
          const resolvedMime = (recorder.mimeType || actualMime).split(';', 1)[0].toLowerCase() || 'audio/mp4';
          const finalizeBlob = () => {
            const chunks = recordingChunksRef.current;
            const blob = new Blob(chunks, {type: recorder.mimeType || actualMime});
            recordingChunksRef.current = [];
            recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
            recordingStreamRef.current = null;
            recorderRef.current = null;
            setIsRecording(false);
            // Restore playback audio routing immediately so iOS plays voice notes over the main speaker
            setAudioSessionType('playback');
            if (cancelRecordingRef.current) {
              setIsSendingAudio(false);
              return;
            }
            if (blob.size === 0) {
              setIsSendingAudio(false);
              onAudioError('The recording is empty');
              return;
            }
            void onAudioSend(blob, resolvedMime, elapsedSeconds).then(
              () => setIsSendingAudio(false),
              (error: unknown) => {
                setIsSendingAudio(false);
                onAudioError(error instanceof Error ? error.message : 'Could not send voice message');
              },
            );
          };
          // Give iOS Safari/WebKit a tick to deliver any final ondataavailable chunk before assembling the Blob
          if (recordingChunksRef.current.length === 0) {
            setTimeout(finalizeBlob, 80);
          } else {
            setTimeout(finalizeBlob, 0);
          }
        };
        // Use a 250ms timeslice so ondataavailable continuously collects chunks on iOS Safari & Android
        recorder.start(250);
        setRecordingSeconds(0);
        setIsRecording(true);
        const pendingAction = pendingReleaseRef.current;
        pendingReleaseRef.current = null;
        if (pendingAction === 'cancel') {
          cancelRecordingRef.current = true;
          if (recorder.state === 'recording') {
            try { recorder.requestData(); } catch {}
          }
          recorder.stop();
        } else if (pendingAction === 'send') {
          // Wait briefly so at least one 250ms audio chunk is flushed before stopping
          setTimeout(() => {
            if (recorderRef.current === recorder && recorder.state === 'recording') {
              setIsSendingAudio(true);
              try {
                recorder.requestData();
              } catch {
                // ignore if unsupported before stop
              }
              recorder.stop();
            }
          }, 320);
        }
      } catch (error) {
        pendingReleaseRef.current = null;
        micHoldingRef.current = false;
        recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
        recordingStreamRef.current = null;
        setAudioSessionType('playback');
        onAudioError(error instanceof Error ? error.message : 'Could not start voice recording');
      } finally {
        startingRecordingRef.current = false;
      }
    };

    const cancelVoiceRecording = () => {
      cancelRecordingRef.current = true;
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        setIsRecording(false);
        recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
        recordingStreamRef.current = null;
        setAudioSessionType('playback');
      }
    };

    const sendVoiceRecording = () => {
      const recorder = recorderRef.current;
      if (!recorder || recorder.state !== 'recording') return;
      setIsSendingAudio(true);
      if (recorder.state === 'recording') {
        try {
          recorder.requestData();
        } catch {
          // ignore if unsupported before stop
        }
      }
      recorder.stop();
    };

    const finalizeMicRelease = (forceCancel = false) => {
      const wasHolding = micHoldingRef.current;
      if (!wasHolding && !isRecording) return;
      micHoldingRef.current = false;
      const shouldCancel = forceCancel || micHoldCancelledRef.current;
      micHoldCancelledRef.current = false;
      setHoldCancelling(false);
      const recorder = recorderRef.current;
      if (recorder && recorder.state === 'recording') {
        if (shouldCancel) {
          cancelVoiceRecording();
        } else {
          sendVoiceRecording();
        }
        return;
      }
      if (startingRecordingRef.current) {
        pendingReleaseRef.current = shouldCancel ? 'cancel' : 'send';
      }
    };

    useEffect(() => {
      if (!isRecording) return;
      const handleWindowRelease = (event: Event) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest?.('[data-voice-cancel="true"]')) return;
        if (micHoldingRef.current || recorderRef.current?.state === 'recording') {
          finalizeMicRelease(false);
        }
      };
      const handleWindowCancel = () => {
        if (micHoldingRef.current) {
          finalizeMicRelease(true);
        }
      };
      window.addEventListener('pointerup', handleWindowRelease, true);
      window.addEventListener('touchend', handleWindowRelease, true);
      window.addEventListener('pointercancel', handleWindowCancel, true);
      window.addEventListener('touchcancel', handleWindowCancel, true);
      return () => {
        window.removeEventListener('pointerup', handleWindowRelease, true);
        window.removeEventListener('touchend', handleWindowRelease, true);
        window.removeEventListener('pointercancel', handleWindowCancel, true);
        window.removeEventListener('touchcancel', handleWindowCancel, true);
      };
    }, [isRecording]);

    const handleDraftChange = (value: string) => {
      setDraft(value);
      onTyping(value.trim().length > 0);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => onTyping(false), 1800);
    };

    const submit = (event?: React.FormEvent) => {
      event?.preventDefault();
      if (!draft.trim()) return;
      const textToSend = draft;
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      setDraft('');
      const accepted = onSend(textToSend);
      if (!accepted) {
        setDraft(textToSend);
      }
    };

    const pickFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file && !isEditing) {
        const caption = draft;
        if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
        onTyping(false);
        setDraft('');
        const ok = await onFilePick(file, caption);
        if (!ok && caption && !composerDraftCache.get(conversationId)) {
          setDraft(caption);
        }
      }
    };

    const hasText = draft.trim().length > 0;
    const showSendOrb = hasText || isEditing || isRecording;

    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (isRecording) {
            sendVoiceRecording();
            return;
          }
          if (hasText || isEditing) {
            void submit();
          }
        }}
        className="shrink-0 relative px-3 sm:px-4 pt-1.5 pb-3 pb-safe bg-gradient-to-t from-[#eef1f7] via-[#eef1f7]/90 to-transparent dark:from-[#131a34] dark:via-[#131a34]/90 dark:to-transparent flex items-end gap-2"
      >
        {showEmoji && (
          <div className="corben-menu-panel absolute bottom-full mb-2 start-3 flex flex-wrap items-center gap-1 p-1.5 rounded-[22px] bg-white/95 dark:bg-[#232d52]/95 shadow-2xl border border-white/80 dark:border-white/10 backdrop-blur-xl">
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  handleDraftChange(draft + emoji);
                  setShowEmoji(false);
                }}
                className="corben-action-tap w-9 h-9 text-lg rounded-full hover:bg-black/5 dark:hover:bg-white/10 transition flex items-center justify-center"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={(event) => void pickFile(event)}
          accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain,.doc,.docx,.xls,.xlsx,.zip,audio/*,video/*"
        />

        {/* Unified floating glass composer pill — signature CORBEN pearl focus ring */}
        <div className="corben-composer-pill flex min-h-[48px] min-w-0 flex-1 items-end gap-1 rounded-[26px] px-1.5 py-1 transition-all duration-200 focus-within:ring-2 focus-within:ring-[#1f2c56]/14 dark:focus-within:ring-[#f5ebca]/24">
          {isRecording || isSendingAudio ? (
            <div className="flex min-h-[40px] flex-1 items-center gap-2.5 px-2">
              {isRecording && (
                <button
                  type="button"
                  data-voice-cancel="true"
                  onClick={cancelVoiceRecording}
                  disabled={isSendingAudio}
                  className="corben-action-tap flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-500/12 text-rose-500 hover:bg-rose-500/20 disabled:opacity-40"
                  aria-label={isRtl ? 'إلغاء' : 'Cancel recording'}
                >
                  <FluidTrashIcon className="h-[17px] w-[17px]" />
                </button>
              )}
              <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.65)]" />
              <span role="timer" className="shrink-0 text-sm font-bold tabular-nums text-[#141d3c] dark:text-white">
                {isSendingAudio ? (isRtl ? 'جارٍ الإرسال…' : 'Sending…') : formatAudioDuration(recordingSeconds)}
              </span>
              {isRecording && (
                <div className="flex min-w-0 flex-1 items-center justify-end gap-[3px] overflow-hidden pr-1" aria-hidden="true">
                  {Array.from({length: 14}, (_, index) => (
                    <span
                      key={index}
                      className="corben-wave-live w-[2.5px] shrink-0 rounded-full bg-[#1f2c56]/70 dark:bg-[#f5ebca]/80"
                      style={{height: `${10 + ((index * 7) % 14)}px`, animationDelay: `${index * 60}ms`}}
                    />
                  ))}
                </div>
              )}
              {isRecording && (
                <span className={`shrink-0 text-[11px] font-semibold ${holdCancelling ? 'text-rose-500' : 'opacity-55'}`}>
                  {holdCancelling
                    ? (isRtl ? 'أفلت للإلغاء' : 'Release to cancel')
                    : (isRtl ? 'اسحب للإلغاء' : 'Slide to cancel')}
                </span>
              )}
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setShowEmoji((value) => !value)}
                disabled={isBlocked}
                className="corben-action-tap flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#1f2c56]/65 hover:bg-black/[0.05] hover:text-[#1f2c56] dark:text-slate-300/80 dark:hover:bg-white/[0.08] dark:hover:text-white disabled:opacity-40"
                aria-label="Emoji"
              >
                <Smile className="w-[21px] h-[21px]" strokeWidth={1.85} />
              </button>

              <textarea
                value={draft}
                onChange={(event) => handleDraftChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void submit();
                  }
                }}
                rows={1}
                placeholder={t.messagePlaceholder}
                disabled={isBlocked}
                className="min-w-0 flex-1 max-h-28 min-h-[40px] py-[9px] px-1.5 bg-transparent text-[14.5px] leading-snug text-[#141d3c] dark:text-white placeholder:text-[#141d3c]/42 dark:placeholder:text-white/45 outline-none resize-none"
              />

              {!isEditing && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading || isBlocked}
                  className="corben-action-tap flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#1f2c56]/65 hover:bg-black/[0.05] hover:text-[#1f2c56] dark:text-slate-300/80 dark:hover:bg-white/[0.08] dark:hover:text-white disabled:opacity-40"
                  aria-label="Attach file"
                >
                  <Paperclip className={`w-[20px] h-[20px] ${uploading ? 'animate-pulse text-[#eb8a34]' : ''}`} strokeWidth={1.85} />
                </button>
              )}
            </>
          )}
        </div>

        {/* Floating signature CORBEN morphing orb: Mic (hold to record, release to send) <-> Send/Check */}
        <button
          type={showSendOrb ? 'submit' : 'button'}
          data-no-swipe="true"
          style={{touchAction: 'none'}}
          onContextMenu={(event) => {
            if (!showSendOrb) event.preventDefault();
          }}
          onPointerDown={(event) => {
            event.stopPropagation();
            if (showSendOrb || isBlocked || isSendingAudio || sending || uploading) return;
            if (event.pointerType === 'mouse' && event.button !== 0) return;
            skipNextMicClickRef.current = true;
            pendingReleaseRef.current = null;
            micHoldingRef.current = true;
            micDownAtRef.current = Date.now();
            micDownXRef.current = event.clientX;
            micHoldCancelledRef.current = false;
            setHoldCancelling(false);
            try {
              event.currentTarget.setPointerCapture(event.pointerId);
            } catch {
              // ignore pointer capture issues on older browsers
            }
            void startVoiceRecording();
          }}
          onPointerMove={(event) => {
            event.stopPropagation();
            if (!micHoldingRef.current) return;
            const cancelled = Math.abs(event.clientX - micDownXRef.current) > 85;
            if (cancelled !== micHoldCancelledRef.current) {
              micHoldCancelledRef.current = cancelled;
              setHoldCancelling(cancelled);
            }
          }}
          onPointerUp={(event) => {
            event.stopPropagation();
            finalizeMicRelease(false);
          }}
          onPointerCancel={(event) => {
            event.stopPropagation();
            // Do not cancel recording solely due to parent gesture interception;
            // explicit slide-to-cancel is tracked by micHoldCancelledRef.
            if (!micHoldingRef.current) return;
            finalizeMicRelease(micHoldCancelledRef.current);
          }}
          onTouchStart={(event) => {
            event.stopPropagation();
            if (showSendOrb || isBlocked || isSendingAudio || sending || uploading) return;
            if (micHoldingRef.current || startingRecordingRef.current || isRecording) return;
            const touch = event.touches[0];
            skipNextMicClickRef.current = true;
            pendingReleaseRef.current = null;
            micHoldingRef.current = true;
            micDownAtRef.current = Date.now();
            micDownXRef.current = touch ? touch.clientX : 0;
            micHoldCancelledRef.current = false;
            setHoldCancelling(false);
            void startVoiceRecording();
          }}
          onTouchMove={(event) => {
            event.stopPropagation();
            if (!micHoldingRef.current) return;
            const touch = event.touches[0];
            if (!touch) return;
            const cancelled = Math.abs(touch.clientX - micDownXRef.current) > 85;
            if (cancelled !== micHoldCancelledRef.current) {
              micHoldCancelledRef.current = cancelled;
              setHoldCancelling(cancelled);
            }
          }}
          onTouchEnd={(event) => {
            event.stopPropagation();
            finalizeMicRelease(false);
          }}
          onClick={() => {
            if (skipNextMicClickRef.current) {
              skipNextMicClickRef.current = false;
              return;
            }
            if (!showSendOrb) void startVoiceRecording();
          }}
          disabled={isBlocked || sending || isSendingAudio || (isEditing && !hasText)}
          className={`corben-send-orb touch-none select-none relative flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-full active:scale-[0.97] disabled:opacity-45 ${
            isRecording && !holdCancelling ? 'scale-110 ring-4 ring-rose-500/25' : ''
          } ${holdCancelling ? '!bg-rose-500 !text-white scale-95' : ''}`}
          aria-label={isEditing ? 'Save edit' : showSendOrb ? 'Send' : (isRtl ? 'اضغط مطولاً للتسجيل' : 'Hold to record voice')}
          title={isEditing ? 'Save edit' : showSendOrb ? 'Send' : (isRtl ? 'اضغط مطولاً للتسجيل' : 'Hold to record voice')}
        >
          <span
            key={isEditing ? 'check' : showSendOrb ? 'send' : 'mic'}
            className="corben-orb-morph flex items-center justify-center"
          >
            {isEditing ? (
              <Check className="w-[21px] h-[21px]" strokeWidth={2.4} />
            ) : showSendOrb ? (
              <FluidSendIcon className="w-[20px] h-[20px]" rtl={isRtl} />
            ) : (
              <FluidMicIcon className="w-[21px] h-[21px]" />
            )}
          </span>
        </button>
      </form>
    );
  },
));

interface ConversationViewProps {
  conversation: Conversation;
  messages: Message[];
  isMessagesLoaded?: boolean;
  currentUser: PublicUser;
  typingUserIds: string[];
  lang: string;
  isRtl: boolean;
  t: TranslationKeys;
  onBack: () => void;
  onCall: (callType: CallType) => void;
  onOpenGroupInfo: () => void;
  onOpenProfile: (user: PublicUser) => void;
  onUnblock: () => Promise<void>;
  onShare: (payload: SharePayload) => void;
  onTyping: (active: boolean) => void;
  onMessageSent: (msg: Message, replaceTempId?: string) => void;
  onOptimisticMessageDiscard: (conversationId: string, messageId: string) => void;
  onRestoreMessages?: (conversationId: string, messages: Message[]) => void;
  onMessageUpdated: (msg: Message) => void;
  onDeleteMessage: (msgId: string, scope: 'me' | 'other' | 'everyone', conversationId?: string) => void;
  onDeleteMessages: (msgIds: string[], scope: 'me' | 'other' | 'everyone', conversationId?: string) => void;
  onMutationStart?: () => void;
  onMutationEnd?: () => void;
  onConversationResolved?: (conv: Conversation) => void;
}

function formatCallDuration(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60).toString().padStart(2, '0')}:${(total % 60).toString().padStart(2, '0')}`;
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ConversationView = React.memo(({
  conversation,
  messages,
  isMessagesLoaded = true,
  currentUser,
  typingUserIds,
  lang,
  isRtl,
  t,
  onBack,
  onCall,
  onOpenGroupInfo,
  onOpenProfile,
  onUnblock,
  onShare,
  onTyping,
  onMessageSent,
  onOptimisticMessageDiscard,
  onRestoreMessages,
  onMessageUpdated,
  onDeleteMessage,
  onDeleteMessages,
  onMutationStart,
  onMutationEnd,
  onConversationResolved,
}: ConversationViewProps) => {
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeConvIdRef = useRef(conversation.id);
  activeConvIdRef.current = conversation.id;
  const setScopedError = useCallback((convId: string, message: string | null) => {
    if (activeConvIdRef.current === convId) {
      setError(message);
    }
  }, []);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{message: Message; x: number; y: number; origin: string; anchor?: 'message' | 'header'} | null>(null);
  const [contextDeleteExpanded, setContextDeleteExpanded] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const [editTarget, setEditTarget] = useState<Message | null>(null);
  const [toast, setToast] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionMode, setSelectionMode] = useState(false);
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [isSwipeSelecting, setIsSwipeSelecting] = useState(false);

  const composerRef = useRef<MessageComposerHandle>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFiredMsgIdRef = useRef<string | null>(null);
  const touchOriginRef = useRef<{x: number; y: number} | null>(null);
  const suppressNextClickRef = useRef(false);
  const suppressClickUntilRef = useRef(0);

  const swipeBack = useHorizontalDismiss<HTMLDivElement>({
    isRtl,
    enabled: !selectionMode && !contextMenu && !bulkDeleteConfirmOpen && !lightboxUrl,
    edgeOnly: false,
    direction: 'back',
    onComplete: onBack,
  });

  const bulkDeleteSwipe = useSwipeDownDismiss<HTMLDivElement>({
    enabled: bulkDeleteConfirmOpen,
    onDismiss: () => setBulkDeleteConfirmOpen(false),
  });
  const dragSelectRef = useRef<{
    active: boolean;
    mode: 'select' | 'deselect';
    lastId: string | null;
    lastClientY: number;
  }>({active: false, mode: 'select', lastId: null, lastClientY: 0});
  const dragArmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragArmOriginRef = useRef<{id: string; x: number; y: number} | null>(null);
  const autoScrollRafRef = useRef<number | null>(null);
  const selectedIdsRef = useRef<string[]>([]);
  selectedIdsRef.current = selectedIds;
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seenConvIdRef = useRef<string | null>(null);
  const seenMessageIdsRef = useRef<Set<string>>(new Set());

  const newMessageIdSet = useMemo(() => {
    const isInitialForConv = seenConvIdRef.current !== conversation.id;
    if (isInitialForConv) {
      seenConvIdRef.current = conversation.id;
      seenMessageIdsRef.current = new Set(messages.map((m) => m.id));
      return new Set<string>();
    }
    const fresh = new Set<string>();
    for (const msg of messages) {
      if (!seenMessageIdsRef.current.has(msg.id)) {
        fresh.add(msg.id);
        seenMessageIdsRef.current.add(msg.id);
      }
    }
    return fresh;
  }, [conversation.id, messages]);

  const selectableMessages = useMemo(
    () => messages.filter((m) => !m.system && !(m.callType && m.callStatus && typeof m.durationSeconds === 'number')),
    [messages],
  );
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedMessages = useMemo(
    () => selectableMessages.filter((m) => selectedIdSet.has(m.id)),
    [selectableMessages, selectedIdSet],
  );
  const allSelected = selectableMessages.length > 0 && selectedMessages.length === selectableMessages.length;
  const isGroupAdmin = conversation.type === 'group' && conversation.adminIds.includes(currentUser.id);
  const ownedSelectedCount = useMemo(
    () => selectedMessages.filter((m) => m.senderId === currentUser.id || isGroupAdmin).length,
    [isGroupAdmin, selectedMessages, currentUser.id],
  );
  const canDeleteAnyForEveryone = ownedSelectedCount > 0;
  const hasMixedOwnership = ownedSelectedCount > 0 && ownedSelectedCount < selectedMessages.length;
  const selectedHasText = selectedMessages.some((m) => Boolean(m.text?.trim()));

  const selectableMessagesRef = useRef(selectableMessages);
  selectableMessagesRef.current = selectableMessages;

  const stopAutoScroll = useCallback(() => {
    if (autoScrollRafRef.current !== null) {
      cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  }, []);

  const clearDragArm = useCallback(() => {
    if (dragArmTimerRef.current) {
      clearTimeout(dragArmTimerRef.current);
      dragArmTimerRef.current = null;
    }
    dragArmOriginRef.current = null;
  }, []);

  const applySelectionRange = useCallback((targetId: string, mode: 'select' | 'deselect', fromId: string | null) => {
    const list = selectableMessagesRef.current;
    const toIdx = list.findIndex((m) => m.id === targetId);
    if (toIdx < 0) return;
    const fromIdx = fromId ? list.findIndex((m) => m.id === fromId) : toIdx;
    const startIdx = fromIdx >= 0 ? Math.min(fromIdx, toIdx) : toIdx;
    const endIdx = fromIdx >= 0 ? Math.max(fromIdx, toIdx) : toIdx;
    const rangeIds = list.slice(startIdx, endIdx + 1).map((m) => m.id);

    let changed = false;
    setSelectedIds((prev) => {
      const nextSet = new Set(prev);
      for (const id of rangeIds) {
        if (mode === 'select' && !nextSet.has(id)) {
          nextSet.add(id);
          changed = true;
        } else if (mode === 'deselect' && nextSet.has(id)) {
          nextSet.delete(id);
          changed = true;
        }
      }
      if (!changed) return prev;
      return Array.from(nextSet);
    });
    if (changed) {
      try {
        navigator.vibrate?.(8);
      } catch {
        // ignore unsupported vibration
      }
    }
  }, []);

  const runAutoScroll = useCallback(() => {
    const drag = dragSelectRef.current;
    const scroller = messagesScrollRef.current;
    if (!drag.active || !scroller) {
      autoScrollRafRef.current = null;
      return;
    }
    const rect = scroller.getBoundingClientRect();
    const edge = 56;
    let delta = 0;
    if (drag.lastClientY < rect.top + edge) {
      delta = -Math.ceil(((rect.top + edge - drag.lastClientY) / edge) * 14);
    } else if (drag.lastClientY > rect.bottom - edge) {
      delta = Math.ceil(((drag.lastClientY - (rect.bottom - edge)) / edge) * 14);
    }
    if (delta !== 0) {
      scroller.scrollTop += delta;
      const el = document.elementFromPoint(rect.left + rect.width * 0.5, drag.lastClientY);
      const row = el?.closest<HTMLElement>('[data-select-id]');
      const hitId = row?.getAttribute('data-select-id');
      if (hitId && hitId !== drag.lastId) {
        applySelectionRange(hitId, drag.mode, drag.lastId);
        drag.lastId = hitId;
      }
    }
    autoScrollRafRef.current = requestAnimationFrame(runAutoScroll);
  }, [applySelectionRange]);

  const startDragSelect = useCallback((messageId: string) => {
    clearDragArm();
    const alreadySelected = selectedIdsRef.current.includes(messageId);
    const mode: 'select' | 'deselect' = alreadySelected ? 'deselect' : 'select';
    dragSelectRef.current = {
      active: true,
      mode,
      lastId: messageId,
      lastClientY: dragSelectRef.current.lastClientY,
    };
    suppressClickUntilRef.current = Date.now() + 450;
    setIsSwipeSelecting(true);
    applySelectionRange(messageId, mode, messageId);
    if (autoScrollRafRef.current === null) {
      autoScrollRafRef.current = requestAnimationFrame(runAutoScroll);
    }
  }, [applySelectionRange, clearDragArm, runAutoScroll]);

  const updateDragSelect = useCallback((clientX: number, clientY: number) => {
    const drag = dragSelectRef.current;
    if (!drag.active) return;
    drag.lastClientY = clientY;
    const hit = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('[data-select-id]');
    const hitId = hit?.getAttribute('data-select-id');
    if (hitId && hitId !== drag.lastId) {
      applySelectionRange(hitId, drag.mode, drag.lastId);
      drag.lastId = hitId;
    }
  }, [applySelectionRange]);

  const endDragSelect = useCallback(() => {
    clearDragArm();
    stopAutoScroll();
    if (dragSelectRef.current.active) {
      dragSelectRef.current.active = false;
      dragSelectRef.current.lastId = null;
      suppressClickUntilRef.current = Date.now() + 360;
      setIsSwipeSelecting(false);
    }
  }, [clearDragArm, stopAutoScroll]);

  const armMessageRowDrag = useCallback((messageId: string, clientX: number, clientY: number) => {
    clearDragArm();
    dragArmOriginRef.current = {id: messageId, x: clientX, y: clientY};
    dragSelectRef.current.lastClientY = clientY;
  }, [clearDragArm]);

  const promoteLongPressToDrag = useCallback((messageId: string, clientX: number, clientY: number) => {
    clearDragArm();
    dragSelectRef.current = {
      active: true,
      mode: 'select',
      lastId: messageId,
      lastClientY: clientY,
    };
    suppressClickUntilRef.current = Date.now() + 450;
    setIsSwipeSelecting(true);
    applySelectionRange(messageId, 'select', messageId);
    if (autoScrollRafRef.current === null) {
      autoScrollRafRef.current = requestAnimationFrame(runAutoScroll);
    }
    updateDragSelect(clientX, clientY);
  }, [applySelectionRange, clearDragArm, runAutoScroll, updateDragSelect]);

  // Attach a non-passive touchmove listener while in selection mode so dragging
  // across ANY part of any message bubble locks vertical scroll on frame 1.
  useEffect(() => {
    if (!selectionMode) return;
    const scroller = messagesScrollRef.current;
    if (!scroller) return;
    const onNativeTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch) return;
      if (dragSelectRef.current.active) {
        event.preventDefault();
        updateDragSelect(touch.clientX, touch.clientY);
        return;
      }
      const origin = dragArmOriginRef.current;
      if (origin && Math.hypot(touch.clientX - origin.x, touch.clientY - origin.y) > 8) {
        event.preventDefault();
        startDragSelect(origin.id);
        updateDragSelect(touch.clientX, touch.clientY);
      }
    };
    scroller.addEventListener('touchmove', onNativeTouchMove, {passive: false});
    return () => {
      scroller.removeEventListener('touchmove', onNativeTouchMove);
    };
  }, [selectionMode, startDragSelect, updateDragSelect]);

  useEffect(() => {
    if (!isSwipeSelecting) return;
    const onWinPointerMove = (event: PointerEvent) => {
      if (dragSelectRef.current.active) {
        updateDragSelect(event.clientX, event.clientY);
      }
    };
    const onWinTouchMove = (event: TouchEvent) => {
      if (!dragSelectRef.current.active) return;
      const touch = event.touches[0];
      if (!touch) return;
      event.preventDefault();
      updateDragSelect(touch.clientX, touch.clientY);
    };
    const onWinPointerUp = () => endDragSelect();
    window.addEventListener('pointermove', onWinPointerMove, {passive: true});
    window.addEventListener('touchmove', onWinTouchMove, {passive: false});
    window.addEventListener('pointerup', onWinPointerUp);
    window.addEventListener('pointercancel', onWinPointerUp);
    window.addEventListener('touchend', onWinPointerUp);
    window.addEventListener('touchcancel', onWinPointerUp);
    return () => {
      window.removeEventListener('pointermove', onWinPointerMove);
      window.removeEventListener('touchmove', onWinTouchMove);
      window.removeEventListener('pointerup', onWinPointerUp);
      window.removeEventListener('pointercancel', onWinPointerUp);
      window.removeEventListener('touchend', onWinPointerUp);
      window.removeEventListener('touchcancel', onWinPointerUp);
    };
  }, [endDragSelect, isSwipeSelecting, updateDragSelect]);

  const exitSelectionMode = useCallback(() => {
    endDragSelect();
    setContextMenu(null);
    setContextDeleteExpanded(false);
    setSelectionMode(false);
    setBulkDeleteConfirmOpen(false);
    setSelectedIds([]);
  }, [endDragSelect]);

  const toggleSelectMessage = useCallback((messageId: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(messageId)) {
        const next = prev.filter((id) => id !== messageId);
        if (next.length === 0) {
          setContextMenu(null);
          setContextDeleteExpanded(false);
          setSelectionMode(false);
        }
        return next;
      }
      return [...prev, messageId];
    });
  }, []);

  const enterSelectionWithMessage = useCallback((message: Message) => {
    setContextMenu(null);
    setContextDeleteExpanded(false);
    setReplyTo(null);
    setEditTarget(null);
    setSelectionMode(true);
    setSelectedIds((prev) => (prev.includes(message.id) ? prev : [...prev, message.id]));
    try {
      navigator.vibrate?.(10);
    } catch {
      // ignore if vibration is unsupported
    }
  }, []);

  // Keep selectedIds clean if messages are deleted remotely
  useEffect(() => {
    if (!selectionMode) return;
    const validIds = new Set(selectableMessages.map((m) => m.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [selectableMessages, selectionMode]);

  useEffect(() => {
    if (!selectionMode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (bulkDeleteConfirmOpen) setBulkDeleteConfirmOpen(false);
        else exitSelectionMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bulkDeleteConfirmOpen, exitSelectionMode, selectionMode]);

  const prevConvIdRef = useRef<string | null>(null);
  useEffect(() => {
    const isSwitch = prevConvIdRef.current !== conversation.id;
    prevConvIdRef.current = conversation.id;
    bottomRef.current?.scrollIntoView({behavior: isSwitch ? 'auto' : 'smooth'});
  }, [messages.length, conversation.id]);

  useEffect(() => {
    if (!contextMenu) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setContextMenu(null);
        setContextDeleteExpanded(false);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (menuRef.current?.contains(target)) return;
      if (menuBtnRef.current?.contains(target)) return;
      if (target.closest('[data-select-id]')) return;
      setContextMenu(null);
      setContextDeleteExpanded(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [contextMenu]);

  useEffect(() => {
    setReplyTo(null);
    setEditTarget(null);
    setContextMenu(null);
    setContextDeleteExpanded(false);
    endDragSelect();
    setSelectionMode(false);
    setBulkDeleteConfirmOpen(false);
    setSelectedIds([]);
    setError(null);
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
  }, [conversation.id, endDragSelect]);

  useEffect(
    () => () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      clearDragArm();
      stopAutoScroll();
    },
    [clearDragArm, stopAutoScroll],
  );
  useEffect(() => () => onTyping(false), [conversation.id, onTyping]);

  const handleSend = useCallback((draft: string): boolean => {
    const text = draft.trim();
    if (!text) return false;
    setError(null);
    setContextMenu(null);
    setContextDeleteExpanded(false);
    onTyping(false);

    if (editTarget) {
      const target = editTarget;
      const previousText = target.text;
      const previousEditedAt = target.editedAt;
      setEditTarget(null);
      setReplyTo(null);
      onMessageUpdated({...target, text, editedAt: Date.now()});
      onMutationStart?.();
      const convId = conversation.id;
      void api.editMessage(convId, target.id, text).then(
        ({message}) => onMessageUpdated(message),
        (err: unknown) => {
          onMessageUpdated({...target, text: previousText, editedAt: previousEditedAt});
          setScopedError(convId, err instanceof Error ? err.message : 'Failed to edit');
        },
      ).finally(() => {
        onMutationEnd?.();
      });
      return true;
    }

    const convId = conversation.id;
    const tempId = crypto.randomUUID();
    const replyId = replyTo?.id;
    const optimisticMessage: Message = {
      id: tempId,
      conversationId: convId,
      senderId: currentUser.id,
      text,
      replyToId: replyId,
      readBy: [currentUser.id],
      createdAt: Date.now(),
    };
    setReplyTo(null);
    onMessageSent(optimisticMessage);
    setSending(false);
    onMutationStart?.();

    const directRecipientId = conversation.type === 'direct'
      ? (conversation.peer?.id || conversation.memberIds.find((id) => id !== currentUser.id))
      : undefined;
    void api.sendMessage(convId, {
      text,
      replyToId: replyId,
      clientId: tempId,
      recipientId: directRecipientId,
      participantIds: conversation.type === 'direct' ? conversation.memberIds : undefined,
    }).then(
      ({message, conversation: resolvedConv}) => {
        if (resolvedConv && resolvedConv.id !== convId && activeConvIdRef.current === convId) {
          onConversationResolved?.(resolvedConv);
        }
        onMessageSent(message, tempId);
      },
      (err: unknown) => {
        onOptimisticMessageDiscard(convId, tempId);
        setScopedError(convId, err instanceof Error ? err.message : 'Failed to send');
      },
    ).finally(() => {
      onMutationEnd?.();
    });
    return true;
  }, [conversation.id, conversation.memberIds, conversation.peer?.id, conversation.type, currentUser.id, editTarget, onConversationResolved, onMessageSent, onMessageUpdated, onMutationEnd, onMutationStart, onOptimisticMessageDiscard, onTyping, replyTo?.id, setScopedError]);

  const handleFilePick = useCallback(async (file: File, draft: string) => {
    if (editTarget) return false;
    const isImage = file.type.startsWith('image/');
    const isCompressibleImage = isImage && file.type !== 'image/gif';
    if (!isCompressibleImage && file.size > MAX_FILE_BYTES) {
      setError(t.fileTooLarge);
      return false;
    }

    setError(null);
    const optimisticId = crypto.randomUUID();
    const replyId = replyTo?.id;
    const caption = draft.trim();
    const previewUrl = URL.createObjectURL(file);
    cacheLocalMediaUrl([optimisticId, previewUrl], previewUrl);

    const kind: NonNullable<Message['attachment']>['kind'] = isImage
      ? 'image'
      : file.type.startsWith('video/')
        ? 'video'
        : file.type.startsWith('audio/')
          ? 'audio'
          : 'file';

    const optimisticMessage: Message = {
      id: optimisticId,
      conversationId: conversation.id,
      senderId: currentUser.id,
      text: caption,
      attachment: {
        id: optimisticId,
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        url: previewUrl,
        kind,
      },
      replyToId: replyId,
      readBy: [currentUser.id],
      createdAt: Date.now(),
    };

    setReplyTo(null);
    setContextMenu(null);
    setContextDeleteExpanded(false);
    onTyping(false);
    onMessageSent(optimisticMessage);
    setUploading(false);

    const convId = conversation.id;
    void (async () => {
      try {
        const prepared = isCompressibleImage
          ? await compressChatImage(file)
          : {blob: file, mimeType: file.type || 'application/octet-stream', name: file.name};

        if (prepared.blob.size > MAX_FILE_BYTES) {
          throw new Error(t.fileTooLarge);
        }

        onMutationStart?.();
        const base64 = await blobToBase64(prepared.blob);
        const uploaded = await api.uploadFile(prepared.name, prepared.mimeType, base64);
        cacheLocalMediaUrl([uploaded.id, uploaded.url], previewUrl);

        const directRecipientId = conversation.type === 'direct'
          ? (conversation.peer?.id || conversation.memberIds.find((id) => id !== currentUser.id))
          : undefined;
        const {message, conversation: resolvedConv} = await api.sendMessage(convId, {
          text: caption || undefined,
          attachmentId: uploaded.id,
          replyToId: replyId,
          clientId: optimisticId,
          recipientId: directRecipientId,
          participantIds: conversation.type === 'direct' ? conversation.memberIds : undefined,
        });
        if (resolvedConv && resolvedConv.id !== convId && activeConvIdRef.current === convId) {
          onConversationResolved?.(resolvedConv);
        }
        if (message.attachment) {
          cacheLocalMediaUrl([message.id, message.attachment.id, message.attachment.url], previewUrl);
        }
        onMessageSent(message, optimisticId);
      } catch (err) {
        onOptimisticMessageDiscard(convId, optimisticId);
        setScopedError(convId, err instanceof Error ? err.message : 'Upload failed');
      } finally {
        onMutationEnd?.();
      }
    })();

    return true;
  }, [conversation.id, conversation.memberIds, conversation.peer?.id, conversation.type, currentUser.id, editTarget, onConversationResolved, onMessageSent, onMutationEnd, onMutationStart, onOptimisticMessageDiscard, onTyping, replyTo?.id, setScopedError, t.fileTooLarge]);

  const handleAudioSend = useCallback(async (blob: Blob, mimeType: string, durationSeconds: number) => {
    if (editTarget) return false;
    if (blob.size > MAX_FILE_BYTES) {
      setError(t.fileTooLarge);
      return false;
    }
    const rawArrayBuffer = await blob.arrayBuffer().catch(() => null);
    const declaredMime = (blob.type || mimeType || '').split(';', 1)[0].trim().toLowerCase();
    const normalizedMimeType = rawArrayBuffer
      ? sniffAudioMime(rawArrayBuffer, declaredMime)
      : (declaredMime === 'audio/x-m4a' ? 'audio/mp4' : declaredMime || 'audio/mp4');
    if (!normalizedMimeType.startsWith('audio/')) {
      setError('Voice recordings must use an audio MIME type');
      return false;
    }

    const typedBlob = rawArrayBuffer
      ? new Blob([rawArrayBuffer], {type: normalizedMimeType})
      : (blob.type === normalizedMimeType ? blob : new Blob([blob], {type: normalizedMimeType}));

    setError(null);
    const name = normalizedMimeType === 'audio/mp4'
      ? 'voice-message.m4a'
      : normalizedMimeType === 'audio/ogg'
        ? 'voice-message.ogg'
        : normalizedMimeType === 'audio/mpeg'
          ? 'voice-message.mp3'
          : 'voice-message.webm';
    const optimisticId = crypto.randomUUID();
    const replyId = replyTo?.id;
    const optimisticObjectUrl = URL.createObjectURL(typedBlob);
    cacheLocalMediaUrl([optimisticId, optimisticObjectUrl], optimisticObjectUrl);
    if (rawArrayBuffer) {
      cacheLocalAudioBuffer([optimisticId, optimisticObjectUrl], rawArrayBuffer);
    }

    const optimisticMessage: Message = {
      id: optimisticId,
      conversationId: conversation.id,
      senderId: currentUser.id,
      text: '',
      attachment: {
        id: optimisticId,
        name,
        mimeType: normalizedMimeType,
        size: typedBlob.size,
        url: optimisticObjectUrl,
        kind: 'audio',
      },
      replyToId: replyId,
      readBy: [currentUser.id],
      createdAt: Date.now(),
      type: 'audio',
      durationSeconds,
    };

    onMessageSent(optimisticMessage);
    setReplyTo(null);
    setContextMenu(null);
    setContextDeleteExpanded(false);
    setUploading(false);

    const convId = conversation.id;
    void (async () => {
      onMutationStart?.();
      try {
        const base64 = await blobToBase64(typedBlob);
        const audioDataUrl = `data:${normalizedMimeType};base64,${base64}`;
        const directRecipientId = conversation.type === 'direct'
          ? (conversation.peer?.id || conversation.memberIds.find((id) => id !== currentUser.id))
          : undefined;
        const {message, conversation: resolvedConv} = await api.sendMessage(convId, {
          audioDataUrl,
          replyToId: replyId,
          clientId: optimisticId,
          type: 'audio',
          durationSeconds,
          recipientId: directRecipientId,
          participantIds: conversation.type === 'direct' ? conversation.memberIds : undefined,
        });
        if (resolvedConv && resolvedConv.id !== convId && activeConvIdRef.current === convId) {
          onConversationResolved?.(resolvedConv);
        }
        if (message.attachment) {
          cacheLocalMediaUrl([message.id, message.attachment.id, message.attachment.url], optimisticObjectUrl);
          if (rawArrayBuffer) {
            cacheLocalAudioBuffer([message.id, message.attachment.id, message.attachment.url], rawArrayBuffer);
          }
        }
        onMessageSent(message, optimisticId);
      } catch (err) {
        onOptimisticMessageDiscard(convId, optimisticId);
        setScopedError(convId, err instanceof Error ? err.message : 'Could not send voice message');
      } finally {
        onMutationEnd?.();
      }
    })();

    return true;
  }, [conversation.id, conversation.memberIds, conversation.peer?.id, conversation.type, currentUser.id, editTarget, onConversationResolved, onMessageSent, onMutationEnd, onMutationStart, onOptimisticMessageDiscard, replyTo?.id, setScopedError, t.fileTooLarge]);

  const memberById = new Map<string, PublicUser>(conversation.members.map((m) => [m.id, m]));
  const someoneTyping = typingUserIds.filter((id) => id !== currentUser.id).length > 0;
  const otherUser =
    conversation.type === 'direct'
      ? (conversation.peer || memberById.get(conversation.memberIds.find((id) => id !== currentUser.id) || '') || null)
      : null;
  const peerName =
    conversation.type === 'group'
      ? conversation.name
      : otherUser?.displayName || conversation.name;
  const otherHandle = otherUser?.username ? `@${otherUser.username}` : peerName;
  const deleteMeLabel = isRtl ? 'حذف لديّ فقط' : 'Delete for me';
  const deleteMeHint = isRtl ? 'تختفي من محادثتك فقط' : 'Hidden from your view only';
  const deleteEveryoneLabel = isRtl ? 'حذف لدى الجميع' : 'Delete for everyone';
  const deleteEveryoneHint = isRtl
    ? conversation.type === 'group' ? 'تُحذف نهائيًا لدى جميع الأعضاء' : 'تُحذف نهائيًا لدى الطرفين'
    : conversation.type === 'group' ? 'Removes permanently for all members' : 'Removes permanently for both sides';
  const deleteOtherLabel: React.ReactNode = conversation.type === 'group'
    ? (isRtl ? 'حذف لدى الأعضاء فقط' : 'Delete for members')
    : isRtl
      ? (<>حذف لدى <span dir="ltr">{otherHandle}</span> فقط</>)
      : (<>Delete for <span dir="ltr">{otherHandle}</span></>);
  const deleteOtherAriaLabel = conversation.type === 'group'
    ? (isRtl ? 'حذف لدى الأعضاء فقط' : 'Delete for members')
    : isRtl ? `حذف لدى ${otherHandle} فقط` : `Delete for ${otherHandle}`;
  const deleteOtherHint = isRtl
    ? 'تبقى لديك مع إشعار بالحذف لديهم'
    : 'Stays visible to you with a removed indicator';
  const closeMessageMenu = () => {
    setContextMenu(null);
    setContextDeleteExpanded(false);
  };
  const openMessageMenu = (message: Message, rect: {left: number; right: number; top: number; bottom: number}) => {
    const mine = message.senderId === currentUser.id;
    const menuWidth = Math.min(224, window.innerWidth - 24);
    const hasEdit = mine && Boolean(message.text);
    const hasCopy = Boolean(message.text);
    const rowCount = 4 + (hasEdit ? 1 : 0) + (hasCopy ? 1 : 0);
    const estimatedHeight = rowCount * 44 + 22;

    const alignRight = isRtl ? !mine : mine;
    const rawX = alignRight ? rect.right - menuWidth : rect.left;
    const x = Math.max(12, Math.min(rawX, window.innerWidth - menuWidth - 12));

    const spaceBelow = window.innerHeight - rect.bottom - 16;
    const openedAbove = spaceBelow < estimatedHeight && rect.top - 16 >= spaceBelow;
    const rawY = openedAbove ? rect.top - estimatedHeight - 8 : rect.bottom + 8;
    const y = Math.max(12, Math.min(rawY, window.innerHeight - estimatedHeight - 12));

    setContextDeleteExpanded(false);
    setContextMenu({
      message,
      x,
      y,
      origin: `${alignRight ? 'right' : 'left'} ${openedAbove ? 'bottom' : 'top'}`,
      anchor: 'message',
    });
    try {
      navigator.vibrate?.(10);
    } catch {
      // ignore if vibration is unsupported
    }
  };
  const toggleSelectionHeaderMenu = () => {
    if (contextMenu) {
      closeMessageMenu();
      return;
    }
    const anchorMsg = selectedMessages[0];
    if (!anchorMsg) return;
    const btnRect = menuBtnRef.current?.getBoundingClientRect();
    const menuWidth = Math.min(224, window.innerWidth - 24);
    const x = btnRect
      ? Math.max(12, Math.min(isRtl ? btnRect.left : btnRect.right - menuWidth, window.innerWidth - menuWidth - 12))
      : Math.max(12, window.innerWidth - menuWidth - 12);
    const y = btnRect ? Math.min(btnRect.bottom + 8, window.innerHeight - 240) : 72;
    setContextDeleteExpanded(false);
    setContextMenu({
      message: anchorMsg,
      x,
      y,
      origin: `${isRtl ? 'left' : 'right'} top`,
      anchor: 'header',
    });
  };
  const openMessageLongPressMenu = (message: Message, rect: {left: number; right: number; top: number; bottom: number}) => {
    setReplyTo(null);
    setEditTarget(null);
    setSelectionMode(true);
    setSelectedIds((prev) => (prev.includes(message.id) ? prev : [...prev, message.id]));
    openMessageMenu(message, rect);
  };
  const deleteFromMenu = (message: Message, scope: 'me' | 'other' | 'everyone') => {
    const convId = conversation.id;
    closeMessageMenu();
    setError(null);
    onMutationStart?.();
    onDeleteMessage(message.id, scope, convId);
    void api.deleteMessage(convId, message.id, scope).catch((err: unknown) => {
      if (onRestoreMessages) onRestoreMessages(convId, [message]);
      else onMessageSent(message);
      setScopedError(convId, err instanceof Error ? err.message : (isRtl ? 'تعذر حذف الرسالة' : 'Failed to delete message'));
    }).finally(() => {
      onMutationEnd?.();
    });
  };
  const showCopiedToast = () => {
    setToast(t.copied);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(''), 1800);
  };
  const clearLongPress = () => {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = null;
    longPressFiredMsgIdRef.current = null;
  };

  const statusLine = someoneTyping
    ? t.typing
    : conversation.type === 'group'
      ? `${conversation.members.length} ${t.members}`
      : conversation.peer?.online
        ? t.online
        : t.offline;
  const isBlocked = Boolean(conversation.blockedByMe || conversation.blockedByPeer);

  return (
    <div
      ref={swipeBack.panelRef}
      {...swipeBack.handlers}
      className="flex flex-col h-full w-full max-w-full overflow-x-hidden bg-[#eef1f7] dark:bg-[#131a34] text-[#141d3c] dark:text-white touch-pan-y will-change-transform shadow-[-10px_0_32px_rgba(16,24,52,0.08)] dark:shadow-[-10px_0_32px_rgba(0,0,0,0.28)]"
    >
      {/* Header (switches symmetrically to Selection Bar in multi-select mode) */}
      {selectionMode ? (
        <header className="corben-menu-panel shrink-0 grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 sm:px-5 min-h-[68px] pt-safe border-b border-black/8 dark:border-white/10 bg-white/92 dark:bg-[#1b2342]/96 backdrop-blur-md">
          <button
            type="button"
            onClick={exitSelectionMode}
            className="corben-action-tap justify-self-start w-10 h-10 rounded-full flex items-center justify-center bg-[#141d3c]/[0.055] hover:bg-[#141d3c]/[0.1] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] transition shrink-0"
            aria-label={t.close}
            title={t.close}
          >
            <X className="w-[19px] h-[19px]" strokeWidth={2.2} />
          </button>

          <div className="justify-self-center inline-flex items-center gap-2 rounded-full bg-[#1f2c56]/[0.07] dark:bg-white/[0.08] ps-1.5 pe-3.5 h-10 min-w-0">
            <span className="inline-flex h-7 min-w-[28px] items-center justify-center rounded-full bg-[#1f2c56] text-white dark:bg-[#f5ebca] dark:text-[#141d3c] px-2 text-xs font-extrabold tabular-nums shadow-xs">
              {selectedMessages.length}
            </span>
            <span className="text-xs sm:text-sm font-bold whitespace-nowrap">
              {isRtl
                ? selectedMessages.length === 1
                  ? 'رسالة محددة'
                  : selectedMessages.length === 2
                    ? 'رسالتان'
                    : 'رسائل محددة'
                : selectedMessages.length === 1
                  ? 'selected'
                  : 'selected'}
            </span>
          </div>

          <div className="justify-self-end flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (allSelected) setSelectedIds([]);
                else setSelectedIds(selectableMessages.map((m) => m.id));
              }}
              className="corben-action-tap h-10 px-3 sm:px-3.5 rounded-full inline-flex items-center gap-1.5 text-xs font-bold bg-[#141d3c]/[0.055] hover:bg-[#141d3c]/[0.1] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] transition shrink-0 whitespace-nowrap"
            >
              <CheckCircle2 size={17} strokeWidth={1.75} className={`shrink-0 ${allSelected ? 'fill-current/15' : ''}`} />
              <span>{allSelected ? (isRtl ? 'إلغاء الكل' : 'Clear all') : (isRtl ? 'تحديد الكل' : 'Select all')}</span>
            </button>
            <button
              ref={menuBtnRef}
              type="button"
              disabled={selectedMessages.length === 0}
              onClick={toggleSelectionHeaderMenu}
              aria-label={isRtl ? 'خيارات الرسائل المحددة' : 'Selected message actions'}
              aria-expanded={Boolean(contextMenu)}
              className={`corben-action-tap w-10 h-10 rounded-full flex items-center justify-center transition shrink-0 disabled:opacity-40 ${
                contextMenu
                  ? 'bg-[#1f2c56] text-white dark:bg-[#f5ebca] dark:text-[#141d3c]'
                  : 'bg-[#141d3c]/[0.055] hover:bg-[#141d3c]/[0.1] dark:bg-white/[0.08] dark:hover:bg-white/[0.14]'
              }`}
            >
              <MoreVertical className="w-[18px] h-[18px]" strokeWidth={2} />
            </button>
          </div>
        </header>
      ) : (
      <header className="shrink-0 flex items-center justify-between gap-2 px-3 sm:px-5 min-h-[68px] pt-safe border-b border-black/8 dark:border-white/10 bg-white/85 dark:bg-[#1b2342]/95 backdrop-blur-md">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={onBack}
            className="lg:hidden min-w-[42px] min-h-[42px] flex items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10 transition shrink-0"
            aria-label={t.back}
          >
            {isRtl ? <ArrowRight className="w-5 h-5" /> : <ArrowLeft className="w-5 h-5" />}
          </button>

          <button
            onClick={() => {
              if (conversation.type === 'group') onOpenGroupInfo();
              else if (conversation.peer) onOpenProfile(conversation.peer);
            }}
            className="flex items-center gap-3 min-w-0 text-start"
          >
            <Avatar
              name={conversation.name}
              color={conversation.avatarColor}
              size={44}
              isGroup={conversation.type === 'group'}
              online={conversation.peer?.online}
              showOfflineDot={conversation.type === 'direct'}
              presenceStatus={conversation.peer?.presenceStatus}
              src={conversation.peer?.avatarUrl}
            />
            <div className="min-w-0">
              <div className="font-bold text-[15px] truncate">{conversation.name}</div>
              <div
                className={`flex items-center gap-1.5 text-xs truncate ${
                  someoneTyping
                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                    : 'text-slate-500 dark:text-slate-300/80'
                }`}
              >
                <span className="truncate">{statusLine}</span>
                {!someoneTyping && conversation.type === 'direct' && conversation.peer && normalizePresenceStatus(conversation.peer.presenceStatus) !== 'available' && (
                  <>
                    <span aria-hidden="true" className="opacity-45">·</span>
                    <span
                      className="inline-flex shrink-0 items-center gap-1 font-medium"
                      style={{color: getPresenceStatusMeta(conversation.peer.presenceStatus).color}}
                    >
                      <PresenceStatusIcon status={conversation.peer.presenceStatus} size={12} />
                      <span>
                        {isRtl
                          ? getPresenceStatusMeta(conversation.peer.presenceStatus).labelAr
                          : getPresenceStatusMeta(conversation.peer.presenceStatus).labelEn}
                      </span>
                    </span>
                  </>
                )}
              </div>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {conversation.type === 'direct' && conversation.peer && (
            <>
              <button
                onClick={() => onCall('audio')}
                disabled={isBlocked}
                className="corben-action-tap min-w-[42px] min-h-[42px] rounded-full flex items-center justify-center hover:bg-black/[0.06] dark:hover:bg-white/10 transition"
                title={t.voiceCall}
                aria-label={t.voiceCall}
              >
                <FluidCallsIcon className="w-[17px] h-[17px]" />
              </button>
              <button
                onClick={() => onCall('video')}
                disabled={isBlocked}
                className="corben-action-tap min-w-[42px] min-h-[42px] rounded-full flex items-center justify-center hover:bg-black/[0.06] dark:hover:bg-white/10 transition"
                title={t.videoCall}
                aria-label={t.videoCall}
              >
                <FluidVideoIcon className="w-5 h-5" />
              </button>
            </>
          )}

          <button
            onClick={() =>
              onShare({
                title: `CORBEN — ${conversation.name}`,
                text: `${conversation.name} • CORBEN`,
                url: `${window.location.origin}/?chat=${encodeURIComponent(conversation.id)}`,
              })
            }
            className="corben-action-tap min-w-[42px] min-h-[42px] rounded-full flex items-center justify-center hover:bg-black/[0.06] dark:hover:bg-white/10 transition"
            title={t.shareExternal}
            aria-label={t.shareExternal}
          >
            <FluidShareIcon className="w-[20px] h-[20px]" />
          </button>

          {conversation.type === 'group' && (
            <button
              onClick={onOpenGroupInfo}
              className="min-w-[42px] min-h-[42px] rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 transition"
              aria-label="Group info"
            >
              <Info className="w-5 h-5" />
            </button>
          )}
        </div>
      </header>
      )}

      {isBlocked && (
        <div role="status" className="flex shrink-0 items-center justify-between gap-3 border-b border-amber-500/20 bg-amber-500/10 px-4 py-3 text-xs">
          <span>{conversation.blockedByMe ? 'You blocked this user. Messages and calls are disabled.' : 'This user has blocked you. Messages and calls are disabled.'}</span>
          {conversation.blockedByMe && <button type="button" onClick={() => void onUnblock().catch((err: unknown) => setError(err instanceof Error ? err.message : 'Could not unblock user'))} className="shrink-0 rounded-full bg-white/70 px-3 py-1.5 font-bold dark:bg-white/10">Unblock</button>}
        </div>
      )}

      {/* Messages Feed */}
      <div
        ref={messagesScrollRef}
        onPointerMove={(event) => {
          if (!selectionMode) return;
          if (dragSelectRef.current.active) {
            updateDragSelect(event.clientX, event.clientY);
          } else if (
            event.pointerType === 'mouse' &&
            dragArmOriginRef.current &&
            Math.hypot(event.clientX - dragArmOriginRef.current.x, event.clientY - dragArmOriginRef.current.y) > 8
          ) {
            startDragSelect(dragArmOriginRef.current.id);
            updateDragSelect(event.clientX, event.clientY);
          }
        }}
        onPointerUp={() => {
          if (selectionMode) endDragSelect();
        }}
        onPointerCancel={() => {
          if (selectionMode) endDragSelect();
        }}
        onTouchMove={(event) => {
          if (!selectionMode || !dragSelectRef.current.active) return;
          const touch = event.touches[0];
          if (!touch) return;
          updateDragSelect(touch.clientX, touch.clientY);
        }}
        className={`corben-list-scroll flex-1 overflow-y-auto overflow-x-hidden corben-scroll px-3 sm:px-6 py-4 ${
          isSwipeSelecting ? 'corben-swipe-selecting' : ''
        }`}
      >
        <div className="min-h-full space-y-1.5">
        {messages.length === 0 ? (
          !isMessagesLoaded && Boolean(conversation.lastMessage) ? null : (
            <div className="h-full flex flex-col items-center justify-center text-center opacity-60 px-6">
              <Avatar
                name={conversation.name}
                color={conversation.avatarColor}
                size={72}
                isGroup={conversation.type === 'group'}
                online={conversation.peer?.online}
                showOfflineDot={conversation.type === 'direct'}
                presenceStatus={conversation.peer?.presenceStatus}
                src={conversation.peer?.avatarUrl}
                className="shadow-lg ring-2 ring-white/50 dark:ring-white/10"
              />
              <p className="mt-4 text-sm font-semibold">{conversation.name}</p>
              <p className="mt-1 text-xs">{t.noChatsDesc}</p>
            </div>
          )
        ) : (
          messages.map((msg) => {
            if (msg.system) {
              return (
                <div key={msg.id} className="my-2 flex justify-center px-3">
                  <span className="inline-flex items-center rounded-full border border-black/5 bg-white/80 px-3.5 py-1.5 text-center text-xs font-semibold text-[#141d3c]/80 shadow-xs backdrop-blur-sm dark:border-white/10 dark:bg-white/10 dark:text-slate-100">
                    {msg.text}
                  </span>
                </div>
              );
            }
            const mine = msg.senderId === currentUser.id;
            const isCallLog = Boolean(msg.callType && msg.callStatus && typeof msg.durationSeconds === 'number');
            const sender = memberById.get(msg.senderId);
            const quoted = msg.replyToId ? messages.find((m) => m.id === msg.replyToId) : null;
            const readByOther = msg.readBy.some((id) => id !== currentUser.id);

            const isSelected = selectionMode && selectedIdSet.has(msg.id);
            const isContextHighlighted = contextMenu?.anchor !== 'header' && contextMenu?.message.id === msg.id;
            const isNewMessage = newMessageIdSet.has(msg.id);
            const isCompactTextOnly = Boolean(msg.text) && !isCallLog && !msg.attachment && !quoted;

            return (
              <div
                key={msg.id}
                data-select-id={!isCallLog ? msg.id : undefined}
                className={`corben-select-row group flex items-center gap-2.5 rounded-2xl transition-colors duration-150 ${
                  isNewMessage ? 'corben-msg-in' : ''
                } ${
                  selectionMode ? 'px-2 py-1 -mx-2 cursor-pointer select-none' : ''
                } ${
                  isSelected ? 'bg-[#1f2c56]/[0.08] dark:bg-white/[0.08]' : ''
                }`}
                onClick={(event) => {
                  if (suppressNextClickRef.current || Date.now() < suppressClickUntilRef.current) {
                    suppressNextClickRef.current = false;
                    event.stopPropagation();
                    return;
                  }
                  if (!selectionMode || isCallLog) return;
                  event.stopPropagation();
                  toggleSelectMessage(msg.id);
                }}
                onPointerDown={(event) => {
                  if (!selectionMode || isCallLog) return;
                  const target = event.target as HTMLElement | null;
                  if (target?.closest('[data-select-handle]')) return;
                  if (event.pointerType === 'mouse' && event.button === 0) {
                    armMessageRowDrag(msg.id, event.clientX, event.clientY);
                  }
                }}
                onContextMenu={(event) => {
                  if (isCallLog) return;
                  event.preventDefault();
                  if (selectionMode) {
                    toggleSelectMessage(msg.id);
                    return;
                  }
                  const bubbleEl = event.currentTarget.querySelector<HTMLElement>('[data-msg-bubble]');
                  const rect = bubbleEl ? bubbleEl.getBoundingClientRect() : {
                    left: event.clientX,
                    right: event.clientX,
                    top: event.clientY,
                    bottom: event.clientY,
                  };
                  openMessageLongPressMenu(msg, rect);
                }}
                onTouchStart={(event) => {
                  if (isCallLog) return;
                  const touch = event.touches[0];
                  if (!touch) return;
                  if (selectionMode) {
                    const target = event.target as HTMLElement | null;
                    if (target?.closest('[data-select-handle]')) return;
                    armMessageRowDrag(msg.id, touch.clientX, touch.clientY);
                    return;
                  }
                  touchOriginRef.current = {x: touch.clientX, y: touch.clientY};
                  const bubbleEl = event.currentTarget.querySelector<HTMLElement>('[data-msg-bubble]');
                  const rect = bubbleEl ? bubbleEl.getBoundingClientRect() : {
                    left: touch.clientX,
                    right: touch.clientX,
                    top: touch.clientY,
                    bottom: touch.clientY,
                  };
                  clearLongPress();
                  longPressTimerRef.current = setTimeout(
                    () => {
                      suppressNextClickRef.current = true;
                      longPressFiredMsgIdRef.current = msg.id;
                      openMessageLongPressMenu(msg, rect);
                      setTimeout(() => {
                        suppressNextClickRef.current = false;
                      }, 450);
                    },
                    280,
                  );
                }}
                onTouchMove={(event) => {
                  const touch = event.touches[0];
                  if (!touch) return;
                  if (longPressFiredMsgIdRef.current === msg.id && touchOriginRef.current) {
                    if (Math.hypot(touch.clientX - touchOriginRef.current.x, touch.clientY - touchOriginRef.current.y) > 8) {
                      longPressFiredMsgIdRef.current = null;
                      touchOriginRef.current = null;
                      promoteLongPressToDrag(msg.id, touch.clientX, touch.clientY);
                    }
                    return;
                  }
                  if (selectionMode) {
                    if (dragSelectRef.current.active) {
                      updateDragSelect(touch.clientX, touch.clientY);
                    } else if (
                      dragArmOriginRef.current &&
                      Math.hypot(touch.clientX - dragArmOriginRef.current.x, touch.clientY - dragArmOriginRef.current.y) > 8
                    ) {
                      startDragSelect(dragArmOriginRef.current.id);
                      updateDragSelect(touch.clientX, touch.clientY);
                    }
                    return;
                  }
                  const origin = touchOriginRef.current;
                  if (origin && Math.hypot(touch.clientX - origin.x, touch.clientY - origin.y) > 12) {
                    clearLongPress();
                  }
                }}
                onTouchEnd={() => {
                  clearLongPress();
                  clearDragArm();
                  if (selectionMode) endDragSelect();
                }}
                onTouchCancel={() => {
                  clearLongPress();
                  clearDragArm();
                  if (selectionMode) endDragSelect();
                }}
              >
                {selectionMode && !isCallLog && (
                  <button
                    type="button"
                    data-select-handle={msg.id}
                    aria-label={isSelected ? (isRtl ? 'إلغاء تحديد الرسالة' : 'Deselect message') : (isRtl ? 'تحديد الرسالة' : 'Select message')}
                    aria-pressed={isSelected}
                    onPointerDown={(event) => {
                      if (event.pointerType === 'mouse' && event.button !== 0) return;
                      event.stopPropagation();
                      startDragSelect(msg.id);
                    }}
                    onTouchStart={(event) => {
                      event.stopPropagation();
                    }}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (Date.now() < suppressClickUntilRef.current) return;
                      toggleSelectMessage(msg.id);
                    }}
                    className="corben-select-handle -my-1 -ms-2 flex shrink-0 items-center justify-center self-stretch ps-2 pe-1"
                  >
                    <span
                      className={`corben-action-tap flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 transition-all duration-150 ${
                        isSelected
                          ? 'border-[#1f2c56] bg-[#1f2c56] text-white dark:border-[#f5ebca] dark:bg-[#f5ebca] dark:text-[#141d3c] shadow-xs scale-105'
                          : 'border-[#1f2c56]/28 bg-white/60 dark:border-white/30 dark:bg-white/[0.06]'
                      }`}
                    >
                      {isSelected && <Check className="h-3.5 w-3.5" strokeWidth={2.8} />}
                    </span>
                  </button>
                )}
                <div className={`flex min-w-0 flex-1 flex-col ${mine ? 'items-end' : 'items-start'}`}>
                <div
                  data-msg-bubble
                  className={`w-fit max-w-[76%] shadow-[0_2px_8px_rgba(16,24,52,0.07)] transition-all duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    !isCallLog && !selectionMode ? 'select-none sm:select-text active:scale-[0.98]' : ''
                  } ${
                    msg.type === 'audio' && msg.attachment?.kind === 'audio' && !msg.text && !quoted
                      ? 'rounded-[20px] p-2 pe-3'
                      : 'rounded-[20px] px-3.5 py-1.5'
                  } ${
                    mine
                      ? `bg-[#1f2c56] text-white dark:bg-[#e8edf6] dark:text-[#141d3c] ${isRtl ? 'rounded-bl-[6px]' : 'rounded-br-[6px]'}`
                      : `bg-white text-[#141d3c] dark:bg-[#232d52] dark:text-white ${isRtl ? 'rounded-br-[6px]' : 'rounded-bl-[6px]'}`
                  } ${
                    isContextHighlighted
                      ? 'relative z-40 ring-2 ring-[#1f2c56]/25 dark:ring-[#f5ebca]/45 shadow-lg scale-[1.01]'
                      : ''
                  } ${
                    isSelected
                      ? 'ring-2 ring-[#1f2c56]/30 dark:ring-[#f5ebca]/45'
                      : ''
                  } ${
                    selectionMode ? 'pointer-events-none' : ''
                  }`}
                >
                  {isCallLog ? (
                    <div className="flex min-w-48 items-center gap-3 py-1">
                      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${mine ? 'bg-white/15 dark:bg-black/10' : 'bg-black/5 dark:bg-white/10'}`}>
                        {msg.callType === 'video' ? <FluidVideoIcon className="h-5 w-5" /> : <FluidCallsIcon active className="h-5 w-5" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold">
                          {msg.callType === 'video' ? (isRtl ? 'مكالمة فيديو' : 'Video call') : (isRtl ? 'مكالمة صوتية' : 'Audio call')}
                        </div>
                        <div className="text-xs opacity-75">
                          {msg.callStatus === 'completed'
                            ? (isRtl ? 'مكتملة' : 'Completed')
                            : msg.callStatus === 'missed'
                              ? (isRtl ? 'فائتة' : 'Missed')
                              : (isRtl ? 'مرفوضة' : 'Declined')}
                          {' · '}
                          <span className="tabular-nums">{formatCallDuration(msg.durationSeconds || 0)}</span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                  {!mine && conversation.type === 'group' && (
                    <div className="text-[11px] font-bold mb-1" style={{color: sender?.avatarColor || '#a79df0'}}>
                      {sender?.displayName || 'Member'}
                    </div>
                  )}

                  {quoted && (
                    <div
                      className={`mb-2 rounded-2xl px-3 py-1.5 text-[11px] truncate ${
                        mine ? 'bg-white/12 dark:bg-black/10' : 'bg-black/5 dark:bg-white/10'
                      }`}
                    >
                      <span className="font-semibold opacity-75">
                        {memberById.get(quoted.senderId)?.displayName || ''}:{' '}
                      </span>
                      <span className="opacity-85">{quoted.text || quoted.attachment?.name || ''}</span>
                    </div>
                  )}

                  {msg.type === 'audio' && msg.attachment?.kind === 'audio' ? (
                    <VoiceMessageBubble
                      message={msg}
                      mine={mine}
                      meta={
                        <span className="flex flex-wrap items-center justify-end gap-0.5 text-[10px] leading-none opacity-65 tabular-nums">
                          {mine && msg.deletedForOthers && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-white/15 px-1.5 py-0.5 text-[9.5px] font-medium opacity-90">
                              {isRtl ? 'حُذفت لدى الطرف الآخر' : 'Removed for recipient'}
                            </span>
                          )}
                          <span>{formatAppTime(msg.createdAt, lang)}</span>
                          {mine && (readByOther ? <CheckCheck className="w-3 h-3" /> : <Check className="w-3 h-3" />)}
                        </span>
                      }
                    />
                  ) : msg.attachment && (
                    <div className="mb-1.5">
                      {msg.attachment.kind === 'image' ? (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setLightboxUrl(resolveCachedMediaUrl(msg.attachment!));
                          }}
                          className="block overflow-hidden rounded-2xl max-w-full"
                        >
                          <img
                            src={resolveCachedMediaUrl(msg.attachment)}
                            alt={msg.attachment.name}
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="max-h-64 w-auto rounded-2xl object-cover"
                          />
                        </button>
                      ) : (
                        <a
                          href={safeUrl(msg.attachment.url)}
                          download={msg.attachment.name}
                          onClick={(event) => event.stopPropagation()}
                          className={`flex items-center gap-3 rounded-2xl px-3.5 py-2.5 transition ${
                            mine ? 'bg-white/10 hover:bg-white/18 dark:bg-black/8' : 'bg-black/5 hover:bg-black/10 dark:bg-white/10'
                          }`}
                        >
                          <FileText className="w-7 h-7 shrink-0 opacity-80" />
                          <div className="min-w-0 flex-1 text-start">
                            <div className="text-xs font-semibold truncate">{msg.attachment.name}</div>
                            <div className="text-[11px] opacity-65 tabular-nums">{formatBytes(msg.attachment.size)}</div>
                          </div>
                          <Download className="w-4 h-4 shrink-0 opacity-75" />
                        </a>
                      )}
                    </div>
                  )}

                  {isCompactTextOnly ? (
                    <div className="flex flex-wrap items-end justify-end gap-x-2 gap-y-0.5">
                      <p className="text-[13.5px] leading-[1.4] whitespace-pre-wrap break-words min-w-0">{msg.text}</p>
                      <span className="inline-flex shrink-0 items-center gap-0.5 pb-[1px] text-[10px] leading-none opacity-65 tabular-nums">
                        {mine && msg.deletedForOthers && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-white/15 px-1.5 py-0.5 text-[9.5px] font-medium opacity-90">
                            {isRtl ? 'حُذفت لدى الطرف الآخر' : 'Removed for recipient'}
                          </span>
                        )}
                        <span>{formatAppTime(msg.createdAt, lang)}</span>
                        {msg.editedAt && <span>{isRtl ? 'تم التعديل' : 'edited'}</span>}
                        {mine && (readByOther ? <CheckCheck className="w-3 h-3" /> : <Check className="w-3 h-3" />)}
                      </span>
                    </div>
                  ) : (
                    msg.text && <p className="text-[13.5px] leading-[1.4] whitespace-pre-wrap break-words">{msg.text}</p>
                  )}
                    </>
                  )}

                  {!(msg.type === 'audio' && msg.attachment?.kind === 'audio') && !isCompactTextOnly && (
                    <div className="mt-0.5 flex flex-wrap items-center justify-end gap-0.5 text-[10px] leading-none opacity-65 tabular-nums">
                      {mine && msg.deletedForOthers && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-white/15 px-1.5 py-0.5 text-[9.5px] font-medium opacity-90">
                          {isRtl ? 'حُذفت لدى الطرف الآخر' : 'Removed for recipient'}
                        </span>
                      )}
                      <span>{formatAppTime(msg.createdAt, lang)}</span>
                      {msg.editedAt && <span>{isRtl ? 'تم التعديل' : 'edited'}</span>}
                      {mine && (readByOther ? <CheckCheck className="w-3 h-3" /> : <Check className="w-3 h-3" />)}
                    </div>
                  )}
                </div>
                </div>
              </div>
            );
          })
        )}
          <div ref={bottomRef} />
        </div>
      </div>

      {contextMenu && (() => {
        const isMulti = selectedMessages.length > 1;
        const menuMsg = selectedMessages[0] || contextMenu.message;
        return (
          <div
            ref={menuRef}
            role="menu"
            className={`corben-tg-menu fixed z-50 w-[224px] max-w-[calc(100vw-24px)] rounded-[20px] border border-black/[0.08] bg-white/95 p-1.5 text-[#141d3c] shadow-[0_16px_44px_rgba(16,24,52,0.22)] backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#1b2342]/95 dark:text-white ${
              isSwipeSelecting ? 'pointer-events-none opacity-85' : ''
            }`}
            style={{left: contextMenu.x, top: contextMenu.y, transformOrigin: contextMenu.origin}}
            onClick={(event) => event.stopPropagation()}
          >
            {isMulti ? (
              <div className="flex flex-col gap-0.5">
                {selectedHasText && (
                  <button
                    role="menuitem"
                    type="button"
                    onClick={async () => {
                      const combined = selectedMessages
                        .filter((m) => m.text?.trim())
                        .map((m) => m.text.trim())
                        .join('\n\n');
                      if (!combined) return;
                      try {
                        if (navigator.clipboard?.writeText) {
                          await navigator.clipboard.writeText(combined);
                        } else {
                          const field = document.createElement('textarea');
                          field.value = combined;
                          field.style.position = 'fixed';
                          field.style.opacity = '0';
                          document.body.appendChild(field);
                          field.select();
                          const ok = document.execCommand('copy');
                          field.remove();
                          if (!ok) throw new Error('Clipboard is unavailable');
                        }
                        showCopiedToast();
                        exitSelectionMode();
                      } catch (err) {
                        setError(err instanceof Error ? err.message : (isRtl ? 'تعذر النسخ' : 'Could not copy messages'));
                      }
                    }}
                    className="corben-action-tap flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-[13.5px] font-semibold transition-colors hover:bg-[#141d3c]/[0.06] active:bg-[#141d3c]/[0.1] dark:hover:bg-white/[0.09] dark:active:bg-white/[0.14]"
                  >
                    <Copy size={17} strokeWidth={1.75} className="shrink-0 opacity-85" />
                    <span className="flex-1 text-start truncate">{isRtl ? 'نسخ' : 'Copy'}</span>
                  </button>
                )}

                <button
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    const combined = selectedMessages
                      .map((m) => m.text || m.attachment?.name || '')
                      .filter(Boolean)
                      .join('\n\n');
                    onShare({
                      title: `CORBEN — ${conversation.name}`,
                      text: combined,
                    });
                    exitSelectionMode();
                  }}
                  className="corben-action-tap flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-[13.5px] font-semibold transition-colors hover:bg-[#141d3c]/[0.06] active:bg-[#141d3c]/[0.1] dark:hover:bg-white/[0.09] dark:active:bg-white/[0.14]"
                >
                  <Share2 size={17} strokeWidth={1.75} className="shrink-0 opacity-85" />
                  <span className="flex-1 text-start truncate">{isRtl ? 'مشاركة' : 'Share'}</span>
                </button>

                <div className="my-1 mx-2 h-px bg-black/[0.07] dark:bg-white/[0.1]" />

                <button
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    closeMessageMenu();
                    setBulkDeleteConfirmOpen(true);
                  }}
                  className="corben-action-tap flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-[13.5px] font-semibold text-rose-600 transition-colors hover:bg-rose-500/[0.09] active:bg-rose-500/[0.15] dark:text-rose-400 dark:hover:bg-rose-500/[0.14]"
                >
                  <Trash2 size={17} strokeWidth={1.75} className="shrink-0" />
                  <span className="flex-1 text-start truncate">
                    {isRtl ? `حذف (${selectedMessages.length})` : `Delete (${selectedMessages.length})`}
                  </span>
                </button>
              </div>
            ) : !contextDeleteExpanded ? (
              <div className="flex flex-col gap-0.5">
                <button
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    setEditTarget(null);
                    setReplyTo(menuMsg);
                    exitSelectionMode();
                  }}
                  className="corben-action-tap flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-[13.5px] font-semibold transition-colors hover:bg-[#141d3c]/[0.06] active:bg-[#141d3c]/[0.1] dark:hover:bg-white/[0.09] dark:active:bg-white/[0.14]"
                >
                  <CornerUpLeft size={17} strokeWidth={1.75} className={`shrink-0 opacity-85 ${isRtl ? '-scale-x-100' : ''}`} />
                  <span className="flex-1 text-start truncate">{isRtl ? 'رد' : 'Reply'}</span>
                </button>

                {menuMsg.senderId === currentUser.id && menuMsg.text && (
                  <button
                    role="menuitem"
                    type="button"
                    onClick={() => {
                      setReplyTo(null);
                      setEditTarget(menuMsg);
                      composerRef.current?.setDraft(menuMsg.text);
                      exitSelectionMode();
                    }}
                    className="corben-action-tap flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-[13.5px] font-semibold transition-colors hover:bg-[#141d3c]/[0.06] active:bg-[#141d3c]/[0.1] dark:hover:bg-white/[0.09] dark:active:bg-white/[0.14]"
                  >
                    <Pencil size={17} strokeWidth={1.75} className="shrink-0 opacity-85" />
                    <span className="flex-1 text-start truncate">{isRtl ? 'تعديل' : 'Edit'}</span>
                  </button>
                )}

                {menuMsg.text && (
                  <button
                    role="menuitem"
                    type="button"
                    onClick={async () => {
                      const content = menuMsg.text;
                      try {
                        if (navigator.clipboard?.writeText) {
                          await navigator.clipboard.writeText(content);
                        } else {
                          const field = document.createElement('textarea');
                          field.value = content;
                          field.style.position = 'fixed';
                          field.style.opacity = '0';
                          document.body.appendChild(field);
                          field.select();
                          const copied = document.execCommand('copy');
                          field.remove();
                          if (!copied) throw new Error('Clipboard is unavailable');
                        }
                        exitSelectionMode();
                        showCopiedToast();
                      } catch (err) {
                        setError(err instanceof Error ? err.message : (isRtl ? 'تعذر النسخ' : 'Could not copy message'));
                        exitSelectionMode();
                      }
                    }}
                    className="corben-action-tap flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-[13.5px] font-semibold transition-colors hover:bg-[#141d3c]/[0.06] active:bg-[#141d3c]/[0.1] dark:hover:bg-white/[0.09] dark:active:bg-white/[0.14]"
                  >
                    <Copy size={17} strokeWidth={1.75} className="shrink-0 opacity-85" />
                    <span className="flex-1 text-start truncate">{isRtl ? 'نسخ' : 'Copy'}</span>
                  </button>
                )}

                <button
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    const sender = memberById.get(menuMsg.senderId);
                    exitSelectionMode();
                    onShare({
                      title: `CORBEN — ${sender?.displayName || conversation.name}`,
                      text: menuMsg.text || menuMsg.attachment?.name || '',
                      file: menuMsg.attachment
                        ? {
                            url: safeUrl(menuMsg.attachment.url),
                            name: menuMsg.attachment.name,
                            mimeType: menuMsg.attachment.mimeType,
                          }
                        : undefined,
                    });
                  }}
                  className="corben-action-tap flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-[13.5px] font-semibold transition-colors hover:bg-[#141d3c]/[0.06] active:bg-[#141d3c]/[0.1] dark:hover:bg-white/[0.09] dark:active:bg-white/[0.14]"
                >
                  <Share2 size={17} strokeWidth={1.75} className="shrink-0 opacity-85" />
                  <span className="flex-1 text-start truncate">{isRtl ? 'مشاركة' : 'Share'}</span>
                </button>

                <button
                  role="menuitem"
                  type="button"
                  onClick={() => enterSelectionWithMessage(menuMsg)}
                  className="corben-action-tap flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-[13.5px] font-semibold transition-colors hover:bg-[#141d3c]/[0.06] active:bg-[#141d3c]/[0.1] dark:hover:bg-white/[0.09] dark:active:bg-white/[0.14]"
                >
                  <CheckCircle2 size={17} strokeWidth={1.75} className="shrink-0 opacity-85" />
                  <span className="flex-1 text-start truncate">{isRtl ? 'تحديد' : 'Select'}</span>
                </button>

                <div className="my-1 mx-2 h-px bg-black/[0.07] dark:bg-white/[0.1]" />

                <button
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    const canManageAll =
                      menuMsg.senderId === currentUser.id || isGroupAdmin;
                    if (canManageAll) {
                      setContextDeleteExpanded(true);
                    } else {
                      void deleteFromMenu(menuMsg, 'me');
                      exitSelectionMode();
                    }
                  }}
                  className="corben-action-tap flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-[13.5px] font-semibold text-rose-600 transition-colors hover:bg-rose-500/[0.09] active:bg-rose-500/[0.15] dark:text-rose-400 dark:hover:bg-rose-500/[0.14]"
                >
                  <Trash2 size={17} strokeWidth={1.75} className="shrink-0" />
                  <span className="flex-1 text-start truncate">{isRtl ? 'حذف' : 'Delete'}</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                <button
                  type="button"
                  onClick={() => setContextDeleteExpanded(false)}
                  className="corben-action-tap flex h-10 w-full items-center gap-2.5 rounded-[14px] px-3 text-[13px] font-semibold opacity-75 transition-colors hover:bg-[#141d3c]/[0.06] dark:hover:bg-white/[0.09]"
                >
                  {isRtl ? <ArrowRight className="h-4 w-4 shrink-0" /> : <ArrowLeft className="h-4 w-4 shrink-0" />}
                  <span className="flex-1 text-start truncate">{isRtl ? 'رجوع' : 'Back'}</span>
                </button>
                <div className="mx-2 h-px bg-black/[0.07] dark:bg-white/[0.1]" />
                <button
                  role="menuitem"
                  type="button"
                  onClick={() => { void deleteFromMenu(menuMsg, 'me'); exitSelectionMode(); }}
                  className="corben-action-tap flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-[13.5px] font-semibold transition-colors hover:bg-[#141d3c]/[0.06] dark:hover:bg-white/[0.09]"
                >
                  <FluidTrashIcon className="h-5 w-5 shrink-0 opacity-85" />
                  <span className="flex-1 text-start truncate">{deleteMeLabel}</span>
                </button>
                <button
                  role="menuitem"
                  type="button"
                  onClick={() => { void deleteFromMenu(menuMsg, 'everyone'); exitSelectionMode(); }}
                  className="corben-action-tap flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-[13.5px] font-semibold text-rose-600 transition-colors hover:bg-rose-500/[0.09] dark:text-rose-400 dark:hover:bg-rose-500/[0.14]"
                >
                  <FluidTrashAllIcon className="h-5 w-5 shrink-0" />
                  <span className="flex-1 text-start truncate">{deleteEveryoneLabel}</span>
                </button>
                <button
                  role="menuitem"
                  type="button"
                  aria-label={deleteOtherAriaLabel}
                  onClick={() => { void deleteFromMenu(menuMsg, 'other'); exitSelectionMode(); }}
                  className="corben-action-tap flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-[13.5px] font-semibold text-amber-700 transition-colors hover:bg-amber-500/[0.1] dark:text-amber-300 dark:hover:bg-amber-500/[0.14]"
                >
                  <FluidTrashOtherIcon className="h-5 w-5 shrink-0" />
                  <span className="flex-1 text-start truncate">{deleteOtherLabel}</span>
                </button>
              </div>
            )}
          </div>
        );
      })()}
      {toast && (
        <div role="status" className="fixed bottom-24 left-1/2 z-[70] -translate-x-1/2 rounded-full bg-slate-900/90 px-4 py-2 text-sm font-medium text-white shadow-xl backdrop-blur">
          {toast}
        </div>
      )}

      {/* Reply Bar / Error */}
      {(replyTo || editTarget || error) && (
        <div className="shrink-0 px-3 sm:px-4 pt-1">
          <div className="corben-composer-pill corben-menu-panel flex items-center justify-between gap-2 rounded-full px-3.5 py-2 text-xs">
            {error ? (
              <span className="truncate font-medium text-rose-600 dark:text-rose-300">{error}</span>
            ) : (
              <div className="flex min-w-0 items-center gap-2 truncate">
                <span className="h-2 w-2 shrink-0 rounded-full bg-[#1f2c56] dark:bg-[#f5ebca]" aria-hidden="true" />
                <span className="shrink-0 font-bold opacity-75">{editTarget ? (isRtl ? 'تعديل:' : 'Editing:') : `${t.reply}:`}</span>
                <span className="truncate opacity-90">{editTarget?.text || replyTo?.text || replyTo?.attachment?.name}</span>
              </div>
            )}
            <button
              onClick={() => {
                setReplyTo(null);
                setEditTarget(null);
                setError(null);
              }}
              className="corben-action-tap flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:bg-black/10 dark:hover:bg-white/10"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {!selectionMode && (
        <MessageComposer
          ref={composerRef}
          conversationId={conversation.id}
          isBlocked={isBlocked}
          isEditing={Boolean(editTarget)}
          isRtl={isRtl}
          sending={sending}
          uploading={uploading}
          t={t}
          onTyping={onTyping}
          onSend={handleSend}
          onFilePick={handleFilePick}
          onAudioSend={handleAudioSend}
          onAudioError={setError}
        />
      )}
      {/* Multi-Select Delete Confirmation Sheet */}
      {bulkDeleteConfirmOpen && selectedMessages.length > 0 && (
        <div
          ref={bulkDeleteSwipe.backdropRef}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => setBulkDeleteConfirmOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={isRtl ? 'تأكيد حذف الرسائل' : 'Confirm message deletion'}
        >
          <div
            ref={bulkDeleteSwipe.sheetRef}
            {...bulkDeleteSwipe.handlers}
            className="corben-modal-panel w-full sm:max-w-sm flex flex-col rounded-t-[22px] sm:rounded-[22px] bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white shadow-2xl overflow-hidden pb-safe touch-pan-y will-change-transform"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mt-3 sm:hidden" />

            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-white/10">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-rose-500/12 text-rose-600 dark:text-rose-400">
                  <FluidTrashIcon className="h-[20px] w-[20px]" />
                </span>
                <div className="min-w-0 text-start">
                  <h3 className="text-[15px] font-bold truncate">
                    {isRtl
                      ? selectedMessages.length === 1
                        ? 'حذف رسالة واحدة؟'
                        : selectedMessages.length === 2
                          ? 'حذف رسالتين؟'
                          : `حذف ${selectedMessages.length} رسائل؟`
                      : selectedMessages.length === 1
                        ? 'Delete 1 message?'
                        : `Delete ${selectedMessages.length} messages?`}
                  </h3>
                  <p className="text-[11px] opacity-65 truncate">
                    {hasMixedOwnership
                      ? (isRtl
                          ? 'رسائلك تُحذف لدى الجميع، والواردة لديك فقط'
                          : 'Yours for everyone, received for you only')
                      : canDeleteAnyForEveryone
                        ? (isRtl ? 'اختر نطاق الحذف' : 'Choose how to delete')
                        : (isRtl ? 'ستُحذف من محادثتك فقط' : 'Will be removed from your chat only')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBulkDeleteConfirmOpen(false)}
                className="corben-action-tap w-10 h-10 shrink-0 flex items-center justify-center rounded-2xl border border-slate-200/80 bg-white/70 hover:bg-white dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10 transition"
                aria-label={t.close}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-2.5">
              {/* #1 Delete for me */}
              <button
                type="button"
                onClick={() => {
                  const convId = conversation.id;
                  const targets = [...selectedMessages];
                  const ids = targets.map((m) => m.id);
                  exitSelectionMode();
                  setError(null);
                  onMutationStart?.();
                  onDeleteMessages(ids, 'me', convId);
                  void api.bulkDeleteMessages(convId, ids, 'me').catch((err: unknown) => {
                    if (onRestoreMessages) onRestoreMessages(convId, targets);
                    else for (const target of targets) onMessageSent(target);
                    setScopedError(convId, err instanceof Error ? err.message : (isRtl ? 'تعذر حذف الرسائل' : 'Failed to delete messages'));
                  }).finally(() => {
                    onMutationEnd?.();
                  });
                }}
                className="corben-action-tap w-full min-h-[58px] px-3.5 py-2.5 rounded-[22px] bg-white/85 hover:bg-white dark:bg-white/[0.06] dark:hover:bg-white/[0.1] border border-black/[0.06] dark:border-white/10 text-[#141d3c] dark:text-white flex items-center gap-3 text-start transition"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[#141d3c]/[0.06] dark:bg-white/[0.1]">
                  <FluidTrashIcon className="h-[19px] w-[19px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold truncate">
                    {deleteMeLabel}
                  </span>
                  <span className="block text-[11px] font-medium opacity-65 truncate">
                    {deleteMeHint}
                  </span>
                </span>
              </button>

              {canDeleteAnyForEveryone && (
                <>
                  {/* #2 Delete for everyone */}
                  <button
                    type="button"
                    onClick={() => {
                      const convId = conversation.id;
                      const targets = [...selectedMessages];
                      const ids = targets.map((m) => m.id);
                      exitSelectionMode();
                      setError(null);
                      onMutationStart?.();
                      onDeleteMessages(ids, 'everyone', convId);
                      void api.bulkDeleteMessages(convId, ids, 'everyone').catch((err: unknown) => {
                        if (onRestoreMessages) onRestoreMessages(convId, targets);
                        else for (const target of targets) onMessageSent(target);
                        setScopedError(convId, err instanceof Error ? err.message : (isRtl ? 'تعذر حذف الرسائل' : 'Failed to delete messages'));
                      }).finally(() => {
                        onMutationEnd?.();
                      });
                    }}
                    className="corben-action-tap w-full min-h-[58px] px-3.5 py-2.5 rounded-[22px] bg-rose-500/12 hover:bg-rose-500/18 border border-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center gap-3 text-start transition"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-rose-500/15">
                      <FluidTrashAllIcon className="h-[19px] w-[19px]" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold truncate">
                        {deleteEveryoneLabel}
                      </span>
                      <span className="block text-[11px] font-medium opacity-75 truncate">
                        {hasMixedOwnership
                          ? (isRtl
                              ? `${ownedSelectedCount} لدى الجميع · ${selectedMessages.length - ownedSelectedCount} لديك فقط`
                              : `${ownedSelectedCount} for everyone · ${selectedMessages.length - ownedSelectedCount} for you`)
                          : deleteEveryoneHint}
                      </span>
                    </span>
                  </button>

                  {/* #3 Delete for @username / members */}
                  <button
                    type="button"
                    aria-label={deleteOtherAriaLabel}
                    onClick={() => {
                      const convId = conversation.id;
                      const targets = [...selectedMessages];
                      const ids = targets.map((m) => m.id);
                      exitSelectionMode();
                      setError(null);
                      onMutationStart?.();
                      onDeleteMessages(ids, 'other', convId);
                      void api.bulkDeleteMessages(convId, ids, 'other').catch((err: unknown) => {
                        if (onRestoreMessages) onRestoreMessages(convId, targets);
                        else for (const target of targets) onMessageSent(target);
                        setScopedError(convId, err instanceof Error ? err.message : (isRtl ? 'تعذر حذف الرسائل' : 'Failed to delete messages'));
                      }).finally(() => {
                        onMutationEnd?.();
                      });
                    }}
                    className="corben-action-tap w-full min-h-[58px] px-3.5 py-2.5 rounded-[22px] bg-amber-500/10 hover:bg-amber-500/16 border border-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center gap-3 text-start transition"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-amber-500/15">
                      <FluidTrashOtherIcon className="h-[19px] w-[19px]" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold truncate">
                        {deleteOtherLabel}
                      </span>
                      <span className="block text-[11px] font-medium opacity-75 truncate">
                        {deleteOtherHint}
                      </span>
                    </span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setBulkDeleteConfirmOpen(false)}
                className="corben-action-tap w-full min-h-[48px] rounded-[22px] bg-[#141d3c]/[0.06] hover:bg-[#141d3c]/[0.1] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-sm font-bold transition"
              >
                {isRtl ? 'إلغاء' : 'Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Image Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            onClick={() => setLightboxUrl(null)}
            className="absolute top-5 end-5 w-11 h-11 rounded-full bg-white/15 text-white flex items-center justify-center hover:bg-white/25"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={lightboxUrl}
            alt="Preview"
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[88vh] rounded-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
});

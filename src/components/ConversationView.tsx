import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCheck,
  ClipboardPaste,
  Copy,
  Download,
  FileText,
  Info,
  MoreHorizontal,
  Paperclip,
  Pause,
  Play,
  Pencil,
  Reply,
  Share2,
  Smile,
  Trash2,
  X,
} from 'lucide-react';
import {FluidCallsIcon, FluidMicIcon, FluidSendIcon, FluidVideoIcon} from './FluidIcons';
import {PresenceStatusIcon, getPresenceStatusMeta, normalizePresenceStatus} from './PresenceStatus';
import {api} from '../api';
import {Avatar} from './Avatar';
import {formatAppTime, type TranslationKeys} from '../i18n';
import type {CallType, Conversation, Message, PublicUser, SharePayload} from '../types';
import {safeUrl} from '../utils/share';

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
  if (attachment.url.startsWith('data:audio/')) {
    const decoded = dataUrlToBlobUrl(attachment.url);
    if (decoded) {
      cacheLocalMediaUrl([attachment.url, attachment.id], decoded);
      return decoded;
    }
  }
  return safeUrl(attachment.url);
}

// Track the currently playing voice note so two bubbles never silence or overlap each other
let activeVoiceAudioEl: HTMLAudioElement | null = null;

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

function dataUrlToBlobUrl(dataUrl: string, fallbackMime?: string): string | null {
  try {
    const comma = dataUrl.indexOf(',');
    if (comma < 0) return null;
    const header = dataUrl.slice(5, comma); // strip "data:"
    const mime = (header.split(';', 1)[0] || fallbackMime || 'audio/webm').trim().toLowerCase();
    const base64 = dataUrl.slice(comma + 1);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return URL.createObjectURL(new Blob([bytes], {type: mime}));
  } catch {
    return null;
  }
}

function pickSupportedAudioMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = [
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/webm;codecs=opus',
    'audio/webm',
  ];
  return candidates.find((type) => {
    try {
      return MediaRecorder.isTypeSupported(type);
    } catch {
      return false;
    }
  });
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
  const audioRef = useRef<HTMLAudioElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const activeWaveRef = useRef<HTMLDivElement>(null);
  const progressTrackRef = useRef<HTMLSpanElement>(null);
  const scrubberRef = useRef<HTMLSpanElement>(null);
  const timerRef = useRef<HTMLSpanElement>(null);
  const durationRef = useRef(message.durationSeconds || 0);
  const playingRef = useRef(false);
  const lastLabelRef = useRef(formatAudioDuration(message.durationSeconds || 0));
  const lastAriaRef = useRef(0);

  const [playing, setPlaying] = useState(false);
  const [actualDuration, setActualDuration] = useState(message.durationSeconds || 0);
  const [playbackUrl, setPlaybackUrl] = useState(() => resolveCachedMediaUrl(message.attachment!));
  const [playbackError, setPlaybackError] = useState('');
  const [rate, setRate] = useState<1 | 1.5 | 2>(1);
  const attachment = message.attachment!;
  const sourceUrl = attachment.url;
  const attachmentId = attachment.id;
  const duration = actualDuration || message.durationSeconds || 0;

  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);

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

  useEffect(() => {
    setPlaybackError('');
    const cached = localMediaUrlCache.get(sourceUrl) || (attachmentId ? localMediaUrlCache.get(attachmentId) : undefined);
    if (cached) {
      setPlaybackUrl(cached);
      return;
    }
    if (sourceUrl.startsWith('blob:')) {
      cacheLocalMediaUrl([sourceUrl, attachmentId, message.id], sourceUrl);
      setPlaybackUrl(sourceUrl);
      return;
    }
    if (sourceUrl.startsWith('data:audio/')) {
      const objectUrl = dataUrlToBlobUrl(sourceUrl, attachment.mimeType);
      if (objectUrl) {
        cacheLocalMediaUrl([sourceUrl, attachmentId, message.id], objectUrl);
        setPlaybackUrl(objectUrl);
      } else {
        setPlaybackError('Could not decode voice message');
      }
      return;
    }
    setPlaybackUrl(safeUrl(sourceUrl));
  }, [sourceUrl, attachmentId, attachment.mimeType, message.id]);

  // Reload media element whenever the resolved URL changes so mobile Safari never holds a stale/silent buffer
  const lastLoadedUrlRef = useRef<string>('');
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !playbackUrl) return;
    if (lastLoadedUrlRef.current === playbackUrl) return;
    const wasPlaying = !audio.paused && activeVoiceAudioEl === audio;
    const prevTime = wasPlaying ? audio.currentTime : 0;
    lastLoadedUrlRef.current = playbackUrl;
    audio.src = playbackUrl;
    audio.muted = false;
    audio.volume = 1;
    audio.preload = 'auto';
    audio.load();
    if (wasPlaying) {
      audio.currentTime = prevTime;
      void audio.play().catch(() => undefined);
    }
  }, [playbackUrl]);

  useEffect(() => () => {
    if (audioRef.current && activeVoiceAudioEl === audioRef.current) {
      activeVoiceAudioEl = null;
    }
  }, []);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = rate;
  }, [rate]);

  useEffect(() => {
    playingRef.current = playing;
    if (!playing) {
      if (audioRef.current) syncVisualProgress(audioRef.current.currentTime);
      return;
    }
    let rafId = 0;
    const tick = () => {
      const audio = audioRef.current;
      if (audio) {
        if (Number.isFinite(audio.duration) && audio.duration > 0 && Math.abs(durationRef.current - audio.duration) > 0.05) {
          durationRef.current = audio.duration;
          setActualDuration(audio.duration);
        }
        syncVisualProgress(audio.currentTime);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, syncVisualProgress]);

  const togglePlayback = async (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    const audio = audioRef.current;
    if (!audio) return;
    setPlaybackError('');
    if (audio.paused) {
      try {
        if (activeVoiceAudioEl && activeVoiceAudioEl !== audio) {
          activeVoiceAudioEl.pause();
        }
        activeVoiceAudioEl = audio;
        // Ensure iOS/Safari switches hardware routing back to loudspeaker after any mic recording
        setAudioSessionType('playback');
        if (playbackUrl && audio.currentSrc !== playbackUrl && audio.src !== playbackUrl) {
          audio.src = playbackUrl;
          lastLoadedUrlRef.current = playbackUrl;
          audio.load();
        }
        if (audio.ended || (Number.isFinite(audio.duration) && audio.duration > 0 && audio.currentTime >= audio.duration - 0.05)) {
          audio.currentTime = 0;
        }
        audio.muted = false;
        audio.volume = 1;
        audio.playbackRate = rate;
        await audio.play();
      } catch (error) {
        setPlaybackError(error instanceof Error ? error.message : 'Could not play voice message');
      }
    } else {
      audio.pause();
    }
  };

  const handleSeek = (event: React.MouseEvent<HTMLDivElement>) => {
    event.stopPropagation();
    const audio = audioRef.current;
    if (!audio || !durationRef.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * durationRef.current;
    syncVisualProgress(audio.currentTime);
  };

  const cycleRate = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    setRate((prev) => (prev === 1 ? 1.5 : prev === 1.5 ? 2 : 1));
  };

  return (
    <div className="min-w-[228px] max-w-[292px]" dir="ltr">
      <div className="flex items-center gap-2.5">
        <audio
          ref={audioRef}
          src={playbackUrl || undefined}
          className="sr-only"
          playsInline
          preload="auto"
          onPlay={() => {
            if (audioRef.current) {
              if (activeVoiceAudioEl && activeVoiceAudioEl !== audioRef.current) {
                activeVoiceAudioEl.pause();
              }
              activeVoiceAudioEl = audioRef.current;
              audioRef.current.muted = false;
              audioRef.current.volume = 1;
            }
            setPlaying(true);
          }}
          onPause={() => {
            setPlaying(false);
            if (activeVoiceAudioEl === audioRef.current) activeVoiceAudioEl = null;
          }}
          onEnded={() => {
            setPlaying(false);
            playingRef.current = false;
            if (activeVoiceAudioEl === audioRef.current) activeVoiceAudioEl = null;
            if (audioRef.current) audioRef.current.currentTime = 0;
            syncVisualProgress(0);
          }}
          onTimeUpdate={(event) => {
            if (!playingRef.current) syncVisualProgress(event.currentTarget.currentTime);
          }}
          onError={() => setPlaybackError('Could not load voice message')}
          onLoadedMetadata={(event) => {
            if (Number.isFinite(event.currentTarget.duration) && event.currentTarget.duration > 0) {
              durationRef.current = event.currentTarget.duration;
              setActualDuration(event.currentTarget.duration);
              syncVisualProgress(event.currentTarget.currentTime);
            }
          }}
        />
        <button
          type="button"
          onClick={(event) => void togglePlayback(event)}
          disabled={!playbackUrl}
          className={`corben-action-tap flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full shadow-sm disabled:opacity-45 ${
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
  isBlocked: boolean;
  isEditing: boolean;
  isRtl: boolean;
  sending: boolean;
  uploading: boolean;
  t: TranslationKeys;
  onTyping: (active: boolean) => void;
  onSend: (text: string) => Promise<boolean>;
  onFilePick: (file: File, draft: string) => Promise<boolean>;
  onAudioSend: (blob: Blob, mimeType: string, durationSeconds: number) => Promise<boolean>;
  onAudioError: (message: string) => void;
}

const MessageComposer = React.memo(React.forwardRef<MessageComposerHandle, MessageComposerProps>(
  function MessageComposer({isBlocked, isEditing, isRtl, sending, uploading, t, onTyping, onSend, onFilePick, onAudioSend, onAudioError}, ref) {
    const [draft, setDraft] = useState('');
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
        if (activeVoiceAudioEl && !activeVoiceAudioEl.paused) {
          activeVoiceAudioEl.pause();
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
        const recorder = chosenMime
          ? new MediaRecorder(stream, {mimeType: chosenMime})
          : new MediaRecorder(stream);
        const actualMime = (recorder.mimeType || chosenMime || 'audio/webm').trim();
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
          const resolvedMime = (recorder.mimeType || actualMime).split(';', 1)[0].toLowerCase() || 'audio/webm';
          const blob = new Blob(recordingChunksRef.current, {type: recorder.mimeType || actualMime});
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
          if (!blob.size) {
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
        // Use a 100ms timeslice so chunks flush continuously and mobile browsers never drop audio on stop
        recorder.start(100);
        setRecordingSeconds(0);
        setIsRecording(true);
      } catch (error) {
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
      try {
        recorder.requestData();
      } catch {
        // ignore if unsupported before stop
      }
      recorder.stop();
    };

    const handleDraftChange = (value: string) => {
      setDraft(value);
      onTyping(value.trim().length > 0);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => onTyping(false), 1800);
    };

    const submit = async (event?: React.FormEvent) => {
      event?.preventDefault();
      const sent = await onSend(draft);
      if (sent) {
        if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
        setDraft('');
      }
    };

    const pickFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file && !isEditing && await onFilePick(file, draft)) {
        if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
        onTyping(false);
        setDraft('');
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
                  onClick={cancelVoiceRecording}
                  disabled={isSendingAudio}
                  className="corben-action-tap flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-500/12 text-rose-500 hover:bg-rose-500/20 disabled:opacity-40"
                  aria-label={isRtl ? 'إلغاء' : 'Cancel recording'}
                >
                  <Trash2 className="h-4 w-4" />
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
          onContextMenu={(event) => {
            if (!showSendOrb) event.preventDefault();
          }}
          onPointerDown={(event) => {
            if (showSendOrb || isBlocked || isSendingAudio || sending || uploading) return;
            if (event.pointerType === 'mouse' && event.button !== 0) return;
            skipNextMicClickRef.current = true;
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
            if (!micHoldingRef.current) return;
            const cancelled = Math.abs(event.clientX - micDownXRef.current) > 85;
            if (cancelled !== micHoldCancelledRef.current) {
              micHoldCancelledRef.current = cancelled;
              setHoldCancelling(cancelled);
            }
          }}
          onPointerUp={() => {
            if (!micHoldingRef.current) return;
            micHoldingRef.current = false;
            const heldMs = Date.now() - micDownAtRef.current;
            const shouldCancel = micHoldCancelledRef.current;
            micHoldCancelledRef.current = false;
            setHoldCancelling(false);
            if (shouldCancel) {
              cancelVoiceRecording();
            } else if (heldMs >= 350 && recorderRef.current?.state === 'recording') {
              sendVoiceRecording();
            }
          }}
          onPointerCancel={() => {
            if (!micHoldingRef.current) return;
            micHoldingRef.current = false;
            micHoldCancelledRef.current = false;
            setHoldCancelling(false);
            cancelVoiceRecording();
          }}
          onClick={() => {
            if (skipNextMicClickRef.current) {
              skipNextMicClickRef.current = false;
              return;
            }
            if (!showSendOrb) void startVoiceRecording();
          }}
          disabled={isBlocked || sending || isSendingAudio || (isEditing && !hasText)}
          className={`corben-send-orb touch-none select-none relative flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-full disabled:opacity-45 ${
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
  onMessageSent: (msg: Message) => void;
  onOptimisticMessageDiscard: (conversationId: string, messageId: string) => void;
  onMessageUpdated: (msg: Message) => void;
  onDeleteMessage: (msgId: string, scope: 'me' | 'everyone') => void;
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
  onMessageUpdated,
  onDeleteMessage,
}: ConversationViewProps) => {
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{message: Message; x: number; y: number} | null>(null);
  const [editTarget, setEditTarget] = useState<Message | null>(null);
  const [toast, setToast] = useState('');

  const composerRef = useRef<MessageComposerHandle>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchOriginRef = useRef<{x: number; y: number} | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const prevConvIdRef = useRef<string | null>(null);
  useEffect(() => {
    const isSwitch = prevConvIdRef.current !== conversation.id;
    prevConvIdRef.current = conversation.id;
    bottomRef.current?.scrollIntoView({behavior: isSwitch ? 'auto' : 'smooth'});
  }, [messages.length, conversation.id]);

  useEffect(() => {
    setReplyTo(null);
    composerRef.current?.setDraft('');
    setEditTarget(null);
    setContextMenu(null);
    setError(null);
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
  }, [conversation.id]);

  useEffect(
    () => () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    },
    [],
  );
  useEffect(() => () => onTyping(false), [conversation.id, onTyping]);

  const handleSend = useCallback(async (draft: string) => {
    const text = draft.trim();
    if (!text) return false;
    setError(null);
    onTyping(false);

    if (editTarget) {
      const target = editTarget;
      const previousText = target.text;
      const previousEditedAt = target.editedAt;
      setEditTarget(null);
      setReplyTo(null);
      onMessageUpdated({...target, text, editedAt: Date.now()});
      void api.editMessage(conversation.id, target.id, text).then(
        ({message}) => onMessageUpdated(message),
        (err: unknown) => {
          onMessageUpdated({...target, text: previousText, editedAt: previousEditedAt});
          setError(err instanceof Error ? err.message : 'Failed to edit');
        },
      );
      return true;
    }

    const tempId = crypto.randomUUID();
    const replyId = replyTo?.id;
    const optimisticMessage: Message = {
      id: tempId,
      conversationId: conversation.id,
      senderId: currentUser.id,
      text,
      replyToId: replyId,
      readBy: [currentUser.id],
      createdAt: Date.now(),
    };
    setReplyTo(null);
    onMessageSent(optimisticMessage);
    setSending(false);

    void api.sendMessage(conversation.id, {
      text,
      replyToId: replyId,
      clientId: tempId,
    }).then(
      ({message}) => {
        if (message.id !== tempId) {
          onOptimisticMessageDiscard(conversation.id, tempId);
        }
        onMessageSent(message);
      },
      (err: unknown) => {
        onOptimisticMessageDiscard(conversation.id, tempId);
        setError(err instanceof Error ? err.message : 'Failed to send');
      },
    );
    return true;
  }, [conversation.id, currentUser.id, editTarget, onMessageSent, onMessageUpdated, onOptimisticMessageDiscard, onTyping, replyTo?.id]);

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
    onTyping(false);
    onMessageSent(optimisticMessage);
    setUploading(false);

    void (async () => {
      try {
        const prepared = isCompressibleImage
          ? await compressChatImage(file)
          : {blob: file, mimeType: file.type || 'application/octet-stream', name: file.name};

        if (prepared.blob.size > MAX_FILE_BYTES) {
          throw new Error(t.fileTooLarge);
        }

        const base64 = await blobToBase64(prepared.blob);
        const uploaded = await api.uploadFile(prepared.name, prepared.mimeType, base64);
        cacheLocalMediaUrl([uploaded.id, uploaded.url], previewUrl);

        const {message} = await api.sendMessage(conversation.id, {
          text: caption || undefined,
          attachmentId: uploaded.id,
          replyToId: replyId,
          clientId: optimisticId,
        });
        if (message.attachment) {
          cacheLocalMediaUrl([message.id, message.attachment.id, message.attachment.url], previewUrl);
        }
        if (message.id !== optimisticId) {
          onOptimisticMessageDiscard(conversation.id, optimisticId);
        }
        onMessageSent(message);
      } catch (err) {
        onOptimisticMessageDiscard(conversation.id, optimisticId);
        setError(err instanceof Error ? err.message : 'Upload failed');
      }
    })();

    return true;
  }, [conversation.id, currentUser.id, editTarget, onMessageSent, onOptimisticMessageDiscard, onTyping, replyTo?.id, t.fileTooLarge]);

  const handleAudioSend = useCallback(async (blob: Blob, mimeType: string, durationSeconds: number) => {
    if (editTarget) return false;
    if (blob.size > MAX_FILE_BYTES) {
      setError(t.fileTooLarge);
      return false;
    }
    const normalizedMimeType = mimeType.split(';', 1)[0].toLowerCase();
    if (!normalizedMimeType.startsWith('audio/')) {
      setError('Voice recordings must use an audio MIME type');
      return false;
    }

    setError(null);
    const name = normalizedMimeType === 'audio/mp4' ? 'voice-message.m4a' : 'voice-message.webm';
    const optimisticId = crypto.randomUUID();
    const replyId = replyTo?.id;
    const optimisticObjectUrl = URL.createObjectURL(blob);
    cacheLocalMediaUrl([optimisticId, optimisticObjectUrl], optimisticObjectUrl);

    const optimisticMessage: Message = {
      id: optimisticId,
      conversationId: conversation.id,
      senderId: currentUser.id,
      text: '',
      attachment: {
        id: optimisticId,
        name,
        mimeType: normalizedMimeType,
        size: blob.size,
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
    setUploading(false);

    void (async () => {
      try {
        const base64 = await blobToBase64(blob);
        const audioDataUrl = `data:${normalizedMimeType};base64,${base64}`;
        const {message} = await api.sendMessage(conversation.id, {
          audioDataUrl,
          replyToId: replyId,
          clientId: optimisticId,
          type: 'audio',
          durationSeconds,
        });
        if (message.attachment) {
          cacheLocalMediaUrl([message.id, message.attachment.id, message.attachment.url], optimisticObjectUrl);
        }
        if (message.id !== optimisticId) {
          onOptimisticMessageDiscard(conversation.id, optimisticId);
        }
        onMessageSent(message);
      } catch (err) {
        onOptimisticMessageDiscard(conversation.id, optimisticId);
        setError(err instanceof Error ? err.message : 'Could not send voice message');
      }
    })();

    return true;
  }, [conversation.id, currentUser.id, editTarget, onMessageSent, onOptimisticMessageDiscard, replyTo?.id, t.fileTooLarge]);

  const memberById = new Map<string, PublicUser>(conversation.members.map((m) => [m.id, m]));
  const someoneTyping = typingUserIds.filter((id) => id !== currentUser.id).length > 0;
  const peerName =
    conversation.type === 'group'
      ? conversation.name
      : memberById.get(conversation.memberIds.find((id) => id !== currentUser.id) || '')?.displayName || conversation.name;
  const deleteEveryoneLabel = isRtl
    ? conversation.type === 'group' ? 'حذف لدى الجميع' : `حذف لدى ${peerName}`
    : conversation.type === 'group' ? 'Delete for everyone' : `Delete for ${peerName}`;
  const deleteEveryoneHint = isRtl
    ? conversation.type === 'group' ? 'سيتم حذفها لدى جميع الأعضاء' : 'سيتم حذفها لدى الطرف الآخر'
    : conversation.type === 'group' ? 'Remove this message for all members' : 'Also remove this message for the other person';
  const openMessageMenu = (message: Message, x: number, y: number) => {
    setContextMenu({
      message,
      x: Math.max(8, Math.min(x, window.innerWidth - 240)),
      y: Math.max(8, Math.min(y, window.innerHeight - 330)),
    });
  };
  const deleteFromMenu = (message: Message, scope: 'me' | 'everyone') => {
    setContextMenu(null);
    setError(null);
    onDeleteMessage(message.id, scope);
    void api.deleteMessage(conversation.id, message.id, scope).catch((err: unknown) => {
      onMessageSent(message);
      setError(err instanceof Error ? err.message : 'Failed to delete message');
    });
  };
  const showCopiedToast = () => {
    setToast(t.copied);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(''), 1800);
  };
  const pasteFromClipboard = async () => {
    try {
      if (!navigator.clipboard?.readText) throw new Error(isRtl ? 'تعذر الوصول إلى الحافظة' : 'Clipboard access is unavailable');
      const content = await navigator.clipboard.readText();
      if (!content) throw new Error(isRtl ? 'الحافظة فارغة' : 'Clipboard is empty');
      const draft = composerRef.current?.getDraft() || '';
      composerRef.current?.setDraft(`${draft}${draft ? ' ' : ''}${content}`);
      setContextMenu(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : (isRtl ? 'تعذر اللصق' : 'Could not paste'));
      setContextMenu(null);
    }
  };
  const clearLongPress = () => {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = null;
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
    <div className="flex flex-col h-full w-full bg-[#eef1f7] dark:bg-[#131a34] text-[#141d3c] dark:text-white">
      {/* Header */}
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
                <FluidCallsIcon className="w-[21px] h-[21px]" />
              </button>
              <button
                onClick={() => onCall('video')}
                disabled={isBlocked}
                className="corben-action-tap min-w-[42px] min-h-[42px] rounded-full flex items-center justify-center hover:bg-black/[0.06] dark:hover:bg-white/10 transition"
                title={t.videoCall}
                aria-label={t.videoCall}
              >
                <FluidVideoIcon className="w-[22px] h-[22px]" />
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
            className="min-w-[42px] min-h-[42px] rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 transition"
            title={t.shareExternal}
            aria-label={t.shareExternal}
          >
            <Share2 className="w-5 h-5" />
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

      {isBlocked && (
        <div role="status" className="flex shrink-0 items-center justify-between gap-3 border-b border-amber-500/20 bg-amber-500/10 px-4 py-3 text-xs">
          <span>{conversation.blockedByMe ? 'You blocked this user. Messages and calls are disabled.' : 'This user has blocked you. Messages and calls are disabled.'}</span>
          {conversation.blockedByMe && <button type="button" onClick={() => void onUnblock().catch((err: unknown) => setError(err instanceof Error ? err.message : 'Could not unblock user'))} className="shrink-0 rounded-full bg-white/70 px-3 py-1.5 font-bold dark:bg-white/10">Unblock</button>}
        </div>
      )}

      {/* Messages Feed */}
      <div className="corben-list-scroll flex-1 overflow-y-auto corben-scroll px-3 sm:px-6 py-4">
        <div className="corben-list-content min-h-full space-y-2.5">
        {messages.length === 0 ? (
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

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${mine ? 'items-end' : 'items-start'} group`}
                onContextMenu={(event) => {
                  if (isCallLog) return;
                  event.preventDefault();
                  openMessageMenu(msg, event.clientX, event.clientY);
                }}
                onTouchStart={(event) => {
                  if (isCallLog) return;
                  const touch = event.touches[0];
                  touchOriginRef.current = {x: touch.clientX, y: touch.clientY};
                  clearLongPress();
                  longPressTimerRef.current = setTimeout(
                    () => openMessageMenu(msg, touch.clientX, touch.clientY),
                    400,
                  );
                }}
                onTouchMove={(event) => {
                  const touch = event.touches[0];
                  const origin = touchOriginRef.current;
                  if (origin && Math.hypot(touch.clientX - origin.x, touch.clientY - origin.y) > 12) {
                    clearLongPress();
                  }
                }}
                onTouchEnd={clearLongPress}
                onTouchCancel={clearLongPress}
              >
                <div
                  className={`max-w-[85%] sm:max-w-[70%] shadow-[0_3px_12px_rgba(16,24,52,0.08)] ${
                    msg.type === 'audio' && msg.attachment?.kind === 'audio' && !msg.text && !quoted
                      ? 'rounded-[26px] p-2.5 pe-3.5'
                      : 'rounded-[22px] px-4 py-2.5'
                  } ${
                    mine
                      ? `bg-[#1f2c56] text-white dark:bg-[#e8edf6] dark:text-[#141d3c] ${isRtl ? 'rounded-bl-[7px]' : 'rounded-br-[7px]'}`
                      : `bg-white text-[#141d3c] dark:bg-[#232d52] dark:text-white ${isRtl ? 'rounded-br-[7px]' : 'rounded-bl-[7px]'}`
                  }`}
                  onClick={(event) => {
                    if (isCallLog) return;
                    if ((event.target as HTMLElement).closest('button, a')) return;
                    openMessageMenu(msg, event.clientX, event.clientY);
                  }}
                >
                  {isCallLog ? (
                    <div className="flex min-w-48 items-center gap-3 py-1">
                      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${mine ? 'bg-white/15 dark:bg-black/10' : 'bg-black/5 dark:bg-white/10'}`}>
                        {msg.callType === 'video' ? <FluidVideoIcon active className="h-5 w-5" /> : <FluidCallsIcon active className="h-5 w-5" />}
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
                        <span className="flex items-center gap-1 text-[10px] opacity-65 tabular-nums">
                          <span>{formatAppTime(msg.createdAt, lang)}</span>
                          {mine && (readByOther ? <CheckCheck className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />)}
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

                  {msg.text && <p style={{fontSize: 'var(--corben-message-font-size, 14.5px)'}} className="leading-relaxed whitespace-pre-wrap break-words">{msg.text}</p>}
                    </>
                  )}

                  {!(msg.type === 'audio' && msg.attachment?.kind === 'audio') && (
                    <div className="mt-1 flex items-center justify-end gap-1 text-[10px] opacity-65 tabular-nums">
                      <span>{formatAppTime(msg.createdAt, lang)}</span>
                      {msg.editedAt && <span>{isRtl ? 'تم التعديل' : 'edited'}</span>}
                      {mine && (readByOther ? <CheckCheck className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />)}
                    </div>
                  )}
                </div>

                {/* Message quick actions: Reply, Share externally, Delete */}
                {!isCallLog && <div className="flex items-center gap-1 mt-1 px-1 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                  <button
                    onClick={() => {
                      setEditTarget(null);
                      composerRef.current?.setDraft('');
                      setReplyTo(msg);
                    }}
                    className="p-1.5 rounded-2xl hover:bg-black/10 dark:hover:bg-white/10 transition"
                    title={t.reply}
                    aria-label={t.reply}
                  >
                    <Reply className="w-3.5 h-3.5" />
                  </button>
                  {mine && msg.text && (
                    <button
                      onClick={() => {
                        setReplyTo(null);
                        setEditTarget(msg);
                        composerRef.current?.setDraft(msg.text);
                      }}
                      className="p-1.5 rounded-2xl hover:bg-black/10 dark:hover:bg-white/10 transition"
                      title={isRtl ? 'تعديل' : 'Edit'}
                      aria-label={isRtl ? 'تعديل' : 'Edit'}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    onClick={() =>
                      onShare({
                        title: `CORBEN — ${sender?.displayName || conversation.name}`,
                        text: msg.text || msg.attachment?.name || '',
                        file: msg.attachment
                          ? {
                              url: safeUrl(msg.attachment.url),
                              name: msg.attachment.name,
                              mimeType: msg.attachment.mimeType,
                            }
                          : undefined,
                      })
                    }
                    className="p-1.5 rounded-2xl hover:bg-black/10 dark:hover:bg-white/10 transition"
                    title={t.shareExternal}
                    aria-label={t.shareExternal}
                  >
                    <Share2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      openMessageMenu(msg, rect.left, rect.bottom + 4);
                    }}
                    className="p-1.5 rounded-2xl hover:bg-black/10 dark:hover:bg-white/10 transition"
                    title={isRtl ? 'المزيد من الإجراءات' : 'More actions'}
                    aria-label={isRtl ? 'المزيد من الإجراءات' : 'More actions'}
                  >
                    <MoreHorizontal className="w-3.5 h-3.5" />
                  </button>
                </div>}
              </div>
            );
          })
        )}
          <div ref={bottomRef} />
        </div>
      </div>

      {contextMenu && (
        <>
        <button type="button" aria-label="Close message menu" className="fixed inset-0 z-30 cursor-default bg-black/20 backdrop-blur-[2px]" onClick={() => setContextMenu(null)} />
        <div
          role="menu"
          className="corben-menu-panel fixed z-40 min-w-56 max-w-[min(20rem,calc(100vw-1rem))] rounded-2xl border border-[#9aa5b8]/45 bg-white/90 p-1.5 text-[#141d3c] shadow-2xl backdrop-blur-sm dark:border-[#9aa5b8]/30 dark:bg-[#1b2342]/88 dark:text-white"
          style={{left: contextMenu.x, top: contextMenu.y}}
          onClick={(event) => event.stopPropagation()}
        >
          <button role="menuitem" type="button" onClick={() => { setEditTarget(null); composerRef.current?.setDraft(''); setReplyTo(contextMenu.message); setContextMenu(null); }} className="w-full px-3 py-2.5 rounded-2xl flex items-center gap-3 hover:bg-black/5 dark:hover:bg-white/10 text-sm">
            <Reply className="w-4 h-4" /> {t.reply}
          </button>
          {contextMenu.message.text && <button
            role="menuitem"
            type="button"
            onClick={async () => {
              const content = contextMenu.message.text;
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
                setContextMenu(null);
                showCopiedToast();
              } catch (err) {
                setError(err instanceof Error ? err.message : (isRtl ? 'تعذر النسخ' : 'Could not copy message'));
                setContextMenu(null);
              }
            }}
            className="w-full px-3 py-2.5 rounded-2xl flex items-center gap-3 hover:bg-black/5 dark:hover:bg-white/10 text-sm"
          >
            <Copy className="w-4 h-4" /> {isRtl ? 'نسخ' : t.copyText}
          </button>}
          <button role="menuitem" type="button" onClick={() => void pasteFromClipboard()} className="w-full px-3 py-2.5 rounded-2xl flex items-center gap-3 hover:bg-black/5 dark:hover:bg-white/10 text-sm">
            <ClipboardPaste className="w-4 h-4" /> {isRtl ? 'لصق' : 'Paste'}
          </button>
          {contextMenu.message.senderId === currentUser.id && contextMenu.message.text && (
            <button role="menuitem" type="button" onClick={() => { setReplyTo(null); setEditTarget(contextMenu.message); composerRef.current?.setDraft(contextMenu.message.text); setContextMenu(null); }} className="w-full px-3 py-2.5 rounded-2xl flex items-center gap-3 hover:bg-black/5 dark:hover:bg-white/10 text-sm">
              <Pencil className="w-4 h-4" /> {isRtl ? 'تعديل' : 'Edit'}
            </button>
          )}
          {(contextMenu.message.senderId === currentUser.id ||
            (conversation.type === 'group' && conversation.adminIds.includes(currentUser.id))) && (
            <button role="menuitem" type="button" onClick={() => void deleteFromMenu(contextMenu.message, 'everyone')} className="w-full px-3 py-2.5 rounded-2xl flex items-center gap-3 hover:bg-rose-500/10 text-rose-600 dark:text-rose-400 text-sm">
              <Trash2 className="w-4 h-4 shrink-0" />
              <span className="text-start">
                <span className="block">{deleteEveryoneLabel}</span>
                <span className="block text-[10px] opacity-65">{deleteEveryoneHint}</span>
              </span>
            </button>
          )}
          <button role="menuitem" type="button" onClick={() => void deleteFromMenu(contextMenu.message, 'me')} className="w-full px-3 py-2.5 rounded-2xl flex items-center gap-3 hover:bg-rose-500/10 text-rose-600 dark:text-rose-400 text-sm">
            <Trash2 className="w-4 h-4 shrink-0" />
            <span>{isRtl ? 'حذف لدي فقط' : 'Delete for me'}</span>
          </button>
        </div>
        </>
      )}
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

      <MessageComposer
        ref={composerRef}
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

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
  Mic,
  MoreHorizontal,
  Paperclip,
  Pause,
  Play,
  Pencil,
  Phone,
  Reply,
  Send,
  Share2,
  Smile,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import {api} from '../api';
import {Avatar} from './Avatar';
import {formatAppTime, type TranslationKeys} from '../i18n';
import type {CallType, Conversation, Message, PublicUser, SharePayload} from '../types';
import {safeUrl} from '../utils/share';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const QUICK_EMOJIS = ['😊', '👍', '❤️', '🔥', '🎉', '🙏', '😂', '👏', '✅', '💬'];
const VOICE_WAVEFORM = [8, 14, 10, 20, 13, 24, 16, 10, 19, 12, 22, 14, 8, 18, 12, 23, 15, 9, 17, 11, 20, 13, 8, 16];

function formatAudioDuration(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60).toString().padStart(2, '0')}:${(total % 60).toString().padStart(2, '0')}`;
}

function VoiceMessageBubble({message}: {message: Message}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [actualDuration, setActualDuration] = useState(message.durationSeconds || 0);
  const [playbackUrl, setPlaybackUrl] = useState('');
  const [playbackError, setPlaybackError] = useState('');
  const sourceUrl = message.attachment!.url;
  const duration = actualDuration || message.durationSeconds || 0;
  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setPlaybackError('');
    if (sourceUrl.startsWith('blob:')) {
      setPlaybackUrl(sourceUrl);
      return () => {
        active = false;
        URL.revokeObjectURL(sourceUrl);
      };
    }
    if (!sourceUrl.startsWith('data:audio/')) {
      setPlaybackUrl(safeUrl(sourceUrl));
      return () => { active = false; };
    }

    setPlaybackUrl('');
    void fetch(sourceUrl)
      .then((response) => {
        if (!response.ok) throw new Error('Could not decode voice message');
        return response.blob();
      })
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setPlaybackUrl(objectUrl);
      })
      .catch((error: unknown) => {
        if (active) setPlaybackError(error instanceof Error ? error.message : 'Could not decode voice message');
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [sourceUrl]);

  const togglePlayback = async (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    const audio = audioRef.current;
    if (!audio) return;
    setPlaybackError('');
    if (audio.paused) {
      try {
        await audio.play();
      } catch (error) {
        setPlaybackError(error instanceof Error ? error.message : 'Could not play voice message');
      }
    } else {
      audio.pause();
    }
  };

  return (
    <div className="min-w-[220px] max-w-[285px]">
      <div className="flex items-center gap-2.5 rounded-full bg-white/12 px-2 py-1.5 backdrop-blur-sm dark:bg-black/10">
        <audio
          ref={audioRef}
          src={playbackUrl || undefined}
          className="hidden"
          preload="none"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => { setPlaying(false); setCurrentTime(0); }}
          onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
          onError={() => setPlaybackError('Could not load voice message')}
          onLoadedMetadata={(event) => {
            if (Number.isFinite(event.currentTarget.duration)) setActualDuration(event.currentTarget.duration);
          }}
        />
        <button
          type="button"
          onClick={(event) => void togglePlayback(event)}
          disabled={!playbackUrl}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/22 shadow-sm transition hover:bg-white/30 active:scale-95 dark:bg-black/15 dark:hover:bg-black/22 disabled:opacity-50"
          aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        >
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-[1px]" />}
        </button>
        <div className="relative flex h-8 min-w-0 flex-1 items-center justify-between gap-[2.5px] rounded-full px-1.5" aria-label="Voice message waveform">
          {VOICE_WAVEFORM.map((height, index) => {
            const active = index / VOICE_WAVEFORM.length <= progress;
            return (
              <span
                key={index}
                className={`w-[3px] shrink-0 rounded-full bg-current transition-opacity duration-150 ${playing && active ? 'animate-pulse' : ''}`}
                style={{height: Math.max(6, Math.round(height * 0.9)), opacity: active ? 0.95 : 0.3, animationDelay: `${index * 35}ms`}}
              />
            );
          })}
        </div>
        <span className="shrink-0 rounded-full bg-white/15 px-2 py-0.5 text-center text-[11px] font-semibold tabular-nums opacity-90 dark:bg-black/12">
          {formatAudioDuration(currentTime || duration)}
        </span>
      </div>
      {playbackError && <p role="alert" className="mt-1 px-2 text-[10px] text-rose-600 dark:text-rose-300">{playbackError}</p>}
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
        const mimeType = ['audio/webm', 'audio/mp4'].find((type) => MediaRecorder.isTypeSupported(type));
        if (!mimeType) throw new Error('This browser cannot record audio/webm or audio/mp4');

        const stream = await navigator.mediaDevices.getUserMedia({audio: true});
        recordingStreamRef.current = stream;
        const recorder = new MediaRecorder(stream, {mimeType});
        recorderRef.current = recorder;
        recordingChunksRef.current = [];
        recordingStartedAtRef.current = Date.now();
        cancelRecordingRef.current = false;
        recorder.ondataavailable = (event) => {
          if (event.data.size) recordingChunksRef.current.push(event.data);
        };
        recorder.onerror = () => {
          cancelRecordingRef.current = true;
          onAudioError('Audio recording failed');
          if (recorder.state !== 'inactive') recorder.stop();
        };
        recorder.onstop = () => {
          const elapsedSeconds = Math.max(1, Math.round((Date.now() - recordingStartedAtRef.current) / 1000));
          const blob = new Blob(recordingChunksRef.current, {type: mimeType});
          recordingChunksRef.current = [];
          recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
          recordingStreamRef.current = null;
          recorderRef.current = null;
          setIsRecording(false);
          if (cancelRecordingRef.current) {
            setIsSendingAudio(false);
            return;
          }
          if (!blob.size) {
            setIsSendingAudio(false);
            onAudioError('The recording is empty');
            return;
          }
          void onAudioSend(blob, mimeType, elapsedSeconds).then(
            () => setIsSendingAudio(false),
            (error: unknown) => {
              setIsSendingAudio(false);
              onAudioError(error instanceof Error ? error.message : 'Could not send voice message');
            },
          );
        };
        recorder.start();
        setRecordingSeconds(0);
        setIsRecording(true);
      } catch (error) {
        recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
        recordingStreamRef.current = null;
        onAudioError(error instanceof Error ? error.message : 'Could not start voice recording');
      } finally {
        startingRecordingRef.current = false;
      }
    };

    const cancelVoiceRecording = () => {
      cancelRecordingRef.current = true;
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== 'inactive') recorder.stop();
      else {
        setIsRecording(false);
        recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
        recordingStreamRef.current = null;
      }
    };

    const sendVoiceRecording = () => {
      const recorder = recorderRef.current;
      if (!recorder || recorder.state !== 'recording') return;
      setIsSendingAudio(true);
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

    return (
      <form
        onSubmit={(event) => void submit(event)}
        className="shrink-0 relative px-3 sm:px-5 py-2.5 pb-safe bg-white/90 dark:bg-[#1b2342]/95 border-t border-black/8 dark:border-white/10 flex items-end gap-2"
      >
        {showEmoji && (
          <div className="absolute bottom-full mb-2 start-3 flex items-center gap-1 p-2 rounded-2xl bg-white dark:bg-[#232d52] shadow-xl border border-black/8 dark:border-white/10">
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  handleDraftChange(draft + emoji);
                  setShowEmoji(false);
                }}
                className="w-9 h-9 text-lg rounded-2xl hover:bg-black/5 dark:hover:bg-white/10 transition flex items-center justify-center"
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

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading || isEditing || isBlocked || isRecording || isSendingAudio}
          className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 transition shrink-0"
          aria-label="Attach file"
        >
          <Paperclip className={`w-5 h-5 ${uploading ? 'animate-pulse text-[#eb8a34]' : ''}`} />
        </button>

        <button
          type="button"
          onClick={() => setShowEmoji((value) => !value)}
          disabled={isRecording || isSendingAudio}
          className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 transition shrink-0 disabled:opacity-45"
          aria-label="Emoji"
        >
          <Smile className="w-5 h-5" />
        </button>

        {isRecording || isSendingAudio ? (
          <div className="flex min-h-[46px] flex-1 items-center justify-end gap-2">
            <span role="timer" className="mr-auto flex items-center gap-2 text-sm font-semibold tabular-nums">
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />
              {isSendingAudio ? (isRtl ? 'جارٍ الإرسال…' : 'Sending…') : formatAudioDuration(recordingSeconds)}
            </span>
            {isRecording && (
              <>
                <button type="button" onClick={cancelVoiceRecording} disabled={isSendingAudio} className="min-h-10 rounded-full px-3 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-45">
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </button>
                <button type="button" onClick={sendVoiceRecording} disabled={isSendingAudio} className="corben-metal-icon flex min-h-10 items-center gap-1.5 rounded-full px-3 text-xs font-semibold disabled:opacity-45">
                  <Send className="h-4 w-4" />{isRtl ? 'إرسال' : 'Send'}
                </button>
              </>
            )}
          </div>
        ) : (
          <>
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
              className="flex-1 max-h-32 min-h-[44px] py-2.5 px-4 rounded-[24px] bg-[#edf0f6] dark:bg-[#131a34] border border-black/5 dark:border-white/10 text-sm outline-none resize-none"
            />
            {!isEditing && (
              <button
                type="button"
                onClick={() => void startVoiceRecording()}
                disabled={isBlocked || uploading || sending || isSendingAudio}
                className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 transition shrink-0 disabled:opacity-45"
                aria-label={isRtl ? 'تسجيل رسالة صوتية' : 'Record voice message'}
                title={isRtl ? 'تسجيل رسالة صوتية' : 'Record voice message'}
              >
                <Mic className="w-5 h-5" />
              </button>
            )}
            <button
              type="submit"
              disabled={!draft.trim() || sending || isBlocked}
              className="corben-metal-icon min-w-[46px] min-h-[46px] rounded-full flex items-center justify-center shrink-0 disabled:opacity-45"
              aria-label="Send"
            >
              {isEditing ? <Check className="w-5 h-5" /> : <Send className={`w-5 h-5 ${isRtl ? '-scale-x-100' : ''}`} />}
            </button>
          </>
        )}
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

  useEffect(() => {
    bottomRef.current?.scrollIntoView({behavior: 'smooth'});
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
    if (!text || sending) return false;
    setSending(true);
    setError(null);
    onTyping(false);
    try {
      if (editTarget) {
        const {message} = await api.editMessage(conversation.id, editTarget.id, text);
        onMessageUpdated(message);
        setEditTarget(null);
      } else {
        const {message} = await api.sendMessage(conversation.id, {
          text,
          replyToId: replyTo?.id,
        });
        onMessageSent(message);
      }
      setReplyTo(null);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send');
      return false;
    } finally {
      setSending(false);
    }
  }, [conversation.id, editTarget, onMessageSent, onMessageUpdated, onTyping, replyTo?.id, sending]);

  const handleFilePick = useCallback(async (file: File, draft: string) => {
    if (editTarget) return false;
    if (file.size > MAX_FILE_BYTES) {
      setError(t.fileTooLarge);
      return false;
    }
    setUploading(true);
    setError(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || '');
          const comma = result.indexOf(',');
          resolve(comma >= 0 ? result.slice(comma + 1) : result);
        };
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });
      const uploaded = await api.uploadFile(file.name, file.type || 'application/octet-stream', base64);
      const {message} = await api.sendMessage(conversation.id, {
        text: draft.trim() || undefined,
        attachmentId: uploaded.id,
        replyToId: replyTo?.id,
      });
      setReplyTo(null);
      onMessageSent(message);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
      return false;
    } finally {
      setUploading(false);
    }
  }, [conversation.id, editTarget, onMessageSent, replyTo?.id, t.fileTooLarge]);

  const handleAudioSend = useCallback(async (blob: Blob, mimeType: string, durationSeconds: number) => {
    if (editTarget) return false;
    if (blob.size > MAX_FILE_BYTES) {
      setError(t.fileTooLarge);
      return false;
    }
    setUploading(true);
    setError(null);
    let optimisticId: string | null = null;
    let optimisticObjectUrl: string | null = null;
    try {
      const normalizedMimeType = mimeType.split(';', 1)[0].toLowerCase();
      if (!normalizedMimeType.startsWith('audio/')) throw new Error('Voice recordings must use an audio MIME type');
      const name = normalizedMimeType === 'audio/mp4' ? 'voice-message.m4a' : 'voice-message.webm';
      optimisticId = crypto.randomUUID();
      optimisticObjectUrl = URL.createObjectURL(blob);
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
        replyToId: replyTo?.id,
        readBy: [currentUser.id],
        createdAt: Date.now(),
        type: 'audio',
        durationSeconds,
      };
      onMessageSent(optimisticMessage);
      setReplyTo(null);

      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read voice recording'));
        reader.readAsDataURL(blob);
      });
      const comma = dataUrl.indexOf(',');
      if (comma < 0) throw new Error('Failed to encode voice recording');
      const audioDataUrl = `data:${normalizedMimeType};base64,${dataUrl.slice(comma + 1)}`;
      const {message} = await api.sendMessage(conversation.id, {
        audioDataUrl,
        replyToId: replyTo?.id,
        clientId: optimisticId,
        type: 'audio',
        durationSeconds,
      });
      onMessageSent(message);
      return true;
    } catch (err) {
      if (optimisticId) onOptimisticMessageDiscard(conversation.id, optimisticId);
      if (optimisticObjectUrl) URL.revokeObjectURL(optimisticObjectUrl);
      setError(err instanceof Error ? err.message : 'Could not send voice message');
      return false;
    } finally {
      setUploading(false);
    }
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
  const deleteFromMenu = async (message: Message, scope: 'me' | 'everyone') => {
    setContextMenu(null);
    setError(null);
    try {
      await api.deleteMessage(conversation.id, message.id, scope);
      onDeleteMessage(message.id, scope);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete message');
    }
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
              src={conversation.peer?.avatarUrl}
            />
            <div className="min-w-0">
              <div className="font-bold text-[15px] truncate">{conversation.name}</div>
              <div
                className={`text-xs truncate ${
                  someoneTyping
                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                    : 'text-slate-500 dark:text-slate-300/80'
                }`}
              >
                {statusLine}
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
                className="min-w-[42px] min-h-[42px] rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 transition"
                title={t.voiceCall}
                aria-label={t.voiceCall}
              >
                <Phone className="w-5 h-5" />
              </button>
              <button
                onClick={() => onCall('video')}
                disabled={isBlocked}
                className="min-w-[42px] min-h-[42px] rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 transition"
                title={t.videoCall}
                aria-label={t.videoCall}
              >
                <Video className="w-5 h-5" />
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
              size={64}
              isGroup={conversation.type === 'group'}
            />
            <p className="mt-4 text-sm font-semibold">{conversation.name}</p>
            <p className="mt-1 text-xs">{t.noChatsDesc}</p>
          </div>
        ) : (
          messages.map((msg) => {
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
                  className={`max-w-[85%] sm:max-w-[70%] shadow-sm ${
                    msg.type === 'audio' && msg.attachment?.kind === 'audio' && !msg.text && !quoted
                      ? 'rounded-[24px] px-2.5 py-2'
                      : 'rounded-[22px] px-4 py-2.5'
                  } ${
                    mine
                      ? `bg-[#1f2c56] text-white dark:bg-[#e8edf6] dark:text-[#141d3c] ${isRtl ? 'rounded-bl-[6px]' : 'rounded-br-[6px]'}`
                      : `bg-white text-[#141d3c] dark:bg-[#232d52] dark:text-white ${isRtl ? 'rounded-br-[6px]' : 'rounded-bl-[6px]'}`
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
                        {msg.callType === 'video' ? <Video className="h-5 w-5" /> : <Phone className="h-5 w-5" />}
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
                    <VoiceMessageBubble message={msg} />
                  ) : msg.attachment && (
                    <div className="mb-1.5">
                      {msg.attachment.kind === 'image' ? (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setLightboxUrl(safeUrl(msg.attachment!.url));
                          }}
                          className="block overflow-hidden rounded-2xl max-w-full"
                        >
                          <img
                            src={safeUrl(msg.attachment.url)}
                            alt={msg.attachment.name}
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

                  <div className={`mt-1 flex items-center justify-end gap-1 text-[10px] opacity-65 tabular-nums`}>
                    <span>{formatAppTime(msg.createdAt, lang)}</span>
                    {msg.editedAt && <span>{isRtl ? 'تم التعديل' : 'edited'}</span>}
                    {mine && (readByOther ? <CheckCheck className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />)}
                  </div>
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
        <div className="shrink-0 px-4 py-2 bg-white/90 dark:bg-[#1a2240] border-t border-black/5 dark:border-white/10 flex items-center justify-between gap-2 text-xs">
          {error ? (
            <span className="text-rose-600 dark:text-rose-400 font-medium">{error}</span>
          ) : (
            <div className="min-w-0 truncate">
              <span className="font-semibold opacity-70">{editTarget ? (isRtl ? 'تعديل الرسالة: ' : 'Editing: ') : `${t.reply}: `}</span>
              <span>{editTarget?.text || replyTo?.text || replyTo?.attachment?.name}</span>
            </div>
          )}
          <button
            onClick={() => {
              setReplyTo(null);
              setEditTarget(null);
              setError(null);
            }}
            className="p-1.5 rounded-2xl hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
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

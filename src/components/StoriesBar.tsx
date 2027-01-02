import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Album, Camera, ChevronLeft, ChevronRight, Eye, ImagePlus, Layout, Mic, MoreVertical, Music2, Pause, Play, Plus, Send, Trash2, Type, Volume2, X} from 'lucide-react';
import {api} from '../api';
import {formatAppDateTime, formatAppTime, type TranslationKeys} from '../i18n';
import type {Conversation, PublicUser, Story} from '../types';
import {Avatar} from './Avatar';
import {safeUrl} from '../utils/share';

interface StoriesBarProps {
  stories: Story[];
  currentUser: PublicUser;
  lang: string;
  isRtl: boolean;
  t: TranslationKeys;
  onStoriesChanged: () => void;
  onStoryDeleted: (storyId: string) => void;
  onStoryDeleteFailed: (story: Story) => void;
  onStoryPublishing: (story: Story) => void;
  onStoryPublished: (optimisticId: string, story: Story) => void;
  onStoryPublishFailed: (optimisticId: string) => void;
  onReplySent: (conversation: Conversation) => void;
  onOpenProfile: (user: PublicUser) => void;
}

const MAX_STORY_MEDIA_BYTES = 5 * 1024 * 1024;
const MAX_STORY_VIDEO_BYTES = 50 * 1024 * 1024;
const TEXT_BACKGROUNDS = [
  'linear-gradient(135deg,#673de6,#c026d3)',
  'linear-gradient(135deg,#ec4899,#f97316)',
  'linear-gradient(135deg,#0f766e,#22c55e)',
  'linear-gradient(135deg,#1d4ed8,#06b6d4)',
  'linear-gradient(135deg,#111827,#4b5563)',
  'linear-gradient(135deg,#b45309,#facc15)',
];
type StoryMode = 'photo' | 'text';
type TextStyle = 'sans' | 'serif';
type PickerTab = 'media' | 'albums';

function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected image'));
    reader.readAsDataURL(file);
  });
}

async function compressStoryImage(file: File): Promise<string> {
  const image = await createImageBitmap(file);
  try {
    for (const maxDimension of [1080, 900, 720, 540, 420]) {
      const scale = Math.min(1, maxDimension / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Could not prepare story photo');
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.82, 0.68, 0.54]) {
        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob((result) => result ? resolve(result) : reject(new Error('Could not compress story photo')), 'image/jpeg', quality);
        });
        if (blob.size <= 120 * 1024) {
          return await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Could not read compressed story photo'));
            reader.readAsDataURL(blob);
          });
        }
      }
    }
    throw new Error('Could not compress story photo below 120 KB');
  } finally {
    image.close();
  }
}

async function createCollage(files: File[]): Promise<File> {
  const selected = files.slice(0, 3);
  const images = await Promise.all(selected.map((file) => createImageBitmap(file)));
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not prepare collage');
  context.fillStyle = '#141d3c';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const gap = 8;
  const tileHeight = (canvas.height - gap * (images.length - 1)) / images.length;
  images.forEach((image, index) => {
    const scale = Math.max(canvas.width / image.width, tileHeight / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    context.save();
    context.beginPath();
    context.rect(0, index * (tileHeight + gap), canvas.width, tileHeight);
    context.clip();
    context.drawImage(image, (canvas.width - width) / 2, index * (tileHeight + gap) + (tileHeight - height) / 2, width, height);
    context.restore();
    image.close();
  });
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => result ? resolve(result) : reject(new Error('Could not export collage')), 'image/jpeg', 0.88));
  return new File([blob], 'corben-story-collage.jpg', {type: 'image/jpeg'});
}

export const StoriesBar = React.memo(({stories, currentUser, lang, isRtl, t, onStoriesChanged, onStoryDeleted, onStoryDeleteFailed, onStoryPublishing, onStoryPublished, onStoryPublishFailed, onReplySent, onOpenProfile}: StoriesBarProps) => {
  const [composerOpen, setComposerOpen] = useState(false);
  const [viewer, setViewer] = useState<{items: Story[]; index: number} | null>(null);
  const [storyMenuOpen, setStoryMenuOpen] = useState(false);
  const [mode, setMode] = useState<StoryMode>('photo');
  const [text, setText] = useState('');
  const [image, setImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [musicPreview, setMusicPreview] = useState<string | null>(null);
  const [voicePreview, setVoicePreview] = useState<string | null>(null);
  const [music, setMusic] = useState<File | null>(null);
  const [voice, setVoice] = useState<File | null>(null);
  const [recording, setRecording] = useState(false);
  const [pickerTab, setPickerTab] = useState<PickerTab>('media');
  const [studioOpen, setStudioOpen] = useState(false);
  const [layoutCount, setLayoutCount] = useState<2 | 3 | null>(null);
  const [layoutPickerOpen, setLayoutPickerOpen] = useState(false);
  const [videoMuted, setVideoMuted] = useState(true);
  const [background, setBackground] = useState(TEXT_BACKGROUNDS[0]);
  const [fontStyle, setFontStyle] = useState<TextStyle>('sans');
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [mediaDuration, setMediaDuration] = useState(20_000);
  const [storyImageErrorId, setStoryImageErrorId] = useState<string | null>(null);
  const [mediaScale, setMediaScale] = useState(1);
  const [mediaFit, setMediaFit] = useState<'contain' | 'cover'>('contain');
  const [deletingStory, setDeletingStory] = useState(false);
  const [error, setError] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('environment');
  const [cameraRecording, setCameraRecording] = useState(false);
  const [reply, setReply] = useState('');
  const [viewersOpen, setViewersOpen] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const musicRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const recorderTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const storyVideoRef = useRef<HTMLVideoElement>(null);
  const storyAudioRef = useRef<HTMLAudioElement>(null);
  const cameraVideoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraRecorderRef = useRef<MediaRecorder | null>(null);
  const cameraChunksRef = useRef<BlobPart[]>([]);
  const cameraCancelRecordingRef = useRef(false);

  const owners = useMemo(() => {
    const grouped = new Map<string, Story[]>();
    for (const story of stories) grouped.set(story.userId, [...(grouped.get(story.userId) || []), story]);
    return Array.from(grouped.values()).map((items) => items.sort((a, b) => a.createdAt - b.createdAt));
  }, [stories]);
  const ownStories = owners.find((items) => items[0]?.userId === currentUser.id && items.some((item) => item.expiresAt > Date.now()));
  const selectedRef = viewer?.items[viewer.index];
  const selected = selectedRef ? stories.find((story) => story.id === selectedRef.id) || selectedRef : null;
  const durationMs = selected?.attachment?.kind === 'video' ? mediaDuration : selected?.attachment || selected?.audioAttachment ? 7000 : 5000;
  const durationLabel = `${Math.floor(mediaDuration / 60_000)}:${String(Math.floor(mediaDuration / 1000) % 60).padStart(2, '0')}`;

  const showStory = (items: Story[], index: number) => {
    const story = items[index];
    if (!story) return;
    setError('');
    setStoryImageErrorId(null);
    setStoryMenuOpen(false);
    setProgress(0);
    setPaused(false);
    setViewersOpen(false);
    setViewer({items, index});
    void api.viewStory(story.id).then(onStoriesChanged).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Could not record story view');
    });
  };

  const moveStory = (direction: -1 | 1) => {
    if (!viewer) return;
    const next = viewer.index + direction;
    if (next < 0 || next >= viewer.items.length) {
      setViewer(null);
      return;
    }
    showStory(viewer.items, next);
  };

  useEffect(() => {
    if (!selected || paused || viewersOpen) return;
    const started = Date.now() - progress * durationMs;
    const interval = setInterval(() => {
      const current = Math.min(1, (Date.now() - started) / durationMs);
      setProgress(current);
      if (current >= 1) moveStory(1);
    }, 60);
    const expiresIn = Math.max(0, selected.expiresAt - Date.now());
    const expiration = setTimeout(() => setViewer(null), expiresIn);
    return () => {
      clearInterval(interval);
      clearTimeout(expiration);
    };
  }, [selected?.id, selected?.expiresAt, durationMs, paused, viewersOpen]);

  useEffect(() => {
    if (paused || viewersOpen) {
      storyVideoRef.current?.pause();
      storyAudioRef.current?.pause();
    } else {
      void storyVideoRef.current?.play().catch(() => undefined);
      void storyAudioRef.current?.play().catch(() => undefined);
    }
  }, [selected?.id, paused, viewersOpen]);

  useEffect(() => {
    if (!image) {
      setImagePreview(null);
      return;
    }
    const previewUrl = URL.createObjectURL(image);
    setImagePreview(previewUrl);
    return () => {
      URL.revokeObjectURL(previewUrl);
    };
  }, [image]);

  useEffect(() => {
    if (!music) {
      setMusicPreview(null);
      return;
    }
    const url = URL.createObjectURL(music);
    setMusicPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [music]);

  useEffect(() => {
    if (!voice) {
      setVoicePreview(null);
      return;
    }
    const url = URL.createObjectURL(voice);
    setVoicePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [voice]);

  useEffect(() => () => {
    if (recorderTimeoutRef.current) clearTimeout(recorderTimeoutRef.current);
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    voiceStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraRecorderRef.current?.state === 'recording' && cameraRecorderRef.current.stop();
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  useEffect(() => {
    if (cameraVideoRef.current && cameraStreamRef.current) {
      cameraVideoRef.current.srcObject = cameraStreamRef.current;
      void cameraVideoRef.current.play().catch(() => undefined);
    }
  }, [cameraOpen]);

  const stopCamera = () => {
    cameraCancelRecordingRef.current = true;
    if (cameraRecorderRef.current?.state === 'recording') {
      cameraCancelRecordingRef.current = true;
      cameraRecorderRef.current.stop();
    }
    cameraRecorderRef.current = null;
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraStreamRef.current = null;
    if (cameraVideoRef.current) cameraVideoRef.current.srcObject = null;
    setCameraRecording(false);
    setCameraOpen(false);
  };

  const openCamera = async () => {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      cameraRef.current?.click();
      return;
    }
    try {
      cameraStreamRef.current = await navigator.mediaDevices.getUserMedia({
        video: {facingMode: cameraFacing},
        audio: true,
      });
      setCameraOpen(true);
    } catch (cameraError) {
      setError(cameraError instanceof Error ? cameraError.message : (isRtl ? 'تعذر الوصول إلى الكاميرا، افتح المعرض.' : 'Camera unavailable; choose a file instead.'));
      cameraRef.current?.click();
    }
  };

  const switchCameraFacing = async () => {
    const next = cameraFacing === 'user' ? 'environment' : 'user';
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({video: {facingMode: next}, audio: true});
      const previous = cameraStreamRef.current;
      if (cameraRecorderRef.current?.state === 'recording') cameraRecorderRef.current.stop();
      cameraRecorderRef.current = null;
      previous?.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = nextStream;
      setCameraFacing(next);
      setCameraRecording(false);
      if (cameraVideoRef.current) {
        cameraVideoRef.current.srcObject = nextStream;
        void cameraVideoRef.current.play().catch(() => undefined);
      }
    } catch (cameraError) {
      setError(cameraError instanceof Error ? cameraError.message : 'Could not switch camera');
    }
  };

  const captureCameraPhoto = async () => {
    const video = cameraVideoRef.current;
    if (!video?.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) {
      setError('Could not capture photo');
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob || blob.size > MAX_STORY_MEDIA_BYTES) {
      setError(isRtl ? 'الصورة أكبر من ٥ ميغابايت' : 'Photo exceeds 5 MB');
      return;
    }
    setImage(new File([blob], 'corben-camera-photo.jpg', {type: 'image/jpeg'}));
    setMediaScale(1);
    setMediaFit('contain');
    setVoice(null);
    setMode('photo');
    stopCamera();
  };

  const toggleCameraVideoRecording = () => {
    const stream = cameraStreamRef.current;
    if (!stream) return;
    const activeRecorder = cameraRecorderRef.current;
    if (activeRecorder?.state === 'recording') {
      cameraCancelRecordingRef.current = false;
      activeRecorder.stop();
      stream.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
      setCameraRecording(false);
      setCameraOpen(false);
      return;
    }
    try {
      const options = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
        ? {mimeType: 'video/webm;codecs=vp8,opus'}
        : undefined;
      const recorder = new MediaRecorder(stream, options);
      cameraChunksRef.current = [];
      cameraCancelRecordingRef.current = false;
      recorder.ondataavailable = (event) => {
        if (event.data.size) cameraChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(cameraChunksRef.current, {type: recorder.mimeType || 'video/webm'});
        cameraChunksRef.current = [];
        if (!cameraCancelRecordingRef.current) {
          if (blob.size > MAX_STORY_VIDEO_BYTES) {
            setError(t.videoTooLarge);
          } else if (blob.size) {
            setImage(new File([blob], 'corben-camera-video.webm', {type: blob.type}));
            setMediaScale(1);
            setMediaFit('contain');
            setVoice(null);
            setMode('photo');
          }
        }
      };
      recorder.start();
      cameraRecorderRef.current = recorder;
      setCameraRecording(true);
    } catch (cameraError) {
      setError(cameraError instanceof Error ? cameraError.message : 'Could not record video');
    }
  };

  const toggleVoiceRecording = async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      voiceStreamRef.current?.getTracks().forEach((track) => track.stop());
      voiceStreamRef.current = null;
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      voiceStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onstop = () => {
        const type = recorder.mimeType.split(';')[0] || 'audio/webm';
        const blob = new Blob(chunks, {type});
        if (blob.size > MAX_STORY_MEDIA_BYTES) {
          setError(isRtl ? 'التسجيل أكبر من ٥ ميغابايت' : 'Recording exceeds 5 MB');
          return;
        }
        setVoice(new File([blob], 'corben-voice-story.webm', {type}));
        setMusic(null);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setError('');
      recorderTimeoutRef.current = setTimeout(() => {
        if (recorder.state === 'recording') {
          recorder.stop();
          setRecording(false);
          stream.getTracks().forEach((track) => track.stop());
        }
      }, 60_000);
    } catch (err) {
      setError(err instanceof Error ? err.message : (isRtl ? 'تعذر الوصول إلى الميكروفون' : 'Microphone access failed'));
    }
  };

  const pickMedia = async (files: FileList | null) => {
    if (!files?.length) return;
    const selectedFiles = Array.from(files);
    const first = selectedFiles[0];
    const isAllowedVideo = (file: File) =>
      file.type === 'video/mp4' || file.type === 'video/webm' || file.type === 'video/quicktime';
    const valid = (file: File) =>
      (file.type.startsWith('image/') && file.size <= MAX_STORY_MEDIA_BYTES) ||
      (isAllowedVideo(file) && file.size <= MAX_STORY_VIDEO_BYTES);
    if (selectedFiles.some((file) => !valid(file))) {
      setError(t.storyMediaTooLarge);
      return;
    }
    try {
      const selectedImages = selectedFiles.filter((file) => file.type.startsWith('image/')).slice(0, layoutCount || 1);
      if (layoutCount && selectedImages.length !== layoutCount) {
        setError(isRtl ? 'يتطلب التخطيط صورتين أو ثلاث صور' : 'Choose two or three images for a collage');
        return;
      }
      const storyFile = layoutCount ? await createCollage(selectedImages) : first;
      setImage(storyFile);
      setMediaScale(1);
      setMediaFit('contain');
      setVoice(null);
      setMode('photo');
      setLayoutCount(null);
      setLayoutPickerOpen(false);
      setError('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not prepare the selected media');
    }
    if (fileRef.current) fileRef.current.value = '';
    if (cameraRef.current) cameraRef.current.value = '';
  };

  const pickMusic = async (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('audio/') || file.size > MAX_STORY_MEDIA_BYTES) {
      setError(isRtl ? 'اختر ملفاً صوتياً حتى ٥ ميغابايت' : 'Choose an audio file up to 5 MB');
      return;
    }
    setMusic(file);
    setVoice(null);
    setError('');
  };

  const createStory = async () => {
    const caption = text.trim();
    if ((!caption && (mode === 'text' || (!image && !voice))) || (mode === 'photo' && !image && !voice) || busy) return;
    const clientId = crypto.randomUUID();
    const createdAt = Date.now();
    const attachmentKind = image?.type.startsWith('video/') ? 'video' : 'image';
    const optimisticStory: Story = {
      id: `optimistic-${clientId}`,
      clientId,
      userId: currentUser.id,
      user: currentUser,
      text: caption,
      attachment: image && imagePreview ? {
        id: `optimistic-${clientId}`,
        name: image.name,
        mimeType: image.type,
        size: image.size,
        url: imagePreview,
        kind: attachmentKind,
      } : undefined,
      audioAttachment: (music || voice) && (musicPreview || voicePreview) ? {
        id: `optimistic-audio-${clientId}`,
        name: (music || voice)!.name,
        mimeType: (music || voice)!.type || 'audio/webm',
        size: (music || voice)!.size,
        url: (musicPreview || voicePreview)!,
        kind: 'audio',
      } : undefined,
      createdAt,
      expiresAt: createdAt + 24 * 60 * 60 * 1000,
      viewerCount: 0,
      viewedByMe: false,
      viewers: [],
      background: mode === 'text' ? background : undefined,
      fontStyle: mode === 'text' ? fontStyle : undefined,
      scale: image ? mediaScale : undefined,
      fit: image ? mediaFit : undefined,
    };
    onStoryPublishing(optimisticStory);
    setBusy(true);
    setError('');
    try {
      let attachmentId: string | undefined;
      let imageDataUrl: string | undefined;
      if (mode === 'photo' && image) {
        if (image.type.startsWith('image/')) {
          imageDataUrl = await compressStoryImage(image);
        } else {
          const upload = await api.uploadStoryVideoDirect(image);
          attachmentId = upload.id;
        }
      }
      const soundtrack = music || voice;
      let audioAttachmentId: string | undefined;
      if (soundtrack) {
        const base64 = (await readImage(soundtrack)).split(',')[1] || '';
        const upload = await api.uploadFile(soundtrack.name, soundtrack.type || 'audio/webm', base64);
        audioAttachmentId = upload.id;
      }
      const {story: createdStory} = await api.createStory({
        clientId,
        text: caption || undefined,
        attachmentId,
        imageDataUrl,
        audioAttachmentId,
        background: mode === 'text' ? background : undefined,
        fontStyle: mode === 'text' ? fontStyle : undefined,
        scale: image ? mediaScale : undefined,
        fit: image ? mediaFit : undefined,
      });
      onStoryPublished(optimisticStory.id, createdStory);
      setText('');
      setImage(null);
      setMediaScale(1);
      setMediaFit('contain');
      setMusic(null);
      setVoice(null);
      setLayoutCount(null);
      stopCamera();
      setComposerOpen(false);
      onStoriesChanged();
    } catch (err) {
      onStoryPublishFailed(optimisticStory.id);
      setError(err instanceof Error ? err.message : 'Could not create status');
    } finally {
      setBusy(false);
    }
  };

  const sendReply = async () => {
    if (!selected || !reply.trim() || sendingReply) return;
    setSendingReply(true);
    setError('');
    try {
      const {conversation} = await api.replyToStory(selected.userId, reply.trim());
      setReply('');
      setViewer(null);
      onReplySent(conversation);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reply');
    } finally {
      setSendingReply(false);
    }
  };
  const storyImageUrl = (url: string) =>
    url.startsWith('data:image/jpeg;base64,') ? url : safeUrl(url);
  const deleteSelectedStory = async () => {
    if (!selected || selected.userId !== currentUser.id || !viewer || deletingStory) return;
    const storyToDelete = selected;
    const remainingItems = viewer.items.filter((story) => story.id !== storyToDelete.id);
    const nextIndex = Math.min(viewer.index, remainingItems.length - 1);
    onStoryDeleted(storyToDelete.id);
    setStoryMenuOpen(false);
    setDeletingStory(true);
    setError('');
    if (remainingItems.length) {
      showStory(remainingItems, nextIndex);
    } else {
      setViewer(null);
      setProgress(0);
    }
    try {
      await api.deleteStory(storyToDelete.id);
    } catch (err) {
      onStoryDeleteFailed(storyToDelete);
      setError(err instanceof Error ? err.message : 'Could not delete story');
      setViewer(viewer);
      setPaused(true);
    } finally {
      setDeletingStory(false);
    }
  };

  return (
    <>
      <div className="corben-list-scroll flex gap-4 overflow-x-auto corben-scroll px-4 py-4 border-b border-black/5 dark:border-white/10">
        <div className="relative w-[72px] shrink-0 flex flex-col items-center gap-1.5">
          <button type="button" onClick={() => ownStories && showStory(ownStories, 0)} aria-label={isRtl ? 'عرض Moment' : 'View my Moment'} className={`relative rounded-full transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-[1.04] active:scale-[0.95] ${ownStories ? 'bg-gradient-to-tr from-amber-400 via-fuchsia-500 to-violet-600 p-[3px]' : ''}`}>
            <span className={`block rounded-full ${ownStories ? 'bg-[#edf0f6] p-[2px] dark:bg-[#151c38]' : ''}`}>
              <Avatar name={currentUser.displayName} color={currentUser.avatarColor} size={58} src={currentUser.avatarUrl} />
            </span>
          </button>
          <button type="button" onClick={() => { setError(''); setMode('photo'); setImage(null); setMediaScale(1); setMediaFit('contain'); setMusic(null); setVoice(null); setText(''); setStudioOpen(false); setComposerOpen(true); }} style={{background: 'linear-gradient(135deg, #dce2ee, #9aa5b8)'}} className="absolute top-[42px] start-[42px] z-10 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white text-[#fff] shadow-[0_2px_8px_rgba(20,29,60,0.28)] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-110 active:scale-90 dark:border-[#151c38]" aria-label={isRtl ? 'إضافة Moment' : 'Add Moment'}>
            <Plus className="w-4 h-4" />
          </button>
          <span className="max-w-full truncate text-[11px] font-medium">Moment</span>
        </div>
        {owners.filter((items) => items[0]?.userId !== currentUser.id).map((items) => {
          const story = items[items.length - 1];
          const viewed = items.every((item) => item.viewedByMe);
          return (
            <button key={story.userId} type="button" onClick={() => showStory(items, 0)} className="w-[72px] shrink-0 flex flex-col items-center gap-1.5 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-[1.04] active:scale-[0.95]">
              <span className={`rounded-full p-[3px] transition-opacity duration-200 ${viewed ? 'bg-slate-300 dark:bg-white/25' : 'bg-gradient-to-tr from-amber-400 via-fuchsia-500 to-violet-600'}`}>
                <span className="block rounded-full bg-[#edf0f6] dark:bg-[#151c38] p-[2px]">
                  <Avatar name={story.user.displayName} color={story.user.avatarColor} size={58} src={story.user.avatarUrl} />
                </span>
              </span>
              <span className="max-w-full truncate text-[11px] font-medium">{story.user.displayName}</span>
            </button>
          );
        })}
      </div>

      {composerOpen && (
        <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-[#10182f]/55 p-0 backdrop-blur-md transition-opacity duration-200 sm:p-5" onClick={() => { stopCamera(); setComposerOpen(false); }}>
          <section className="corben-sheet-panel w-full max-w-xl max-h-[94vh] overflow-y-auto corben-scroll rounded-t-[22px] sm:rounded-[22px] border border-white/70 bg-[#edf0f6]/95 text-[#141d3c] shadow-[0_28px_90px_rgba(10,18,42,.38)] dark:border-white/15 dark:bg-[#141d3c]/95 dark:text-white pb-safe" onClick={(event) => event.stopPropagation()}>
            <div className="mx-auto mt-2.5 h-1.5 w-11 rounded-full bg-[#1f2c56]/15 dark:bg-white/20 sm:hidden" />
            <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-[#1f2c56]/10 bg-[#edf0f6]/90 p-3.5 backdrop-blur-xl dark:border-white/10 dark:bg-[#141d3c]/90">
              <button type="button" onClick={() => { stopCamera(); setComposerOpen(false); }} aria-label={t.close} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/80 bg-white/70 shadow-sm transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-105 active:scale-95 dark:border-white/10 dark:bg-white/5"><X className="h-5 w-5" /></button>
              <div className="mx-auto flex rounded-full border border-white/80 bg-white/60 p-1 shadow-inner dark:border-white/10 dark:bg-black/15">
                {([
                  {id: 'media', label: isRtl ? 'الصور والفيديو' : 'Photos & Videos'},
                  {id: 'albums', label: isRtl ? 'الألبومات' : 'Albums'},
                ] as const).map(({id, label}) => <button key={id} type="button" onClick={() => { setPickerTab(id); setStudioOpen(false); }} className={`rounded-full px-3 py-2 text-xs font-bold transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] sm:px-4 ${pickerTab === id ? 'corben-metal-btn' : 'opacity-60 hover:opacity-100'}`}>{label}</button>)}
              </div>
              <div className="w-10 shrink-0" />
            </header>

            <div className="space-y-5 p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <div><p className="text-[10px] font-bold uppercase tracking-[.22em] text-[#687693]">CORBEN MOMENT</p><h2 className="mt-1 text-xl font-bold">{studioOpen ? (isRtl ? 'استوديو النص' : 'Text Moment studio') : (isRtl ? 'إنشاء Moment' : 'Create a Moment')}</h2></div>
                {(image || voice || music) && <button type="button" onClick={() => { setImage(null); setVoice(null); setMusic(null); }} className="text-xs font-semibold opacity-60 underline transition-opacity hover:opacity-100">{isRtl ? 'مسح التحديد' : 'Clear selection'}</button>}
              </div>

              <div className="grid grid-cols-4 gap-2.5">
                {([
                  {icon: Type, title: 'Aa', label: isRtl ? 'نص' : 'Text', action: () => { setMode('text'); setImage(null); setVoice(null); setStudioOpen(true); }},
                  {icon: Music2, title: '', label: isRtl ? 'موسيقى' : 'Music', action: () => musicRef.current?.click()},
                  {icon: Layout, title: '', label: isRtl ? 'تخطيط' : 'Layout', action: () => setLayoutPickerOpen((open) => !open)},
                  {icon: Mic, title: '', label: recording ? (isRtl ? 'إيقاف' : 'Stop') : (isRtl ? 'صوت' : 'Voice'), action: () => void toggleVoiceRecording()},
                ]).map(({icon: Icon, title, label, action}) => <button key={label} type="button" onClick={action} className="group flex flex-col items-center gap-1.5 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95">
                  <span className={`flex h-[58px] w-[58px] items-center justify-center rounded-2xl border border-white/80 bg-white/65 shadow-[0_8px_20px_rgba(20,29,60,.08)] backdrop-blur-lg transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-0.5 group-hover:shadow-md dark:border-white/10 dark:bg-white/[0.06] ${recording && label.includes('Stop') ? 'ring-2 ring-[#9aa5b8]' : ''}`}>
                    {title ? <span className="text-xl font-bold">{title}</span> : <Icon className={`h-5 w-5 ${recording && Icon === Mic ? 'animate-pulse' : ''}`} />}
                  </span><span className="text-[10px] font-semibold">{label}</span>
                </button>)}
              </div>
              {layoutPickerOpen && <div className="corben-menu-panel grid grid-cols-2 gap-2 rounded-2xl border border-[#9aa5b8]/35 bg-white/55 p-2 backdrop-blur-lg dark:bg-white/[0.04]">
                {([2, 3] as const).map((count) => <button key={count} type="button" onClick={() => { setLayoutCount(count); if (fileRef.current) fileRef.current.multiple = true; fileRef.current?.click(); }} className="rounded-2xl border border-white/80 bg-white/75 px-3 py-3 text-sm font-bold shadow-sm transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 active:scale-95 dark:border-white/10 dark:bg-white/[0.06]">{count} {isRtl ? 'صور' : 'photos'}</button>)}
              </div>}
              {recording && <div className="flex items-center justify-center gap-1 rounded-2xl border border-[#9aa5b8]/40 bg-white/45 py-3 dark:bg-white/[0.04]" aria-label={isRtl ? 'جارٍ تسجيل الصوت' : 'Recording voice Moment'}>{Array.from({length: 32}, (_, index) => <span key={index} className="w-1 rounded-full bg-[#1f2c56] dark:bg-slate-200 animate-pulse" style={{height: `${8 + ((index * 17) % 22)}px`, animationDelay: `${index * 22}ms`}} />)}</div>}
              {voice && <div className="flex items-center gap-2 rounded-2xl border border-[#1f2c56]/10 bg-white/60 p-3 text-sm dark:border-white/10 dark:bg-white/[0.04]"><Mic className="h-4 w-4" /><span className="min-w-0 flex-1 truncate">{voice.name}</span><audio controls src={voicePreview || undefined} className="h-9 max-w-36" /></div>}

              <input ref={fileRef} type="file" accept="image/*,video/mp4,video/webm,video/quicktime" multiple={Boolean(layoutCount)} className="hidden" onChange={(event) => void pickMedia(event.target.files)} />
              <input ref={cameraRef} type="file" accept="image/*,video/mp4,video/webm,video/quicktime" capture="environment" className="hidden" onChange={(event) => void pickMedia(event.target.files)} />
              <input ref={musicRef} type="file" accept="audio/*" className="hidden" onChange={(event) => void pickMusic(event.target.files?.[0] || null)} />

              {studioOpen ? (
                <div className="space-y-3">
                  <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-[24px] border border-white/50 p-8 text-white shadow-inner" style={{background}}>
                    <textarea autoFocus value={text} onChange={(event) => setText(event.target.value.slice(0, 500))} maxLength={500} placeholder={isRtl ? 'اكتب حالتك...' : 'Write your story…'} rows={4} className={`w-full resize-none bg-transparent text-center text-2xl font-bold leading-relaxed text-white outline-none placeholder:text-white/70 ${fontStyle === 'serif' ? 'font-serif' : 'font-sans'}`} />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex gap-2">{TEXT_BACKGROUNDS.map((color) => <button key={color} type="button" onClick={() => setBackground(color)} aria-label={isRtl ? 'اختر خلفية' : 'Choose background'} className={`h-8 w-8 rounded-full ring-offset-2 ring-offset-[#edf0f6] dark:ring-offset-[#141d3c] ${background === color ? 'ring-2 ring-[#9aa5b8]' : ''}`} style={{background: color}} />)}</div>
                    <button type="button" onClick={() => setFontStyle((style) => style === 'sans' ? 'serif' : 'sans')} className="flex items-center gap-2 rounded-2xl border border-white/70 bg-white/65 px-3 py-2 text-sm shadow-sm dark:border-white/10 dark:bg-white/5"><Type className="h-4 w-4" />{fontStyle === 'sans' ? 'Sans' : 'Serif'}</button>
                  </div>
                </div>
              ) : pickerTab === 'albums' ? (
                <div className="grid grid-cols-3 gap-2.5">
                  {TEXT_BACKGROUNDS.map((color, index) => <button key={color} type="button" onClick={() => { setBackground(color); setMode('text'); setImage(null); setVoice(null); setStudioOpen(true); setText(''); }} style={{background: color}} className="relative flex aspect-[4/5] items-end overflow-hidden rounded-2xl border border-white/60 p-3 text-start text-xs font-bold text-white shadow-md transition-transform hover:scale-[1.02]"><span>{isRtl ? `قالب ${index + 1}` : `CORBEN template ${index + 1}`}</span><span className="absolute end-2 top-2 rounded-full bg-white/20 px-2 py-1 text-[9px] backdrop-blur">{isRtl ? 'نص' : 'Text'}</span></button>)}
                  <button type="button" onClick={() => { setLayoutCount(null); if (fileRef.current) fileRef.current.multiple = false; fileRef.current?.click(); }} className="flex aspect-[4/5] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[#9aa5b8] bg-white/45 text-center text-xs font-semibold dark:bg-white/[0.04]"><Album className="h-6 w-6" />{isRtl ? 'استعراض الوسائط' : 'Browse media'}</button>
                </div>
              ) : (
                <>
                  {imagePreview && <div className="relative aspect-[4/3] overflow-hidden rounded-[24px] border border-white/70 bg-[#141d3c] shadow-inner">{image?.type.startsWith('video/') ? <video src={imagePreview} onLoadedMetadata={(event) => setMediaDuration(Math.min(60_000, Math.max(5_000, event.currentTarget.duration * 1000)))} style={{objectFit: mediaFit, transform: `scale(${mediaScale})`}} className="h-full w-full transition-transform duration-150" controls playsInline /> : <img src={imagePreview} alt={isRtl ? 'معاينة الحالة' : 'Story preview'} style={{objectFit: mediaFit, transform: `scale(${mediaScale})`}} className="h-full w-full transition-transform duration-150" />}
                    <span className="absolute end-3 top-3 rounded-full border border-white/70 bg-[#141d3c]/55 px-3 py-1 text-[10px] font-semibold text-white backdrop-blur">{image?.type.startsWith('video/') ? `${durationLabel} · ${isRtl ? 'فيديو' : 'VIDEO'}` : (isRtl ? 'معاينة' : 'PREVIEW')}</span>
                    <div className="absolute inset-x-3 bottom-3 flex items-center gap-2 rounded-full border border-white/15 bg-[#111827]/65 p-1.5 text-white shadow-lg backdrop-blur-xl">
                      <input value={text} onChange={(event) => setText(event.target.value.slice(0, 500))} maxLength={500} placeholder={isRtl ? 'أضف تعليقاً...' : 'Add a caption...'} className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-white outline-none placeholder:text-white/65" />
                      <button type="button" disabled={busy || recording} onClick={() => void createStory()} aria-label={isRtl ? 'نشر الحالة' : 'Share story'} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-slate-900 transition-[transform,opacity] duration-150 hover:scale-105 disabled:opacity-50">
                        <Send className="h-4 w-4" />
                      </button>
                    </div>
                  </div>}
                  {imagePreview && (
                    <div className="space-y-3 rounded-2xl border border-white/70 bg-white/55 p-3 dark:border-white/10 dark:bg-white/[0.04]">
                      <label className="flex items-center gap-3 text-xs font-semibold">
                        <span className="shrink-0">{isRtl ? 'التكبير' : 'Zoom'}</span>
                        <input type="range" min="1" max="2.5" step="0.1" value={mediaScale} onChange={(event) => setMediaScale(Number(event.target.value))} className="min-w-0 flex-1 accent-[#1f2c56]" aria-label={isRtl ? 'تكبير الوسائط' : 'Media zoom'} />
                        <span className="w-10 text-end tabular-nums">{mediaScale.toFixed(1)}x</span>
                      </label>
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="font-semibold">{isRtl ? 'الإطار' : 'Framing'}</span>
                        <div className="flex rounded-full border border-[#1f2c56]/10 bg-white/70 p-1 dark:border-white/10 dark:bg-black/15">
                          {(['contain', 'cover'] as const).map((fit) => (
                            <button key={fit} type="button" onClick={() => setMediaFit(fit)} aria-pressed={mediaFit === fit} className={`rounded-full px-3 py-1.5 font-semibold transition-[transform,opacity] duration-[160ms] ${mediaFit === fit ? 'bg-[#1f2c56] text-white dark:bg-white/20' : 'opacity-65 hover:opacity-100'}`}>
                              {fit === 'contain' ? (isRtl ? 'احتواء' : 'Fit') : (isRtl ? 'ملء' : 'Fill')}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                  {!image && <div className="grid grid-cols-3 gap-2.5">
                    <button type="button" onClick={() => void openCamera()} className="flex aspect-square flex-col items-center justify-center gap-2 rounded-2xl border border-white/80 bg-gradient-to-br from-white/90 to-[#dce2ee]/75 text-xs font-bold shadow-sm transition-transform hover:scale-[1.02] dark:border-white/10 dark:from-white/[0.08] dark:to-white/[0.02]"><Camera className="h-6 w-6" />{isRtl ? 'كاميرا' : 'Camera'}</button>
                    <button type="button" onClick={() => { setLayoutCount(null); if (fileRef.current) fileRef.current.multiple = false; fileRef.current?.click(); }} className="flex aspect-square flex-col items-center justify-center gap-2 rounded-2xl border border-white/80 bg-white/55 text-xs font-semibold shadow-sm transition-transform hover:scale-[1.02] dark:border-white/10 dark:bg-white/[0.04]"><ImagePlus className="h-6 w-6" />{isRtl ? 'المعرض' : 'Gallery'}</button>
                    <button type="button" onClick={() => { setMode('text'); setStudioOpen(true); }} style={{background: TEXT_BACKGROUNDS[2]}} className="relative flex aspect-square flex-col items-center justify-center gap-1 overflow-hidden rounded-2xl border border-white/50 text-xs font-bold text-white shadow-sm transition-transform hover:scale-[1.02]"><span className="text-2xl">Aa</span><span>{isRtl ? 'قالب نصي' : 'Text template'}</span></button>
                  </div>}
                  {!imagePreview && <textarea value={text} onChange={(event) => setText(event.target.value.slice(0, 500))} maxLength={500} placeholder={isRtl ? 'أضف تعليقاً...' : 'Add a caption…'} rows={2} className="w-full rounded-2xl border border-white/70 bg-white/70 p-3.5 text-sm outline-none resize-none dark:border-white/10 dark:bg-white/[0.05]" />}
                  {music && <div className="flex items-center gap-2 rounded-2xl border border-white/70 bg-white/55 px-3 py-2 text-xs dark:border-white/10 dark:bg-white/[0.04]"><Music2 className="h-4 w-4" /><span className="min-w-0 flex-1 truncate">{music.name}</span><audio controls src={musicPreview || undefined} className="h-8 max-w-28" /><button type="button" onClick={() => setMusic(null)} aria-label={isRtl ? 'إزالة الموسيقى' : 'Remove music'}><X className="h-4 w-4" /></button></div>}
                </>
              )}
              {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-300">{error}</p>}
              {!imagePreview && <button type="button" disabled={busy || recording || (!text.trim() && !image && !voice)} onClick={() => void createStory()} className="corben-metal-btn w-full min-h-12 rounded-2xl font-bold disabled:opacity-50">
                {busy ? (isRtl ? 'جارٍ النشر...' : 'Sharing…') : (isRtl ? 'مشاركة Moment' : 'Share Moment')}
              </button>}
            </div>
          </section>
        </div>
      )}

      {cameraOpen && (
        <div className="fixed inset-0 z-[100] flex flex-col justify-between bg-[#090d1c] text-white">
          <video ref={cameraVideoRef} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-transparent to-black/65" />
          <header className="relative z-10 flex items-center justify-between p-4 pt-safe">
            <span className="rounded-full border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold backdrop-blur-xl">{isRtl ? 'كاميرا مباشرة' : 'Live camera'}</span>
            <button type="button" onClick={stopCamera} aria-label={isRtl ? 'إغلاق' : 'Close'} className="flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-white/15 backdrop-blur-xl"><X className="h-5 w-5" /></button>
          </header>
          <div className="relative z-10 flex items-center justify-center gap-4 p-6 pb-safe">
            <button type="button" onClick={() => void switchCameraFacing()} aria-label={isRtl ? 'تبديل الكاميرا' : 'Switch Front/Back Camera'} className="flex h-12 w-12 items-center justify-center rounded-full border border-white/25 bg-white/15 backdrop-blur-xl"><span className="text-[10px] font-bold">{cameraFacing === 'user' ? 'BACK' : 'FRONT'}</span></button>
            <button type="button" onClick={() => void captureCameraPhoto()} disabled={cameraRecording} className="rounded-full border border-white/70 bg-white/20 px-5 py-3 text-sm font-bold shadow-xl backdrop-blur-xl active:scale-[0.97] disabled:opacity-50">{isRtl ? 'التقط صورة' : 'Capture Photo'}</button>
            <button type="button" onClick={toggleCameraVideoRecording} className={`rounded-full border px-5 py-3 text-sm font-bold shadow-xl backdrop-blur-xl active:scale-[0.97] ${cameraRecording ? 'border-rose-300 bg-rose-500/80' : 'border-white/25 bg-white/15'}`}>{cameraRecording ? (isRtl ? 'إيقاف الفيديو' : 'Stop Video') : (isRtl ? 'تسجيل فيديو' : 'Record Video')}</button>
          </div>
        </div>
      )}

      {selected && viewer && (
        <div
          className="corben-screen-pane fixed inset-0 z-[80] flex flex-col bg-[#141d3c] text-white"
          onPointerDown={() => setPaused(true)}
          onPointerUp={() => setPaused(false)}
          onPointerCancel={() => setPaused(false)}
          onClick={(event) => {
            if ((event.target as HTMLElement).closest('[data-story-control]')) return;
            const rect = event.currentTarget.getBoundingClientRect();
            moveStory(event.clientX < rect.left + rect.width * 0.38 ? -1 : 1);
          }}
        >
          <div className="absolute inset-0" style={{background: selected.attachment ? '#141d3c' : selected.background || TEXT_BACKGROUNDS[0]}} />
          {selected.attachment?.kind === 'image' && storyImageErrorId !== selected.id && <div className="absolute inset-0 flex items-center justify-center overflow-hidden"><img src={storyImageUrl(selected.attachment.url)} alt="" onError={() => setStoryImageErrorId(selected.id)} style={{objectFit: selected.fit || 'contain', transform: `scale(${selected.scale || 1})`}} className="h-full w-full" /></div>}
          {selected.attachment?.kind === 'video' && <div className="absolute inset-0 flex items-center justify-center overflow-hidden"><video ref={storyVideoRef} data-story-control autoPlay playsInline loop muted={videoMuted} onLoadedMetadata={(event) => setMediaDuration(Math.min(60_000, Math.max(5_000, event.currentTarget.duration * 1000)))} src={safeUrl(selected.attachment.url)} style={{objectFit: selected.fit || 'contain', transform: `scale(${selected.scale || 1})`}} className="h-full w-full" /></div>}
          <div className="relative z-10 flex flex-col h-full p-3 sm:p-5">
            <div className="flex gap-1 mb-4">
              {viewer.items.map((item, index) => (
                <div key={item.id} className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden">
                  <div className="h-full bg-white rounded-full transition-[width] duration-75 ease-linear" style={{width: index < viewer.index ? '100%' : index === viewer.index ? `${progress * 100}%` : '0%'}} />
                </div>
              ))}
            </div>
            <div data-story-control className="flex items-center gap-3">
              <button type="button" onClick={(event) => { event.stopPropagation(); onOpenProfile(selected.user); }} aria-label={`View ${selected.user.displayName}'s profile`}><Avatar name={selected.user.displayName} color={selected.user.avatarColor} size={40} src={selected.user.avatarUrl} /></button>
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-sm truncate">{selected.user.displayName}</div>
                <div className="text-xs text-white/65 tabular-nums">{formatAppTime(selected.createdAt, lang)}</div>
              </div>
              {selected.attachment?.kind === 'video' && <button data-story-control type="button" onClick={() => setVideoMuted((muted) => !muted)} aria-label={videoMuted ? (isRtl ? 'تشغيل الصوت' : 'Unmute video') : (isRtl ? 'كتم الصوت' : 'Mute video')} className="rounded-full border border-white/25 bg-white/10 p-2 backdrop-blur transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-105 active:scale-95"><Volume2 className={`h-4 w-4 ${videoMuted ? 'opacity-55' : ''}`} /></button>}
              <div data-story-control className="relative flex items-center gap-2">
                {selected.userId === currentUser.id && (
                  <button type="button" aria-label={isRtl ? 'خيارات Moment' : 'Moment options'} aria-expanded={storyMenuOpen} onClick={() => setStoryMenuOpen((open) => !open)} className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-[#111827]/55 text-white/90 shadow-lg backdrop-blur-xl transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-105 hover:bg-[#111827]/75 active:scale-95">
                    <MoreVertical className="h-5 w-5" />
                  </button>
                )}
                <button type="button" onClick={() => setViewer(null)} aria-label={t.close} className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-[#111827]/55 text-3xl leading-none text-white/90 shadow-lg backdrop-blur-xl transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-105 hover:bg-[#111827]/75 active:scale-95">×</button>
                {storyMenuOpen && selected.userId === currentUser.id && (
                  <div role="menu" className="corben-menu-panel absolute end-0 top-full z-30 mt-2 min-w-44 overflow-hidden rounded-2xl border border-white/15 bg-[#111827]/90 p-1.5 text-white shadow-2xl backdrop-blur-2xl">
                    <button role="menuitem" type="button" disabled={deletingStory} onClick={() => void deleteSelectedStory()} className="group flex w-full items-center gap-2.5 rounded-2xl px-3 py-2.5 text-start text-sm text-white/90 transition-all duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/[0.09] hover:text-rose-300 active:scale-[0.98] disabled:opacity-50">
                      <Trash2 className="h-4 w-4 text-white/55 transition-colors group-hover:text-rose-300" />
                      {isRtl ? 'حذف Moment' : 'Delete Moment'}
                    </button>
                  </div>
                )}
              </div>
            </div>
            <div className="flex-1" />
            {selected.text && <div className="pointer-events-none mx-auto mb-2 w-full max-w-md rounded-2xl border border-white/10 bg-gradient-to-t from-black/55 to-black/30 px-4 py-1.5 text-center text-sm font-medium leading-snug text-white shadow-lg backdrop-blur-sm">
              <p className={`whitespace-pre-wrap break-words ${selected.fontStyle === 'serif' ? 'font-serif' : ''}`}>{selected.text}</p>
            </div>}
            {selected.audioAttachment && <audio ref={storyAudioRef} data-story-control autoPlay loop controls src={safeUrl(selected.audioAttachment.url)} className="mx-auto mb-3 h-10 w-full max-w-sm rounded-full" />}
            {selected.userId === currentUser.id ? (
              <button
                data-story-control
                type="button"
                aria-label={`${t.viewedBy} ${selected.viewerCount}`}
                onClick={() => { setPaused(true); setViewersOpen(true); }}
                className="self-start inline-flex items-center gap-1.5 bg-transparent border-0 p-1 text-sm font-semibold text-white/95 drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)] transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:opacity-100 active:scale-95"
              >
                <Eye className="w-4 h-4 text-slate-200 drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]" />
                <span className="tabular-nums drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]">{selected.viewerCount}</span>
              </button>
            ) : (
              <form data-story-control onSubmit={(event) => { event.preventDefault(); void sendReply(); }} className="flex gap-2 items-center pt-3">
                <input value={reply} onChange={(event) => setReply(event.target.value)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)} placeholder={t.replyToStatus} className="flex-1 min-w-0 rounded-full bg-white/15 border border-white/25 px-4 py-3 text-sm text-white placeholder:text-white/70 outline-none backdrop-blur transition-colors focus:bg-white/20" />
                <button type="submit" disabled={!reply.trim() || sendingReply} className="shrink-0 rounded-full px-4 py-3 bg-white text-slate-900 text-sm font-bold transition-transform duration-150 active:scale-95 disabled:opacity-55">{sendingReply ? t.sending : t.reply}</button>
              </form>
            )}
            {error && <p role="alert" className="text-sm text-rose-200 pt-2">{error}</p>}
          </div>

          {viewersOpen && (
            <div className="absolute inset-0 z-20 flex items-end bg-black/55 backdrop-blur-[2px] transition-opacity duration-200" onClick={() => { setViewersOpen(false); setPaused(false); }}>
              <section data-story-control className="corben-sheet-panel w-full max-h-[65vh] rounded-t-[22px] bg-white dark:bg-[#171d38] text-[#141d3c] dark:text-white p-5 pb-safe overflow-y-auto corben-scroll shadow-2xl" onClick={(event) => event.stopPropagation()}>
                <div className="w-11 h-1.5 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mb-4" />
                <div className="flex items-center gap-2 mb-4"><Eye className="w-5 h-5 text-slate-400" /><h3 className="text-lg font-semibold tracking-tight text-slate-800 dark:text-white">{t.viewedBy} {selected.viewerCount}</h3></div>
                {selected.viewers?.length ? selected.viewers.map((entry) => (
                  <div key={entry.userId} className="flex items-center gap-3 rounded-2xl px-2 py-2.5 transition-colors hover:bg-slate-100/80 dark:hover:bg-white/[0.05]">
                    <Avatar name={entry.user.displayName} color={entry.user.avatarColor} size={40} online={entry.user.online} src={entry.user.avatarUrl} />
                    <span className="flex-1 text-sm font-semibold">{entry.user.displayName}</span>
                    <span className="text-xs opacity-60 tabular-nums">{formatAppDateTime(entry.viewedAt, lang)}</span>
                  </div>
                )) : <p className="text-sm opacity-60 py-5 text-center">{t.noViewersYet}</p>}
                <button type="button" onClick={() => { setViewersOpen(false); setPaused(false); }} className="w-full mt-3 rounded-2xl py-3 bg-slate-100 dark:bg-white/10 font-semibold transition-transform duration-150 active:scale-[0.98]">{t.done}</button>
              </section>
            </div>
          )}

          <button data-story-control type="button" onClick={() => moveStory(-1)} aria-label="Previous status" className="absolute start-0 top-1/3 bottom-1/3 w-[28%] z-[5] flex items-center justify-start p-3 opacity-0 hover:opacity-100"><ChevronLeft /></button>
          <button data-story-control type="button" onClick={() => moveStory(1)} aria-label="Next status" className="absolute end-0 top-1/3 bottom-1/3 w-[28%] z-[5] flex items-center justify-end p-3 opacity-0 hover:opacity-100"><ChevronRight /></button>
        </div>
      )}
    </>
  );
});

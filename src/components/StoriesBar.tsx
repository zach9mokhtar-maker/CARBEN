import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Album, Camera, ChevronLeft, ChevronRight, Eye, ImagePlus, Layout, MoreVertical, Plus, Trash2, Type, Volume2, X} from 'lucide-react';
import {FluidMicIcon, FluidSendIcon} from './FluidIcons';
import {api, getAuthToken} from '../api';
import {formatAppDateTime, formatAppTime, type TranslationKeys} from '../i18n';
import type {Conversation, PublicUser, Story} from '../types';
import {Avatar} from './Avatar';
import {useHorizontalSwipeTabs, useSwipeDownDismiss} from '../hooks/useSwipeGestures';
import {safeUrl} from '../utils/share';

interface StoriesBarProps {
  stories: Story[];
  currentUser: PublicUser;
  lang: string;
  isRtl: boolean;
  isDark?: boolean;
  t: TranslationKeys;
  onStoriesChanged: () => void;
  onStoryDeleted: (storyId: string) => void;
  onStoryDeleteFailed: (story: Story) => void;
  onStoryPublishing: (story: Story) => void;
  onStoryPublished: (optimisticId: string, story: Story) => void;
  onStoryPublishFailed: (optimisticId: string) => void;
  onReplySent: (conversation: Conversation) => void;
  onOpenProfile: (user: PublicUser) => void;
  onOverlayChange?: (open: boolean) => void;
}

const MAX_STORY_MEDIA_BYTES = 5 * 1024 * 1024;
const MAX_STORY_VIDEO_BYTES = 50 * 1024 * 1024;
const TEXT_BACKGROUNDS = [
  'linear-gradient(145deg,#25335e,#131b37)',
  'linear-gradient(145deg,#4f46a5,#7b48b5)',
  'linear-gradient(145deg,#1d4d5b,#1f6f78)',
  'linear-gradient(145deg,#334155,#1e293b)',
  'linear-gradient(145deg,#7c3a56,#4c2341)',
  'linear-gradient(145deg,#8a5a2b,#5c3a21)',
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

export const StoriesBar = React.memo(({stories, currentUser, lang, isRtl, isDark, t, onStoriesChanged, onStoryDeleted, onStoryDeleteFailed, onStoryPublishing, onStoryPublished, onStoryPublishFailed, onReplySent, onOpenProfile, onOverlayChange}: StoriesBarProps) => {
  const [docIsDark, setDocIsDark] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
  );
  useEffect(() => {
    if (typeof isDark === 'boolean' || typeof document === 'undefined') return;
    const root = document.documentElement;
    const sync = () => setDocIsDark(root.classList.contains('dark'));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, {attributes: true, attributeFilter: ['class']});
    return () => observer.disconnect();
  }, [isDark]);
  const isDarkMode = typeof isDark === 'boolean' ? isDark : docIsDark;
  const [composerOpen, setComposerOpen] = useState(false);
  const [viewer, setViewer] = useState<{items: Story[]; index: number} | null>(null);
  const [storyMenuOpen, setStoryMenuOpen] = useState(false);
  const [mode, setMode] = useState<StoryMode>('photo');
  const [text, setText] = useState('');
  const [image, setImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [voicePreview, setVoicePreview] = useState<string | null>(null);
  const [voice, setVoice] = useState<File | null>(null);
  const [recording, setRecording] = useState(false);
  const [pickerTab, setPickerTab] = useState<PickerTab>('media');
  const [studioOpen, setStudioOpen] = useState(false);
  const [layoutCount, setLayoutCount] = useState<2 | 3 | null>(null);
  const [layoutPickerOpen, setLayoutPickerOpen] = useState(false);
  const [videoMuted, setVideoMuted] = useState(true);
  const [background, setBackground] = useState(TEXT_BACKGROUNDS[0]);
  const [fontStyle, setFontStyle] = useState<TextStyle>('sans');
  const [isPublishing, setIsPublishing] = useState(false);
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
  const viewersSheetSwipe = useSwipeDownDismiss<HTMLElement>({
    enabled: viewersOpen,
    onDismiss: () => {
      setViewersOpen(false);
      setPaused(false);
    },
  });
  const composerSheetSwipe = useSwipeDownDismiss<HTMLElement>({
    enabled: composerOpen && !cameraOpen,
    onDismiss: () => {
      stopCamera();
      setComposerOpen(false);
    },
  });
  const composerTabSwipe = useHorizontalSwipeTabs<PickerTab, HTMLDivElement>({
    tabs: ['media', 'albums'],
    activeTab: pickerTab,
    onChange: (next) => {
      setPickerTab(next);
      setStudioOpen(false);
    },
    isRtl,
    enabled: composerOpen && !cameraOpen,
  });
  const storyViewerSwipe = useSwipeDownDismiss<HTMLDivElement>({
    enabled: Boolean(viewer && !viewersOpen && !storyMenuOpen),
    threshold: 92,
    onDismiss: () => setViewer(null),
  });
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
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
  const isPublishingRef = useRef(false);
  const optimisticObjectUrlsRef = useRef<Set<string>>(new Set());
  const preloadedMediaRef = useRef<Set<string>>(new Set());
  const preloadLinksRef = useRef<Map<string, HTMLLinkElement>>(new Map());
  const [videoReadyId, setVideoReadyId] = useState<string | null>(null);

  const isOverlayOpen = composerOpen || cameraOpen || Boolean(viewer);
  useEffect(() => {
    onOverlayChange?.(isOverlayOpen);
  }, [isOverlayOpen, onOverlayChange]);
  useEffect(() => () => {
    onOverlayChange?.(false);
    for (const url of optimisticObjectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    optimisticObjectUrlsRef.current.clear();
    for (const link of preloadLinksRef.current.values()) {
      link.remove();
    }
    preloadLinksRef.current.clear();
  }, [onOverlayChange]);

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

  useEffect(() => {
    const queueStoryPreload = (story?: Story) => {
      const attachment = story?.attachment;
      if (!attachment?.url || attachment.url.startsWith('blob:')) return;
      const url = attachment.kind === 'image' ? storyImageUrl(attachment.url) : safeUrl(attachment.url);
      if (!url || preloadedMediaRef.current.has(url)) return;
      preloadedMediaRef.current.add(url);
      if (attachment.kind === 'image') {
        const img = new Image();
        img.decoding = 'async';
        img.src = url;
      }
      if (!url.startsWith('data:') && preloadLinksRef.current.size < 8) {
        const link = document.createElement('link');
        link.rel = 'preload';
        link.as = attachment.kind === 'video' ? 'video' : 'image';
        link.href = url;
        document.head.appendChild(link);
        preloadLinksRef.current.set(url, link);
      }
    };

    if (viewer) {
      queueStoryPreload(viewer.items[viewer.index]);
      queueStoryPreload(viewer.items[viewer.index + 1]);
      queueStoryPreload(viewer.items[viewer.index - 1]);
    }
    for (const items of owners.slice(0, 6)) {
      queueStoryPreload(items[0]);
    }
  }, [owners, viewer]);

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

  const createStory = () => {
    const caption = text.trim();
    if (
      (!caption && (mode === 'text' || (!image && !voice))) ||
      (mode === 'photo' && !image && !voice) ||
      isPublishingRef.current ||
      isPublishing
    ) {
      return;
    }

    // Immediate publish lock so double-taps cannot hang or duplicate uploads
    isPublishingRef.current = true;
    setIsPublishing(true);

    const draftMode = mode;
    const draftImage = image;
    const draftVoice = voice;
    const draftBackground = background;
    const draftFontStyle = fontStyle;
    const draftScale = mediaScale;
    const draftFit = mediaFit;

    const optimisticImageUrl = draftMode === 'photo' && draftImage ? URL.createObjectURL(draftImage) : undefined;
    const optimisticAudioUrl = draftVoice ? URL.createObjectURL(draftVoice) : undefined;
    if (optimisticImageUrl) optimisticObjectUrlsRef.current.add(optimisticImageUrl);
    if (optimisticAudioUrl) optimisticObjectUrlsRef.current.add(optimisticAudioUrl);

    const clientId = crypto.randomUUID();
    const createdAt = Date.now();
    const attachmentKind = draftImage?.type.startsWith('video/') ? 'video' : 'image';
    const optimisticStory: Story = {
      id: `optimistic-${clientId}`,
      clientId,
      userId: currentUser.id,
      user: currentUser,
      text: caption,
      attachment: draftImage && optimisticImageUrl ? {
        id: `optimistic-${clientId}`,
        name: draftImage.name,
        mimeType: draftImage.type,
        size: draftImage.size,
        url: optimisticImageUrl,
        kind: attachmentKind,
      } : undefined,
      audioAttachment: draftVoice && optimisticAudioUrl ? {
        id: `optimistic-audio-${clientId}`,
        name: draftVoice.name,
        mimeType: draftVoice.type || 'audio/webm',
        size: draftVoice.size,
        url: optimisticAudioUrl,
        kind: 'audio',
      } : undefined,
      createdAt,
      expiresAt: createdAt + 24 * 60 * 60 * 1000,
      viewerCount: 0,
      viewedByMe: false,
      viewers: [],
      background: draftMode === 'text' ? draftBackground : undefined,
      fontStyle: draftMode === 'text' ? draftFontStyle : undefined,
      scale: draftImage ? draftScale : undefined,
      fit: draftImage ? draftFit : undefined,
    };

    // Close creator modal immediately (0ms) and prepend optimistic story
    onStoryPublishing(optimisticStory);
    setError('');
    setText('');
    setImage(null);
    setMediaScale(1);
    setMediaFit('contain');
    setVoice(null);
    setLayoutCount(null);
    setStudioOpen(false);
    stopCamera();
    setComposerOpen(false);

    const releaseObjectUrls = () => {
      const urls = [optimisticImageUrl, optimisticAudioUrl].filter((u): u is string => Boolean(u));
      if (urls.length === 0) return;
      window.setTimeout(() => {
        for (const url of urls) {
          if (optimisticObjectUrlsRef.current.delete(url)) {
            URL.revokeObjectURL(url);
          }
        }
      }, 1500);
    };

    void (async () => {
      try {
        let attachmentId: string | undefined;
        let imageDataUrl: string | undefined;
        if (draftMode === 'photo' && draftImage) {
          if (draftImage.type.startsWith('image/')) {
            imageDataUrl = await compressStoryImage(draftImage);
          } else {
            try {
              const upload = await api.uploadStoryVideoDirect(draftImage);
              attachmentId = upload.id;
            } catch (directErr) {
              const token = getAuthToken();
              const mimeType = draftImage.type || 'video/mp4';
              const fallbackRes = await fetch('/api/stories/upload-video', {
                method: 'POST',
                headers: {
                  ...(token ? {Authorization: `Bearer ${token}`} : {}),
                  'Content-Type': mimeType,
                  'X-File-Name': encodeURIComponent(draftImage.name || 'video.mp4'),
                },
                body: draftImage,
              });
              const fallbackData = (await fallbackRes.json().catch(() => ({}))) as {id?: string; error?: string};
              if (!fallbackRes.ok || !fallbackData.id) {
                const directMsg = directErr instanceof Error ? directErr.message : '';
                const fallbackMsg = fallbackData.error || `HTTP ${fallbackRes.status}`;
                throw new Error(directMsg ? `${directMsg} (${fallbackMsg})` : fallbackMsg);
              }
              attachmentId = fallbackData.id;
            }
          }
        }
        let audioAttachmentId: string | undefined;
        if (draftVoice) {
          const base64 = (await readImage(draftVoice)).split(',')[1] || '';
          const upload = await api.uploadFile(draftVoice.name, draftVoice.type || 'audio/webm', base64);
          audioAttachmentId = upload.id;
        }
        const {story: createdStory} = await api.createStory({
          clientId,
          text: caption || undefined,
          attachmentId,
          imageDataUrl,
          audioAttachmentId,
          background: draftMode === 'text' ? draftBackground : undefined,
          fontStyle: draftMode === 'text' ? draftFontStyle : undefined,
          scale: draftImage ? draftScale : undefined,
          fit: draftImage ? draftFit : undefined,
        });
        onStoryPublished(optimisticStory.id, createdStory);
        onStoriesChanged();
      } catch (err) {
        onStoryPublishFailed(optimisticStory.id);
        setError(err instanceof Error ? err.message : 'Could not create status');
      } finally {
        isPublishingRef.current = false;
        setIsPublishing(false);
        releaseObjectUrls();
      }
    })();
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
  const clearStoryAutoOpenParams = () => {
    try {
      const url = new URL(window.location.href);
      let changed = false;
      for (const param of ['story', 'storyId', 'moment', 'momentId']) {
        if (url.searchParams.has(param)) {
          url.searchParams.delete(param);
          changed = true;
        }
      }
      if (changed) {
        window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {
      // ignore URL errors
    }
  };
  const deleteSelectedStory = async () => {
    if (!selected || selected.userId !== currentUser.id || !viewer || deletingStory) return;
    const storyToDelete = selected;
    // Immediately close viewer & clear any auto-open query triggers
    onStoryDeleted(storyToDelete.id);
    setStoryMenuOpen(false);
    setViewersOpen(false);
    setPaused(false);
    setViewer(null);
    setProgress(0);
    setDeletingStory(true);
    setError('');
    clearStoryAutoOpenParams();
    try {
      await api.deleteStory(storyToDelete.id);
    } catch (err) {
      onStoryDeleteFailed(storyToDelete);
      setError(err instanceof Error ? err.message : 'Could not delete story');
    } finally {
      setDeletingStory(false);
    }
  };

  return (
    <>
      <div data-no-swipe className="corben-list-scroll flex gap-4 overflow-x-auto corben-scroll px-4 py-4 border-b border-black/5 dark:border-white/10">
        <div className="relative w-[72px] shrink-0 flex flex-col items-center gap-1.5">
          <button type="button" onClick={() => ownStories && showStory(ownStories, 0)} aria-label={isRtl ? 'عرض Moment' : 'View my Moment'} className={`relative rounded-full transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-[1.04] active:scale-[0.95] ${ownStories ? 'bg-gradient-to-tr from-amber-400 via-fuchsia-500 to-violet-600 p-[3px]' : ''}`}>
            <span className={`block rounded-full ${ownStories ? 'bg-[#edf0f6] p-[2px] dark:bg-[#151c38]' : ''}`}>
              <Avatar name={currentUser.displayName} color={currentUser.avatarColor} size={58} src={currentUser.avatarUrl} />
            </span>
          </button>
          <button
            type="button"
            onClick={() => { setError(''); setMode('photo'); setImage(null); setMediaScale(1); setMediaFit('contain'); setVoice(null); setText(''); setStudioOpen(false); setComposerOpen(true); }}
            style={{
              backgroundColor: isDarkMode ? '#cbd5e1' : '#0f1b4c',
              color: isDarkMode ? '#0f1b4c' : '#ffffff',
              borderColor: isDarkMode ? 'rgba(15, 27, 76, 0.2)' : 'rgba(255, 255, 255, 0.35)',
            }}
            className="absolute top-[42px] start-[42px] z-10 flex h-6 w-6 items-center justify-center rounded-full border ring-2 ring-[#edf0f6] shadow-[0_2px_8px_rgba(15,27,76,0.35)] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-110 active:scale-90 bg-[#0f1b4c] text-white dark:bg-[#cbd5e1] dark:text-[#0f1b4c] dark:ring-[#151c38]"
            aria-label={isRtl ? 'إضافة Moment' : 'Add Moment'}
          >
            <Plus className="w-4 h-4" strokeWidth={2.5} color={isDarkMode ? '#0f1b4c' : '#ffffff'} />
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
        <div
          ref={composerSheetSwipe.backdropRef}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-[#090d1c]/70 p-0 backdrop-blur-md transition-opacity duration-200 will-change-[opacity] md:p-6"
          onClick={() => { stopCamera(); setComposerOpen(false); }}
        >
          <section
            ref={composerSheetSwipe.sheetRef}
            {...composerSheetSwipe.handlers}
            className="corben-sheet-panel relative flex flex-col w-full h-[100dvh] md:max-w-[420px] md:h-[86vh] md:max-h-[780px] md:rounded-[28px] overflow-hidden md:shadow-2xl md:border md:border-white/10 bg-[#edf0f6]/95 text-[#141d3c] dark:bg-[#141d3c]/95 dark:text-white touch-pan-y will-change-transform"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mx-auto mt-2.5 h-1.5 w-11 shrink-0 rounded-full bg-[#1f2c56]/15 dark:bg-white/20 md:hidden" />
            <header
              {...composerTabSwipe.handlers}
              className="shrink-0 z-10 flex items-center gap-3 border-b border-[#1f2c56]/10 bg-[#edf0f6]/90 p-3.5 pt-safe md:pt-3.5 backdrop-blur-xl dark:border-white/10 dark:bg-[#141d3c]/90"
            >
              <button type="button" onClick={() => { stopCamera(); setComposerOpen(false); }} aria-label={t.close} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/80 bg-white/70 shadow-sm transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-105 active:scale-95 dark:border-white/10 dark:bg-white/5"><X className="h-5 w-5" /></button>
              <div className="mx-auto flex rounded-full border border-white/80 bg-white/60 p-1 shadow-inner dark:border-white/10 dark:bg-black/15">
                {([
                  {id: 'media', label: isRtl ? 'الصور والفيديو' : 'Photos & Videos'},
                  {id: 'albums', label: isRtl ? 'الألبومات' : 'Albums'},
                ] as const).map(({id, label}) => <button key={id} type="button" onClick={() => { setPickerTab(id); setStudioOpen(false); }} className={`rounded-full px-3 py-2 text-xs font-bold transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] sm:px-4 ${pickerTab === id ? 'corben-metal-btn' : 'opacity-60 hover:opacity-100'}`}>{label}</button>)}
              </div>
              <div className="w-10 shrink-0" />
            </header>

            <div
              ref={composerTabSwipe.containerRef}
              {...composerTabSwipe.handlers}
              className="flex-1 overflow-y-auto corben-scroll space-y-4 p-4 sm:p-5 pb-safe will-change-transform"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[.2em] text-[#687693] dark:text-slate-400">CORBEN MOMENT</p>
                  <h2 className="mt-0.5 text-lg font-bold tracking-tight">{studioOpen ? (isRtl ? 'استوديو النص' : 'Text Moment') : (isRtl ? 'إنشاء Moment' : 'New Moment')}</h2>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {imagePreview && !studioOpen && pickerTab === 'media' && (
                    <span className="rounded-full border border-[#1f2c56]/15 bg-white/80 px-2.5 py-1 text-[10px] font-semibold text-[#1f2c56] shadow-xs dark:border-white/15 dark:bg-white/[0.08] dark:text-slate-100">
                      {image?.type.startsWith('video/') ? `${durationLabel} · ${isRtl ? 'فيديو' : 'VIDEO'}` : (isRtl ? 'معاينة' : 'PREVIEW')}
                    </span>
                  )}
                  {(image || voice) && (
                    <button
                      type="button"
                      onClick={() => { setImage(null); setVoice(null); setText(''); }}
                      className="corben-action-tap rounded-full bg-black/[0.05] px-3 py-1.5 text-xs font-semibold text-[#1f2c56]/75 transition hover:bg-black/[0.09] dark:bg-white/[0.07] dark:text-slate-200"
                    >
                      {isRtl ? 'مسح' : 'Clear'}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                {([
                  {id: 'text', icon: Type, title: 'Aa', label: isRtl ? 'نص' : 'Text', active: studioOpen, action: () => { setMode('text'); setImage(null); setVoice(null); setStudioOpen(true); }},
                  {id: 'layout', icon: Layout, title: '', label: isRtl ? 'تخطيط' : 'Layout', active: layoutPickerOpen, action: () => setLayoutPickerOpen((open) => !open)},
                  {id: 'voice', icon: FluidMicIcon, title: '', label: recording ? (isRtl ? 'إيقاف' : 'Stop') : (isRtl ? 'صوت' : 'Voice'), active: recording || Boolean(voice), action: () => void toggleVoiceRecording()},
                ]).map(({id, icon: Icon, title, label, active, action}) => (
                  <button
                    key={id}
                    type="button"
                    onClick={action}
                    className={`corben-action-tap flex flex-col items-center justify-center gap-1.5 rounded-[20px] border px-2 py-3 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      active
                        ? 'corben-nav-active border-transparent'
                        : 'border-white/80 bg-white/65 text-[#141d3c] shadow-[0_6px_18px_rgba(20,29,60,.06)] hover:bg-white/85 dark:border-white/10 dark:bg-white/[0.05] dark:text-white dark:hover:bg-white/[0.09]'
                    }`}
                  >
                    {title ? (
                      <span className="text-[19px] font-bold leading-5">{title}</span>
                    ) : (
                      <Icon className={`h-[20px] w-[20px] ${recording && id === 'voice' ? 'animate-pulse text-rose-300' : ''}`} />
                    )}
                    <span className="text-[11px] font-semibold">{label}</span>
                  </button>
                ))}
              </div>

              {layoutPickerOpen && (
                <div className="corben-menu-panel grid grid-cols-2 gap-2 rounded-[20px] border border-white/75 bg-white/60 p-2 backdrop-blur-lg dark:border-white/10 dark:bg-white/[0.04]">
                  {([2, 3] as const).map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => { setLayoutCount(count); if (fileRef.current) fileRef.current.multiple = true; fileRef.current?.click(); }}
                      className="corben-action-tap rounded-2xl border border-white/80 bg-white/80 px-3 py-2.5 text-sm font-semibold shadow-xs transition hover:bg-white dark:border-white/10 dark:bg-white/[0.07]"
                    >
                      {count} {isRtl ? 'صور' : 'photos'}
                    </button>
                  ))}
                </div>
              )}

              {recording && (
                <div className="flex items-center justify-center gap-1 rounded-[20px] border border-white/70 bg-white/60 py-3 dark:border-white/10 dark:bg-white/[0.05]" aria-label={isRtl ? 'جارٍ تسجيل الصوت' : 'Recording voice Moment'}>
                  {Array.from({length: 28}, (_, index) => (
                    <span
                      key={index}
                      className="corben-wave-live w-[3px] rounded-full bg-[#1f2c56] dark:bg-slate-200"
                      style={{height: `${10 + ((index * 13) % 18)}px`, animationDelay: `${index * 35}ms`}}
                    />
                  ))}
                </div>
              )}

              {voice && (
                <div className="corben-composer-pill flex items-center gap-2.5 rounded-full px-3 py-2 text-xs">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1f2c56] text-white dark:bg-white dark:text-[#141d3c]">
                    <FluidMicIcon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{isRtl ? 'تسجيل صوتي جاهز' : 'Voice ready'}</span>
                  <audio controls src={voicePreview || undefined} className="h-8 max-w-36" />
                </div>
              )}

              <input ref={fileRef} type="file" accept="image/*,video/mp4,video/webm,video/quicktime" multiple={Boolean(layoutCount)} className="hidden" onChange={(event) => void pickMedia(event.target.files)} />
              <input ref={cameraRef} type="file" accept="image/*,video/mp4,video/webm,video/quicktime" capture="environment" className="hidden" onChange={(event) => void pickMedia(event.target.files)} />

              {studioOpen ? (
                <div className="space-y-3">
                  <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-[22px] border border-white/40 p-7 text-white shadow-inner" style={{background}}>
                    <textarea
                      autoFocus
                      value={text}
                      onChange={(event) => setText(event.target.value.slice(0, 500))}
                      maxLength={500}
                      placeholder={isRtl ? 'اكتب فكرتك أو حالتك...' : 'Write your Moment…'}
                      rows={4}
                      className={`w-full resize-none bg-transparent text-center text-2xl font-bold leading-relaxed text-white outline-none placeholder:text-white/60 ${fontStyle === 'serif' ? 'font-serif' : 'font-sans'}`}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex gap-2">
                      {TEXT_BACKGROUNDS.map((color) => (
                        <button
                          key={color}
                          type="button"
                          onClick={() => setBackground(color)}
                          aria-label={isRtl ? 'اختر خلفية' : 'Choose background'}
                          className={`corben-action-tap h-7 w-7 rounded-full ring-offset-2 ring-offset-[#edf0f6] transition dark:ring-offset-[#141d3c] ${background === color ? 'scale-110 ring-2 ring-[#1f2c56] dark:ring-white' : 'opacity-85 hover:opacity-100'}`}
                          style={{background: color}}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setFontStyle((style) => style === 'sans' ? 'serif' : 'sans')}
                      className="corben-action-tap flex items-center gap-1.5 rounded-full border border-white/75 bg-white/70 px-3 py-1.5 text-xs font-semibold shadow-xs dark:border-white/10 dark:bg-white/[0.06]"
                    >
                      <Type className="h-3.5 w-3.5" />
                      {fontStyle === 'sans' ? 'Sans' : 'Serif'}
                    </button>
                  </div>
                </div>
              ) : pickerTab === 'albums' ? (
                <div className="grid grid-cols-3 gap-2.5">
                  {TEXT_BACKGROUNDS.map((color, index) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => { setBackground(color); setMode('text'); setImage(null); setVoice(null); setStudioOpen(true); setText(''); }}
                      style={{background: color}}
                      className="corben-action-tap relative flex aspect-[4/5] items-end overflow-hidden rounded-[20px] border border-white/30 p-3 text-start text-xs font-semibold text-white shadow-sm transition-transform hover:scale-[1.02]"
                    >
                      <span>{isRtl ? `قالب ${index + 1}` : `Style ${index + 1}`}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => { setLayoutCount(null); if (fileRef.current) fileRef.current.multiple = false; fileRef.current?.click(); }}
                    className="corben-action-tap flex aspect-[4/5] flex-col items-center justify-center gap-2 rounded-[20px] border border-dashed border-[#9aa5b8]/70 bg-white/50 text-center text-xs font-semibold text-[#1f2c56]/80 dark:bg-white/[0.04] dark:text-slate-200"
                  >
                    <Album className="h-5 w-5" />
                    {isRtl ? 'استعراض' : 'Browse'}
                  </button>
                </div>
              ) : (
                <>
                  {imagePreview ? (
                    <div className="space-y-3">
                      <div className="relative aspect-[4/3] overflow-hidden rounded-[22px] border border-white/60 bg-[#0f1730] shadow-inner dark:border-white/10">
                        {image?.type.startsWith('video/') ? (
                          <video
                            src={imagePreview}
                            onLoadedMetadata={(event) => setMediaDuration(Math.min(60_000, Math.max(5_000, event.currentTarget.duration * 1000)))}
                            style={{objectFit: mediaFit, transform: `scale(${mediaScale})`}}
                            className="h-full w-full transition-transform duration-150"
                            controls
                            playsInline
                          />
                        ) : (
                          <img
                            src={imagePreview}
                            alt={isRtl ? 'معاينة Moment' : 'Moment preview'}
                            style={{objectFit: mediaFit, transform: `scale(${mediaScale})`}}
                            className="h-full w-full transition-transform duration-150"
                          />
                        )}
                      </div>

                      {/* Caption & Send bar cleanly BELOW the media preview */}
                      <div className="corben-composer-pill flex items-center gap-2 rounded-full p-1.5 ps-4 transition-shadow focus-within:ring-2 focus-within:ring-[#1f2c56]/15 dark:focus-within:ring-[#f5ebca]/25">
                        <input
                          value={text}
                          onChange={(event) => setText(event.target.value.slice(0, 500))}
                          maxLength={500}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              void createStory();
                            }
                          }}
                          placeholder={isRtl ? 'أضف تعليقاً...' : 'Add a caption…'}
                          className="min-w-0 flex-1 bg-transparent py-2 text-sm text-[#141d3c] outline-none placeholder:text-[#141d3c]/45 dark:text-white dark:placeholder:text-white/50"
                        />
                        <button
                          type="button"
                          disabled={isPublishing || recording}
                          onClick={() => createStory()}
                          aria-label={isRtl ? 'نشر Moment' : 'Share Moment'}
                          className="corben-send-orb flex h-10 w-10 shrink-0 items-center justify-center rounded-full disabled:opacity-45"
                        >
                          <FluidSendIcon className="h-[18px] w-[18px]" rtl={isRtl} />
                        </button>
                      </div>

                      {/* Compact framing & zoom strip */}
                      <div className="flex flex-wrap items-center gap-3 rounded-[20px] border border-white/65 bg-white/55 px-3.5 py-2.5 text-xs dark:border-white/10 dark:bg-white/[0.04]">
                        <label className="flex min-w-[160px] flex-1 items-center gap-2.5 font-semibold">
                          <span className="shrink-0 opacity-75">{isRtl ? 'التكبير' : 'Zoom'}</span>
                          <input
                            type="range"
                            min="1"
                            max="2.5"
                            step="0.1"
                            value={mediaScale}
                            onChange={(event) => setMediaScale(Number(event.target.value))}
                            className="min-w-0 flex-1 accent-[#1f2c56] dark:accent-[#dce2ee]"
                            aria-label={isRtl ? 'تكبير الوسائط' : 'Media zoom'}
                          />
                          <span className="w-9 text-end tabular-nums opacity-75">{mediaScale.toFixed(1)}x</span>
                        </label>
                        <div className="flex rounded-full bg-black/[0.05] p-0.5 dark:bg-white/[0.06]">
                          {(['contain', 'cover'] as const).map((fit) => (
                            <button
                              key={fit}
                              type="button"
                              onClick={() => setMediaFit(fit)}
                              aria-pressed={mediaFit === fit}
                              className={`corben-action-tap rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                                mediaFit === fit ? 'bg-[#1f2c56] text-white shadow-xs dark:bg-white dark:text-[#141d3c]' : 'opacity-65 hover:opacity-100'
                              }`}
                            >
                              {fit === 'contain' ? (isRtl ? 'احتواء' : 'Fit') : (isRtl ? 'ملء' : 'Fill')}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-2.5">
                      <button
                        type="button"
                        onClick={() => void openCamera()}
                        className="corben-action-tap flex aspect-[4/4.2] flex-col items-center justify-center gap-2.5 rounded-[22px] border border-white/80 bg-white/75 text-xs font-semibold text-[#141d3c] shadow-[0_8px_22px_rgba(20,29,60,.06)] transition hover:bg-white dark:border-white/10 dark:bg-white/[0.06] dark:text-white dark:hover:bg-white/[0.1]"
                      >
                        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#1f2c56]/[0.07] dark:bg-white/[0.08]">
                          <Camera className="h-5 w-5" />
                        </span>
                        <span>{isRtl ? 'كاميرا' : 'Camera'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => { setLayoutCount(null); if (fileRef.current) fileRef.current.multiple = false; fileRef.current?.click(); }}
                        className="corben-action-tap flex aspect-[4/4.2] flex-col items-center justify-center gap-2.5 rounded-[22px] border border-white/80 bg-white/75 text-xs font-semibold text-[#141d3c] shadow-[0_8px_22px_rgba(20,29,60,.06)] transition hover:bg-white dark:border-white/10 dark:bg-white/[0.06] dark:text-white dark:hover:bg-white/[0.1]"
                      >
                        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#1f2c56]/[0.07] dark:bg-white/[0.08]">
                          <ImagePlus className="h-5 w-5" />
                        </span>
                        <span>{isRtl ? 'المعرض' : 'Gallery'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => { setMode('text'); setStudioOpen(true); }}
                        style={{background: TEXT_BACKGROUNDS[0]}}
                        className="corben-action-tap flex aspect-[4/4.2] flex-col items-center justify-center gap-2.5 rounded-[22px] border border-white/25 text-xs font-semibold text-white shadow-[0_10px_24px_rgba(18,26,54,.24)] transition hover:brightness-110"
                      >
                        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/12 text-lg font-bold">Aa</span>
                        <span>{isRtl ? 'قالب نصي' : 'Text card'}</span>
                      </button>
                    </div>
                  )}

                  {!imagePreview && (
                    <div className="corben-composer-pill flex items-center gap-2 rounded-full p-1.5 ps-4 transition-shadow focus-within:ring-2 focus-within:ring-[#1f2c56]/15 dark:focus-within:ring-[#f5ebca]/25">
                      <input
                        value={text}
                        onChange={(event) => setText(event.target.value.slice(0, 500))}
                        maxLength={500}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' && (text.trim() || voice)) {
                            event.preventDefault();
                            void createStory();
                          }
                        }}
                        placeholder={isRtl ? 'أضف تعليقاً...' : 'Add a caption…'}
                        className="min-w-0 flex-1 bg-transparent py-2 text-sm text-[#141d3c] outline-none placeholder:text-[#141d3c]/45 dark:text-white dark:placeholder:text-white/50"
                      />
                      <button
                        type="button"
                        disabled={isPublishing || recording || (!text.trim() && !voice)}
                        onClick={() => createStory()}
                        aria-label={isRtl ? 'مشاركة Moment' : 'Share Moment'}
                        className="corben-send-orb flex h-10 w-10 shrink-0 items-center justify-center rounded-full disabled:opacity-40"
                      >
                        <FluidSendIcon className="h-[18px] w-[18px]" rtl={isRtl} />
                      </button>
                    </div>
                  )}
                </>
              )}
              {error && <p role="alert" className="text-center text-xs font-medium text-rose-600 dark:text-rose-300">{error}</p>}
              {studioOpen && (
                <button
                  type="button"
                  disabled={isPublishing || recording || !text.trim()}
                  onClick={() => createStory()}
                  className="corben-nav-active corben-action-tap flex min-h-12 w-full items-center justify-center gap-2 rounded-full font-bold text-sm disabled:opacity-45"
                >
                  <FluidSendIcon className="h-4 w-4" rtl={isRtl} />
                  <span>{isPublishing ? (isRtl ? 'جارٍ النشر...' : 'Sharing…') : (isRtl ? 'مشاركة Moment' : 'Share Moment')}</span>
                </button>
              )}
            </div>
          </section>
        </div>
      )}

      {cameraOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#090d1c]/85 p-0 md:p-6 backdrop-blur-md">
          <div className="relative flex flex-col justify-between w-full h-[100dvh] md:max-w-[420px] md:h-[86vh] md:max-h-[780px] md:rounded-[28px] overflow-hidden md:shadow-2xl md:border md:border-white/10 bg-[#090d1c] text-white">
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
        </div>
      )}

      {selected && viewer && (
        <div
          ref={storyViewerSwipe.backdropRef}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-[#070a16]/85 p-0 md:p-6 backdrop-blur-md transition-opacity duration-200 will-change-[opacity]"
          onClick={() => setViewer(null)}
        >
        <div
          ref={storyViewerSwipe.sheetRef}
          {...storyViewerSwipe.handlers}
          className="corben-screen-pane relative flex flex-col w-full h-[100dvh] md:max-w-[420px] md:h-[86vh] md:max-h-[780px] md:rounded-[28px] overflow-hidden md:shadow-2xl md:border md:border-white/10 bg-[#141d3c] text-white will-change-transform"
          onPointerDown={() => setPaused(true)}
          onPointerUp={() => setPaused(false)}
          onPointerCancel={() => setPaused(false)}
          onClick={(event) => {
            event.stopPropagation();
            if ((event.target as HTMLElement).closest('[data-story-control]')) return;
            const rect = event.currentTarget.getBoundingClientRect();
            moveStory(event.clientX < rect.left + rect.width * 0.38 ? -1 : 1);
          }}
        >
          <div className="absolute inset-0" style={{background: selected.attachment ? '#141d3c' : selected.background || TEXT_BACKGROUNDS[0]}} />
          {selected.attachment?.kind === 'image' && storyImageErrorId !== selected.id && <div className="absolute inset-0 flex items-center justify-center overflow-hidden"><img src={storyImageUrl(selected.attachment.url)} alt="" decoding="async" fetchPriority="high" onError={() => setStoryImageErrorId(selected.id)} style={{objectFit: selected.fit || 'contain', transform: `scale(${selected.scale || 1})`}} className="h-full w-full" /></div>}
          {selected.attachment?.kind === 'video' && (
            <div className="absolute inset-0 flex items-center justify-center overflow-hidden">
              {videoReadyId !== selected.id && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#141d3c]">
                  <Avatar name={selected.user.displayName} color={selected.user.avatarColor} size={64} src={selected.user.avatarUrl} />
                </div>
              )}
              <video
                ref={storyVideoRef}
                data-story-control
                autoPlay
                playsInline
                preload="auto"
                loop
                muted={videoMuted}
                onLoadedData={() => setVideoReadyId(selected.id)}
                onCanPlay={() => setVideoReadyId(selected.id)}
                onLoadedMetadata={(event) => setMediaDuration(Math.min(60_000, Math.max(5_000, event.currentTarget.duration * 1000)))}
                src={safeUrl(selected.attachment.url)}
                style={{objectFit: selected.fit || 'contain', transform: `scale(${selected.scale || 1})`}}
                className={`relative z-[1] h-full w-full transition-opacity duration-200 ${videoReadyId === selected.id ? 'opacity-100' : 'opacity-0'}`}
              />
            </div>
          )}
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
            <div ref={viewersSheetSwipe.backdropRef} className="absolute inset-0 z-20 flex items-end bg-black/55 backdrop-blur-[2px] transition-opacity duration-200 will-change-[opacity]" onClick={() => { setViewersOpen(false); setPaused(false); }}>
              <section ref={viewersSheetSwipe.sheetRef} {...viewersSheetSwipe.handlers} data-story-control className="corben-sheet-panel w-full max-h-[65vh] rounded-t-[22px] bg-white dark:bg-[#171d38] text-[#141d3c] dark:text-white p-5 pb-safe overflow-y-auto corben-scroll shadow-2xl will-change-transform" onClick={(event) => event.stopPropagation()}>
                <div className="w-11 h-1.5 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mb-4" />
                <div className="flex items-center justify-center gap-2 mb-4" aria-label={`${t.viewedBy} ${selected.viewerCount}`}>
                  <Eye className="w-5 h-5 text-slate-400" />
                  <h3 className="text-lg font-semibold tabular-nums tracking-tight text-slate-800 dark:text-white">{selected.viewerCount}</h3>
                </div>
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
        </div>
      )}
    </>
  );
});

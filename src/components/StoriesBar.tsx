import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ChevronLeft, ChevronRight, Eye, ImagePlus, Plus, Type, X} from 'lucide-react';
import {api} from '../api';
import type {Conversation, PublicUser, Story} from '../types';
import {Avatar} from './Avatar';
import {safeUrl} from '../utils/share';

interface StoriesBarProps {
  stories: Story[];
  currentUser: PublicUser;
  isRtl: boolean;
  onStoriesChanged: () => void;
  onReplySent: (conversation: Conversation) => void;
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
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

function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected image'));
    reader.readAsDataURL(file);
  });
}

export const StoriesBar: React.FC<StoriesBarProps> = ({stories, currentUser, isRtl, onStoriesChanged, onReplySent}) => {
  const [composerOpen, setComposerOpen] = useState(false);
  const [viewer, setViewer] = useState<{items: Story[]; index: number} | null>(null);
  const [mode, setMode] = useState<StoryMode>('photo');
  const [text, setText] = useState('');
  const [image, setImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [background, setBackground] = useState(TEXT_BACKGROUNDS[0]);
  const [fontStyle, setFontStyle] = useState<TextStyle>('sans');
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [reply, setReply] = useState('');
  const [viewersOpen, setViewersOpen] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const owners = useMemo(() => {
    const grouped = new Map<string, Story[]>();
    for (const story of stories) grouped.set(story.userId, [...(grouped.get(story.userId) || []), story]);
    return Array.from(grouped.values()).map((items) => items.sort((a, b) => a.createdAt - b.createdAt));
  }, [stories]);
  const ownStories = owners.find((items) => items[0]?.userId === currentUser.id);
  const selectedRef = viewer?.items[viewer.index];
  const selected = selectedRef ? stories.find((story) => story.id === selectedRef.id) || selectedRef : null;
  const durationMs = selected?.attachment ? 7000 : 5000;

  const showStory = (items: Story[], index: number) => {
    const story = items[index];
    if (!story) return;
    setError('');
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
    if (!image) {
      setImagePreview(null);
      return;
    }
    let active = true;
    void readImage(image).then((value) => {
      if (active) setImagePreview(value);
    }).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Could not preview image');
    });
    return () => {
      active = false;
    };
  }, [image]);

  const createStory = async () => {
    const caption = text.trim();
    if ((!caption && (mode === 'text' || !image)) || (mode === 'photo' && !image) || busy) return;
    setBusy(true);
    setError('');
    try {
      let attachmentId: string | undefined;
      if (mode === 'photo' && image) {
        const base64 = (await readImage(image)).split(',')[1] || '';
        const upload = await api.uploadFile(image.name, image.type, base64);
        attachmentId = upload.id;
      }
      await api.createStory({
        text: caption || undefined,
        attachmentId,
        background: mode === 'text' ? background : undefined,
        fontStyle: mode === 'text' ? fontStyle : undefined,
      });
      setText('');
      setImage(null);
      setComposerOpen(false);
      onStoriesChanged();
    } catch (err) {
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

  return (
    <>
      <div className="flex gap-4 overflow-x-auto corben-scroll px-4 py-4 border-b border-black/5 dark:border-white/10">
        <div className="relative w-[72px] shrink-0 flex flex-col items-center gap-1.5">
          <button type="button" onClick={() => ownStories && showStory(ownStories, 0)} aria-label={isRtl ? 'عرض حالتي' : 'View my status'} className="relative rounded-full p-[3px] bg-slate-300/80 dark:bg-white/20">
            <span className="block rounded-full bg-[#edf0f6] dark:bg-[#151c38] p-[2px]">
              <Avatar name={currentUser.displayName} color={currentUser.avatarColor} size={58} />
            </span>
          </button>
          <button type="button" onClick={() => { setError(''); setMode('photo'); setImage(null); setText(''); setComposerOpen(true); }} className="absolute top-[42px] start-[42px] z-10 w-6 h-6 rounded-full bg-[#7261e6] text-white flex items-center justify-center border-2 border-[#edf0f6] dark:border-[#151c38] shadow" aria-label={isRtl ? 'إضافة حالة' : 'Add status'}>
            <Plus className="w-4 h-4" />
          </button>
          <span className="max-w-full truncate text-[11px] font-medium">{isRtl ? 'حالتي' : 'My Status'}</span>
        </div>
        {owners.filter((items) => items[0]?.userId !== currentUser.id).map((items) => {
          const story = items[items.length - 1];
          const viewed = items.every((item) => item.viewedByMe);
          return (
            <button key={story.userId} type="button" onClick={() => showStory(items, 0)} className="w-[72px] shrink-0 flex flex-col items-center gap-1.5">
              <span className={`rounded-full p-[3px] ${viewed ? 'bg-slate-300 dark:bg-white/25' : 'bg-gradient-to-tr from-amber-400 via-fuchsia-500 to-violet-600'}`}>
                <span className="block rounded-full bg-[#edf0f6] dark:bg-[#151c38] p-[2px]">
                  <Avatar name={story.user.displayName} color={story.user.avatarColor} size={58} />
                </span>
              </span>
              <span className="max-w-full truncate text-[11px] font-medium">{story.user.displayName}</span>
            </button>
          );
        })}
      </div>

      {composerOpen && (
        <div className="fixed inset-0 z-[80] bg-[#090b16]/75 backdrop-blur-md flex items-center justify-center p-4" onClick={() => setComposerOpen(false)}>
          <section className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-[28px] bg-white dark:bg-[#171d38] text-[#141d3c] dark:text-white shadow-2xl border border-white/10" onClick={(event) => event.stopPropagation()}>
            <header className="flex items-center justify-between p-5 border-b border-black/5 dark:border-white/10">
              <div><p className="text-xs uppercase tracking-[.18em] text-violet-500 font-bold">Your moment</p><h2 className="text-xl font-bold mt-1">Create a status</h2></div>
              <button type="button" onClick={() => setComposerOpen(false)} aria-label="Close creator" className="w-10 h-10 rounded-full hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center"><X className="w-5 h-5" /></button>
            </header>
            <div className="p-5 space-y-4">
              <div className="flex p-1 rounded-2xl bg-slate-100 dark:bg-black/20">
                {(['photo', 'text'] as const).map((nextMode) => (
                  <button key={nextMode} type="button" onClick={() => setMode(nextMode)} className={`flex-1 rounded-xl py-2.5 text-sm font-semibold transition ${mode === nextMode ? 'bg-white dark:bg-white/10 shadow' : 'opacity-65'}`}>
                    {nextMode === 'photo' ? 'Photo' : 'Text status'}
                  </button>
                ))}
              </div>
              {mode === 'photo' ? (
                <div className="space-y-3">
                  <button type="button" onClick={() => fileRef.current?.click()} className="relative w-full aspect-[4/3] rounded-2xl overflow-hidden border border-dashed border-slate-300 dark:border-white/20 bg-slate-50 dark:bg-black/15 flex items-center justify-center">
                    {imagePreview ? <img src={imagePreview} alt="Status preview" className="absolute inset-0 w-full h-full object-cover" /> : <span className="flex flex-col items-center gap-2 text-sm opacity-65"><ImagePlus className="w-8 h-8" />Choose a photo</span>}
                    <span className="absolute bottom-3 end-3 w-10 h-10 rounded-full bg-black/55 text-white flex items-center justify-center"><ImagePlus className="w-5 h-5" /></span>
                  </button>
                  <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(event) => {
                    const file = event.target.files?.[0] || null;
                    event.target.value = '';
                    if (file && (file.size > MAX_IMAGE_BYTES || !file.type.startsWith('image/'))) {
                      setError('Choose an image up to 5 MB.');
                      return;
                    }
                    setError('');
                    setImage(file);
                  }} />
                  <textarea value={text} onChange={(event) => setText(event.target.value.slice(0, 500))} maxLength={500} placeholder="Add a caption…" rows={2} className="w-full rounded-2xl p-3.5 bg-slate-100 dark:bg-black/20 outline-none resize-none text-sm" />
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="relative aspect-[4/3] rounded-2xl overflow-hidden flex items-center justify-center p-8 text-white shadow-inner" style={{background}}>
                    <textarea autoFocus value={text} onChange={(event) => setText(event.target.value.slice(0, 500))} maxLength={500} placeholder="Type your status…" rows={4} className={`w-full bg-transparent text-center text-2xl font-bold leading-relaxed placeholder:text-white/65 outline-none resize-none ${fontStyle === 'serif' ? 'font-serif' : 'font-sans'}`} />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex gap-2">
                      {TEXT_BACKGROUNDS.map((color) => (
                        <button key={color} type="button" onClick={() => setBackground(color)} aria-label="Choose background" className={`w-8 h-8 rounded-full ring-offset-2 ring-offset-white dark:ring-offset-[#171d38] ${background === color ? 'ring-2 ring-violet-500' : ''}`} style={{background: color}} />
                      ))}
                    </div>
                    <button type="button" onClick={() => setFontStyle((style) => style === 'sans' ? 'serif' : 'sans')} className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/10 flex items-center gap-2 text-sm"><Type className="w-4 h-4" />{fontStyle === 'sans' ? 'Sans' : 'Serif'}</button>
                  </div>
                </div>
              )}
              {error && <p role="alert" className="text-sm text-rose-500">{error}</p>}
              <button type="button" disabled={busy || !text.trim() && (mode === 'text' || !image)} onClick={() => void createStory()} className="w-full min-h-12 rounded-2xl bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white font-bold shadow-lg shadow-violet-500/20 disabled:opacity-50">
                {busy ? 'Sharing…' : 'Share status'}
              </button>
            </div>
          </section>
        </div>
      )}

      {selected && viewer && (
        <div
          className="fixed inset-0 z-[80] bg-[#080910] text-white flex flex-col"
          onPointerDown={() => setPaused(true)}
          onPointerUp={() => setPaused(false)}
          onPointerCancel={() => setPaused(false)}
          onClick={(event) => {
            if ((event.target as HTMLElement).closest('[data-story-control]')) return;
            const rect = event.currentTarget.getBoundingClientRect();
            moveStory(event.clientX < rect.left + rect.width * 0.38 ? -1 : 1);
          }}
        >
          <div className="absolute inset-0" style={{background: selected.attachment ? '#080910' : selected.background || TEXT_BACKGROUNDS[0]}} />
          {selected.attachment && <img src={safeUrl(selected.attachment.url)} alt="Status" className="absolute inset-0 w-full h-full object-contain" />}
          <div className="relative z-10 flex flex-col h-full p-3 sm:p-5">
            <div className="flex gap-1 mb-4">
              {viewer.items.map((item, index) => (
                <div key={item.id} className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden">
                  <div className="h-full bg-white rounded-full transition-[width] duration-75 ease-linear" style={{width: index < viewer.index ? '100%' : index === viewer.index ? `${progress * 100}%` : '0%'}} />
                </div>
              ))}
            </div>
            <div data-story-control className="flex items-center gap-3">
              <Avatar name={selected.user.displayName} color={selected.user.avatarColor} size={40} />
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-sm truncate">{selected.user.displayName}</div>
                <div className="text-xs text-white/65">{new Date(selected.createdAt).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}</div>
              </div>
              <button type="button" onClick={() => setViewer(null)} aria-label="Close viewer" className="p-2"><X className="w-6 h-6" /></button>
            </div>
            <div className="flex-1 flex items-center justify-center p-8 pointer-events-none">
              {selected.text && <p className={`max-w-2xl text-center text-3xl sm:text-5xl font-bold leading-relaxed whitespace-pre-wrap break-words drop-shadow-lg ${selected.fontStyle === 'serif' ? 'font-serif' : ''}`}>{selected.text}</p>}
            </div>
            {selected.userId === currentUser.id ? (
              <button data-story-control type="button" onClick={() => { setPaused(true); setViewersOpen(true); }} className="self-start inline-flex items-center gap-2 rounded-full bg-black/35 px-4 py-2.5 text-sm backdrop-blur">
                <Eye className="w-4 h-4" /> Viewed by {selected.viewerCount}
              </button>
            ) : (
              <form data-story-control onSubmit={(event) => { event.preventDefault(); void sendReply(); }} className="flex gap-2 items-center pt-3">
                <input value={reply} onChange={(event) => setReply(event.target.value)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)} placeholder="Reply to status…" className="flex-1 min-w-0 rounded-full bg-white/15 border border-white/25 px-4 py-3 text-sm text-white placeholder:text-white/70 outline-none backdrop-blur" />
                <button type="submit" disabled={!reply.trim() || sendingReply} className="shrink-0 rounded-full px-4 py-3 bg-white text-slate-900 text-sm font-bold disabled:opacity-55">{sendingReply ? 'Sending' : 'Reply'}</button>
              </form>
            )}
            {error && <p role="alert" className="text-sm text-rose-200 pt-2">{error}</p>}
          </div>

          {viewersOpen && (
            <div className="absolute inset-0 z-20 bg-black/55 flex items-end" onClick={() => { setViewersOpen(false); setPaused(false); }}>
              <section data-story-control className="w-full max-h-[65vh] rounded-t-3xl bg-white dark:bg-[#171d38] text-[#141d3c] dark:text-white p-5 overflow-y-auto" onClick={(event) => event.stopPropagation()}>
                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mb-4" />
                <div className="flex items-center gap-2 mb-4"><Eye className="w-5 h-5 text-violet-500" /><h3 className="font-bold text-lg">Viewed by {selected.viewerCount}</h3></div>
                {selected.viewers?.length ? selected.viewers.map((entry) => (
                  <div key={entry.userId} className="flex items-center gap-3 py-2.5">
                    <Avatar name={entry.user.displayName} color={entry.user.avatarColor} size={40} online={entry.user.online} />
                    <span className="flex-1 text-sm font-semibold">{entry.user.displayName}</span>
                    <span className="text-xs opacity-60">{new Date(entry.viewedAt).toLocaleString()}</span>
                  </div>
                )) : <p className="text-sm opacity-60 py-5 text-center">No viewers yet</p>}
                <button type="button" onClick={() => { setViewersOpen(false); setPaused(false); }} className="w-full mt-3 rounded-xl py-3 bg-slate-100 dark:bg-white/10 font-semibold">Done</button>
              </section>
            </div>
          )}

          <button data-story-control type="button" onClick={() => moveStory(-1)} aria-label="Previous status" className="absolute start-0 top-1/3 bottom-1/3 w-[28%] z-[5] flex items-center justify-start p-3 opacity-0 hover:opacity-100"><ChevronLeft /></button>
          <button data-story-control type="button" onClick={() => moveStory(1)} aria-label="Next status" className="absolute end-0 top-1/3 bottom-1/3 w-[28%] z-[5] flex items-center justify-end p-3 opacity-0 hover:opacity-100"><ChevronRight /></button>
        </div>
      )}
    </>
  );
};

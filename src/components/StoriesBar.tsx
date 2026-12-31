import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ChevronLeft, ChevronRight, Eye, ImagePlus, Plus, X} from 'lucide-react';
import {api} from '../api';
import type {PublicUser, Story} from '../types';
import {Avatar} from './Avatar';
import {safeUrl} from '../utils/share';

interface StoriesBarProps {
  stories: Story[];
  currentUser: PublicUser;
  onStoriesChanged: () => void;
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export const StoriesBar: React.FC<StoriesBarProps> = ({stories, currentUser, onStoriesChanged}) => {
  const [composerOpen, setComposerOpen] = useState(false);
  const [viewer, setViewer] = useState<{items: Story[]; index: number} | null>(null);
  const [text, setText] = useState('');
  const [image, setImage] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const owners = useMemo(() => {
    const grouped = new Map<string, Story[]>();
    for (const story of stories) grouped.set(story.userId, [...(grouped.get(story.userId) || []), story]);
    return Array.from(grouped.values()).map((items) => items.sort((a, b) => a.createdAt - b.createdAt));
  }, [stories]);
  const ownStories = owners.find((items) => items[0]?.userId === currentUser.id);

  const showStory = (items: Story[], index: number) => {
    const story = items[index];
    if (!story) return;
    setError('');
    setViewer({items, index});
    void api.viewStory(story.id).then(onStoriesChanged).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Could not record story view');
    });
  };

  const createStory = async () => {
    if ((!text.trim() && !image) || busy) return;
    setBusy(true);
    setError('');
    try {
      let attachmentId: string | undefined;
      if (image) {
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = String(reader.result || '');
            const comma = result.indexOf(',');
            resolve(comma >= 0 ? result.slice(comma + 1) : result);
          };
          reader.onerror = () => reject(new Error('Could not read the selected image'));
          reader.readAsDataURL(image);
        });
        const upload = await api.uploadFile(image.name, image.type, base64);
        attachmentId = upload.id;
      }
      await api.createStory({text: text.trim() || undefined, attachmentId});
      setText('');
      setImage(null);
      setComposerOpen(false);
      onStoriesChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create story');
    } finally {
      setBusy(false);
    }
  };

  const viewedStory = viewer?.items[viewer.index];
  const selected = viewedStory
    ? stories.find((story) => story.id === viewedStory.id) || viewedStory
    : null;

  useEffect(() => {
    if (!selected) return;
    const timer = setTimeout(() => setViewer(null), Math.max(0, selected.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [selected?.id, selected?.expiresAt]);
  return (
    <>
      <div className="flex gap-3 overflow-x-auto corben-scroll px-3 py-3 border-b border-black/5 dark:border-white/10">
        <button
          type="button"
          onClick={() => (ownStories ? showStory(ownStories, 0) : setComposerOpen(true))}
          className="w-[66px] shrink-0 flex flex-col items-center gap-1.5 text-center"
          aria-label={ownStories ? 'View your story' : 'Add a story'}
        >
          <span className="relative">
            <Avatar name={currentUser.displayName} color={currentUser.avatarColor} size={54} />
            {!ownStories && (
              <span className="absolute -bottom-0.5 -end-0.5 w-6 h-6 rounded-full bg-[#7261e6] text-white flex items-center justify-center border-2 border-white dark:border-[#151c38]">
                <Plus className="w-4 h-4" />
              </span>
            )}
          </span>
          <span className="text-[11px] truncate max-w-full">{ownStories ? 'My status' : 'Add status'}</span>
        </button>
        {ownStories && (
          <button
            type="button"
            onClick={() => setComposerOpen(true)}
            className="w-[66px] shrink-0 flex flex-col items-center gap-1.5 text-center"
            aria-label="Add another status"
          >
            <span className="w-[54px] h-[54px] rounded-full border-2 border-dashed border-[#7261e6] text-[#7261e6] flex items-center justify-center">
              <Plus className="w-6 h-6" />
            </span>
            <span className="text-[11px] truncate max-w-full">Add status</span>
          </button>
        )}
        {owners.filter((items) => items[0]?.userId !== currentUser.id).map((items) => {
          const story = items[items.length - 1];
          return (
            <button
              key={story.userId}
              type="button"
              onClick={() => showStory(items, 0)}
              className="w-[66px] shrink-0 flex flex-col items-center gap-1.5 text-center"
            >
              <span className="rounded-full p-[3px] bg-gradient-to-tr from-amber-400 via-fuchsia-500 to-violet-600">
                <span className="block rounded-full p-[2px] bg-[#edf0f6] dark:bg-[#151c38]">
                  <Avatar name={story.user.displayName} color={story.user.avatarColor} size={48} />
                </span>
              </span>
              <span className="text-[11px] truncate max-w-full">{story.user.displayName}</span>
            </button>
          );
        })}
      </div>

      {composerOpen && (
        <div className="fixed inset-0 z-[60] bg-black/65 flex items-center justify-center p-4" onClick={() => setComposerOpen(false)}>
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#1b2342] text-[#141d3c] dark:text-white p-5 space-y-4 shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-lg">Add status</h2>
              <button type="button" onClick={() => setComposerOpen(false)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <textarea
              value={text}
              onChange={(event) => setText(event.target.value.slice(0, 500))}
              maxLength={500}
              placeholder="Share a thought..."
              rows={4}
              className="w-full rounded-2xl p-3 bg-[#edf0f6] dark:bg-[#131a34] outline-none resize-none"
            />
            {image && <p className="text-xs opacity-70 truncate">{image.name}</p>}
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0] || null;
                event.target.value = '';
                if (file && (file.size > MAX_IMAGE_BYTES || !file.type.startsWith('image/'))) {
                  setError('Choose an image up to 5 MB.');
                  return;
                }
                setError('');
                setImage(file);
              }}
            />
            {error && <p role="alert" className="text-sm text-rose-500">{error}</p>}
            <div className="flex justify-between gap-3">
              <button type="button" onClick={() => fileRef.current?.click()} className="min-h-11 px-4 rounded-xl bg-black/5 dark:bg-white/10 inline-flex items-center gap-2">
                <ImagePlus className="w-4 h-4" /> Add image
              </button>
              <button type="button" disabled={busy || (!text.trim() && !image)} onClick={() => void createStory()} className="min-h-11 px-5 rounded-xl bg-[#7261e6] text-white font-semibold disabled:opacity-50">
                {busy ? 'Posting…' : 'Post status'}
              </button>
            </div>
          </div>
        </div>
      )}

      {selected && viewer && (
        <div className="fixed inset-0 z-[60] bg-black text-white flex flex-col items-center justify-center p-4" onClick={() => setViewer(null)}>
          <button type="button" onClick={() => setViewer(null)} className="absolute top-5 end-5 p-2" aria-label="Close"><X className="w-6 h-6" /></button>
          <div className="absolute top-5 start-5 flex items-center gap-2">
            <Avatar name={selected.user.displayName} color={selected.user.avatarColor} size={38} />
            <div>
              <div className="font-semibold text-sm">{selected.user.displayName}</div>
              <div className="text-xs text-white/65">{new Date(selected.createdAt).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}</div>
            </div>
          </div>
          {selected.attachment && (
            <img src={safeUrl(selected.attachment.url)} alt="Story" className="max-w-full max-h-[72vh] object-contain rounded-xl" />
          )}
          {selected.text && <p className="max-w-xl text-center text-lg whitespace-pre-wrap break-words py-5">{selected.text}</p>}
          {selected.userId === currentUser.id && (
            <div className="absolute bottom-6 start-6 flex items-center gap-2 text-sm text-white/80">
              <Eye className="w-4 h-4" /> {selected.viewerCount}
            </div>
          )}
          {error && <p role="alert" className="absolute bottom-6 end-6 text-sm text-rose-300">{error}</p>}
          {viewer.index > 0 && (
            <button type="button" className="absolute start-3 top-1/2 -translate-y-1/2 p-3" aria-label="Previous story" onClick={(event) => { event.stopPropagation(); showStory(viewer.items, viewer.index - 1); }}>
              <ChevronLeft className="w-7 h-7" />
            </button>
          )}
          {viewer.index < viewer.items.length - 1 && (
            <button type="button" className="absolute end-3 top-1/2 -translate-y-1/2 p-3" aria-label="Next story" onClick={(event) => { event.stopPropagation(); showStory(viewer.items, viewer.index + 1); }}>
              <ChevronRight className="w-7 h-7" />
            </button>
          )}
        </div>
      )}
    </>
  );
};

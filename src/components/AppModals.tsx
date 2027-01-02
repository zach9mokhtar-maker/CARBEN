import React, {memo, useEffect, useMemo, useRef, useState} from 'react';
import {
  Ban,
  Camera,
  Check,
  Clock,
  BellRing,
  Database,
  Eye,
  Globe2,
  HelpCircle,
  KeyRound,
  Languages,
  Loader2,
  Lock,
  MessageCircle,
  MessageSquare,
  Moon,
  Palette,
  ShieldCheck,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Search,
  Sparkles,
  Share2,
  Shield,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import {api} from '../api';
import {Avatar} from './Avatar';
import {FluidAdditionsIcon, FluidCallsIcon, FluidChatsIcon, FluidRemoveFriendIcon, FluidTrashIcon, FluidVideoIcon} from './FluidIcons';
import {PresenceStatusBadge, PresenceStatusPicker, normalizePresenceStatus} from './PresenceStatus';
import {PWAInstallButton} from './PWAInstallButton';
import {formatAppDateTime, type TranslationKeys} from '../i18n';
import {useHorizontalDismiss, useHorizontalSwipeTabs, useSwipeDownDismiss} from '../hooks/useSwipeGestures';
import type {Attachment, CallLogEntry, CallType, Conversation, FriendRequest, PresenceStatus, PublicUser, SharePayload, Story, ThemeMode} from '../types';
import {safeUrl} from '../utils/share';

const AVATAR_COLORS = ['#a79df0', '#6366f1', '#22a094', '#eb8a34', '#34c759', '#3b82f6', '#ec4899', '#64748b'];

async function compressAvatar(file: File): Promise<string> {
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 320;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not process the selected photo');
    const cropSize = Math.min(image.width, image.height);
    const sourceX = (image.width - cropSize) / 2;
    const sourceY = (image.height - cropSize) / 2;
    context.drawImage(image, sourceX, sourceY, cropSize, cropSize, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => result ? resolve(result) : reject(new Error('Could not compress the selected photo')), 'image/jpeg', 0.82);
    });
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        if (dataUrl.length > 500_000) {
          reject(new Error('Compressed profile photo is too large'));
          return;
        }
        resolve(dataUrl);
      };
      reader.onerror = () => reject(new Error('Could not read the compressed photo'));
      reader.readAsDataURL(blob);
    });
  } finally {
    image.close();
  }
}

/* -------------------- Additions / Friend Requests & Discovery Modal -------------------- */
interface PeopleModalProps {
  open: boolean;
  t: TranslationKeys;
  isRtl?: boolean;
  currentUserId?: string;
  incomingRequests: FriendRequest[];
  outgoingRequests: FriendRequest[];
  onClose: () => void;
  onStartChat: (user: PublicUser) => void;
  onStartCall: (user: PublicUser, type: CallType) => void;
  onFriendsChanged: () => void;
  onRequestAdded?: (request: FriendRequest) => void;
  onReplaceRequest?: (tempId: string, request: FriendRequest) => void;
  onFriendMutationStart?: () => void;
  onFriendMutationEnd?: () => void;
  onFriendSnapshotUpdated?: (snapshot: {
    incomingRequests?: FriendRequest[];
    outgoingRequests?: FriendRequest[];
    friends?: PublicUser[];
  }) => void;
  onOptimisticRemoveRequest?: (requestId: string, list: 'incoming' | 'outgoing') => FriendRequest | undefined;
  onRestoreRequest?: (request: FriendRequest, list: 'incoming' | 'outgoing') => void;
  onOptimisticFriendAccepted?: (user: PublicUser) => void;
  onRollbackFriendAccepted?: (userId: string) => void;
  onConversationCreated?: (conversation: Conversation) => void;
  onOpenProfile: (user: PublicUser) => void;
}

const PeopleSearchRow = memo<{
  user: PublicUser;
  isBusy: boolean;
  isRtl: boolean;
  t: TranslationKeys;
  onOpenProfile: (user: PublicUser) => void;
  onStartChat: (user: PublicUser) => void;
  onClose: () => void;
  onSendRequest: (user: PublicUser) => void;
  onRespond: (requestId: string, action: 'accept' | 'decline' | 'cancel', userId?: string) => void;
}>(({user: u, isBusy, isRtl, t, onOpenProfile, onStartChat, onClose, onSendRequest, onRespond}) => {
  const status = u.friendStatus || (u.isContact ? 'friends' : 'none');
  const pendingLabel = isRtl ? 'تم الإرسال' : t.pending;
  const canMessageDirectly = status === 'friends' || u.onlyFriendsCanMessage !== true;
  const handleRowClick = () => {
    if (!canMessageDirectly) return;
    onClose();
    onStartChat(u);
  };
  return (
    <div
      role={canMessageDirectly ? 'button' : undefined}
      tabIndex={canMessageDirectly ? 0 : undefined}
      onClick={canMessageDirectly ? handleRowClick : undefined}
      onKeyDown={canMessageDirectly ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleRowClick(); } } : undefined}
      className={`flex items-center justify-between gap-2.5 p-3 rounded-[22px] bg-white/85 dark:bg-white/[0.06] border border-black/5 dark:border-white/8 ${
        canMessageDirectly ? 'cursor-pointer transition-colors hover:bg-white dark:hover:bg-white/[0.1] active:scale-[0.99]' : ''
      }`}
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onOpenProfile(u); }}
          aria-label={`View ${u.displayName}'s profile`}
          className="shrink-0"
        >
          <Avatar name={u.displayName} color={u.avatarColor} size={42} online={u.online} presenceStatus={u.presenceStatus} src={u.avatarUrl} />
        </button>
        <div className="min-w-0">
          <div className="font-bold text-sm truncate">{u.contactName || u.displayName}</div>
          <div className="text-xs opacity-60 truncate tabular-nums" dir="ltr">@{u.username}</div>
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
        {status === 'friends' ? (
          <span className="h-8 px-3 rounded-2xl bg-[#141d3c]/[0.06] dark:bg-white/10 inline-flex items-center gap-1.5 text-xs font-bold opacity-80">
            <FluidChatsIcon className="w-[14px] h-[14px] shrink-0" />
            <span>{isRtl ? 'صديق' : 'Friend'}</span>
          </span>
        ) : status === 'outgoing' ? (
          <span className="h-9 px-3 rounded-2xl bg-amber-500/15 text-amber-700 dark:text-amber-300 inline-flex items-center gap-1.5 text-xs font-bold">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>{pendingLabel}</span>
          </span>
        ) : status === 'incoming' && u.pendingRequestId ? (
          <>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onRespond(u.pendingRequestId!, 'accept', u.id)}
              className="corben-nav-active corben-action-tap h-9 px-3 rounded-2xl text-xs font-bold disabled:opacity-50"
            >
              {t.acceptRequest}
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onRespond(u.pendingRequestId!, 'decline', u.id)}
              className="corben-action-tap h-9 px-3 rounded-2xl bg-rose-500/12 text-rose-600 dark:text-rose-400 text-xs font-bold disabled:opacity-50"
            >
              {t.declineRequest}
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onSendRequest(u)}
            className="corben-nav-active corben-action-tap h-9 px-3 rounded-2xl inline-flex items-center gap-1.5 text-xs font-bold disabled:opacity-50"
          >
            <FluidAdditionsIcon className="w-[15px] h-[15px] shrink-0" />
            <span>{t.addFriend}</span>
          </button>
        )}
      </div>
    </div>
  );
});

const IncomingRequestRow = memo<{
  req: FriendRequest;
  isBusy: boolean;
  t: TranslationKeys;
  onOpenProfile: (user: PublicUser) => void;
  onRespond: (requestId: string, action: 'accept' | 'decline' | 'cancel', userId?: string) => void;
}>(({req, isBusy, t, onOpenProfile, onRespond}) => (
  <div className="flex items-center justify-between gap-2.5 p-3 rounded-[22px] bg-white/85 dark:bg-white/[0.06] border border-black/5 dark:border-white/8">
    <div className="flex items-center gap-3 min-w-0 flex-1">
      <button type="button" onClick={() => onOpenProfile(req.user)} aria-label={`View ${req.user.displayName}'s profile`} className="shrink-0">
        <Avatar name={req.user.displayName} color={req.user.avatarColor} size={42} online={req.user.online} presenceStatus={req.user.presenceStatus} src={req.user.avatarUrl} />
      </button>
      <div className="min-w-0">
        <div className="font-bold text-sm truncate">{req.user.displayName}</div>
        <div className="text-xs opacity-60 truncate tabular-nums" dir="ltr">@{req.user.username}</div>
      </div>
    </div>
    <div className="flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        disabled={isBusy}
        onClick={() => onRespond(req.id, 'accept', req.user.id)}
        className="corben-nav-active corben-action-tap h-9 px-3.5 rounded-2xl text-xs font-bold disabled:opacity-50"
      >
        {t.acceptRequest}
      </button>
      <button
        type="button"
        disabled={isBusy}
        onClick={() => onRespond(req.id, 'decline', req.user.id)}
        className="corben-action-tap h-9 px-3 rounded-2xl bg-rose-500/12 text-rose-600 dark:text-rose-400 text-xs font-bold disabled:opacity-50"
      >
        {t.declineRequest}
      </button>
    </div>
  </div>
));

const OutgoingRequestRow = memo<{
  req: FriendRequest;
  isBusy: boolean;
  isRtl: boolean;
  t: TranslationKeys;
  onOpenProfile: (user: PublicUser) => void;
  onRespond: (requestId: string, action: 'accept' | 'decline' | 'cancel', userId?: string) => void;
}>(({req, isBusy, isRtl, t, onOpenProfile, onRespond}) => (
  <div className="flex items-center justify-between gap-2.5 p-3 rounded-[22px] bg-white/85 dark:bg-white/[0.06] border border-black/5 dark:border-white/8">
    <div className="flex items-center gap-3 min-w-0 flex-1">
      <button type="button" onClick={() => onOpenProfile(req.user)} aria-label={`View ${req.user.displayName}'s profile`} className="shrink-0">
        <Avatar name={req.user.displayName} color={req.user.avatarColor} size={42} online={req.user.online} presenceStatus={req.user.presenceStatus} src={req.user.avatarUrl} />
      </button>
      <div className="min-w-0">
        <div className="font-bold text-sm truncate">{req.user.displayName}</div>
        <div className="text-xs opacity-60 truncate tabular-nums" dir="ltr">@{req.user.username} · {isRtl ? 'تم الإرسال' : t.pending}</div>
      </div>
    </div>
    <button
      type="button"
      disabled={isBusy}
      onClick={() => onRespond(req.id, 'cancel', req.user.id)}
      className="corben-action-tap h-9 px-3.5 rounded-2xl bg-[#141d3c]/[0.06] dark:bg-white/10 text-xs font-bold disabled:opacity-50 shrink-0"
    >
      {t.cancelRequest}
    </button>
  </div>
));

export const PeopleModal: React.FC<PeopleModalProps> = ({
  open,
  t,
  isRtl = true,
  currentUserId,
  incomingRequests,
  outgoingRequests,
  onClose,
  onStartChat,
  onFriendsChanged,
  onRequestAdded,
  onReplaceRequest,
  onFriendMutationStart,
  onFriendMutationEnd,
  onFriendSnapshotUpdated,
  onOptimisticRemoveRequest,
  onRestoreRequest,
  onOptimisticFriendAccepted,
  onRollbackFriendAccepted,
  onConversationCreated,
  onOpenProfile,
}) => {
  const [tab, setTab] = useState<'search' | 'incoming' | 'outgoing'>('search');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PublicUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyIds, setBusyIds] = useState<string[]>([]);
  const [actionError, setActionError] = useState('');
  const inFlightRef = useRef<Set<string>>(new Set());
  const searchControllerRef = useRef<AbortController | null>(null);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchSeqRef = useRef(0);
  const peopleSheetSwipe = useSwipeDownDismiss<HTMLDivElement>({
    enabled: open,
    onDismiss: onClose,
  });
  const peopleTabSwipe = useHorizontalSwipeTabs<'search' | 'incoming' | 'outgoing'>({
    tabs: ['search', 'incoming', 'outgoing'] as const,
    activeTab: tab,
    onChange: setTab,
    isRtl,
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    setActionError('');
    if (incomingRequests.length > 0 && !query.trim()) {
      setTab('incoming');
    } else {
      setTab('search');
    }
    onFriendsChanged();
  }, [open]);

  const runSearch = (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    searchControllerRef.current?.abort();
    if (!trimmed) {
      setResults([]);
      setLoading(false);
      return;
    }
    const seq = ++searchSeqRef.current;
    const controller = new AbortController();
    searchControllerRef.current = controller;
    setLoading(true);
    api
      .searchUsers(trimmed, 'discover', controller.signal)
      .then((res) => {
        if (searchSeqRef.current === seq) {
          setResults(res.users);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (searchSeqRef.current !== seq || (err instanceof DOMException && err.name === 'AbortError')) return;
        setResults([]);
        setLoading(false);
      });
  };

  useEffect(() => {
    if (!open || tab !== 'search') return;
    const trimmed = query.trim();
    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    searchControllerRef.current?.abort();
    if (!trimmed) {
      setResults([]);
      setLoading(false);
      return;
    }
    searchTimerRef.current = setTimeout(() => {
      runSearch(trimmed);
    }, 150);
    return () => {
      if (searchTimerRef.current) {
        clearTimeout(searchTimerRef.current);
        searchTimerRef.current = null;
      }
      searchControllerRef.current?.abort();
    };
  }, [open, tab, query]);

  if (!open) return null;

  const setBusy = (id: string, busy: boolean) => {
    setBusyIds((prev) => (busy ? (prev.includes(id) ? prev : [...prev, id]) : prev.filter((item) => item !== id)));
  };

  const handleSendRequest = async (user: PublicUser) => {
    if (inFlightRef.current.has(user.id)) return;
    inFlightRef.current.add(user.id);
    setActionError('');

    const prevStatus = user.friendStatus;
    const prevIsContact = user.isContact;
    const prevPendingId = user.pendingRequestId;
    const tempId = `temp-${user.id}`;
    const optimisticReq: FriendRequest = {
      id: tempId,
      fromUserId: currentUserId || '',
      toUserId: user.id,
      status: 'pending',
      createdAt: Date.now(),
      user: {...user, friendStatus: 'outgoing', pendingRequestId: tempId},
    };

    // Instant 0ms optimistic UI update (both button label & outgoing list)
    onFriendMutationStart?.();
    setResults((prev) => prev.map((item) => (
      item.id === user.id
        ? {...item, friendStatus: 'outgoing', isContact: false, pendingRequestId: tempId}
        : item
    )));
    onRequestAdded?.(optimisticReq);

    try {
      const res = await api.sendFriendRequest(user.id);
      const isNowFriends = res.status === 'accepted' || res.status === 'friends';
      setResults((prev) => prev.map((item) => (
        item.id === user.id
          ? {
              ...item,
              friendStatus: isNowFriends ? 'friends' : 'outgoing',
              isContact: isNowFriends,
              pendingRequestId: isNowFriends ? undefined : res.request?.id,
            }
          : item
      )));
      if (res.incomingRequests || res.outgoingRequests || res.friends) {
        onFriendSnapshotUpdated?.(res);
      } else if (isNowFriends) {
        onOptimisticRemoveRequest?.(tempId, 'outgoing');
        onOptimisticFriendAccepted?.({...user, isContact: true, friendStatus: 'friends', pendingRequestId: undefined});
      } else if (res.request) {
        if (onReplaceRequest) onReplaceRequest(tempId, res.request);
        else onRequestAdded?.(res.request);
      }
      if (res.conversation && onConversationCreated) onConversationCreated(res.conversation);
    } catch (err) {
      // Roll back optimistic state on error
      onOptimisticRemoveRequest?.(tempId, 'outgoing');
      setResults((prev) => prev.map((item) => (
        item.id === user.id
          ? {...item, friendStatus: prevStatus, isContact: prevIsContact, pendingRequestId: prevPendingId}
          : item
      )));
      setActionError(err instanceof Error ? err.message : 'Could not send friend request');
    } finally {
      inFlightRef.current.delete(user.id);
      onFriendMutationEnd?.();
    }
  };

  const handleRespond = async (requestId: string, action: 'accept' | 'decline' | 'cancel', userId?: string) => {
    if (inFlightRef.current.has(requestId)) return;
    inFlightRef.current.add(requestId);
    setBusy(requestId, true);
    setActionError('');
    onFriendMutationStart?.();

    const list: 'incoming' | 'outgoing' = action === 'cancel' ? 'outgoing' : 'incoming';
    const removedRequest = onOptimisticRemoveRequest?.(requestId, list);
    const prevResult = userId ? results.find((item) => item.id === userId) : undefined;
    const acceptedUser = action === 'accept' ? (removedRequest?.user || prevResult) : undefined;

    // Instant optimistic UI update (0ms)
    if (acceptedUser && onOptimisticFriendAccepted) {
      onOptimisticFriendAccepted({...acceptedUser, isContact: true, friendStatus: 'friends', pendingRequestId: undefined});
    }
    if (userId) {
      setResults((prev) => prev.map((item) => (
        item.id === userId
          ? {
              ...item,
              friendStatus: action === 'accept' ? 'friends' : 'none',
              isContact: action === 'accept',
              pendingRequestId: undefined,
            }
          : item
      )));
    }

    try {
      const targetMeta = userId
        ? action === 'cancel'
          ? {toUserId: userId}
          : {fromUserId: userId}
        : undefined;
      const res = await api.respondToFriendRequest(requestId, action, targetMeta);
      if (res.incomingRequests || res.outgoingRequests || res.friends) {
        onFriendSnapshotUpdated?.(res);
      }
      if (res.conversation && onConversationCreated) onConversationCreated(res.conversation);
    } catch (err) {
      // Roll back optimistic state on genuine failure
      if (acceptedUser && onRollbackFriendAccepted) {
        onRollbackFriendAccepted(acceptedUser.id);
      }
      if (removedRequest && onRestoreRequest) {
        onRestoreRequest(removedRequest, list);
      }
      if (prevResult && userId) {
        setResults((prev) => prev.map((item) => (item.id === userId ? prevResult : item)));
      }
      setActionError(err instanceof Error ? err.message : 'Could not update friend request');
    } finally {
      inFlightRef.current.delete(requestId);
      setBusy(requestId, false);
      onFriendMutationEnd?.();
    }
  };

  return (
    <div ref={peopleSheetSwipe.backdropRef} className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4 will-change-[opacity]" onClick={onClose}>
      <div
        ref={peopleSheetSwipe.sheetRef}
        {...peopleSheetSwipe.handlers}
        className="corben-modal-panel w-full sm:max-w-md max-h-[84vh] flex flex-col rounded-t-[22px] sm:rounded-[22px] bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white shadow-2xl overflow-hidden will-change-transform"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mt-3 sm:hidden" />
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl corben-nav-active">
              <FluidAdditionsIcon className="h-[19px] w-[19px]" />
            </span>
            <h2 className="text-lg font-bold truncate">{t.additions}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 shrink-0 flex items-center justify-center rounded-2xl border border-slate-200/80 bg-white/70 hover:bg-white dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10 transition"
            aria-label={t.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div
          {...peopleTabSwipe.handlers}
          className="px-3 pt-3 pb-2 border-b border-slate-200/70 dark:border-white/10"
        >
          <div className="grid grid-cols-3 gap-1 rounded-2xl bg-black/[0.04] p-1 dark:bg-white/[0.06]">
            {([
              {id: 'search', label: isRtl ? 'بحث' : 'Search', count: 0},
              {id: 'incoming', label: t.incomingRequests, count: incomingRequests.length},
              {id: 'outgoing', label: t.outgoingRequests, count: outgoingRequests.length},
            ] as const).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`corben-action-tap relative flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold transition ${
                  tab === item.id ? 'corben-nav-active' : 'opacity-70 hover:opacity-100'
                }`}
              >
                <span className="truncate">{item.label}</span>
                {item.count > 0 && (
                  <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white tabular-nums">
                    {item.count}
                  </span>
                )}
              </button>
            ))}
          </div>

          {tab === 'search' && (
            <div className="mt-2.5 flex items-center gap-2 px-3.5 min-h-[46px] rounded-[22px] bg-white dark:bg-[#141b35] border border-slate-200 dark:border-white/10">
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin opacity-60 shrink-0" />
              ) : (
                <Search className="w-4 h-4 opacity-50 shrink-0" />
              )}
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    runSearch(query);
                  }
                }}
                placeholder={t.searchByUsernameOrName}
                className="flex-1 min-w-0 bg-transparent text-sm outline-none"
                autoFocus
              />
            </div>
          )}
        </div>

        <div
          ref={peopleTabSwipe.containerRef}
          {...peopleTabSwipe.handlers}
          className="corben-list-scroll flex-1 overflow-y-auto corben-scroll p-3 space-y-2 will-change-transform"
        >
          {tab === 'search' && (
            !query.trim() ? (
              <div className="py-10 text-center text-sm opacity-65 px-4">{t.discoverHint}</div>
            ) : loading ? (
              <div className="py-10 flex items-center justify-center gap-2 text-sm opacity-65">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>{isRtl ? 'جاري البحث...' : 'Searching...'}</span>
              </div>
            ) : results.length === 0 ? (
              <div className="py-10 text-center text-sm opacity-65 px-4">
                {isRtl
                  ? 'لم يتم العثور على مستخدم مطابق — جرب الاسم الكامل أو @username'
                  : 'No matching user found — try the full name or @username'}
              </div>
            ) : (
              results.map((u) => (
                <PeopleSearchRow
                  key={u.id}
                  user={u}
                  isBusy={busyIds.includes(u.id) || Boolean(u.pendingRequestId && busyIds.includes(u.pendingRequestId))}
                  isRtl={isRtl}
                  t={t}
                  onOpenProfile={onOpenProfile}
                  onStartChat={onStartChat}
                  onClose={onClose}
                  onSendRequest={(target) => void handleSendRequest(target)}
                  onRespond={(id, action, uid) => void handleRespond(id, action, uid)}
                />
              ))
            )
          )}

          {tab === 'incoming' && (
            incomingRequests.length === 0 ? (
              <div className="py-10 text-center text-sm opacity-65">{t.noIncomingRequests}</div>
            ) : (
              incomingRequests.map((req) => (
                <IncomingRequestRow
                  key={req.id}
                  req={req}
                  isBusy={busyIds.includes(req.id)}
                  t={t}
                  onOpenProfile={onOpenProfile}
                  onRespond={(id, action, uid) => void handleRespond(id, action, uid)}
                />
              ))
            )
          )}

          {tab === 'outgoing' && (
            outgoingRequests.length === 0 ? (
              <div className="py-10 text-center text-sm opacity-65">{t.noOutgoingRequests}</div>
            ) : (
              outgoingRequests.map((req) => (
                <OutgoingRequestRow
                  key={req.id}
                  req={req}
                  isBusy={busyIds.includes(req.id)}
                  isRtl={isRtl}
                  t={t}
                  onOpenProfile={onOpenProfile}
                  onRespond={(id, action, uid) => void handleRespond(id, action, uid)}
                />
              ))
            )
          )}

          {actionError && <p role="alert" className="px-3 pb-2 text-xs text-rose-500">{actionError}</p>}
        </div>
      </div>
    </div>
  );
};

/* -------------------- New Group Modal -------------------- */
interface NewGroupModalProps {
  open: boolean;
  isRtl?: boolean;
  t: TranslationKeys;
  onClose: () => void;
  onCreated: (conv: Conversation) => void;
}

export const NewGroupModal: React.FC<NewGroupModalProps> = ({open, isRtl: isRtlProp, t, onClose, onCreated}) => {
  const isRtl = isRtlProp ?? (typeof document !== 'undefined' && document.documentElement.dir === 'rtl');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [contacts, setContacts] = useState<PublicUser[]>([]);
  const [searchResults, setSearchResults] = useState<PublicUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedMap, setSelectedMap] = useState<Record<string, PublicUser>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const groupSheetSwipe = useSwipeDownDismiss<HTMLFormElement>({
    enabled: open,
    onDismiss: onClose,
  });

  useEffect(() => {
    if (!open) return;
    setName('');
    setDescription('');
    setSearchQuery('');
    setSearchResults([]);
    setSelectedMap({});
    setError('');
    api
      .searchUsers('', 'known')
      .then((res) => setContacts(res.users))
      .catch(() => setContacts([]));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    setSearching(true);
    const timer = window.setTimeout(() => {
      api
        .searchUsers(trimmed, 'discover', controller.signal)
        .then((res) => {
          if (!controller.signal.aborted) setSearchResults(res.users);
        })
        .catch(() => {
          if (!controller.signal.aborted) setSearchResults([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, searchQuery]);

  if (!open) return null;

  const selectedIds = Object.keys(selectedMap);
  const selectedUsers = Object.values(selectedMap);
  const isUserRestricted = (u: PublicUser) =>
    u.onlyFriendsCanMessage === true && u.friendStatus !== 'friends' && !u.isContact;

  const toggle = (u: PublicUser) => {
    if (isUserRestricted(u)) return;
    setSelectedMap((prev) => {
      if (u.id in prev) {
        const next = {...prev};
        delete next[u.id];
        return next;
      }
      return {...prev, [u.id]: u};
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2 || saving) return;
    setSaving(true);
    setError('');
    try {
      const {conversation} = await api.createGroup(name.trim(), description.trim(), selectedIds);
      onCreated(conversation);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : (isRtl ? 'تعذر إنشاء المجموعة' : 'Could not create group'));
    } finally {
      setSaving(false);
    }
  };

  const trimmedQuery = searchQuery.trim();
  const displayUsers = trimmedQuery ? searchResults : contacts;
  const contactIdSet = new Set(contacts.map((c) => c.id));
  const sortedUsers = [...displayUsers].sort((a, b) => {
    const aFriend = contactIdSet.has(a.id) || a.friendStatus === 'friends' || a.isContact ? 0 : 1;
    const bFriend = contactIdSet.has(b.id) || b.friendStatus === 'friends' || b.isContact ? 0 : 1;
    if (aFriend !== bFriend) return aFriend - bFriend;
    const aRestricted = isUserRestricted(a) ? 1 : 0;
    const bRestricted = isUserRestricted(b) ? 1 : 0;
    return aRestricted - bRestricted;
  });

  return (
    <div ref={groupSheetSwipe.backdropRef} className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4 will-change-[opacity]" onClick={onClose}>
      <form
        ref={groupSheetSwipe.sheetRef}
        {...groupSheetSwipe.handlers}
        onSubmit={handleCreate}
        className="corben-modal-panel w-full sm:max-w-md max-h-[88vh] flex flex-col rounded-t-[22px] sm:rounded-[22px] bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white shadow-2xl overflow-hidden will-change-transform"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mt-3 sm:hidden" />
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-[#7261e6]" />
            <h2 className="text-lg font-bold">{t.newGroup}</h2>
          </div>
          <button type="button" onClick={onClose} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-2xl hover:bg-black/5 dark:hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto touch-pan-y corben-scroll">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t.groupName}
            className="w-full min-h-[48px] px-4 rounded-2xl bg-white dark:bg-[#141b35] border border-slate-200 dark:border-white/10 text-sm outline-none"
            required
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t.groupDesc}
            className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-[#141b35] border border-slate-200 dark:border-white/10 text-sm outline-none"
          />

          {selectedUsers.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {selectedUsers.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => toggle(u)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#7261e6]/15 border border-[#7261e6]/30 ps-1 pe-2.5 py-1 text-xs font-semibold"
                >
                  <Avatar name={u.displayName} color={u.avatarColor} size={22} src={u.avatarUrl} />
                  <span className="max-w-[120px] truncate">{u.contactName || u.displayName}</span>
                  <X className="w-3.5 h-3.5 opacity-70" />
                </button>
              ))}
            </div>
          )}

          <div className="relative pt-1">
            <Search className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 mt-0.5 w-4 h-4 opacity-50" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isRtl ? 'ابحث باسم المستخدم أو @username لإضافة أي شخص...' : 'Search by name or @username to add anyone…'}
              className="w-full min-h-[44px] ps-10 pe-9 rounded-2xl bg-white dark:bg-[#141b35] border border-slate-200 dark:border-white/10 text-sm outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={t.close}
                className="absolute end-2.5 top-1/2 -translate-y-1/2 mt-0.5 flex h-6 w-6 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="w-3.5 h-3.5 opacity-60" />
              </button>
            )}
          </div>

          <div className="pt-1 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold opacity-70 px-1">
              <span>
                {trimmedQuery
                  ? (isRtl ? 'نتائج البحث' : 'Search results')
                  : t.addMember}
              </span>
              {searching && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            </div>
            {sortedUsers.length === 0 ? (
              <div className="text-xs opacity-60 py-5 text-center px-3">
                {trimmedQuery
                  ? (searching
                      ? (isRtl ? 'جارٍ البحث...' : 'Searching…')
                      : (isRtl ? 'لم يتم العثور على مستخدمين بهذا الاسم' : 'No users found matching your search'))
                  : (isRtl ? 'ابحث بالأعلى لإضافة أي مستخدم مسجّل في CORBEN' : 'Search above to find and add any CORBEN user')}
              </div>
            ) : (
              sortedUsers.map((u) => {
                const picked = u.id in selectedMap;
                const restricted = isUserRestricted(u);
                const isFriend = contactIdSet.has(u.id) || u.friendStatus === 'friends' || u.isContact;
                return (
                  <button
                    key={u.id}
                    type="button"
                    disabled={restricted}
                    onClick={() => toggle(u)}
                    className={`w-full flex items-center justify-between gap-2 p-2.5 rounded-2xl transition ${
                      restricted
                        ? 'opacity-55 cursor-not-allowed bg-black/[0.02] dark:bg-white/[0.03] border border-transparent'
                        : picked
                          ? 'bg-[#7261e6]/15 border border-[#7261e6]/40'
                          : 'hover:bg-black/5 dark:hover:bg-white/5 border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0 text-start">
                      <Avatar name={u.displayName} color={u.avatarColor} size={38} src={u.avatarUrl} online={u.online} presenceStatus={u.presenceStatus} />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold truncate">{u.contactName || u.displayName}</span>
                        <span className="flex items-center gap-1.5 text-[11px] opacity-60 truncate">
                          <span dir="ltr">@{u.username}</span>
                          {isFriend && !restricted && (
                            <span className="rounded-full bg-[#1f2c56]/10 dark:bg-white/10 px-1.5 py-0.5 text-[10px] font-bold">
                              {isRtl ? 'صديق' : 'Friend'}
                            </span>
                          )}
                        </span>
                      </span>
                    </span>
                    {restricted ? (
                      <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 px-2 py-1 text-[10px] font-bold">
                        <Lock className="w-3 h-3" />
                        {isRtl ? 'للأصدقاء فقط' : 'Friends only'}
                      </span>
                    ) : picked ? (
                      <Check className="w-4 h-4 shrink-0 text-[#7261e6]" />
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
          {error && <p role="alert" className="text-xs font-semibold text-rose-600 dark:text-rose-300 text-center">{error}</p>}
        </div>

        <div className="p-4 border-t border-slate-200 dark:border-white/10">
          <button
            type="submit"
            disabled={name.trim().length < 2 || saving}
            className="corben-metal-btn w-full min-h-[50px] rounded-2xl font-bold text-sm disabled:opacity-50"
          >
            {saving ? '...' : t.create}
          </button>
        </div>
      </form>
    </div>
  );
};

/* -------------------- Group Info / Permissions Modal -------------------- */
interface GroupInfoModalProps {
  conversation: Conversation | null;
  currentUserId: string;
  t: TranslationKeys;
  onOpenProfile: (user: PublicUser) => void;
  onClose: () => void;
  onUpdated: (conv: Conversation) => void;
  onLeft: (convId: string) => void;
}

export const GroupInfoModal: React.FC<GroupInfoModalProps> = ({
  conversation,
  currentUserId,
  t,
  onOpenProfile,
  onClose,
  onUpdated,
  onLeft,
}) => {
  const [availableUsers, setAvailableUsers] = useState<PublicUser[]>([]);
  const [adding, setAdding] = useState(false);
  const groupInfoSwipe = useSwipeDownDismiss<HTMLDivElement>({
    enabled: Boolean(conversation && conversation.type === 'group'),
    onDismiss: onClose,
  });

  useEffect(() => {
    if (!conversation) return;
    api
      .searchUsers('')
      .then((res) => setAvailableUsers(res.users.filter((u) => !conversation.memberIds.includes(u.id))))
      .catch(() => setAvailableUsers([]));
  }, [conversation?.id, conversation?.memberIds.length]);

  if (!conversation || conversation.type !== 'group') return null;

  const isAdmin = conversation.adminIds.includes(currentUserId);

  const handleToggleAdmin = async (memberId: string) => {
    const res = await api.toggleGroupAdmin(conversation.id, memberId);
    onUpdated(res.conversation);
  };

  const handleRemove = async (memberId: string) => {
    await api.removeGroupMember(conversation.id, memberId);
    if (memberId === currentUserId) {
      onLeft(conversation.id);
      onClose();
    }
  };

  const handleAdd = async (memberId: string) => {
    const res = await api.addGroupMember(conversation.id, memberId);
    onUpdated(res.conversation);
    setAdding(false);
  };

  return (
    <div ref={groupInfoSwipe.backdropRef} className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4 will-change-[opacity]" onClick={onClose}>
      <div
        ref={groupInfoSwipe.sheetRef}
        {...groupInfoSwipe.handlers}
        className="corben-modal-panel w-full sm:max-w-md max-h-[85vh] flex flex-col rounded-t-[22px] sm:rounded-[22px] bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white shadow-2xl overflow-hidden will-change-transform"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mt-3 sm:hidden" />
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10">
          <h2 className="text-lg font-bold truncate">{conversation.name}</h2>
          <button onClick={onClose} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-2xl hover:bg-black/5 dark:hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto corben-scroll space-y-4">
          <div className="flex flex-col items-center text-center py-2">
            <Avatar name={conversation.name} color={conversation.avatarColor} size={68} isGroup />
            <div className="mt-3 text-base font-bold">{conversation.name}</div>
            {conversation.description && <p className="text-xs opacity-70 mt-1">{conversation.description}</p>}
            <div className="text-xs opacity-60 mt-1 tabular-nums">
              {conversation.members.length} {t.members}
            </div>
          </div>

          {isAdmin && (
            <div>
              <button
                onClick={() => setAdding((v) => !v)}
                className="corben-metal-btn w-full min-h-[44px] rounded-2xl text-sm font-semibold flex items-center justify-center gap-2"
              >
                <UserPlus className="w-4 h-4" />
                <span>{t.addMember}</span>
              </button>
              {adding && (
                <div className="mt-2 space-y-1 max-h-40 overflow-y-auto corben-scroll">
                  {availableUsers.map((u) => (
                    <button
                      key={u.id}
                      onClick={() => handleAdd(u.id)}
                      className="w-full flex items-center gap-2.5 p-2 rounded-2xl hover:bg-black/5 dark:hover:bg-white/10 text-start"
                    >
                      <Avatar name={u.displayName} color={u.avatarColor} size={32} src={u.avatarUrl} />
                      <span className="text-sm font-medium">{u.displayName}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="space-y-2">
            {conversation.members.map((m) => {
              const memberIsAdmin = conversation.adminIds.includes(m.id);
              return (
                <div key={m.id} className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-black/4 dark:bg-white/5">
                  <div className="flex items-center gap-3 min-w-0">
                    <button type="button" onClick={() => onOpenProfile(m)} aria-label={`View ${m.displayName}'s profile`}><Avatar name={m.displayName} color={m.avatarColor} size={38} online={m.online} src={m.avatarUrl} /></button>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{m.displayName}</div>
                      {memberIsAdmin && <div className="text-[11px] text-[#7261e6] font-semibold">{t.admin}</div>}
                    </div>
                  </div>

                  {isAdmin && m.id !== currentUserId && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => handleToggleAdmin(m.id)}
                        className="p-2 rounded-2xl hover:bg-black/10 dark:hover:bg-white/10"
                        title={memberIsAdmin ? t.removeAdmin : t.makeAdmin}
                      >
                        <Shield className={`w-4 h-4 ${memberIsAdmin ? 'text-[#7261e6]' : 'opacity-60'}`} />
                      </button>
                      <button
                        onClick={() => handleRemove(m.id)}
                        className="p-2 rounded-2xl hover:bg-rose-500/15 text-rose-500"
                        title={t.removeMember}
                      >
                        <UserMinus className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="p-4 border-t border-slate-200 dark:border-white/10">
          <button
            onClick={() => handleRemove(currentUserId)}
            className="w-full min-h-[46px] rounded-2xl bg-rose-500/15 text-rose-600 dark:text-rose-300 font-bold text-sm flex items-center justify-center gap-2 hover:bg-rose-500/25 transition"
          >
            <Trash2 className="w-4 h-4" />
            <span>{t.leaveGroup}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

/* -------------------- Contacts Modal -------------------- */
interface ContactsModalProps {
  open: boolean;
  t: TranslationKeys;
  onClose: () => void;
  onStartChat: (u: PublicUser) => void;
  onStartCall: (u: PublicUser, type: CallType) => void;
  onOpenPeople: () => void;
  onToggleContact: (user: PublicUser) => Promise<void>;
  stories: Story[];
  optimisticContacts?: PublicUser[];
  onOpenProfile: (user: PublicUser) => void;
}

export const ContactsModal: React.FC<ContactsModalProps> = ({
  open,
  t,
  onClose,
  onStartChat,
  onStartCall,
  onOpenPeople,
  onToggleContact,
  stories,
  optimisticContacts = [],
  onOpenProfile,
}) => {
  const [contacts, setContacts] = useState<PublicUser[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [actionError, setActionError] = useState('');
  const contactsSheetSwipe = useSwipeDownDismiss<HTMLDivElement>({
    enabled: open,
    onDismiss: onClose,
  });
  const storyStateByUser = useMemo(() => {
    const state = new Map<string, {unseen: boolean}>();
    for (const story of stories) {
      if (story.userId === '') continue;
      const current = state.get(story.userId) || {unseen: false};
      current.unseen ||= !story.viewedByMe;
      state.set(story.userId, current);
    }
    return state;
  }, [stories]);
  const mergedContacts = useMemo(() => {
    const byId = new Map<string, PublicUser>();
    for (const c of optimisticContacts) byId.set(c.id, c);
    for (const c of contacts) byId.set(c.id, c);
    return Array.from(byId.values());
  }, [contacts, optimisticContacts]);
  const visibleContacts = useMemo(() => {
    const needle = query.trim().toLowerCase().replace(/^@+/, '');
    if (!needle) return mergedContacts;
    return mergedContacts.filter((user) =>
      user.username.toLowerCase().includes(needle) ||
      user.displayName.toLowerCase().includes(needle) ||
      (user.contactName || '').toLowerCase().includes(needle),
    );
  }, [mergedContacts, query]);

  const loadContacts = () => {
    setLoading(true);
    api
      .getContacts()
      .then((res) => setContacts(res.contacts))
      .catch(() => setContacts([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!open) return;
    setActionError('');
    loadContacts();
  }, [open]);

  if (!open) return null;

  return (
    <div ref={contactsSheetSwipe.backdropRef} className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4 will-change-[opacity]" onClick={onClose}>
      <div
        ref={contactsSheetSwipe.sheetRef}
        {...contactsSheetSwipe.handlers}
        className="corben-modal-panel w-full sm:max-w-md max-h-[84vh] flex flex-col rounded-t-[22px] sm:rounded-[22px] bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white shadow-2xl overflow-hidden will-change-transform"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mt-3 sm:hidden" />
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-white/10">
          <div className="min-w-0">
            <h2 className="text-lg font-bold leading-tight truncate">{t.contacts}</h2>
            <p className="text-xs opacity-60 mt-0.5 tabular-nums">{contacts.length} {t.friends}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => { onClose(); onOpenPeople(); }}
              className="corben-nav-active corben-action-tap h-10 px-3.5 rounded-2xl inline-flex items-center justify-center gap-1.5 text-xs font-bold whitespace-nowrap shrink-0"
            >
              <FluidAdditionsIcon className="w-[17px] h-[17px] shrink-0" />
              <span>{t.addFriend}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 shrink-0 flex items-center justify-center rounded-2xl border border-slate-200/80 bg-white/70 hover:bg-white dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10 transition"
              aria-label={t.close}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-3 border-b border-slate-200/70 dark:border-white/10">
          <div className="flex items-center gap-2 px-3.5 min-h-[46px] rounded-2xl bg-white dark:bg-[#141b35] border border-slate-200 dark:border-white/10">
            <Search className="w-4 h-4 opacity-50 shrink-0" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="@username"
              className="flex-1 min-w-0 bg-transparent text-sm outline-none"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto corben-scroll p-3 space-y-2">
          {loading ? (
            <div className="py-10 text-center text-sm opacity-60">...</div>
          ) : visibleContacts.length === 0 ? (
            <div className="py-10 flex flex-col items-center gap-3 text-center">
              <p className="text-sm opacity-70">{t.noContactsYet}</p>
            </div>
          ) : (
            [...visibleContacts].sort((a, b) => Number(b.online) - Number(a.online) || (a.contactName || a.displayName).localeCompare(b.contactName || b.displayName)).map((u) => (
              <div key={u.id} className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-white/85 dark:bg-white/[0.06] border border-slate-200/60 dark:border-white/[0.06]">
                <div className="flex items-center gap-3 min-w-0">
                  <span className={`shrink-0 rounded-full ${storyStateByUser.get(u.id)?.unseen ? 'bg-gradient-to-tr from-amber-400 via-fuchsia-500 to-violet-600 p-[3px]' : storyStateByUser.has(u.id) ? 'bg-slate-300 p-[3px] dark:bg-white/25' : ''}`}>
                    <button type="button" onClick={() => onOpenProfile(u)} aria-label={`View ${u.displayName}'s profile`} className={`block rounded-full ${storyStateByUser.has(u.id) ? 'bg-[#f7f8fc] p-[2px] dark:bg-[#1c2444]' : ''}`}><Avatar name={u.contactName || u.displayName} color={u.avatarColor} size={42} online={u.online} showOfflineDot presenceStatus={u.presenceStatus} src={u.avatarUrl} /></button>
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-bold truncate">{u.contactName || u.displayName}</div>
                    <div className="text-xs opacity-60 truncate tabular-nums" dir="ltr">@{u.username}{!u.isSyncedContact && (u.authMethod !== 'phone' ? Boolean(u.identifier) : (u.showPhoneNumber === true && Boolean(u.phone))) ? ` · ${u.authMethod === 'phone' ? u.phone : u.identifier}` : ''}</div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onStartChat(u);
                      onClose();
                    }}
                    className="corben-action-tap w-9 h-9 rounded-xl flex items-center justify-center bg-[#141d3c]/[0.045] hover:bg-[#141d3c]/[0.09] dark:bg-white/[0.07] dark:hover:bg-white/[0.13] transition"
                    title={t.startChat}
                    aria-label={t.startChat}
                  >
                    <FluidChatsIcon className="w-[18px] h-[18px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onStartCall(u, 'audio');
                      onClose();
                    }}
                    className="corben-action-tap w-9 h-9 rounded-xl flex items-center justify-center bg-[#141d3c]/[0.045] hover:bg-[#141d3c]/[0.09] dark:bg-white/[0.07] dark:hover:bg-white/[0.13] transition"
                    title={t.voiceCall}
                    aria-label={t.voiceCall}
                  >
                    <FluidCallsIcon className="w-[16px] h-[16px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onStartCall(u, 'video');
                      onClose();
                    }}
                    className="corben-action-tap w-9 h-9 rounded-xl flex items-center justify-center bg-[#141d3c]/[0.045] hover:bg-[#141d3c]/[0.09] dark:bg-white/[0.07] dark:hover:bg-white/[0.13] transition"
                    title={t.videoCall}
                    aria-label={t.videoCall}
                  >
                    <FluidVideoIcon className="w-[18px] h-[18px]" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setActionError('');
                      try {
                        await onToggleContact(u);
                        setContacts((prev) => prev.filter((friend) => friend.id !== u.id));
                      } catch (err) {
                        setActionError(err instanceof Error ? err.message : 'Could not remove friend');
                      }
                    }}
                    title={t.removeContact}
                    aria-label={t.removeContact}
                    className="corben-action-tap w-9 h-9 rounded-xl flex items-center justify-center bg-rose-500/[0.08] text-rose-500 hover:bg-rose-500/[0.16] transition"
                  >
                    <FluidRemoveFriendIcon className="w-[18px] h-[18px]" />
                  </button>
                </div>
              </div>
            ))
          )}
          {actionError && <p role="alert" className="px-3 text-sm text-rose-500">{actionError}</p>}
        </div>
      </div>
    </div>
  );
};

interface ProfileViewerSheetProps {
  user: PublicUser;
  sharedMedia: Attachment[];
  lang: string;
  t: TranslationKeys;
  onClose: () => void;
  onMessage: () => void;
  onCall: (type: CallType) => void;
  onBlockChanged: (userId: string, blocked: boolean) => void;
  onDeleteChat?: () => void;
}

export const ProfileViewerSheet: React.FC<ProfileViewerSheetProps> = ({
  user,
  sharedMedia,
  lang,
  t,
  onClose,
  onMessage,
  onCall,
  onBlockChanged,
  onDeleteChat,
}) => {
  const [profile, setProfile] = useState(user);
  const [blockedByMe, setBlockedByMe] = useState(false);
  const [blockedByThem, setBlockedByThem] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const profileSheetSwipe = useSwipeDownDismiss<HTMLElement>({
    enabled: true,
    onDismiss: onClose,
  });

  useEffect(() => {
    let active = true;
    setProfile(user);
    setBlockedByMe(false);
    setBlockedByThem(false);
    setError('');
    void api.getUserProfile(user.id).then((result) => {
      if (!active) return;
      setProfile(result.user);
      setBlockedByMe(result.blockedByMe);
      setBlockedByThem(result.blockedByThem);
    }).catch((err: unknown) => {
      if (active) setError(err instanceof Error ? err.message : 'Could not load profile');
    });
    return () => { active = false; };
  }, [user]);

  const toggleBlock = async () => {
    setBusy(true);
    setError('');
    try {
      if (blockedByMe) await api.unblockUser(profile.id);
      else await api.blockUser(profile.id);
      setBlockedByMe(!blockedByMe);
      onBlockChanged(profile.id, !blockedByMe);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update block status');
    } finally {
      setBusy(false);
    }
  };

  const isRtl = lang.startsWith('ar');
  const status = profile.online
    ? t.online
    : profile.lastSeen
      ? `${t.lastSeen} ${formatAppDateTime(profile.lastSeen, lang, {dateStyle: 'medium', timeStyle: 'short', hour12: true})}`
      : t.offline;

  return (
    <div ref={profileSheetSwipe.backdropRef} className="fixed inset-0 z-[90] flex items-end justify-center bg-[#0d1428]/50 p-0 backdrop-blur-md transition-opacity duration-200 will-change-[opacity] sm:items-center sm:p-4" onClick={onClose}>
      <section
        ref={profileSheetSwipe.sheetRef}
        {...profileSheetSwipe.handlers}
        role="dialog"
        aria-modal="true"
        aria-label={`${profile.displayName}'s profile`}
        className="corben-sheet-panel relative w-full max-h-[90vh] overflow-y-auto corben-scroll rounded-t-[28px] border border-white/65 bg-[#edf0f6]/96 p-5 pb-safe text-[#141d3c] shadow-[0_24px_80px_rgba(8,14,32,0.42)] will-change-transform dark:border-white/12 dark:bg-[#171f3e]/96 dark:text-white sm:max-w-[400px] sm:rounded-[28px]"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Subtle drag handle */}
        <div className="mx-auto mb-3 h-1.5 w-11 rounded-full bg-[#1f2c56]/15 dark:bg-white/20 sm:hidden" />

        {/* Ambient halo behind avatar */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-44 bg-gradient-to-b from-[#1f2c56]/[0.08] via-[#1f2c56]/[0.02] to-transparent dark:from-white/[0.06] dark:via-white/[0.015] dark:to-transparent"
        />

        {/* Minimal header */}
        <div className="relative mb-2 flex items-center justify-between">
          <span className="text-sm font-semibold tracking-normal normal-case text-[#5f6e8d] dark:text-slate-300">
            {isRtl ? 'الملف الشخصي' : 'Profile'}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="corben-action-tap flex h-9 w-9 items-center justify-center rounded-full border border-white/75 bg-white/70 text-[#141d3c]/80 shadow-xs backdrop-blur-md hover:bg-white dark:border-white/10 dark:bg-white/[0.08] dark:text-white/85 dark:hover:bg-white/[0.14]"
          >
            <X className="h-[18px] w-[18px]" />
          </button>
        </div>

        {/* Centered avatar & identity */}
        <div className="relative flex flex-col items-center text-center pt-1">
          <div className="relative">
            <Avatar
              name={profile.displayName}
              color={profile.avatarColor}
              size={104}
              online={profile.online}
              showOfflineDot
              presenceStatus={profile.presenceStatus}
              src={profile.avatarUrl}
              className="shadow-[0_14px_34px_rgba(12,20,44,0.28)] ring-[3.5px] ring-white/85 dark:ring-white/15"
            />
          </div>
          <h2 className="mt-4 text-[21px] font-bold tracking-tight">{profile.displayName}</h2>
          <p className="mt-0.5 text-[13px] font-medium text-[#5f6e8d] dark:text-slate-300/80" dir="ltr">
            @{profile.username}
          </p>
          {profile.authMethod === 'phone' && profile.showPhoneNumber === true && Boolean(profile.phone) && (
            <p className="mt-0.5 text-[12px] font-medium text-[#5f6e8d]/85 dark:text-slate-300/70 tabular-nums" dir="ltr">
              {profile.phone}
            </p>
          )}
          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-medium ${
                profile.online
                  ? 'bg-[#73d68e]/16 text-[#1f6b3a] dark:bg-[#73d68e]/15 dark:text-[#73d68e]'
                  : 'bg-black/[0.045] text-[#52607f] dark:bg-white/[0.06] dark:text-slate-300/75'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  profile.online
                    ? 'bg-[#73d68e] shadow-[0_0_0_1px_rgba(115,214,142,0.34)]'
                    : 'bg-[#e6cf7a] dark:bg-[#d8c16f] border border-[#bfa54a]/50 dark:border-transparent'
                }`}
              />
              {status}
            </span>
            {normalizePresenceStatus(profile.presenceStatus) !== 'available' && (
              <PresenceStatusBadge status={profile.presenceStatus} isRtl={isRtl} />
            )}
          </div>
          {profile.bio && (
            <p className="mt-3.5 max-w-[300px] whitespace-pre-wrap rounded-[18px] bg-white/55 px-4 py-2.5 text-[13px] leading-relaxed text-[#141d3c]/80 dark:bg-white/[0.04] dark:text-slate-200/85">
              {profile.bio}
            </p>
          )}
        </div>

        {/* Equal-weight symmetric action buttons */}
        <div
          role="group"
          aria-label={isRtl ? 'إجراءات التواصل' : 'Contact actions'}
          className="mt-6 grid grid-cols-3 gap-2 rounded-[22px] border border-white/70 bg-white/75 p-2 shadow-[0_14px_38px_rgba(20,29,60,0.14)] backdrop-blur-xl dark:border-white/12 dark:bg-[#141d3c]/85"
        >
          <button
            type="button"
            onClick={onMessage}
            disabled={blockedByMe || blockedByThem}
            className="corben-action-tap relative flex min-h-[64px] min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl border border-black/[0.04] bg-[#141d3c]/[0.05] px-3 py-2.5 text-[11.5px] font-semibold text-[#141d3c] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] transform-gpu hover:bg-[#141d3c]/[0.1] disabled:opacity-40 dark:border-white/[0.08] dark:bg-white/[0.08] dark:text-white dark:hover:bg-white/[0.14]"
          >
            <MessageCircle size={20} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
            <span className="max-w-full truncate leading-[1.25]">{isRtl ? 'رسالة' : 'Message'}</span>
          </button>
          <button
            type="button"
            onClick={() => onCall('audio')}
            disabled={blockedByMe || blockedByThem}
            className="corben-action-tap relative flex min-h-[64px] min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl border border-black/[0.04] bg-[#141d3c]/[0.05] px-3 py-2.5 text-[11.5px] font-semibold text-[#141d3c] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] transform-gpu hover:bg-[#141d3c]/[0.1] disabled:opacity-40 dark:border-white/[0.08] dark:bg-white/[0.08] dark:text-white dark:hover:bg-white/[0.14]"
          >
            <FluidCallsIcon className="h-[17px] w-[17px]" />
            <span className="max-w-full truncate leading-[1.25]">{isRtl ? 'مكالمة' : 'Call'}</span>
          </button>
          <button
            type="button"
            onClick={() => onCall('video')}
            disabled={blockedByMe || blockedByThem}
            className="corben-action-tap relative flex min-h-[64px] min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl border border-black/[0.04] bg-[#141d3c]/[0.05] px-3 py-2.5 text-[11.5px] font-semibold text-[#141d3c] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] transform-gpu hover:bg-[#141d3c]/[0.1] disabled:opacity-40 dark:border-white/[0.08] dark:bg-white/[0.08] dark:text-white dark:hover:bg-white/[0.14]"
          >
            <FluidVideoIcon className="h-5 w-5" />
            <span className="max-w-full truncate leading-[1.25]">{isRtl ? 'فيديو' : 'Video'}</span>
          </button>
        </div>

        {/* Shared media section */}
        <div className="mt-5 rounded-[22px] border border-white/65 bg-white/55 p-3.5 dark:border-white/[0.08] dark:bg-white/[0.04]">
          <div className="mb-2.5 flex items-center justify-between px-0.5">
            <h3 className="text-[12.5px] font-bold text-[#141d3c]/80 dark:text-slate-200/90">
              {isRtl ? 'الوسائط المشتركة' : 'Shared media'}
            </h3>
            {sharedMedia.length > 0 && (
              <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums opacity-70 dark:bg-white/[0.08]">
                {sharedMedia.length}
              </span>
            )}
          </div>
          {sharedMedia.length ? (
            <div className="grid grid-cols-4 gap-2">
              {sharedMedia.slice(0, 4).map((item) => item.kind === 'image' ? (
                <img key={item.id} src={safeUrl(item.url)} alt={item.name} className="aspect-square w-full rounded-2xl object-cover shadow-xs" />
              ) : item.kind === 'video' ? (
                <video key={item.id} src={safeUrl(item.url)} className="aspect-square w-full rounded-2xl object-cover shadow-xs" muted playsInline />
              ) : null)}
            </div>
          ) : (
            <p className="py-3 text-center text-xs opacity-55">
              {isRtl ? 'لا توجد وسائط مشتركة بعد' : 'No shared media yet'}
            </p>
          )}
        </div>

        {/* Symmetric safety actions */}
        <div className={`mt-3 grid gap-2.5 ${onDeleteChat ? 'grid-cols-2' : 'grid-cols-1'}`}>
          <button
            type="button"
            onClick={() => void toggleBlock()}
            disabled={busy}
            className={`corben-action-tap flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-3 py-2.5 text-[12.5px] font-semibold transition disabled:opacity-45 ${
              blockedByMe
                ? 'bg-[#1f2c56]/10 text-[#1f2c56] hover:bg-[#1f2c56]/15 dark:bg-white/10 dark:text-white dark:hover:bg-white/15'
                : 'bg-rose-500/[0.08] text-rose-600 hover:bg-rose-500/[0.14] dark:bg-rose-400/[0.1] dark:text-rose-300 dark:hover:bg-rose-400/[0.16]'
            }`}
          >
            <Ban size={17} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className="shrink-0" />
            <span className="truncate">{busy ? '…' : blockedByMe ? (isRtl ? 'إلغاء الحظر' : 'Unblock user') : (isRtl ? 'حظر المستخدم' : 'Block user')}</span>
          </button>
          {onDeleteChat && (
            <button
              type="button"
              onClick={onDeleteChat}
              className="corben-action-tap flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-rose-500/[0.08] px-3 py-2.5 text-[12.5px] font-semibold text-rose-600 transition hover:bg-rose-500/[0.14] dark:bg-rose-400/[0.1] dark:text-rose-300 dark:hover:bg-rose-400/[0.16]"
            >
              <Trash2 size={17} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className="shrink-0" />
              <span className="truncate">{isRtl ? 'حذف المحادثة' : 'Delete chat'}</span>
            </button>
          )}
        </div>

        {blockedByThem && (
          <p className="mt-2 text-center text-xs opacity-60">
            {isRtl ? 'قام هذا المستخدم بحظرك.' : 'This user has blocked you.'}
          </p>
        )}
        {error && <p role="alert" className="mt-2 text-center text-xs text-rose-600 dark:text-rose-300">{error}</p>}
      </section>
    </div>
  );
};

/* -------------------- Call History Modal -------------------- */
interface CallHistoryModalProps {
  open: boolean;
  lang: string;
  isRtl?: boolean;
  t: TranslationKeys;
  onClose: () => void;
  onCall: (peer: PublicUser, type: CallType) => void;
  onOpenProfile: (user: PublicUser) => void;
}

export const CallHistoryModal: React.FC<CallHistoryModalProps> = ({open, lang, isRtl = false, t, onClose, onCall, onOpenProfile}) => {
  const [calls, setCalls] = useState<CallLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const callsSheetSwipe = useSwipeDownDismiss<HTMLDivElement>({
    enabled: open,
    onDismiss: onClose,
  });
  const callsHorizontalSwipe = useHorizontalDismiss<HTMLDivElement>({
    isRtl,
    enabled: open,
    edgeOnly: false,
    direction: 'drawer-close',
    onComplete: onClose,
  });

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    api
      .getCalls()
      .then((res) => setCalls((previous) => previous.length === res.calls.length && previous.every((call, index) => {
        const next = res.calls[index];
        return call.id === next.id && call.status === next.status && call.startedAt === next.startedAt &&
          call.endedAt === next.endedAt && call.durationSec === next.durationSec &&
          call.peer?.id === next.peer?.id && call.peer?.online === next.peer?.online &&
          call.peer?.lastSeen === next.peer?.lastSeen;
      }) ? previous : res.calls))
      .catch(() => setCalls([]))
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  return (
    <div
      ref={(node) => {
        callsSheetSwipe.backdropRef.current = node;
        callsHorizontalSwipe.backdropRef.current = node;
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4 will-change-[opacity]"
      onClick={onClose}
    >
      <div
        ref={(node) => {
          callsSheetSwipe.sheetRef.current = node;
          callsHorizontalSwipe.panelRef.current = node;
        }}
        onTouchStart={(event) => {
          callsSheetSwipe.handlers.onTouchStart(event);
          callsHorizontalSwipe.handlers.onTouchStart(event);
        }}
        onTouchMove={(event) => {
          callsSheetSwipe.handlers.onTouchMove(event);
          callsHorizontalSwipe.handlers.onTouchMove(event);
        }}
        onTouchEnd={() => {
          callsSheetSwipe.handlers.onTouchEnd();
          callsHorizontalSwipe.handlers.onTouchEnd();
        }}
        onTouchCancel={() => {
          callsSheetSwipe.handlers.onTouchCancel();
          callsHorizontalSwipe.handlers.onTouchCancel();
        }}
        className="corben-modal-panel w-full sm:max-w-md max-h-[84vh] flex flex-col rounded-t-[22px] sm:rounded-[22px] bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white shadow-2xl overflow-hidden touch-pan-y will-change-transform"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mt-3 sm:hidden" />
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10">
          <h2 className="text-lg font-bold">{t.calls}</h2>
          <button onClick={onClose} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-2xl hover:bg-black/5 dark:hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto corben-scroll p-3 space-y-2">
          {loading ? (
            <div className="py-10 text-center text-sm opacity-60">...</div>
          ) : calls.length === 0 ? (
            <div className="py-12 text-center text-sm opacity-65">{t.noCallsYet}</div>
          ) : (
            calls.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-white/80 dark:bg-white/5">
                <div className="flex items-center gap-3 min-w-0">
                  {c.peer && <button type="button" onClick={() => onOpenProfile(c.peer!)} aria-label={`View ${c.peer.displayName}'s profile`}><Avatar name={c.peer.displayName} color={c.peer.avatarColor} size={42} src={c.peer.avatarUrl} /></button>}
                  <div className="min-w-0">
                    <div className="text-sm font-bold truncate">{c.peer?.displayName || 'User'}</div>
                    <div className="flex items-center gap-1.5 text-xs opacity-70 tabular-nums">
                      {c.status === 'missed' || c.status === 'rejected' ? (
                        <PhoneMissed className="w-3.5 h-3.5 text-rose-500" />
                      ) : c.direction === 'incoming' ? (
                        <PhoneIncoming className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <PhoneOutgoing className="w-3.5 h-3.5 text-sky-500" />
                      )}
                      <span>{formatAppDateTime(c.startedAt, lang, {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true})}</span>
                      {c.durationSec > 0 && <span>· {c.durationSec}s</span>}
                    </div>
                  </div>
                </div>
                {c.peer && (
                  <button
                    onClick={() => {
                      onCall(c.peer!, c.type);
                      onClose();
                    }}
                    className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    {c.type === 'video' ? <FluidVideoIcon className="h-5 w-5" /> : <FluidCallsIcon className="h-[17px] w-[17px]" />}
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

/* -------------------- Settings Modal -------------------- */
interface SettingsModalProps {
  open: boolean;
  user: PublicUser;
  theme: ThemeMode;
  lang: string;
  isRtl: boolean;
  t: TranslationKeys;
  onClose: () => void;
  onToggleTheme: () => void;
  onUserUpdated: (user: PublicUser) => void;
  onShareApp: () => void;
  onLanguageChanged: (lang: string) => Promise<void>;
}

export const SettingsModal = React.memo<SettingsModalProps>(({
  open,
  user,
  theme,
  lang,
  isRtl,
  t,
  onClose,
  onToggleTheme,
  onUserUpdated,
  onShareApp,
  onLanguageChanged,
}) => {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [username, setUsername] = useState(user.username);
  const [bio, setBio] = useState(user.bio);
  const [avatarColor, setAvatarColor] = useState(user.avatarColor);
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl || '');
  const [avatarPreview, setAvatarPreview] = useState('');
  const [processingAvatar, setProcessingAvatar] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const settingsSheetSwipe = useSwipeDownDismiss<HTMLFormElement>({
    enabled: open,
    onDismiss: onClose,
  });
  const [saving, setSaving] = useState(false);
  const [sounds, setSounds] = useState(() => localStorage.getItem('corben_calls_sound') !== 'false');
  const [browserAlerts, setBrowserAlerts] = useState(() => localStorage.getItem('corben_browser_alerts') === 'true');
  const [reducedMotion, setReducedMotion] = useState(() => localStorage.getItem('corben_reduced_motion') === 'true');
  const [fontSize, setFontSize] = useState(() => localStorage.getItem('corben_message_font_size') || '14');
  const [cacheBytes, setCacheBytes] = useState(0);
  const [cleared, setCleared] = useState(false);
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [blockedUsers, setBlockedUsers] = useState<PublicUser[]>([]);
  const [blockQuery, setBlockQuery] = useState('');
  const [blockResults, setBlockResults] = useState<PublicUser[]>([]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordMessage, setPasswordMessage] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [infoModal, setInfoModal] = useState<'faq' | 'features' | null>(null);
  const [settingsError, setSettingsError] = useState('');
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!open) return;
    setDisplayName(user.displayName);
    setUsername(user.username);
    setBio(user.bio);
    setAvatarColor(user.avatarColor);
    setAvatarUrl(user.avatarUrl || '');
    setAvatarPreview('');
    setSettingsError('');
    void api.getBlockedUsers().then(({users}) => setBlockedUsers(users)).catch((error: unknown) => {
      setSettingsError(error instanceof Error ? error.message : 'Could not load blocked users');
    });
    const bytes = ['corben_cached_convs_v1', 'corben_cached_user_v1'].reduce((sum, key) => {
      const value = localStorage.getItem(key) || '';
      return sum + new Blob([value]).size;
    }, 0);
    setCacheBytes(bytes);
  }, [open, user]);

  useEffect(() => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    if (open) {
      setMounted(true);
      const frame = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(frame);
    }
    setVisible(false);
    closeTimerRef.current = setTimeout(() => {
      setMounted(false);
      closeTimerRef.current = null;
    }, 160);
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, [open]);

  useEffect(() => {
    if (!avatarPreview) return;
    return () => URL.revokeObjectURL(avatarPreview);
  }, [avatarPreview]);

  useEffect(() => {
    if (open || !avatarPreview) return;
    URL.revokeObjectURL(avatarPreview);
    setAvatarPreview('');
  }, [open, avatarPreview]);

  useEffect(() => {
    if (!blockQuery.trim()) {
      setBlockResults([]);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      void api.searchUsers(blockQuery).then(({users}) => {
        if (active) setBlockResults(users.filter((candidate) => !blockedUsers.some((item) => item.id === candidate.id)));
      }).catch((error: unknown) => {
        if (active) setSettingsError(error instanceof Error ? error.message : 'Could not search users');
      });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [blockQuery, blockedUsers]);

  if (!mounted) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSettingsError('');
    try {
      const {user: updated} = await api.updateProfile({displayName, username, bio, avatarColor, avatarUrl});
      onUserUpdated(updated);
      onClose();
    } catch (error) {
      setSettingsError(error instanceof Error ? error.message : 'Could not save profile');
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarPick = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setSettingsError(isRtl ? 'اختر صورة PNG أو JPEG أو WebP أو GIF حتى ٥ ميغابايت' : 'Choose a PNG, JPEG, WebP, or GIF image up to 5 MB');
      return;
    }
    setSettingsError('');
    setProcessingAvatar(true);
    setAvatarPreview(URL.createObjectURL(file));
    try {
      const compressedDataUrl = await compressAvatar(file);
      setAvatarUrl(compressedDataUrl);
      setAvatarPreview('');
    } catch (error) {
      setSettingsError(error instanceof Error ? error.message : 'Could not process profile photo');
    } finally {
      setProcessingAvatar(false);
    }
  };

  const setPreference = (key: string, value: boolean, update: (next: boolean) => void) => {
    update(value);
    localStorage.setItem(key, String(value));
  };

  const updatePrivacy = async (patch: {showLastSeen?: boolean; showOnline?: boolean; showPhoneNumber?: boolean; onlyFriendsCanMessage?: boolean; presenceStatus?: PresenceStatus}) => {
    const prevUser = user;
    setPrivacyBusy(true);
    setSettingsError('');
    onUserUpdated({...user, ...patch});
    try {
      const {user: updated} = await api.updateProfile(patch);
      onUserUpdated(updated);
    } catch (error) {
      onUserUpdated(prevUser);
      setSettingsError(error instanceof Error ? error.message : 'Could not update privacy');
    } finally {
      setPrivacyBusy(false);
    }
  };

  const clearCache = async () => {
    localStorage.removeItem('corben_cached_convs_v1');
    localStorage.removeItem('corben_cached_user_v1');
    if ('caches' in window) {
      const names = await caches.keys();
      await Promise.all(names.filter((name) => name.startsWith('corben-api-')).map((name) => caches.delete(name)));
    }
    setCacheBytes(0);
    setCleared(true);
  };

  const toggleBrowserAlerts = async () => {
    if (!browserAlerts && 'Notification' in window && Notification.permission === 'default') {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setSettingsError(isRtl ? 'لم يتم السماح بإشعارات المتصفح' : 'Browser notification permission was not granted');
        return;
      }
    }
    setPreference('corben_browser_alerts', !browserAlerts, setBrowserAlerts);
  };

  const changePassword = async () => {
    setPasswordMessage('');
    setSettingsError('');
    setPasswordBusy(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setPasswordMessage(isRtl ? 'تم تغيير كلمة المرور' : 'Password updated');
    } catch (error) {
      setSettingsError(error instanceof Error ? error.message : 'Could not change password');
    } finally {
      setPasswordBusy(false);
    }
  };

  const toggleBlock = async (target: PublicUser, blocked: boolean) => {
    setSettingsError('');
    try {
      if (blocked) {
        await api.unblockUser(target.id);
        setBlockedUsers((prev) => prev.filter((item) => item.id !== target.id));
      } else {
        await api.blockUser(target.id);
        setBlockedUsers((prev) => [...prev, target]);
        setBlockQuery('');
        setBlockResults([]);
      }
    } catch (error) {
      setSettingsError(error instanceof Error ? error.message : 'Could not update blocked users');
    }
  };

  const sectionClass = 'overflow-hidden rounded-[22px] border border-white/65 bg-white/70 shadow-[0_8px_24px_rgba(20,29,60,0.07)] dark:border-white/10 dark:bg-[#141d3c]/55';
  const itemClass = 'flex w-full items-center gap-3 px-4 py-3.5 text-start transition-colors hover:bg-[#141d3c]/[0.04] dark:hover:bg-white/[0.05]';
  const toggle = (checked: boolean, onChange: () => void, label: string) => (
    <button type="button" dir="ltr" role="switch" aria-checked={checked} aria-label={label} onClick={onChange} className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? 'bg-[#1f2c56]' : 'bg-slate-300 dark:bg-slate-600'}`}>
      <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : 'translate-x-0'}`} />
    </button>
  );
  const heading = (Icon: typeof BellRing, title: string) => (
    <h3 className="flex items-center gap-2 px-1 pb-2 text-xs font-bold uppercase tracking-[.12em] text-[#52607f] dark:text-slate-300">
      <span className="flex h-7 w-7 items-center justify-center rounded-2xl border border-white/80 bg-gradient-to-br from-white to-[#dce2ee] text-[#1f2c56] shadow-sm dark:border-white/15 dark:from-[#435074] dark:to-[#1f2c56] dark:text-white"><Icon className="h-4 w-4" /></span>
      {title}
    </h3>
  );

  return (
    <div ref={settingsSheetSwipe.backdropRef} aria-hidden={!open} className={`fixed inset-0 z-50 flex items-end justify-center bg-[#10182f]/40 p-0 transition-opacity duration-[160ms] will-change-[opacity] sm:items-center sm:p-4 ${visible ? 'opacity-100' : 'pointer-events-none opacity-0'}`} onClick={onClose}>
      <form
        ref={settingsSheetSwipe.sheetRef}
        {...settingsSheetSwipe.handlers}
        onSubmit={handleSave}
        inert={!open}
        className="w-full max-h-[94vh] overflow-hidden rounded-t-[22px] border border-white/60 bg-[#edf0f6]/95 text-[#141d3c] shadow-2xl dark:border-white/10 dark:bg-[#141d3c]/95 dark:text-white sm:max-w-lg sm:rounded-[22px]"
        style={{transform: visible ? 'translate3d(0, 0, 0) scale(1)' : 'translate3d(0, 18px, 0) scale(0.985)', opacity: visible ? 1 : 0, transition: 'transform 160ms ease, opacity 160ms ease', willChange: 'transform, opacity'}}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mt-3 sm:hidden" />
        <div className="flex items-center justify-between border-b border-[#1f2c56]/10 px-5 py-4 dark:border-white/10">
          <div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-[#687693]">CORBEN</p><h2 className="mt-0.5 text-lg font-bold">{t.settings}</h2></div>
          <button type="button" onClick={onClose} className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-2xl hover:bg-black/5 dark:hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="max-h-[calc(94vh-138px)] space-y-5 overflow-y-auto p-5 corben-scroll">
          <div className="flex flex-col items-center gap-3">
            <div className="flex flex-col items-center">
              <div className="relative">
                <Avatar name={displayName || user.displayName} color={avatarColor} size={74} online presenceStatus={user.presenceStatus} src={avatarPreview || avatarUrl} />
                <button type="button" onClick={() => avatarInputRef.current?.click()} aria-label={isRtl ? 'تغيير صورة الملف الشخصي' : 'Change profile photo'} className="absolute -bottom-1 -end-1 flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[#1f2c56] text-white shadow dark:border-[#141d3c]"><Camera className="h-4 w-4" /></button>
              </div>
              <input ref={avatarInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(event) => void handleAvatarPick(event)} />
              {(avatarUrl || avatarPreview) && <button type="button" onClick={() => { setAvatarUrl(''); setAvatarPreview(''); }} className="mt-2 text-xs font-semibold text-rose-600 underline dark:text-rose-300">{isRtl ? 'إزالة الصورة' : 'Remove photo'}</button>}
            </div>
            <div className="flex items-center gap-2 flex-wrap justify-center">
              {AVATAR_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setAvatarColor(c)}
                  className={`w-7 h-7 rounded-full transition ${avatarColor === c ? 'ring-2 ring-offset-2 ring-[#172041] dark:ring-white' : ''}`}
                  style={{backgroundColor: c}}
                />
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold opacity-75">{t.displayNameLabel}</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-[#141b35] border border-slate-200 dark:border-white/10 text-sm outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold opacity-75">@username</label>
            <input
              type="text"
              value={username}
              onChange={(event) => setUsername(event.target.value.toLowerCase().replace(/^@/, '').slice(0, 24))}
              pattern="[a-z0-9_]{3,24}"
              minLength={3}
              maxLength={24}
              autoCapitalize="none"
              autoComplete="username"
              className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-[#141b35] border border-slate-200 dark:border-white/10 text-sm outline-none"
              dir="ltr"
              required
            />
            <p className="text-[11px] opacity-55">{isRtl ? '٣–٢٤ حرفاً: a-z، 0-9، و _' : '3–24 characters: a-z, 0-9, and _'}</p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold opacity-75">{t.bio}</label>
            <input
              type="text"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-[#141b35] border border-slate-200 dark:border-white/10 text-sm outline-none"
            />
          </div>

          <section>
            <h3 className="flex items-center gap-2 px-1 pb-2 text-xs font-bold uppercase tracking-[.12em] text-[#52607f] dark:text-slate-300">
              {isRtl ? 'حالة الملف الشخصي' : 'Profile status'}
            </h3>
            <div className={`${sectionClass} space-y-2.5 p-3.5`}>
              <PresenceStatusPicker
                value={user.presenceStatus}
                disabled={privacyBusy}
                isRtl={isRtl}
                onChange={(next) => void updatePrivacy({presenceStatus: next})}
              />
              <p className="px-0.5 text-[11px] leading-relaxed text-[#52607f]/80 dark:text-slate-300/70">
                {isRtl
                  ? 'تظهر حالتك بأيقونة بجانب حالة اتصالك الحقيقية (متصل أو غير متصل).'
                  : 'Shown with an icon alongside your real Online / Offline state.'}
              </p>
            </div>
          </section>

          <section>
            {heading(BellRing, isRtl ? 'الإشعارات والأصوات' : 'Notifications & Sounds')}
            <div className={sectionClass}>
              <div className={`${itemClass} justify-between`}><span className="flex items-center gap-3 text-sm font-medium"><Volume2 className="h-4 w-4 opacity-65" />{isRtl ? 'أصوات الرسائل والمكالمات' : 'Message & call chimes'}</span>{toggle(sounds, () => setPreference('corben_calls_sound', !sounds, setSounds), 'Call chimes')}</div>
              <div className="border-t border-[#1f2c56]/[0.08] dark:border-white/10" />
              <div className={`${itemClass} justify-between`}><span className="flex items-center gap-3 text-sm font-medium"><BellRing className="h-4 w-4 opacity-65" />{isRtl ? 'تنبيهات المتصفح' : 'Browser alerts'}</span>{toggle(browserAlerts, () => void toggleBrowserAlerts(), 'Browser notifications')}</div>
            </div>
          </section>

          <section>
            {heading(ShieldCheck, isRtl ? 'الخصوصية والأمان' : 'Privacy & Security')}
            <div className={sectionClass}>
              <div className={`${itemClass} justify-between`}><span className="flex items-center gap-3 text-sm font-medium"><Eye className="h-4 w-4 opacity-65" />{isRtl ? 'إظهار آخر ظهور' : 'Show last seen'}</span>{toggle(user.showLastSeen !== false, () => void updatePrivacy({showLastSeen: user.showLastSeen === false}), 'Show last seen')}</div>
              <div className="border-t border-[#1f2c56]/[0.08] dark:border-white/10" />
              <div className={`${itemClass} justify-between`}><span className="flex items-center gap-3 text-sm font-medium"><Eye className="h-4 w-4 opacity-65" />{isRtl ? 'إظهار حالة الاتصال' : 'Show online status'}</span>{toggle(user.showOnline !== false, () => void updatePrivacy({showOnline: user.showOnline === false}), 'Show online status')}</div>
              <div className="border-t border-[#1f2c56]/[0.08] dark:border-white/10" />
              <div className={`${itemClass} justify-between`}><span className="flex items-center gap-3 text-sm font-medium"><Phone className="h-4 w-4 opacity-65" />{isRtl ? 'إظهار رقم الهاتف للآخرين' : 'Show phone number to others'}</span>{toggle(user.showPhoneNumber === true, () => void updatePrivacy({showPhoneNumber: user.showPhoneNumber !== true}), isRtl ? 'إظهار رقم الهاتف للآخرين' : 'Show phone number to others')}</div>
              <div className="border-t border-[#1f2c56]/[0.08] dark:border-white/10" />
              <div className={`${itemClass} justify-between`}><span className="flex items-center gap-3 text-sm font-medium"><ShieldCheck className="h-4 w-4 opacity-65" />{isRtl ? 'السماح بالرسائل من الأصدقاء فقط' : 'Only friends can message me'}</span>{toggle(user.onlyFriendsCanMessage === true, () => void updatePrivacy({onlyFriendsCanMessage: user.onlyFriendsCanMessage !== true}), isRtl ? 'السماح بالرسائل من الأصدقاء فقط' : 'Only friends can message me')}</div>
              <div className="border-t border-[#1f2c56]/[0.08] dark:border-white/10" />
              <div className="space-y-2.5 px-4 py-3.5">
                <p className="flex items-center gap-2 text-sm font-semibold"><KeyRound className="h-4 w-4 opacity-65" />{isRtl ? 'تغيير كلمة المرور' : 'Change password'}</p>
                <input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} placeholder={isRtl ? 'كلمة المرور الحالية' : 'Current password'} className="w-full rounded-2xl border border-[#1f2c56]/10 bg-white/80 px-3 py-2.5 text-sm outline-none dark:border-white/10 dark:bg-[#10182f]/70" />
                <input type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder={isRtl ? 'كلمة المرور الجديدة (٨ أحرف على الأقل)' : 'New password (at least 8 characters)'} className="w-full rounded-2xl border border-[#1f2c56]/10 bg-white/80 px-3 py-2.5 text-sm outline-none dark:border-white/10 dark:bg-[#10182f]/70" />
                <button type="button" disabled={passwordBusy || !currentPassword || newPassword.length < 8} onClick={() => void changePassword()} className="corben-metal-btn rounded-2xl px-4 py-2 text-xs font-bold disabled:opacity-50">{isRtl ? 'حفظ كلمة المرور' : 'Update password'}</button>
                {passwordMessage && <p role="status" className="text-xs text-emerald-700 dark:text-emerald-300">{passwordMessage}</p>}
              </div>
              <div className="border-t border-[#1f2c56]/[0.08] dark:border-white/10" />
              <div className="space-y-2.5 px-4 py-3.5">
                <p className="text-sm font-semibold">{isRtl ? 'المستخدمون المحظورون' : 'Blocked users'}</p>
                <input value={blockQuery} onChange={(event) => setBlockQuery(event.target.value)} placeholder={isRtl ? 'ابحث بالاسم أو البريد أو الهاتف' : 'Search by name, email or phone'} className="w-full rounded-2xl border border-[#1f2c56]/10 bg-white/80 px-3 py-2.5 text-sm outline-none dark:border-white/10 dark:bg-[#10182f]/70" />
                {blockResults.map((candidate) => <button key={candidate.id} type="button" onClick={() => void toggleBlock(candidate, false)} className="flex w-full items-center justify-between rounded-2xl bg-white/60 px-3 py-2 text-start text-sm dark:bg-white/5"><span>{candidate.displayName}</span><span className="text-xs font-bold opacity-60">{isRtl ? 'حظر' : 'Block'}</span></button>)}
                {blockedUsers.map((candidate) => <div key={candidate.id} className="flex items-center justify-between rounded-2xl bg-white/60 px-3 py-2 text-sm dark:bg-white/5"><span>{candidate.displayName}</span><button type="button" onClick={() => void toggleBlock(candidate, true)} className="text-xs font-bold underline opacity-65">{isRtl ? 'إلغاء الحظر' : 'Unblock'}</button></div>)}
              </div>
            </div>
          </section>

          <section>
            {heading(Database, isRtl ? 'البيانات والتخزين' : 'Data & Storage')}
            <div className={`${sectionClass} flex items-center justify-between gap-3 px-4 py-3.5`}>
              <div><p className="text-sm font-semibold">{isRtl ? 'حجم ذاكرة التخزين المؤقت' : 'Cache size'}</p><p className="mt-1 text-xs opacity-60">{cacheBytes < 1024 ? `${cacheBytes} B` : `${(cacheBytes / 1024).toFixed(1)} KB`}</p></div>
              <button type="button" onClick={() => void clearCache()} className="corben-metal-btn rounded-2xl px-3 py-2 text-xs font-bold">{cleared ? (isRtl ? 'تم المسح' : 'Cleared') : (isRtl ? 'مسح ذاكرة التخزين' : 'Clear cache')}</button>
            </div>
          </section>

          <section>
            {heading(Palette, isRtl ? 'المظهر' : 'Appearance')}
            <div className={sectionClass}>
              <div className={`${itemClass} justify-between`}><span className="flex items-center gap-3 text-sm font-medium"><Moon className="h-4 w-4 opacity-65" />{isRtl ? 'السمة' : 'Theme'}</span><button type="button" onClick={onToggleTheme} className="corben-metal-btn rounded-2xl px-3 py-2 text-xs font-bold">{theme === 'dark' ? t.darkMode : t.lightMode}</button></div>
              <div className="border-t border-[#1f2c56]/[0.08] dark:border-white/10" />
              <label className={`${itemClass} justify-between text-sm font-medium`}><span>{isRtl ? 'حجم خط الرسائل' : 'Message font size'}</span><select value={fontSize} onChange={(event) => { setFontSize(event.target.value); localStorage.setItem('corben_message_font_size', event.target.value); document.documentElement.style.setProperty('--corben-message-font-size', `${event.target.value}px`); }} className="rounded-2xl border border-[#1f2c56]/10 bg-white/80 px-2 py-1.5 text-xs dark:border-white/10 dark:bg-[#10182f]"><option value="14">Small</option><option value="16">Default</option><option value="18">Large</option></select></label>
            </div>
          </section>

          <section>
            {heading(Sparkles, isRtl ? 'توفير الطاقة' : 'Power Saving')}
            <div className={`${sectionClass} ${itemClass} justify-between`}><span className="text-sm font-medium">{isRtl ? 'تقليل الحركة' : 'Reduce animations'}</span>{toggle(reducedMotion, () => { const next = !reducedMotion; setPreference('corben_reduced_motion', next, setReducedMotion); document.documentElement.classList.toggle('corben-reduced-motion', next); }, 'Reduce animations')}</div>
          </section>

          <section>
            {heading(Languages, isRtl ? 'اللغة' : 'Language')}
            <div className={`${sectionClass} flex items-center justify-between gap-2 px-4 py-3.5`}>
              <span className="flex items-center gap-3 text-sm font-medium"><Globe2 className="h-4 w-4 opacity-65" />{isRtl ? 'لغة التطبيق' : 'App language'}</span>
              <div className="flex rounded-full bg-[#1f2c56]/[0.06] p-1 dark:bg-white/[0.06]">
                {(['ar', 'en'] as const).map((nextLang) => <button key={nextLang} type="button" onClick={() => { void onLanguageChanged(nextLang).catch((error: unknown) => setSettingsError(error instanceof Error ? error.message : 'Could not save language')); }} className={`rounded-full px-3 py-1.5 text-xs font-bold ${lang.startsWith(nextLang) ? 'corben-metal-btn' : 'opacity-65'}`}>{nextLang === 'ar' ? 'العربية' : 'English'}</button>)}
              </div>
            </div>
          </section>

          <section>
            {heading(HelpCircle, isRtl ? 'مساعدة ومعلومات' : 'Help & Information')}
            <div className={sectionClass}>
              <button type="button" onClick={() => setInfoModal('faq')} className={`${itemClass} text-sm font-medium`}>{isRtl ? 'الأسئلة الشائعة من CORBEN' : 'CORBEN FAQ'}</button>
              <div className="border-t border-[#1f2c56]/[0.08] dark:border-white/10" />
              <button type="button" onClick={() => setInfoModal('features')} className={`${itemClass} text-sm font-medium`}>{isRtl ? 'ميزات CORBEN' : 'CORBEN Features'}</button>
            </div>
          </section>

          <button
            type="button"
            onClick={() => {
              onClose();
              onShareApp();
            }}
            className="w-full min-h-[46px] rounded-2xl border border-slate-300/70 dark:border-white/15 flex items-center justify-center gap-2 text-sm font-semibold hover:bg-black/5 dark:hover:bg-white/10 transition"
          >
            <Share2 className="w-4 h-4" />
            <span>{t.shareApp}</span>
          </button>

          <PWAInstallButton t={t} variant="drawer" />
          {settingsError && <p role="alert" className="text-xs text-rose-600 dark:text-rose-300">{settingsError}</p>}
        </div>

        <div className="p-4 border-t border-slate-200 dark:border-white/10">
          <button
            type="submit"
            disabled={saving || processingAvatar}
            className="corben-metal-btn w-full min-h-[50px] rounded-2xl font-bold text-sm"
          >
            {saving || processingAvatar ? '...' : t.save}
          </button>
        </div>
      </form>
      {infoModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#10182f]/45 p-4" onClick={() => setInfoModal(null)}>
          <section className="w-full max-w-sm rounded-[22px] border border-white/70 bg-[#edf0f6]/95 p-5 text-[#141d3c] shadow-2xl dark:border-white/15 dark:bg-[#141d3c]/95 dark:text-white" onClick={(event) => event.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between"><h3 className="font-bold">{infoModal === 'faq' ? (isRtl ? 'الأسئلة الشائعة من CORBEN' : 'CORBEN FAQ') : (isRtl ? 'ميزات CORBEN' : 'CORBEN Features')}</h3><button type="button" onClick={() => setInfoModal(null)} className="rounded-2xl p-2 hover:bg-black/5 dark:hover:bg-white/10"><X className="h-4 w-4" /></button></div>
            {infoModal === 'faq' ? <div className="space-y-3 text-sm"><p><strong>{isRtl ? 'كيف أبدأ محادثة؟' : 'How do I start a chat?'}</strong><br />{isRtl ? 'استخدم البحث عن الأشخاص أو زر المحادثة الجديدة.' : 'Use Find People or the new chat button.'}</p><p><strong>{isRtl ? 'كم تبقى الحالة؟' : 'How long do stories last?'}</strong><br />{isRtl ? 'تنتهي الحالات تلقائياً بعد ٢٤ ساعة.' : 'Stories expire automatically after 24 hours.'}</p><p><strong>{isRtl ? 'كيف أغيّر الخصوصية؟' : 'How do I change privacy?'}</strong><br />{isRtl ? 'عدّل خيارات آخر ظهور والاتصال أعلاه.' : 'Adjust last seen and online controls above.'}</p></div> : <div className="space-y-2 text-sm"><p>{isRtl ? 'محادثات مباشرة وجماعية مع إيصالات القراءة.' : 'Direct and group chats with read receipts.'}</p><p>{isRtl ? 'حالات صور وفيديو ونص تنتهي خلال ٢٤ ساعة.' : 'Photo, video, and text stories that expire in 24 hours.'}</p><p>{isRtl ? 'مكالمات صوت وفيديو مع اتصال مشفر.' : 'Voice and video calls with peer-to-peer media.'}</p><p>{isRtl ? 'بحث جهات الاتصال وإعدادات خصوصية قابلة للتحكم.' : 'Contact discovery and privacy controls you manage.'}</p></div>}
          </section>
        </div>
      )}
    </div>
  );
});

/* -------------------- Incoming Share Target Picker -------------------- */
interface ShareTargetModalProps {
  shared: SharePayload | null;
  conversations: Conversation[];
  t: TranslationKeys;
  onClose: () => void;
  onSendToConversation: (convId: string, text: string) => void;
}

export const ShareTargetModal: React.FC<ShareTargetModalProps> = ({
  shared,
  conversations,
  t,
  onClose,
  onSendToConversation,
}) => {
  const shareSheetSwipe = useSwipeDownDismiss<HTMLDivElement>({
    enabled: Boolean(shared),
    onDismiss: onClose,
  });

  if (!shared) return null;
  const combined = [shared.title, shared.text, shared.url].filter(Boolean).join('\n');

  return (
    <div
      ref={shareSheetSwipe.backdropRef}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4 will-change-[opacity]"
      onClick={onClose}
    >
      <div
        ref={shareSheetSwipe.sheetRef}
        {...shareSheetSwipe.handlers}
        className="corben-modal-panel w-full sm:max-w-md max-h-[82vh] flex flex-col rounded-t-[22px] sm:rounded-[22px] bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white shadow-2xl overflow-hidden touch-pan-y will-change-transform"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mt-3 sm:hidden" />
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10">
          <h2 className="text-base font-bold">{t.sendSharedContent}</h2>
          <button onClick={onClose} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-2xl hover:bg-black/5 dark:hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto corben-scroll">
          <div className="p-3 rounded-2xl bg-black/5 dark:bg-white/8 text-xs whitespace-pre-wrap break-words line-clamp-4">
            {combined}
          </div>
          <p className="text-xs opacity-70 px-1">{t.selectChatToShare}</p>
          {conversations.length === 0 ? (
            <div className="py-6 text-center text-sm opacity-60">{t.noChatsTitle}</div>
          ) : (
            conversations.map((c) => (
              <button
                key={c.id}
                onClick={() => {
                  onSendToConversation(c.id, combined);
                  onClose();
                }}
                className="w-full flex items-center gap-3 p-3 rounded-2xl bg-white/75 dark:bg-white/5 hover:bg-black/5 dark:hover:bg-white/10 transition text-start"
              >
                <Avatar name={c.name} color={c.avatarColor} size={40} isGroup={c.type === 'group'} />
                <span className="font-bold text-sm truncate">{c.name}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

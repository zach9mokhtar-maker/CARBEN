/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Bell,
  BellOff,
  Check,
  CheckCheck,
  CheckCircle2,
  Menu,
  MoreVertical,
  Pencil,
  Pin,
  PinOff,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  FluidAdditionsIcon,
  FluidCallsIcon,
  FluidChatsIcon,
  FluidContactsIcon,
  FluidSettingsIcon,
} from './components/FluidIcons';
import {api, getAuthToken, isStaleServerVersion, resetLastKnownServerVersion, setAuthToken, shouldPauseBackgroundPolling} from './api';
import {formatAppTime, getLanguageOption, getStrings} from './i18n';
import type {
  ActiveCallState,
  CallType,
  ChatFilter,
  Conversation,
  FriendRequest,
  Message,
  PresenceStatus,
  PublicUser,
  SharePayload,
  Story,
  ThemeMode,
} from './types';
import {tryNativeShare} from './utils/share';
import {syncNativeContactsInBackground} from './utils/nativeContactsSync';
import {
  clearMessageCache,
  loadAllLocalMessagesSync,
  loadCachedMessagesForUser,
  loadLocalMessagesSync,
  removeConversationCache,
  saveCachedConversationMessages,
  saveLocalMessagesSync,
} from './utils/messageCache';
import {Avatar} from './components/Avatar';
import {PresenceStatusIcon, normalizePresenceStatus} from './components/PresenceStatus';
import {CorbenLogo} from './components/CorbenLogo';
import {OnboardingScreen} from './components/OnboardingScreen';
import {AuthScreen} from './components/AuthScreen';
import {SideDrawer} from './components/SideDrawer';
import {ConversationView} from './components/ConversationView';
import {StoriesBar} from './components/StoriesBar';
import {CallsModal} from './components/CallsModal';
import {LanguageModal} from './components/LanguageModal';
import {ShareModal} from './components/ShareModal';
import {OfflineIndicator} from './components/PWAInstallButton';
import {
  CallHistoryModal,
  ContactsModal,
  GroupInfoModal,
  NewGroupModal,
  PeopleModal,
  ProfileViewerSheet,
  SettingsModal,
  ShareTargetModal,
} from './components/AppModals';
import {useHorizontalSwipeTabs, useSwipeDownDismiss} from './hooks/useSwipeGestures';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    {urls: 'stun:stun.l.google.com:19302'},
    {urls: 'stun:stun1.l.google.com:19302'},
    {
      urls: [
        'turn:openrelay.metered.ca:80',
        'turn:openrelay.metered.ca:80?transport=tcp',
        'turn:openrelay.metered.ca:443',
        'turn:openrelay.metered.ca:443?transport=tcp',
      ],
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ],
};

const DELETED_CHATS_STORAGE_KEY = 'corben_hidden_chats';
const POLL_ACTION_COOLDOWN_MS = 2500;
const DELETED_MSGS_STORAGE_KEY = 'corben_deleted_msgs';
const DELETED_STORIES_STORAGE_KEY = 'corben_deleted_stories';
const CACHED_STORIES_STORAGE_KEY = 'corben_cached_stories';
const CANCELED_REQUESTS_STORAGE_KEY = 'corben_canceled_requests';
const PINNED_LOCAL_CONVS_STORAGE_KEY = 'corben_pinned_local_convs_v1';

function loadPinnedLocalConversations(): Map<string, Conversation> {
  try {
    const raw = localStorage.getItem(PINNED_LOCAL_CONVS_STORAGE_KEY);
    if (!raw) return new Map();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Map();
    const map = new Map<string, Conversation>();
    for (const item of parsed) {
      if (item && typeof item === 'object' && typeof item.id === 'string' && item.id.length > 0) {
        map.set(item.id, item as Conversation);
      }
    }
    return map;
  } catch {
    return new Map();
  }
}

function savePinnedLocalConversations(map: Map<string, Conversation>): void {
  try {
    const entries = Array.from(map.values()).slice(-50);
    localStorage.setItem(PINNED_LOCAL_CONVS_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // ignore storage quota errors
  }
}

function loadTombstoneSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string' && item.length > 0));
  } catch {
    return new Set();
  }
}

function saveTombstoneSet(key: string, set: Set<string>): void {
  try {
    const arr = Array.from(set).slice(-5000);
    localStorage.setItem(key, JSON.stringify(arr));
  } catch {
    // ignore storage quota errors
  }
}

function loadCachedStories(): Story[] {
  try {
    const raw = localStorage.getItem(CACHED_STORIES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    const deletedSet = loadTombstoneSet(DELETED_STORIES_STORAGE_KEY);
    return parsed.filter((item): item is Story => {
      if (!item || typeof item !== 'object') return false;
      const story = item as Story;
      if (typeof story.id !== 'string' || !story.id || story.id.startsWith('optimistic-')) return false;
      if (deletedSet.has(story.id)) return false;
      if (typeof story.expiresAt === 'number' && story.expiresAt <= now) return false;
      if (story.attachment?.url?.startsWith('blob:') || story.audioAttachment?.url?.startsWith('blob:')) return false;
      return true;
    });
  } catch {
    return [];
  }
}

function saveCachedStories(list: Story[], deletedIds: Set<string>): void {
  try {
    const now = Date.now();
    const persistable = list.filter((story) => {
      if (!story || typeof story.id !== 'string' || !story.id || story.id.startsWith('optimistic-')) return false;
      if (deletedIds.has(String(story.id))) return false;
      if (typeof story.expiresAt === 'number' && story.expiresAt <= now) return false;
      if (story.attachment?.url?.startsWith('blob:') || story.audioAttachment?.url?.startsWith('blob:')) return false;
      return true;
    });
    localStorage.setItem(CACHED_STORIES_STORAGE_KEY, JSON.stringify(persistable));
  } catch {
    // ignore storage quota errors
  }
}

function mergeMessages(
  serverMessages: Message[],
  localMessages: Message[],
  now = Date.now(),
  expectNonEmpty = false,
  pendingSentIds?: Map<string, number>,
): Message[] {
  if (serverMessages.length === 0 && localMessages.length > 0 && expectNonEmpty) {
    return localMessages;
  }
  const merged = new Map(serverMessages.map((message) => [message.id, message]));
  if (pendingSentIds) {
    for (const serverMsg of serverMessages) {
      pendingSentIds.delete(serverMsg.id);
    }
  }
  for (const local of localMessages) {
    if (merged.has(local.id)) continue;
    const isTrackedPending = Boolean(pendingSentIds && pendingSentIds.has(local.id));
    const isPendingMedia = Boolean(local.attachment?.url.startsWith('blob:')) && now - local.createdAt <= 120_000;
    const isRecentLocal = now - local.createdAt <= 120_000;
    if (isTrackedPending || Boolean(local.callType && local.callStatus) || isRecentLocal || isPendingMedia) {
      merged.set(local.id, local);
    }
  }
  return Array.from(merged.values()).sort((a, b) => a.createdAt - b.createdAt);
}

function sameAttachment(left: Message['attachment'], right: Message['attachment']): boolean {
  return left?.id === right?.id && left?.name === right?.name && left?.mimeType === right?.mimeType &&
    left?.size === right?.size && left?.url === right?.url && left?.kind === right?.kind;
}

function samePublicUser(left: PublicUser, right: PublicUser): boolean {
  return left.id === right.id && left.identifier === right.identifier && left.phone === right.phone && left.authMethod === right.authMethod &&
    left.displayName === right.displayName && left.username === right.username && left.bio === right.bio &&
    left.avatarColor === right.avatarColor && left.avatarUrl === right.avatarUrl && left.language === right.language &&
    left.online === right.online && left.lastSeen === right.lastSeen && left.createdAt === right.createdAt &&
    left.isContact === right.isContact && left.contactName === right.contactName &&
    left.isSyncedContact === right.isSyncedContact && left.showLastSeen === right.showLastSeen &&
    left.showOnline === right.showOnline && left.showPhoneNumber === right.showPhoneNumber &&
    left.onlyFriendsCanMessage === right.onlyFriendsCanMessage &&
    left.presenceStatus === right.presenceStatus;
}

function sameFriendRequests(left: FriendRequest[], right: FriendRequest[]): boolean {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    if (
      left[i].id !== right[i].id ||
      left[i].status !== right[i].status ||
      !samePublicUser(left[i].user, right[i].user)
    ) {
      return false;
    }
  }
  return true;
}

function sameMessages(left: Message[], right: Message[]): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index++) {
    const message = left[index];
    const other = right[index];
    if (message.id !== other.id || message.conversationId !== other.conversationId ||
      message.senderId !== other.senderId || message.text !== other.text || message.replyToId !== other.replyToId ||
      message.createdAt !== other.createdAt || message.type !== other.type ||
      message.editedAt !== other.editedAt || message.deleted !== other.deleted ||
      message.deletedForOthers !== other.deletedForOthers ||
      message.callId !== other.callId || message.callType !== other.callType ||
      message.callStatus !== other.callStatus || message.durationSeconds !== other.durationSeconds ||
      !sameAttachment(message.attachment, other.attachment) ||
      message.readBy.length !== other.readBy.length) return false;
    for (let readIndex = 0; readIndex < message.readBy.length; readIndex++) {
      if (message.readBy[readIndex] !== other.readBy[readIndex]) return false;
    }
  }
  return true;
}

function sameConversation(left: Conversation, right: Conversation): boolean {
  const last = left.lastMessage;
  const otherLast = right.lastMessage;
  const samePeer = left.peer === null
    ? right.peer === null
    : Boolean(right.peer && samePublicUser(left.peer, right.peer));
  const sameLastMessage = last === null
    ? otherLast === null
    : Boolean(otherLast && last.id === otherLast.id && last.senderId === otherLast.senderId &&
      last.text === otherLast.text && last.attachmentKind === otherLast.attachmentKind &&
      last.attachmentName === otherLast.attachmentName && last.createdAt === otherLast.createdAt);
  return left.id === right.id && left.type === right.type && left.name === right.name &&
    left.description === right.description && left.avatarColor === right.avatarColor &&
    left.unreadCount === right.unreadCount && left.createdBy === right.createdBy &&
    left.pinned === right.pinned && left.muted === right.muted && left.markedUnread === right.markedUnread &&
    left.createdAt === right.createdAt && left.updatedAt === right.updatedAt &&
    left.blockedByMe === right.blockedByMe && left.blockedByPeer === right.blockedByPeer &&
    left.memberIds.length === right.memberIds.length &&
    left.memberIds.every((id, index) => id === right.memberIds[index]) &&
    left.adminIds.length === right.adminIds.length &&
    left.adminIds.every((id, index) => id === right.adminIds[index]) &&
    samePeer &&
    left.members.length === right.members.length &&
    left.members.every((member, index) => samePublicUser(member, right.members[index])) &&
    sameLastMessage;
}

function sameConversationList(left: Conversation[], right: Conversation[]): boolean {
  return left.length === right.length && left.every((item, index) => sameConversation(item, right[index]));
}

function preserveProfileAvatar(
  conversations: Conversation[],
  latestAvatar: {userId: string; avatarUrl?: string} | null,
): Conversation[] {
  if (!latestAvatar) return conversations;
  return conversations.map((conversation) => ({
    ...conversation,
    peer: conversation.peer?.id === latestAvatar.userId
      ? {...conversation.peer, avatarUrl: latestAvatar.avatarUrl}
      : conversation.peer,
    members: conversation.members.map((member) => member.id === latestAvatar.userId
      ? {...member, avatarUrl: latestAvatar.avatarUrl}
      : member),
  }));
}

function sameStories(left: Story[], right: Story[]): boolean {
  return left.length === right.length && left.every((story, index) => {
    const other = right[index];
    return story.id === other.id && story.clientId === other.clientId && story.userId === other.userId && samePublicUser(story.user, other.user) &&
      story.text === other.text && sameAttachment(story.attachment, other.attachment) &&
      sameAttachment(story.audioAttachment, other.audioAttachment) && story.createdAt === other.createdAt &&
      story.expiresAt === other.expiresAt && story.viewerCount === other.viewerCount &&
      story.viewedByMe === other.viewedByMe && story.background === other.background &&
      story.fontStyle === other.fontStyle && story.scale === other.scale && story.fit === other.fit &&
      story.viewers?.length === other.viewers?.length &&
      (story.viewers || []).every((viewer, viewerIndex) => {
        const otherViewer = other.viewers?.[viewerIndex];
        return Boolean(otherViewer && viewer.userId === otherViewer.userId && viewer.viewedAt === otherViewer.viewedAt &&
          samePublicUser(viewer.user, otherViewer.user));
      });
  });
}

const ConversationListItem = React.memo(({
  conversation,
  selected,
  selectionMode,
  isChecked,
  isMenuHighlighted,
  isDark,
  lang,
  membersLabel,
  unreadCount,
  onSelect,
  onToggleSelect,
  onLongPressSelect,
  onPromoteLongPressToDrag,
  onStartHandleDrag,
  onArmRowDrag,
  onCancelRowDrag,
  shouldSuppressClick,
  onOpenProfile,
}: {
  conversation: Conversation;
  selected: boolean;
  selectionMode: boolean;
  isChecked: boolean;
  isMenuHighlighted: boolean;
  isDark: boolean;
  lang: string;
  membersLabel: string;
  unreadCount: number;
  onSelect: (conversation: Conversation) => void;
  onToggleSelect: (conversationId: string) => void;
  onLongPressSelect: (conversation: Conversation, rect: DOMRect) => void;
  onPromoteLongPressToDrag: (conversationId: string, clientX: number, clientY: number) => void;
  onStartHandleDrag: (conversationId: string, pointerId?: number) => void;
  onArmRowDrag: (conversationId: string, clientX: number, clientY: number) => void;
  onCancelRowDrag: (clientX?: number, clientY?: number) => void;
  shouldSuppressClick: () => boolean;
  onOpenProfile: (user: PublicUser) => void;
}) => {
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFiredRef = useRef(false);
  const touchOriginRef = useRef<{x: number; y: number} | null>(null);
  const suppressNextClickRef = useRef(false);
  const rowRef = useRef<HTMLButtonElement>(null);

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressFiredRef.current = false;
    touchOriginRef.current = null;
  }, []);

  useEffect(() => () => clearLongPress(), [clearLongPress]);

  const lastPreview = conversation.lastMessage
    ? conversation.lastMessage.text || conversation.lastMessage.attachmentName || '📎'
    : conversation.type === 'group'
      ? `${conversation.members.length} ${membersLabel}`
      : '';

  return (
    <button
      ref={rowRef}
      type="button"
      data-select-id={conversation.id}
      onClick={() => {
        if (suppressNextClickRef.current || shouldSuppressClick()) {
          suppressNextClickRef.current = false;
          return;
        }
        if (selectionMode) {
          onToggleSelect(conversation.id);
        } else {
          onSelect(conversation);
        }
      }}
      onPointerDown={(event) => {
        if (!selectionMode) return;
        const target = event.target as HTMLElement | null;
        if (target?.closest('[data-select-handle]')) {
          return;
        }
        if (event.pointerType === 'mouse' && event.button === 0) {
          onArmRowDrag(conversation.id, event.clientX, event.clientY);
        }
      }}
      onTouchStart={(event) => {
        const touch = event.touches[0];
        if (!touch) return;
        if (selectionMode) {
          const target = event.target as HTMLElement | null;
          if (target?.closest('[data-select-handle]')) {
            return;
          }
          onArmRowDrag(conversation.id, touch.clientX, touch.clientY);
          return;
        }
        clearLongPress();
        touchOriginRef.current = {x: touch.clientX, y: touch.clientY};
        longPressTimerRef.current = setTimeout(() => {
          suppressNextClickRef.current = true;
          longPressFiredRef.current = true;
          const rect = rowRef.current?.getBoundingClientRect();
          if (rect) {
            onLongPressSelect(conversation, rect);
          }
          longPressTimerRef.current = null;
          setTimeout(() => {
            suppressNextClickRef.current = false;
          }, 420);
        }, 280);
      }}
      onTouchMove={(event) => {
        const touch = event.touches[0];
        if (!touch) return;
        if (longPressFiredRef.current && touchOriginRef.current) {
          if (Math.hypot(touch.clientX - touchOriginRef.current.x, touch.clientY - touchOriginRef.current.y) > 8) {
            longPressFiredRef.current = false;
            touchOriginRef.current = null;
            onPromoteLongPressToDrag(conversation.id, touch.clientX, touch.clientY);
          }
          return;
        }
        if (selectionMode) {
          onCancelRowDrag(touch.clientX, touch.clientY);
          return;
        }
        const origin = touchOriginRef.current;
        if (!origin) return;
        if (Math.hypot(touch.clientX - origin.x, touch.clientY - origin.y) > 12) {
          clearLongPress();
        }
      }}
      onTouchEnd={() => {
        clearLongPress();
        onCancelRowDrag();
      }}
      onTouchCancel={() => {
        clearLongPress();
        onCancelRowDrag();
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        clearLongPress();
        if (selectionMode) {
          onToggleSelect(conversation.id);
          return;
        }
        suppressNextClickRef.current = false;
        const rect = rowRef.current?.getBoundingClientRect() || event.currentTarget.getBoundingClientRect();
        onLongPressSelect(conversation, rect);
      }}
      className={`corben-select-row w-full flex items-center gap-3 p-3 rounded-2xl text-start transform-gpu transition-[transform,opacity,background-color,box-shadow] [transition-duration:160ms] [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] ${
        !isMenuHighlighted ? 'active:scale-[.98]' : ''
      } ${
        isMenuHighlighted
          ? isDark
            ? 'relative z-40 bg-[#222d54] ring-2 ring-[#f5ebca]/45 shadow-[0_12px_32px_rgba(6,10,26,0.55)] scale-[1.01]'
            : 'relative z-40 bg-white ring-2 ring-[#1f2c56]/25 shadow-[0_12px_30px_rgba(16,24,52,0.18)] scale-[1.01]'
          : selectionMode && isChecked
            ? isDark ? 'bg-white/16 ring-1 ring-white/25' : 'bg-[#1f2c56]/[0.09] ring-1 ring-[#1f2c56]/20'
            : selected && !selectionMode
              ? isDark ? 'bg-white/14' : 'bg-white shadow-sm'
              : isDark ? 'hover:bg-white/7' : 'hover:bg-white/65'
      }`}
    >
      {selectionMode && (
        <span
          data-select-handle={conversation.id}
          aria-hidden="true"
          onPointerDown={(event) => {
            if (event.pointerType === 'mouse' && event.button !== 0) return;
            event.stopPropagation();
            onStartHandleDrag(conversation.id, event.pointerId);
          }}
          onTouchStart={(event) => {
            event.stopPropagation();
          }}
          className="corben-select-handle -my-3 -ms-3 flex shrink-0 items-center justify-center self-stretch ps-3 pe-1.5"
        >
          <span
            className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 transition-[transform,background-color,border-color] duration-150 ${
              isChecked
                ? 'border-[#1f2c56] bg-[#1f2c56] text-white scale-105 dark:border-[#f5ebca] dark:bg-[#f5ebca] dark:text-[#141d3c]'
                : 'border-slate-400/60 bg-transparent dark:border-white/30'
            }`}
          >
            {isChecked && <Check className="h-3.5 w-3.5" strokeWidth={2.8} />}
          </span>
        </span>
      )}
      <span
        role={!selectionMode && conversation.peer ? 'button' : undefined}
        tabIndex={!selectionMode && conversation.peer ? 0 : undefined}
        onClick={(event) => {
          if (selectionMode || !conversation.peer) return;
          event.stopPropagation();
          onOpenProfile(conversation.peer);
        }}
        onKeyDown={(event) => {
          if (!selectionMode && conversation.peer && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            event.stopPropagation();
            onOpenProfile(conversation.peer);
          }
        }}
        className={selectionMode ? 'pointer-events-none shrink-0' : 'shrink-0'}
      >
        <Avatar
          name={conversation.name}
          color={conversation.avatarColor}
          size={50}
          isGroup={conversation.type === 'group'}
          online={conversation.peer?.online}
          showOfflineDot={conversation.type === 'direct'}
          presenceStatus={conversation.peer?.presenceStatus}
          src={conversation.peer?.avatarUrl}
        />
      </span>
      <div className={`min-w-0 flex-1 ${selectionMode ? 'pointer-events-none' : ''}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="font-bold text-[15px] truncate">{conversation.name}</span>
            {conversation.type === 'direct' && conversation.peer && normalizePresenceStatus(conversation.peer.presenceStatus) !== 'available' && (
              <PresenceStatusIcon status={conversation.peer.presenceStatus} size={12} />
            )}
            {conversation.muted && (
              <BellOff size={13} strokeWidth={1.75} className="shrink-0 opacity-50" aria-hidden="true" />
            )}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {conversation.pinned && (
              <Pin size={12.5} strokeWidth={1.85} className="opacity-55" aria-hidden="true" />
            )}
            {conversation.lastMessage && (
              <span className="text-[11px] opacity-60 tabular-nums">{formatAppTime(conversation.lastMessage.createdAt, lang)}</span>
            )}
          </span>
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <span className="truncate text-xs opacity-65">{lastPreview}</span>
          {unreadCount > 0 && (
            <span className={`flex h-5 min-w-5 items-center justify-center rounded-full border border-white/75 px-1.5 text-[10px] font-bold text-white shadow-sm dark:border-white/15 ${
              conversation.muted
                ? 'bg-slate-400/80 dark:bg-white/25'
                : 'bg-gradient-to-b from-[#2c3a65] to-[#141d3c]'
            }`}>
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </div>
      </div>
    </button>
  );
});

function playChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.16);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.48);
  } catch {
    // ignore audio block
  }
}

export default function App() {
  const [lang, setLang] = useState<string>(() => localStorage.getItem('corben_lang') || 'ar');
  const [theme, setTheme] = useState<ThemeMode>(() => (localStorage.getItem('corben_theme') as ThemeMode) || 'light');
 const [view, setView] = useState<'onboarding' | 'auth' | 'app'>(() => (getAuthToken() ? 'app' : 'onboarding'));


   const [currentUser, setCurrentUser] = useState<PublicUser | null>(() => {
    try {
      const raw = localStorage.getItem('corben_cached_user_v1');
      return raw ? (JSON.parse(raw) as PublicUser) : null;
    } catch {
      return null;
    }
  });
  const [conversations, setConversations] = useState<Conversation[]>(() => {
    try {
      const raw = localStorage.getItem('corben_cached_convs_v1');
      if (!raw) return [];
      const deletedSet = loadTombstoneSet(DELETED_CHATS_STORAGE_KEY);
      return (JSON.parse(raw) as Conversation[]).filter((c) => !deletedSet.has(c.id));
    } catch {
      return [];
    }
  });
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;

  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messagesByConv, setMessagesByConv] = useState<Record<string, Message[]>>(() => {
    try {
      const raw = localStorage.getItem('corben_cached_convs_v1');
      if (!raw) return {};
      const convs = JSON.parse(raw) as Conversation[];
      return loadAllLocalMessagesSync(convs.map((c) => c.id));
    } catch {
      return {};
    }
  });
  const [loadedConvIds, setLoadedConvIds] = useState<Set<string>>(() => new Set());
  const [stories, setStories] = useState<Story[]>(() => loadCachedStories());
  const [storyOverlayOpen, setStoryOverlayOpen] = useState(false);
  const deletedStoryIdsRef = useRef<Set<string>>(loadTombstoneSet(DELETED_STORIES_STORAGE_KEY));
  const pendingStoriesRef = useRef(new Map<string, Story>());
  const pendingSentMessageIdsRef = useRef(new Map<string, number>());
  const lockedActiveConvRef = useRef<Conversation | null>(null);
  const pinnedLocalConversationsRef = useRef<Map<string, Conversation>>(loadPinnedLocalConversations());
  const pinLocalConversation = useCallback((conv: Conversation) => {
    if (conv.id.startsWith('temp_')) return;
    pinnedLocalConversationsRef.current.set(conv.id, conv);
    savePinnedLocalConversations(pinnedLocalConversationsRef.current);
  }, []);
  const unpinLocalConversations = useCallback((ids: string[]) => {
    let changed = false;
    for (const id of ids) {
      if (pinnedLocalConversationsRef.current.delete(id)) changed = true;
    }
    if (changed) savePinnedLocalConversations(pinnedLocalConversationsRef.current);
  }, []);
  const startingDirectRef = useRef(false);
  const pendingDirectConvRef = useRef<Map<string, Promise<Conversation>>>(new Map());
  const [activeConvSnapshot, setActiveConvSnapshot] = useState<Conversation | null>(null);
  const [typingByConv, setTypingByConv] = useState<Record<string, string[]>>({});
  const [filter, setFilter] = useState<ChatFilter>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [userSearchResults, setUserSearchResults] = useState<PublicUser[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<FriendRequest[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequest[]>([]);
  const [optimisticContacts, setOptimisticContacts] = useState<PublicUser[]>([]);
  const [profileViewer, setProfileViewer] = useState<PublicUser | null>(null);
  const [chatSelectionMode, setChatSelectionMode] = useState(false);
  const [selectedChatIds, setSelectedChatIds] = useState<string[]>([]);
  const [chatDeleteConfirmIds, setChatDeleteConfirmIds] = useState<string[] | null>(null);
  const [chatContextMenu, setChatContextMenu] = useState<{
    conversationId: string;
    x: number;
    y: number;
    origin: string;
    anchor?: 'row' | 'header';
  } | null>(null);
  const chatMenuRef = useRef<HTMLDivElement>(null);
  const chatMenuBtnRef = useRef<HTMLButtonElement>(null);
  const [isSwipeSelectingChats, setIsSwipeSelectingChats] = useState(false);
  const chatListScrollRef = useRef<HTMLDivElement>(null);
  const chatDragSelectRef = useRef<{
    active: boolean;
    mode: 'select' | 'deselect';
    lastId: string | null;
    lastClientY: number;
    pointerId: number | null;
  }>({active: false, mode: 'select', lastId: null, lastClientY: 0, pointerId: null});
  const chatDragArmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatDragArmOriginRef = useRef<{id: string; x: number; y: number} | null>(null);
  const suppressChatClickUntilRef = useRef(0);
  const chatAutoScrollRafRef = useRef<number | null>(null);
  const selectedChatIdsRef = useRef<string[]>([]);
  selectedChatIdsRef.current = selectedChatIds;

  const friendMutationsInFlightRef = useRef(0);
  const lastFriendMutationAtRef = useRef(0);
  const mutationGenerationRef = useRef(0);
  const inFlightMutationsCountRef = useRef(0);
  const lastLocalMutationFinishedAtRef = useRef(0);
  const lastActionAtRef = useRef(0);
  const statusSeqRef = useRef(0);
  const statusDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastStatusTapAtRef = useRef(0);
  const pendingStatusRef = useRef<PresenceStatus | null>(null);
  const committedStatusRef = useRef<PresenceStatus | undefined>(currentUser?.presenceStatus);
  const STATUS_POLL_GUARD_MS = 4000;
  const friendsPollInFlightRef = useRef(false);
  const conversationsPollInFlightRef = useRef(false);
  const storiesPollInFlightRef = useRef(false);
  const loadConversationsRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => () => {
    if (statusDebounceTimerRef.current) {
      clearTimeout(statusDebounceTimerRef.current);
      statusDebounceTimerRef.current = null;
    }
  }, []);

  const isPollingPaused = useCallback(() => {
    if (inFlightMutationsCountRef.current > 0) return true;
    const now = Date.now();
    if (lastStatusTapAtRef.current > 0 && now - lastStatusTapAtRef.current < STATUS_POLL_GUARD_MS) return true;
    if (lastActionAtRef.current > 0 && now - lastActionAtRef.current < POLL_ACTION_COOLDOWN_MS) return true;
    if (lastLocalMutationFinishedAtRef.current > 0 && now - lastLocalMutationFinishedAtRef.current < POLL_ACTION_COOLDOWN_MS) return true;
    return shouldPauseBackgroundPolling(POLL_ACTION_COOLDOWN_MS);
  }, []);

  const beginMutation = useCallback(() => {
    lastActionAtRef.current = Date.now();
    mutationGenerationRef.current += 1;
    inFlightMutationsCountRef.current += 1;
    return mutationGenerationRef.current;
  }, []);

  const endMutation = useCallback(() => {
    const now = Date.now();
    lastActionAtRef.current = now;
    inFlightMutationsCountRef.current = Math.max(0, inFlightMutationsCountRef.current - 1);
    lastLocalMutationFinishedAtRef.current = now;
    mutationGenerationRef.current += 1;
  }, []);

  const bumpMutationGeneration = useCallback(() => {
    const now = Date.now();
    lastActionAtRef.current = now;
    lastLocalMutationFinishedAtRef.current = now;
    mutationGenerationRef.current += 1;
  }, []);

  const canceledRequestIdsRef = useRef<Set<string>>(loadTombstoneSet(CANCELED_REQUESTS_STORAGE_KEY));
  const tombstoneCanceledRequests = useCallback((keys: string[]) => {
    let changed = false;
    for (const key of keys) {
      if (key && !canceledRequestIdsRef.current.has(key)) {
        canceledRequestIdsRef.current.add(key);
        changed = true;
      }
    }
    if (changed) saveTombstoneSet(CANCELED_REQUESTS_STORAGE_KEY, canceledRequestIdsRef.current);
  }, []);
  const clearCanceledRequestKeys = useCallback((keys: string[]) => {
    let changed = false;
    for (const key of keys) {
      if (canceledRequestIdsRef.current.delete(key)) {
        changed = true;
      }
    }
    if (changed) saveTombstoneSet(CANCELED_REQUESTS_STORAGE_KEY, canceledRequestIdsRef.current);
  }, []);
  const isRequestCanceled = useCallback((req: FriendRequest) => {
    const set = canceledRequestIdsRef.current;
    return set.has(req.id) || set.has(`pair:${req.fromUserId}->${req.toUserId}:${req.createdAt}`);
  }, []);

  const loadFriendRequests = useCallback(async () => {
    if (!getAuthToken()) return;
    if (friendsPollInFlightRef.current) return;
    if (friendMutationsInFlightRef.current > 0 || isPollingPaused()) return;
    if (Date.now() - lastFriendMutationAtRef.current < 5000) return;
    friendsPollInFlightRef.current = true;
    const requestedAt = Date.now();
    const pollGen = mutationGenerationRef.current;
    try {
      const {incoming, outgoing, stateVersion} = await api.getFriendRequests();
      // Ignore stale responses if a newer server version exists or a mutation started/finished while this GET was in flight.
      if (isStaleServerVersion(stateVersion)) return;
      if (friendMutationsInFlightRef.current > 0 || isPollingPaused()) return;
      if (mutationGenerationRef.current !== pollGen) return;
      if (lastFriendMutationAtRef.current >= requestedAt || Date.now() - lastFriendMutationAtRef.current < 5000) return;
      const filteredIncoming = incoming.filter((req) => !isRequestCanceled(req));
      const filteredOutgoing = outgoing.filter((req) => !isRequestCanceled(req));
      setIncomingRequests((prev) => (sameFriendRequests(prev, filteredIncoming) ? prev : filteredIncoming));
      setOutgoingRequests((prev) => (sameFriendRequests(prev, filteredOutgoing) ? prev : filteredOutgoing));
    } catch {
      // ignore transient network errors
    } finally {
      friendsPollInFlightRef.current = false;
    }
  }, [isPollingPaused, isRequestCanceled]);

  const nativeSyncedUserIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!currentUser) {
      nativeSyncedUserIdRef.current = null;
      return;
    }
    if (nativeSyncedUserIdRef.current === currentUser.id) return;
    nativeSyncedUserIdRef.current = currentUser.id;
    void syncNativeContactsInBackground();
  }, [currentUser]);

  // UI Overlays
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [fabOpen, setFabOpen] = useState(false);
  const [showLanguage, setShowLanguage] = useState(false);
  const [showPeople, setShowPeople] = useState(false);
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [showGroupInfo, setShowGroupInfo] = useState(false);
  const [showContacts, setShowContacts] = useState(false);
  const [showCallsHistory, setShowCallsHistory] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [bottomTab, setBottomTab] = useState<'contacts' | 'calls' | 'chats' | 'settings'>('chats');
  const [mainSwipeTab, setMainSwipeTab] = useState<'calls' | 'chats' | 'moments'>('chats');
  const [tabPulse, setTabPulse] = useState<{id: string; seq: number}>({id: 'chats', seq: 0});
  const [sharePayload, setSharePayload] = useState<SharePayload | null>(null);
  const [incomingShare, setIncomingShare] = useState<SharePayload | null>(null);

  // Real WebRTC Call State
  const [activeCall, setActiveCall] = useState<ActiveCallState | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');

  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const activeCallRef = useRef<ActiveCallState | null>(null);
  const activeConvIdRef = useRef<string | null>(null);
  const deletedChatIdsRef = useRef<Set<string>>(loadTombstoneSet(DELETED_CHATS_STORAGE_KEY));
  const deletedMessageIdsRef = useRef<Set<string>>(loadTombstoneSet(DELETED_MSGS_STORAGE_KEY));
  const tombstoneChatIds = useCallback((ids: string[]) => {
    let changed = false;
    for (const id of ids) {
      if (id && !deletedChatIdsRef.current.has(id)) {
        deletedChatIdsRef.current.add(id);
        changed = true;
      }
    }
    if (changed) saveTombstoneSet(DELETED_CHATS_STORAGE_KEY, deletedChatIdsRef.current);
  }, []);
  const clearChatTombstone = useCallback((id: string) => {
    if (deletedChatIdsRef.current.delete(id)) {
      saveTombstoneSet(DELETED_CHATS_STORAGE_KEY, deletedChatIdsRef.current);
    }
  }, []);
  const tombstoneMessageIds = useCallback((ids: string[]) => {
    let changed = false;
    for (const id of ids) {
      if (id && !deletedMessageIdsRef.current.has(id)) {
        deletedMessageIdsRef.current.add(id);
        changed = true;
      }
    }
    if (changed) saveTombstoneSet(DELETED_MSGS_STORAGE_KEY, deletedMessageIdsRef.current);
  }, []);
  const prefetchedConvIdsRef = useRef<Set<string>>(new Set());
  const cacheHydratedUserIdRef = useRef<string | null>(null);
  const currentUserIdRef = useRef<string | null>(null);
  currentUserIdRef.current = currentUser?.id ?? null;
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const pendingCandidateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const outgoingIceRef = useRef<{callId: string; candidates: RTCIceCandidateInit[]}>({callId: '', candidates: []});
  const iceBatchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const disconnectedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const iceRestartingRef = useRef(false);
  const pendingCallSignalsRef = useRef<Array<Record<string, unknown>>>([]);
  const flushingCallSignalsRef = useRef(false);
  const tokenRef = useRef<string | null>(null);
  const profileAvatarRef = useRef<{userId: string; avatarUrl?: string} | null>(null);
  const processedCallSignalsRef = useRef(new Set<string>());

  activeCallRef.current = activeCall;
  activeConvIdRef.current = activeConvId;

  const t = useMemo(() => getStrings(lang), [lang]);
  const langOption = useMemo(() => getLanguageOption(lang), [lang]);
  const isRtl = langOption.dir === 'rtl';

  const chatDeleteSwipe = useSwipeDownDismiss<HTMLDivElement>({
    enabled: Boolean(chatDeleteConfirmIds?.length),
    onDismiss: () => setChatDeleteConfirmIds(null),
  });

  const handleMainSwipeTabChange = useCallback((next: 'calls' | ChatFilter | 'moments') => {
    if (next === 'calls') {
      setMainSwipeTab('calls');
      setBottomTab('calls');
      setShowCallsHistory(true);
    } else if (next === 'moments') {
      setMainSwipeTab('moments');
      setBottomTab('chats');
      setShowCallsHistory(false);
      if (chatListScrollRef.current) {
        chatListScrollRef.current.scrollTo({top: 0, behavior: 'smooth'});
      }
    } else {
      setMainSwipeTab('chats');
      setBottomTab('chats');
      setShowCallsHistory(false);
      setFilter(next);
    }
  }, []);

  const mainSwipeTabs = useHorizontalSwipeTabs<'calls' | ChatFilter | 'moments', HTMLDivElement>({
    tabs: ['calls', 'all', 'unread', 'direct', 'group', 'moments'],
    activeTab: showCallsHistory ? 'calls' : mainSwipeTab === 'moments' ? 'moments' : filter,
    onChange: handleMainSwipeTabChange,
    isRtl,
    enabled: !chatSelectionMode && !chatContextMenu && !isSwipeSelectingChats && !showCallsHistory && !showContacts && !showSettings && !showPeople && !drawerOpen && !activeConvId,
  });

  const filterTabsSwipe = useHorizontalSwipeTabs<ChatFilter, HTMLDivElement>({
    tabs: ['all', 'unread', 'direct', 'group'],
    activeTab: filter,
    onChange: (next) => {
      setMainSwipeTab('chats');
      setBottomTab('chats');
      setShowCallsHistory(false);
      setFilter(next);
    },
    isRtl,
    enabled: !chatSelectionMode && !chatContextMenu && !showCallsHistory && !drawerOpen,
    threshold: 40,
  });

  // Sync HTML lang, dir, and Tailwind v4 dark class
  useEffect(() => {
    document.documentElement.lang = langOption.code;
    document.documentElement.dir = langOption.dir;
    localStorage.setItem('corben_lang', lang);
  }, [lang, langOption]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.classList.toggle('corben-reduced-motion', localStorage.getItem('corben_reduced_motion') === 'true');
    document.documentElement.style.setProperty('--corben-message-font-size', `${localStorage.getItem('corben_message_font_size') || '14'}px`);
    localStorage.setItem('corben_theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', theme === 'dark' ? '#141b35' : '#edf0f6');
  }, [theme]);

  // Capture Android/PWA Web Share Target params (?title=&text=&url=) and shortcuts
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (window.location.pathname === '/share' || params.has('text') || params.has('url')) {
      const title = params.get('title') || '';
      const text = params.get('text') || '';
      const url = params.get('url') || '';
      if (title || text || url) {
        setIncomingShare({title, text, url});
      }
      window.history.replaceState({}, '', '/');
    } else if (params.get('action') === 'new-chat') {
      setShowPeople(true);
      window.history.replaceState({}, '', '/');
    } else if (params.get('action') === 'calls') {
      setShowCallsHistory(true);
      window.history.replaceState({}, '', '/');
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);
  const closeSettings = useCallback(() => setShowSettings(false), []);

  const flushOutboundCallSignals = useCallback(async () => {
    if (flushingCallSignalsRef.current) return;
    flushingCallSignalsRef.current = true;
    try {
      while (pendingCallSignalsRef.current.length) {
        const signal = pendingCallSignalsRef.current[0];
        let lastError: unknown;
        let delivered = false;
        for (let attempt = 0; attempt < 4; attempt++) {
          try {
            await api.sendCallSignal(signal);
            delivered = true;
            break;
          } catch (err) {
            lastError = err;
            if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
          }
        }
        if (!delivered) {
          setActiveCall((prev) =>
            prev ? {...prev, error: lastError instanceof Error ? lastError.message : 'Call signaling failed; retrying'} : prev,
          );
          return;
        }
        if (pendingCallSignalsRef.current[0]?.clientSignalId === signal.clientSignalId) {
          pendingCallSignalsRef.current.shift();
        }
      }
    } finally {
      flushingCallSignalsRef.current = false;
    }
  }, []);

  const sendWs = useCallback((payload: unknown) => {
    const data = payload as Record<string, unknown>;
    if (typeof data?.type === 'string' && data.type.startsWith('call:')) {
      const signal: Record<string, unknown> = {...data, clientSignalId: crypto.randomUUID()};
      const candidate = signal.candidate;
      if (candidate && typeof candidate === 'object' && 'toJSON' in candidate && typeof candidate.toJSON === 'function') {
        signal.candidate = candidate.toJSON();
      }
      pendingCallSignalsRef.current.push(signal);
      void flushOutboundCallSignals();
      return;
    }
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, [flushOutboundCallSignals]);

  const flushIceCandidates = useCallback((callId: string) => {
    if (iceBatchTimerRef.current) {
      clearTimeout(iceBatchTimerRef.current);
      iceBatchTimerRef.current = null;
    }
    if (outgoingIceRef.current.callId !== callId || outgoingIceRef.current.candidates.length === 0) return;
    const candidates = outgoingIceRef.current.candidates.splice(0);
    sendWs({type: 'call:ice', callId, candidates});
  }, [sendWs]);

  const restartCallIce = useCallback(async (callId: string) => {
    const pc = pcRef.current;
    if (!pc || activeCallRef.current?.callId !== callId || iceRestartingRef.current) return;
    iceRestartingRef.current = true;
    try {
      setActiveCall((prev) => (prev?.callId === callId ? {...prev, phase: 'connecting'} : prev));
      pc.restartIce();
      const offer = await pc.createOffer({iceRestart: true});
      await pc.setLocalDescription(offer);
      sendWs({type: 'call:offer', callId, sdp: offer});
    } catch (err) {
      setActiveCall((prev) =>
        prev?.callId === callId
          ? {...prev, error: err instanceof Error ? err.message : 'Could not restart the call connection'}
          : prev,
      );
    } finally {
      iceRestartingRef.current = false;
    }
  }, [sendWs]);

  const applyPendingIceCandidates = useCallback(async (pc: RTCPeerConnection) => {
    const pending = pendingCandidatesRef.current.splice(0);
    const failed: RTCIceCandidateInit[] = [];
    for (const candidate of pending) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        failed.push(candidate);
      }
    }
    if (failed.length) {
      pendingCandidatesRef.current.unshift(...failed);
      if (!pendingCandidateTimerRef.current) {
        pendingCandidateTimerRef.current = setTimeout(() => {
          pendingCandidateTimerRef.current = null;
          if (pcRef.current === pc && pc.remoteDescription) void applyPendingIceCandidates(pc);
        }, 500);
      }
    }
  }, []);

  const cleanupCallMedia = useCallback(() => {
    if (iceBatchTimerRef.current) clearTimeout(iceBatchTimerRef.current);
    if (disconnectedTimerRef.current) clearTimeout(disconnectedTimerRef.current);
    if (pendingCandidateTimerRef.current) clearTimeout(pendingCandidateTimerRef.current);
    iceBatchTimerRef.current = null;
    disconnectedTimerRef.current = null;
    pendingCandidateTimerRef.current = null;
    outgoingIceRef.current = {callId: '', candidates: []};
    iceRestartingRef.current = false;
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((tr) => tr.stop());
      localStreamRef.current = null;
    }
    pendingCandidatesRef.current = [];
    setLocalStream(null);
    setRemoteStream(null);
    setAudioEnabled(true);
    setVideoEnabled(true);
    setScreenSharing(false);
  }, []);

  const acquireLocalMedia = useCallback(async (callType: CallType, facing: 'user' | 'environment' = 'user') => {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error(t.mediaUnavailable);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callType === 'video' ? {facingMode: facing} : false,
      });
      if (!stream.getAudioTracks().length || (callType === 'video' && !stream.getVideoTracks().length)) {
        stream.getTracks().forEach((track) => track.stop());
        throw new Error(t.mediaPermissionDenied);
      }
      localStreamRef.current = stream;
      setLocalStream(stream);
      setAudioEnabled(true);
      setVideoEnabled(callType === 'video');
      return stream;
    } catch (err) {
      if (err instanceof Error && err.message === t.mediaPermissionDenied) throw err;
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        throw new Error(t.mediaPermissionDenied);
      }
      throw err instanceof Error ? err : new Error(t.mediaUnavailable);
    }
  }, [t.mediaPermissionDenied, t.mediaUnavailable]);

  const createPeerConnection = useCallback(
    (callId: string) => {
      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;

      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
      }

      const remote = new MediaStream();
      setRemoteStream(remote);
      pc.ontrack = (ev) => {
        for (const track of ev.streams[0]?.getTracks() || [ev.track]) {
          if (!remote.getTracks().some((x) => x.id === track.id)) {
            remote.addTrack(track);
          }
        }
        setRemoteStream(new MediaStream(remote.getTracks()));
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          if (outgoingIceRef.current.callId !== callId) {
            outgoingIceRef.current = {callId, candidates: []};
          }
          outgoingIceRef.current.candidates.push(ev.candidate.toJSON());
          if (iceBatchTimerRef.current) clearTimeout(iceBatchTimerRef.current);
          iceBatchTimerRef.current = setTimeout(() => flushIceCandidates(callId), 100);
        } else {
          flushIceCandidates(callId);
        }
      };
      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        setActiveCall((prev) => {
          if (!prev || prev.callId !== callId) return prev;
          if (state === 'connected') {
            return {...prev, phase: 'active', startedAt: prev.startedAt || Date.now(), connectionState: state, error: undefined};
          }
          if (state === 'connecting' || state === 'new') {
            return {...prev, phase: 'connecting', connectionState: state};
          }
          if (state === 'disconnected' || state === 'failed') {
            return {...prev, phase: 'connecting', connectionState: state};
          }
          return {...prev, connectionState: state};
        });
        if (disconnectedTimerRef.current) clearTimeout(disconnectedTimerRef.current);
        if (state === 'failed') {
          void restartCallIce(callId);
        } else if (state === 'disconnected') {
          disconnectedTimerRef.current = setTimeout(() => void restartCallIce(callId), 5000);
        } else if (state === 'connected') {
          iceRestartingRef.current = false;
        }
      };

      return pc;
    },
    [flushIceCandidates, restartCallIce],
  );
  const handleCallSignalEvent = useCallback(
    async (data: Record<string, unknown>) => {
      const type = String(data.type || '');
      if (type === 'call:incoming') {
        const fromUser = data.fromUser as PublicUser;
        const callId = String(data.callId || '');
        const conversationId = String(data.conversationId || '');
        const callType: CallType = data.callType === 'video' ? 'video' : 'audio';
        if (activeCallRef.current?.callId === callId) return;
        if (localStorage.getItem('corben_calls_sound') !== 'false') playChime();
        if (localStorage.getItem('corben_browser_alerts') === 'true' && 'Notification' in window && Notification.permission === 'granted') {
          new Notification('CORBEN', {body: fromUser.displayName, tag: `call-${callId}`});
        }
        setActiveCall({
          callId,
          conversationId,
          callType,
          peer: fromUser,
          direction: 'incoming',
          phase: 'ringing',
        });
      } else if (type === 'call:unavailable') {
        setActiveCall((prev) =>
          prev ? {...prev, phase: 'ended', endReason: t.userOfflineForCall} : null,
        );
        setTimeout(() => {
          cleanupCallMedia();
          setActiveCall(null);
        }, 1800);
      } else if (type === 'call:accept') {
        const call = activeCallRef.current;
        if (!call || call.callId !== String(data.callId || '')) return;
        setActiveCall((prev) => (prev ? {...prev, phase: 'connecting'} : null));
        const pc = createPeerConnection(call.callId);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendWs({type: 'call:offer', callId: call.callId, sdp: offer});
      } else if (type === 'call:offer') {
        const call = activeCallRef.current;
        if (!call || call.callId !== String(data.callId || '')) return;
        const pc = pcRef.current || createPeerConnection(call.callId);
        await pc.setRemoteDescription(new RTCSessionDescription(data.sdp as RTCSessionDescriptionInit));
        await applyPendingIceCandidates(pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendWs({type: 'call:answer', callId: call.callId, sdp: answer});
        setActiveCall((prev) => (prev ? {...prev, phase: 'connecting'} : null));
      } else if (type === 'call:answer') {
        const call = activeCallRef.current;
        if (!call || !pcRef.current || call.callId !== String(data.callId || '')) return;
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(data.sdp as RTCSessionDescriptionInit));
        await applyPendingIceCandidates(pcRef.current);
        setActiveCall((prev) => (prev ? {...prev, phase: 'connecting'} : null));
      } else if (type === 'call:ice' && data.candidate) {
        const cand = data.candidate as RTCIceCandidateInit;
        if (pcRef.current && pcRef.current.remoteDescription) {
          try {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(cand));
          } catch {
            pendingCandidatesRef.current.push(cand);
          }
        } else {
          pendingCandidatesRef.current.push(cand);
        }
      } else if (type === 'call:ice' && Array.isArray(data.candidates)) {
        const candidates = data.candidates.filter((candidate): candidate is RTCIceCandidateInit =>
          Boolean(candidate && typeof candidate === 'object'),
        );
        if (pcRef.current && pcRef.current.remoteDescription) {
          pendingCandidatesRef.current.push(...candidates);
          await applyPendingIceCandidates(pcRef.current);
        } else {
          pendingCandidatesRef.current.push(...candidates);
        }
      } else if (type === 'call:reject' || type === 'call:end') {
        cleanupCallMedia();
        setActiveCall((prev) => (prev ? {...prev, phase: 'ended', endReason: t.callEnded} : null));
        setTimeout(() => setActiveCall(null), 900);
      }
    },
    [applyPendingIceCandidates, cleanupCallMedia, createPeerConnection, sendWs, t.callEnded, t.userOfflineForCall],
  );

  // Connect WebSocket when authenticated
  useEffect(() => {
    if (!currentUser || !tokenRef.current) return;
    let disposed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (disposed || !tokenRef.current) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({type: 'auth', token: tokenRef.current}));
      };

      ws.onmessage = async (event) => {
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        const type = String(data.type || '');

        if (type === 'conversation:updated' && data.conversation) {
          const conv = data.conversation as Conversation;
          if (deletedChatIdsRef.current.has(conv.id)) return;
          setConversations((prev) => {
            const existing = prev.find((item) => item.id === conv.id);
            if (existing && sameConversation(existing, conv)) return prev;
            const next = existing ? prev.map((c) => (c.id === conv.id ? conv : c)) : [conv, ...prev];
            return [...next].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt);
          });
        } else if (type === 'conversation:removed' || type === 'conversation:deleted') {
          const convId = String(data.conversationId || '');
          if (convId) {
            tombstoneChatIds([convId]);
            unpinLocalConversations([convId]);
          }
          bumpMutationGeneration();
          setConversations((prev) => {
            const next = prev.filter((c) => c.id !== convId);
            conversationsRef.current = next;
            try {
              localStorage.setItem('corben_cached_convs_v1', JSON.stringify(next));
            } catch {
              // ignore
            }
            return next;
          });
          setMessagesByConv((prev) => {
            if (!(convId in prev)) return prev;
            const next = {...prev};
            delete next[convId];
            return next;
          });
          setSelectedChatIds((prev) => prev.filter((id) => id !== convId));
          saveLocalMessagesSync(convId, []);
          void removeConversationCache(convId);
          if (activeConvIdRef.current === convId) {
            lockedActiveConvRef.current = null;
            activeConvIdRef.current = null;
            setActiveConvSnapshot(null);
            setActiveConvId(null);
          }
        } else if (type === 'message:created' && data.message) {
          const msg = data.message as Message;
          if (deletedMessageIdsRef.current.has(msg.id) || deletedChatIdsRef.current.has(msg.conversationId)) return;
          if (msg.senderId !== currentUser.id) {
            if (localStorage.getItem('corben_calls_sound') !== 'false') playChime();
            if (document.hidden && localStorage.getItem('corben_browser_alerts') === 'true' && 'Notification' in window && Notification.permission === 'granted') {
              new Notification('CORBEN', {body: msg.text || msg.attachment?.name || 'New message', tag: `message-${msg.id}`});
            }
          }
          setMessagesByConv((prev) => {
            const list = prev[msg.conversationId] || [];
            if (list.some((m) => m.id === msg.id)) return prev;
            return {...prev, [msg.conversationId]: [...list, msg].sort((a, b) => a.createdAt - b.createdAt)};
          });
          if (activeConvIdRef.current === msg.conversationId && msg.senderId !== currentUser.id) {
            void api.markRead(msg.conversationId);
          }
        } else if (type === 'message:updated' && data.message) {
          const message = data.message as Message;
          if (deletedMessageIdsRef.current.has(message.id)) return;
          setMessagesByConv((prev) => {
            const current = prev[message.conversationId] || [];
            if (!current.some((item) => item.id === message.id && (
              item.text !== message.text ||
              item.editedAt !== message.editedAt ||
              item.deletedForOthers !== message.deletedForOthers
            ))) return prev;
            const next = current.map((item) => item.id === message.id ? message : item);
            if (currentUserIdRef.current) {
              saveLocalMessagesSync(message.conversationId, next);
              void saveCachedConversationMessages(currentUserIdRef.current, message.conversationId, next);
            }
            return {...prev, [message.conversationId]: next};
          });
        } else if (type === 'message:deleted') {
          const convId = String(data.conversationId || '');
          const msgId = String(data.messageId || '');
          if (msgId) tombstoneMessageIds([msgId]);
          bumpMutationGeneration();
          setMessagesByConv((prev) => {
            const current = prev[convId] || [];
            const next = current.filter((m) => m.id !== msgId);
            if (next.length === current.length) return prev;
            if (currentUserIdRef.current) {
              saveLocalMessagesSync(convId, next);
              void saveCachedConversationMessages(currentUserIdRef.current, convId, next);
            }
            return {...prev, [convId]: next};
          });
        } else if (type === 'conversation:read') {
          const convId = String(data.conversationId || '');
          const readerId = String(data.userId || '');
          setMessagesByConv((prev) => {
            const current = prev[convId] || [];
            if (!current.some((message) => !message.readBy.includes(readerId))) return prev;
            return {...prev, [convId]: current.map((message) =>
              message.readBy.includes(readerId) ? message : {...message, readBy: [...message.readBy, readerId]},
            )};
          });
        } else if (type === 'presence:update') {
          const uid = String(data.userId || '');
          const online = Boolean(data.online);
          const lastSeen = Number(data.lastSeen || Date.now());
          const rawStatus = data.presenceStatus;
          const incomingStatus: PresenceStatus | undefined =
            rawStatus === 'available' || rawStatus === 'away' || rawStatus === 'dnd' || rawStatus === 'busy'
              ? rawStatus
              : undefined;
          const protectOwnStatus =
            uid === currentUserIdRef.current &&
            lastStatusTapAtRef.current > 0 &&
            Date.now() - lastStatusTapAtRef.current < STATUS_POLL_GUARD_MS;
          const presenceStatus = protectOwnStatus ? (pendingStatusRef.current ?? undefined) : incomingStatus;
          setConversations((prev) => {
            const next = prev.map((c) => ({
              ...c,
              peer: c.peer && c.peer.id === uid ? {...c.peer, online, lastSeen, ...(presenceStatus ? {presenceStatus} : {})} : c.peer,
              members: c.members.map((m) => (m.id === uid ? {...m, online, lastSeen, ...(presenceStatus ? {presenceStatus} : {})} : m)),
            }));
            return sameConversationList(prev, next) ? prev : next;
          });
        } else if (type === 'typing:start' || type === 'typing:stop') {
          const convId = String(data.conversationId || '');
          const uid = String(data.userId || '');
          setTypingByConv((prev) => {
            const curr = new Set(prev[convId] || []);
            if (curr.has(uid) === (type === 'typing:start')) return prev;
            if (type === 'typing:start') curr.add(uid);
            else curr.delete(uid);
            return {...prev, [convId]: Array.from(curr)};
          });
        } else if (type === 'friend:request' || type === 'friends:updated') {
          void loadFriendRequests();
          if (type === 'friends:updated') {
            void loadConversationsRef.current?.();
          }
        } else if (type.startsWith('call:')) {
          void handleCallSignalEvent(data).catch((err: unknown) => {
            setActiveCall((prev) =>
              prev ? {...prev, error: err instanceof Error ? err.message : 'Call signaling failed'} : prev,
            );
          });
        }
      };

      ws.onclose = () => {
        if (!disposed) {
          reconnectTimer = setTimeout(connect, 2000);
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) wsRef.current.close();
      wsRef.current = null;
    };
  }, [currentUser, cleanupCallMedia, createPeerConnection, handleCallSignalEvent, loadFriendRequests, t.callEnded, t.userOfflineForCall]);

  // Load conversations after auth
  const applyPolledConversations = useCallback((rawList: Conversation[]) => {
    const list = rawList.filter((c) => !deletedChatIdsRef.current.has(c.id));
    const listIds = new Set(list.map((c) => c.id));
    const missingPinned: Conversation[] = [];
    let pinnedChanged = false;

    for (const [id, pinnedConv] of pinnedLocalConversationsRef.current.entries()) {
      if (deletedChatIdsRef.current.has(id)) {
        pinnedLocalConversationsRef.current.delete(id);
        pinnedChanged = true;
        continue;
      }
      if (listIds.has(id)) {
        const fresh = list.find((c) => c.id === id);
        if (fresh && !sameConversation(pinnedConv, fresh)) {
          pinnedLocalConversationsRef.current.set(id, fresh);
          pinnedChanged = true;
        }
      } else {
        missingPinned.push(pinnedConv);
      }
    }
    if (pinnedChanged) savePinnedLocalConversations(pinnedLocalConversationsRef.current);

    let mergedList = missingPinned.length > 0
      ? [...missingPinned, ...list].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt)
      : list;

    const locked = lockedActiveConvRef.current;
    if (
      locked &&
      activeConvIdRef.current === locked.id &&
      !deletedChatIdsRef.current.has(locked.id) &&
      !mergedList.some((c) => c.id === locked.id)
    ) {
      mergedList = [locked, ...mergedList];
    } else if (locked && activeConvIdRef.current === locked.id && !deletedChatIdsRef.current.has(locked.id)) {
      const fresh = mergedList.find((c) => c.id === locked.id);
      if (fresh) {
        lockedActiveConvRef.current = fresh;
        setActiveConvSnapshot(fresh);
      }
    }
    if (sameConversationList(conversationsRef.current, mergedList)) return;
    conversationsRef.current = mergedList;
    setConversations(mergedList);
    try {
      localStorage.setItem('corben_cached_convs_v1', JSON.stringify(mergedList.filter((c) => !c.id.startsWith('temp_'))));
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const prefetchTopConversations = useCallback((list: Conversation[]) => {
    const uid = currentUserIdRef.current;
    if (!uid) return;
    const candidates = list
      .filter((c) => !c.id.startsWith('temp_') && !deletedChatIdsRef.current.has(c.id) && c.id !== activeConvIdRef.current && c.lastMessage && !prefetchedConvIdsRef.current.has(c.id))
      .slice(0, 8);
    if (candidates.length === 0) return;
    for (const target of candidates) {
      prefetchedConvIdsRef.current.add(target.id);
    }
    void (async () => {
      for (let i = 0; i < candidates.length; i += 3) {
        const batch = candidates.slice(i, i + 3);
        const batchGen = mutationGenerationRef.current;
        await Promise.all(
          batch.map((target) =>
            api.getMessages(target.id, target.type === 'direct' ? target.peer?.id : undefined).then(({messages, stateVersion}) => {
              if (isStaleServerVersion(stateVersion)) return;
              if (isPollingPaused() || mutationGenerationRef.current !== batchGen) return;
              if (deletedChatIdsRef.current.has(target.id)) return;
              const filtered = messages.filter((m) => !deletedMessageIdsRef.current.has(m.id));
              setLoadedConvIds((prev) => (prev.has(target.id) ? prev : new Set(prev).add(target.id)));
              setMessagesByConv((prev) => {
                const merged = mergeMessages(filtered, prev[target.id] || [], Date.now(), Boolean(target.lastMessage), pendingSentMessageIdsRef.current);
                if (sameMessages(prev[target.id] || [], merged)) return prev;
                saveLocalMessagesSync(target.id, merged);
                if (currentUserIdRef.current) {
                  void saveCachedConversationMessages(currentUserIdRef.current, target.id, merged);
                }
                return {...prev, [target.id]: merged};
              });
            }).catch(() => {
              prefetchedConvIdsRef.current.delete(target.id);
            }),
          ),
        );
      }
    })();
  }, [isPollingPaused]);

  const loadConversations = useCallback(async () => {
    if (conversationsPollInFlightRef.current || isPollingPaused()) return;
    conversationsPollInFlightRef.current = true;
    const pollGen = mutationGenerationRef.current;
    try {
      const {conversations: serverList, stateVersion} = await api.getConversations();
      if (isStaleServerVersion(stateVersion)) return;
      if (isPollingPaused() || mutationGenerationRef.current !== pollGen) return;
      const list = preserveProfileAvatar(serverList, profileAvatarRef.current).filter(
        (c) => !deletedChatIdsRef.current.has(c.id),
      );
      applyPolledConversations(list);
      prefetchTopConversations(list);
    } catch {
      // ignore transient network errors
    } finally {
      conversationsPollInFlightRef.current = false;
    }
  }, [applyPolledConversations, isPollingPaused, prefetchTopConversations]);
  loadConversationsRef.current = loadConversations;

  const loadStories = useCallback(async () => {
    if (storiesPollInFlightRef.current || isPollingPaused()) return;
    storiesPollInFlightRef.current = true;
    const pollGen = mutationGenerationRef.current;
    try {
      const {stories: storyList, stateVersion} = await api.getStories();
      if (isStaleServerVersion(stateVersion)) return;
      if (isPollingPaused() || mutationGenerationRef.current !== pollGen) return;
      const visibleStories = currentUser
        ? storyList.map((story) => ({
            ...story,
            viewerCount: Math.max(0, story.viewerCount - Number(story.viewers?.some((viewer) => viewer.userId === currentUser.id) ?? false)),
            viewers: story.viewers?.filter((viewer) => viewer.userId !== currentUser.id),
          }))
        : storyList;
      const visibleIds = new Set(visibleStories.map((story) => String(story.id)));
      const serverClientIds = new Set(visibleStories.flatMap((story) => story.clientId ? [story.clientId] : []));
      for (const clientId of serverClientIds) pendingStoriesRef.current.delete(clientId);
      const pendingStories = [...pendingStoriesRef.current.values()].filter((story) =>
        !serverClientIds.has(story.clientId || '') && !visibleIds.has(String(story.id)) &&
        !deletedStoryIdsRef.current.has(String(story.id)));
      const mergedStories = [...visibleStories.filter((story) => !deletedStoryIdsRef.current.has(String(story.id))), ...pendingStories]
        .sort((left, right) => left.createdAt - right.createdAt);
      setStories((prev) => sameStories(prev, mergedStories) ? prev : mergedStories);
    } catch {
      // Story polling should not block chat and call synchronization.
    } finally {
      storiesPollInFlightRef.current = false;
    }
  }, [currentUser, isPollingPaused]);

  useEffect(() => {
    if (!currentUser || !searchOpen || !searchQuery.trim()) {
      setUserSearchResults([]);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      void api.searchUsers(searchQuery.trim(), 'known').then(({users}) => {
        if (active) setUserSearchResults(users);
      }).catch(() => {
        if (active) setUserSearchResults([]);
      });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [currentUser, searchOpen, searchQuery]);

  // Restore saved session automatically on app load / refresh
  useEffect(() => {
    const savedToken = getAuthToken();
    if (!savedToken) {
      setCurrentUser(null);
      localStorage.removeItem('corben_cached_user_v1');
      localStorage.removeItem('corben_cached_convs_v1');
      localStorage.removeItem(CACHED_STORIES_STORAGE_KEY);
      return;
    }
    tokenRef.current = savedToken;
    let cancelled = false;
    (async () => {
      try {
        const {user: serverUser} = await api.me();
        if (cancelled) return;
        const latestAvatar = profileAvatarRef.current;
        const guardOwnStatus =
          lastStatusTapAtRef.current > 0 &&
          Date.now() - lastStatusTapAtRef.current < STATUS_POLL_GUARD_MS &&
          pendingStatusRef.current !== null;
        if (!guardOwnStatus) {
          committedStatusRef.current = serverUser.presenceStatus;
        }
        const user = {
          ...serverUser,
          ...(latestAvatar?.userId === serverUser.id ? {avatarUrl: latestAvatar.avatarUrl} : {}),
          ...(guardOwnStatus && pendingStatusRef.current ? {presenceStatus: pendingStatusRef.current} : {}),
        };
        setCurrentUser(user);
        try {
          localStorage.setItem('corben_cached_user_v1', JSON.stringify(user));
        } catch {
          // ignore
        }
        setView('app');
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('401') || msg.toLowerCase().includes('session') || msg.toLowerCase().includes('auth')) {
          tokenRef.current = null;
          setAuthToken(null);
          setCurrentUser(null);
          localStorage.removeItem('corben_cached_user_v1');
          localStorage.removeItem('corben_cached_convs_v1');
          localStorage.removeItem(CACHED_STORIES_STORAGE_KEY);
          setStories([]);
          setView('auth');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep signaling on a short HTTP poll so it does not wait for chat synchronization.
  const hasActiveCall = Boolean(activeCall);
  useEffect(() => {
    if (!currentUser) return;
    let inFlight = false;
    const pollSignals = async () => {
      if (inFlight || document.visibilityState === 'hidden') return;
      inFlight = true;
      try {
        await flushOutboundCallSignals();
        const {events} = await api.pollCallSignals();
        for (const event of events) {
          if (processedCallSignalsRef.current.has(event.signalId)) continue;
          try {
            await handleCallSignalEvent(event);
            processedCallSignalsRef.current.add(event.signalId);
            if (processedCallSignalsRef.current.size > 1000) {
              const oldest = processedCallSignalsRef.current.values().next().value;
              if (oldest) processedCallSignalsRef.current.delete(oldest);
            }
          } catch (err) {
            setActiveCall((prev) =>
              prev ? {...prev, error: err instanceof Error ? err.message : 'Call signaling failed'} : prev,
            );
          }
        }
      } catch {
        // Keep retrying on the next poll.
      } finally {
        inFlight = false;
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void pollSignals();
      }
    };
    void pollSignals();
    const interval = setInterval(pollSignals, hasActiveCall ? 1500 : 4000);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [hasActiveCall, currentUser, flushOutboundCallSignals, handleCallSignalEvent]);

  // Hydrate cached messages from IndexedDB on login/reload for instant 0ms chat opening
  useEffect(() => {
    const uid = currentUser?.id;
    if (!uid) {
      cacheHydratedUserIdRef.current = null;
      return;
    }
    if (cacheHydratedUserIdRef.current === uid) return;
    cacheHydratedUserIdRef.current = uid;
    let cancelled = false;
    void loadCachedMessagesForUser(uid).then((cached) => {
      if (cancelled) return;
      const entries = Object.entries(cached);
      if (entries.length === 0) return;
      setMessagesByConv((prev) => {
        const next = {...prev};
        let changed = false;
        for (const [convId, msgs] of entries) {
          if (deletedChatIdsRef.current.has(convId)) continue;
          const filtered = msgs.filter((m) => !deletedMessageIdsRef.current.has(m.id));
          if (filtered.length === 0) continue;
          const existing = next[convId] || [];
          const hasSlimmedMedia = existing.some((m) => m.attachment && !m.attachment.url);
          if (existing.length === 0 || (hasSlimmedMedia && filtered.length >= existing.length)) {
            next[convId] = filtered;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);

  // Real-time chat and story polling for Vercel serverless
  useEffect(() => {
    if (!currentUser) return;
    let inFlight = false;
    const syncNow = async () => {
      if (inFlight || document.visibilityState === 'hidden' || isPollingPaused()) return;
      inFlight = true;
      conversationsPollInFlightRef.current = true;
      const pollGen = mutationGenerationRef.current;
      try {
        const {conversations: serverList, stateVersion: convsVersion} = await api.getConversations();
        if (isStaleServerVersion(convsVersion)) return;
        if (isPollingPaused() || mutationGenerationRef.current !== pollGen) return;
        const list = preserveProfileAvatar(serverList, profileAvatarRef.current).filter(
          (c) => !deletedChatIdsRef.current.has(c.id),
        );
        applyPolledConversations(list);
        await Promise.all([loadStories(), loadFriendRequests()]);
        if (isPollingPaused() || mutationGenerationRef.current !== pollGen) return;

        const currentConvId = activeConvIdRef.current;
        if (currentConvId && !currentConvId.startsWith('temp_') && !deletedChatIdsRef.current.has(currentConvId)) {
          const activeSummary = list.find((item) => item.id === currentConvId) || lockedActiveConvRef.current;
          const activePeerId = activeSummary?.type === 'direct' ? activeSummary.peer?.id : undefined;
          const {messages, stateVersion: msgsVersion} = await api.getMessages(currentConvId, activePeerId);
          if (isStaleServerVersion(msgsVersion)) return;
          if (isPollingPaused() || mutationGenerationRef.current !== pollGen) return;
          if (deletedChatIdsRef.current.has(currentConvId) || activeConvIdRef.current !== currentConvId) return;
          const now = Date.now();
          const filtered = messages.filter((m) => !deletedMessageIdsRef.current.has(m.id));
          setLoadedConvIds((prev) => (prev.has(currentConvId) ? prev : new Set(prev).add(currentConvId)));
          setMessagesByConv((prev) => {
            const merged = mergeMessages(filtered, prev[currentConvId] || [], now, Boolean(activeSummary?.lastMessage), pendingSentMessageIdsRef.current);
            if (sameMessages(prev[currentConvId] || [], merged)) return prev;
            saveLocalMessagesSync(currentConvId, merged);
            void saveCachedConversationMessages(currentUser.id, currentConvId, merged);
            return {...prev, [currentConvId]: merged};
          });
          if (filtered.some((m) => m.senderId !== currentUser.id && !m.readBy.includes(currentUser.id))) {
            void api.markRead(currentConvId).catch(() => undefined);
          }
        }

        // Prefetch top visible conversations in the background right after list sync
        if (!isPollingPaused() && mutationGenerationRef.current === pollGen) {
          prefetchTopConversations(list);
        }
      } catch {
        // ignore transient network errors
      } finally {
        conversationsPollInFlightRef.current = false;
        inFlight = false;
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncNow();
      }
    };
    void syncNow();
    const interval = setInterval(syncNow, 4000);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [applyPolledConversations, currentUser, isPollingPaused, loadFriendRequests, loadStories, prefetchTopConversations]);

  const handleAuthenticated = useCallback(
    async (token: string, user: PublicUser) => {
      tokenRef.current = token;
      profileAvatarRef.current = {userId: user.id, avatarUrl: user.avatarUrl};
      committedStatusRef.current = user.presenceStatus;
      setAuthToken(token);
      setCurrentUser(user);
      try {
        localStorage.setItem('corben_cached_user_v1', JSON.stringify(user));
      } catch {
        // ignore
      }
      setView('app');
      void Promise.all([loadConversations(), loadFriendRequests()]);
    },
    [loadConversations, loadFriendRequests],
  );

  const handleSignOut = useCallback(() => {
    if (statusDebounceTimerRef.current) {
      clearTimeout(statusDebounceTimerRef.current);
      statusDebounceTimerRef.current = null;
    }
    statusSeqRef.current += 1;
    pendingStatusRef.current = null;
    lastStatusTapAtRef.current = 0;
    committedStatusRef.current = undefined;
    cleanupCallMedia();
    setActiveCall(null);
    tokenRef.current = null;
    profileAvatarRef.current = null;
    setAuthToken(null);
    setCurrentUser(null);
    setConversations([]);
    setMessagesByConv({});
    setLoadedConvIds(new Set());
    deletedChatIdsRef.current.clear();
    deletedMessageIdsRef.current.clear();
    deletedStoryIdsRef.current.clear();
    canceledRequestIdsRef.current.clear();
    resetLastKnownServerVersion();
    pinnedLocalConversationsRef.current.clear();
    prefetchedConvIdsRef.current.clear();
    cacheHydratedUserIdRef.current = null;
    void clearMessageCache();
    setIncomingRequests([]);
    setOutgoingRequests([]);
    processedCallSignalsRef.current.clear();
    lockedActiveConvRef.current = null;
    activeConvIdRef.current = null;
    setActiveConvSnapshot(null);
    setActiveConvId(null);
    localStorage.removeItem('corben_cached_user_v1');
    localStorage.removeItem('corben_cached_convs_v1');
    localStorage.removeItem(CACHED_STORIES_STORAGE_KEY);
    localStorage.removeItem(PINNED_LOCAL_CONVS_STORAGE_KEY);
    localStorage.removeItem(DELETED_CHATS_STORAGE_KEY);
    localStorage.removeItem(DELETED_MSGS_STORAGE_KEY);
    localStorage.removeItem(DELETED_STORIES_STORAGE_KEY);
    localStorage.removeItem(CANCELED_REQUESTS_STORAGE_KEY);
    setStories([]);
    setView('auth');
  }, [cleanupCallMedia]);


  // Select conversation immediately (0ms from memory/localStorage) & sync silently in background
  const openConversation = useCallback(async (conv: Conversation) => {
    clearChatTombstone(conv.id);
    pinLocalConversation(conv);
    const syncCached = loadLocalMessagesSync(conv.id).filter((m) => !deletedMessageIdsRef.current.has(m.id));
    if (syncCached.length > 0) {
      setMessagesByConv((prev) => (prev[conv.id]?.length ? prev : {...prev, [conv.id]: syncCached}));
    }
    lockedActiveConvRef.current = conv;
    activeConvIdRef.current = conv.id;
    setActiveConvSnapshot(conv);
    setConversations((prev) => (prev.some((c) => c.id === conv.id) ? prev : [conv, ...prev]));
    setActiveConvId(conv.id);
    setFabOpen(false);
    if (conv.id.startsWith('temp_')) {
      setLoadedConvIds((prev) => (prev.has(conv.id) ? prev : new Set(prev).add(conv.id)));
      return;
    }
    if (conv.unreadCount > 0) {
      setConversations((prev) => prev.map((c) => (c.id === conv.id ? {...c, unreadCount: 0} : c)));
      void api.markRead(conv.id).catch(() => undefined);
    }
    const fetchGen = mutationGenerationRef.current;
    try {
      const {messages, stateVersion} = await api.getMessages(
        conv.id,
        conv.type === 'direct' ? conv.peer?.id : undefined,
      );
      if (isStaleServerVersion(stateVersion)) return;
      if (inFlightMutationsCountRef.current > 0 || mutationGenerationRef.current !== fetchGen) return;
      const now = Date.now();
      const filtered = messages.filter((m) => !deletedMessageIdsRef.current.has(m.id));
      setLoadedConvIds((prev) => (prev.has(conv.id) ? prev : new Set(prev).add(conv.id)));
      setMessagesByConv((prev) => {
        const merged = mergeMessages(filtered, prev[conv.id] || [], now, Boolean(conv.lastMessage), pendingSentMessageIdsRef.current);
        if (sameMessages(prev[conv.id] || [], merged)) return prev;
        saveLocalMessagesSync(conv.id, merged);
        if (currentUserIdRef.current) {
          void saveCachedConversationMessages(currentUserIdRef.current, conv.id, merged);
        }
        return {...prev, [conv.id]: merged};
      });
    } catch {
      setLoadedConvIds((prev) => (prev.has(conv.id) ? prev : new Set(prev).add(conv.id)));
    }
  }, [clearChatTombstone, pinLocalConversation]);

  const swapTempConversation = useCallback((tempId: string, resolved: Conversation) => {
    clearChatTombstone(resolved.id);
    pinLocalConversation(resolved);
    unpinLocalConversations([tempId]);
    setLoadedConvIds((prev) => {
      if (!prev.has(tempId) && prev.has(resolved.id)) return prev;
      const next = new Set(prev);
      next.delete(tempId);
      next.add(resolved.id);
      return next;
    });
    setMessagesByConv((prev) => {
      const tempMsgs = prev[tempId];
      if (!tempMsgs || tempMsgs.length === 0) {
        if (!(tempId in prev)) return prev;
        const next = {...prev};
        delete next[tempId];
        return next;
      }
      const migrated = tempMsgs.map((m) => ({...m, conversationId: resolved.id}));
      const existing = prev[resolved.id] || [];
      const deduped = new Map<string, Message>();
      for (const m of [...existing, ...migrated]) deduped.set(m.id, m);
      const merged = Array.from(deduped.values()).sort((a, b) => a.createdAt - b.createdAt);
      const next = {...prev, [resolved.id]: merged};
      delete next[tempId];
      if (currentUserIdRef.current) {
        const persistable = merged.filter((m) => !m.attachment?.url?.startsWith('blob:'));
        if (persistable.length > 0) {
          saveLocalMessagesSync(resolved.id, persistable);
          void saveCachedConversationMessages(currentUserIdRef.current, resolved.id, persistable);
        }
      }
      return next;
    });
    let mergedResolved: Conversation = resolved;
    setConversations((prev) => {
      const tempEntry = prev.find((c) => c.id === tempId);
      const existingEntry = prev.find((c) => c.id === resolved.id);
      const bestLast = tempEntry?.lastMessage && (!resolved.lastMessage || tempEntry.lastMessage.createdAt >= resolved.lastMessage.createdAt)
        ? tempEntry.lastMessage
        : resolved.lastMessage || existingEntry?.lastMessage || null;
      mergedResolved = {
        ...resolved,
        lastMessage: bestLast,
        updatedAt: Math.max(resolved.updatedAt, tempEntry?.updatedAt || 0),
      };
      const next = [mergedResolved, ...prev.filter((c) => c.id !== tempId && c.id !== resolved.id)]
        .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt);
      conversationsRef.current = next;
      try {
        localStorage.setItem('corben_cached_convs_v1', JSON.stringify(next.filter((c) => !c.id.startsWith('temp_'))));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
    if (activeConvIdRef.current === tempId || lockedActiveConvRef.current?.id === tempId) {
      lockedActiveConvRef.current = mergedResolved;
      activeConvIdRef.current = mergedResolved.id;
      setActiveConvSnapshot(mergedResolved);
      setActiveConvId(mergedResolved.id);
    }
  }, [clearChatTombstone, pinLocalConversation, unpinLocalConversations]);

  const resolveConversationId = useCallback(async (convId: string): Promise<string> => {
    if (!convId.startsWith('temp_')) return convId;
    const inflight = pendingDirectConvRef.current.get(convId);
    if (inflight) {
      const resolved = await inflight;
      return resolved.id;
    }
    const targetUserId = convId.slice('temp_'.length);
    if (!targetUserId) return convId;
    const promise = api.openDirect(targetUserId).then(({conversation}) => {
      swapTempConversation(convId, conversation);
      return conversation;
    });
    pendingDirectConvRef.current.set(convId, promise);
    try {
      const resolved = await promise;
      return resolved.id;
    } finally {
      if (pendingDirectConvRef.current.get(convId) === promise) {
        pendingDirectConvRef.current.delete(convId);
      }
    }
  }, [swapTempConversation]);

  const startDirectWithUser = useCallback(
    (user: PublicUser) => {
      setShowPeople(false);
      const existing =
        conversationsRef.current.find(
          (c) => !deletedChatIdsRef.current.has(c.id) && c.type === 'direct' && c.memberIds.includes(user.id),
        ) ||
        Array.from(pinnedLocalConversationsRef.current.values()).find(
          (c) => !deletedChatIdsRef.current.has(c.id) && c.type === 'direct' && c.memberIds.includes(user.id),
        );
      if (existing) {
        void openConversation(existing);
        return;
      }
      if (!currentUser) return;

      // Optimistically open chat screen synchronously in 0ms
      const tempId = `temp_${user.id}`;
      const now = Date.now();
      const tempConv: Conversation = {
        id: tempId,
        type: 'direct',
        name: user.contactName || user.displayName,
        description: '',
        avatarColor: user.avatarColor,
        memberIds: [currentUser.id, user.id],
        adminIds: [],
        members: [currentUser, user],
        peer: user,
        lastMessage: null,
        unreadCount: 0,
        createdBy: currentUser.id,
        createdAt: now,
        updatedAt: now,
      };
      clearChatTombstone(tempId);
      lockedActiveConvRef.current = tempConv;
      activeConvIdRef.current = tempId;
      setActiveConvSnapshot(tempConv);
      setLoadedConvIds((prev) => (prev.has(tempId) ? prev : new Set(prev).add(tempId)));
      setConversations((prev) => {
        const next = prev.some((c) => c.id === tempId) ? prev : [tempConv, ...prev];
        conversationsRef.current = next;
        return next;
      });
      setActiveConvId(tempId);
      setFabOpen(false);

      // Avoid duplicating background creation if already in flight for this user
      if (pendingDirectConvRef.current.has(tempId)) return;
      startingDirectRef.current = true;
      beginMutation();
      const promise = api.openDirect(user.id).then(({conversation}) => {
        swapTempConversation(tempId, conversation);
        if (activeConvIdRef.current === conversation.id) {
          void api.getMessages(conversation.id, user.id).then(({messages, stateVersion}) => {
            if (isStaleServerVersion(stateVersion)) return;
            if (deletedChatIdsRef.current.has(conversation.id) || activeConvIdRef.current !== conversation.id) return;
            const filtered = messages.filter((m) => !deletedMessageIdsRef.current.has(m.id));
            setMessagesByConv((prev) => {
              const merged = mergeMessages(filtered, prev[conversation.id] || [], Date.now(), Boolean(conversation.lastMessage), pendingSentMessageIdsRef.current);
              if (sameMessages(prev[conversation.id] || [], merged)) return prev;
              saveLocalMessagesSync(conversation.id, merged);
              if (currentUserIdRef.current) {
                void saveCachedConversationMessages(currentUserIdRef.current, conversation.id, merged);
              }
              return {...prev, [conversation.id]: merged};
            });
          }).catch(() => undefined);
        }
        return conversation;
      });
      pendingDirectConvRef.current.set(tempId, promise);
      void promise
        .catch(() => {
          // Keep optimistic chat open; resolveConversationId will retry if a message is sent.
        })
        .finally(() => {
          if (pendingDirectConvRef.current.get(tempId) === promise) {
            pendingDirectConvRef.current.delete(tempId);
          }
          endMutation();
          startingDirectRef.current = false;
        });
    },
    [beginMutation, clearChatTombstone, currentUser, endMutation, openConversation, swapTempConversation],
  );

  const handleUserUpdated = useCallback((user: PublicUser) => {
    bumpMutationGeneration();
    const shouldGuardStatus =
      user.id === currentUserIdRef.current &&
      pendingStatusRef.current !== null &&
      lastStatusTapAtRef.current > 0 &&
      Date.now() - lastStatusTapAtRef.current < STATUS_POLL_GUARD_MS;
    const effectiveUser: PublicUser =
      shouldGuardStatus && pendingStatusRef.current
        ? {...user, presenceStatus: pendingStatusRef.current}
        : user;
    profileAvatarRef.current = {userId: effectiveUser.id, avatarUrl: effectiveUser.avatarUrl};
    setCurrentUser(effectiveUser);
    setUserSearchResults((previous) => previous.map((candidate) => candidate.id === effectiveUser.id ? effectiveUser : candidate));
    setProfileViewer((previous) => previous?.id === effectiveUser.id ? effectiveUser : previous);
    try {
      localStorage.setItem('corben_cached_user_v1', JSON.stringify(effectiveUser));
    } catch {
      // Ignore storage quota errors.
    }
    setConversations((previous) => {
      const updated = previous.map((conversation) => ({
        ...conversation,
        peer: conversation.peer?.id === effectiveUser.id ? effectiveUser : conversation.peer,
        members: conversation.members.map((member) => member.id === effectiveUser.id ? effectiveUser : member),
      }));
      try {
        localStorage.setItem('corben_cached_convs_v1', JSON.stringify(updated.filter((c) => !c.id.startsWith('temp_'))));
      } catch {
        // Ignore storage quota errors.
      }
      return sameConversationList(previous, updated) ? previous : updated;
    });
  }, [bumpMutationGeneration]);

  const handleUpdatePresenceStatus = useCallback((nextStatus: PresenceStatus) => {
    if (!currentUser) return;
    const seq = statusSeqRef.current + 1;
    statusSeqRef.current = seq;
    const now = Date.now();
    lastStatusTapAtRef.current = now;
    lastActionAtRef.current = now;
    pendingStatusRef.current = nextStatus;

    // Immediate 0ms optimistic update
    handleUserUpdated({...currentUser, presenceStatus: nextStatus});

    if (statusDebounceTimerRef.current) {
      clearTimeout(statusDebounceTimerRef.current);
      statusDebounceTimerRef.current = null;
    }

    const userId = currentUser.id;
    statusDebounceTimerRef.current = setTimeout(() => {
      statusDebounceTimerRef.current = null;
      if (seq !== statusSeqRef.current) return;
      beginMutation();
      void api.updateProfile({presenceStatus: nextStatus}).then(({user}) => {
        if (seq !== statusSeqRef.current) return;
        pendingStatusRef.current = null;
        committedStatusRef.current = user.presenceStatus;
        handleUserUpdated(user);
      }).catch(() => {
        if (seq !== statusSeqRef.current) return;
        const fallbackStatus = committedStatusRef.current;
        pendingStatusRef.current = null;
        setCurrentUser((latest) => {
          if (!latest || latest.id !== userId) return latest;
          const reverted: PublicUser = {...latest, presenceStatus: fallbackStatus};
          try {
            localStorage.setItem('corben_cached_user_v1', JSON.stringify(reverted));
          } catch {
            // ignore
          }
          return reverted;
        });
      }).finally(() => {
        endMutation();
      });
    }, 300);
  }, [beginMutation, currentUser, endMutation, handleUserUpdated]);
  const handleOpenProfile = useCallback((user: PublicUser) => setProfileViewer(user), []);

  const handleBlockChanged = useCallback((userId: string, blocked: boolean) => {
    setConversations((prev) => prev.map((conversation) =>
      conversation.peer?.id === userId ? {...conversation, blockedByMe: blocked} : conversation,
    ));
  }, []);

  const profileMedia = useMemo(() => {
    if (!activeConvId || !profileViewer) return [];
    const activeConversation = conversations.find((conversation) => conversation.id === activeConvId);
    if (activeConversation?.peer?.id !== profileViewer.id) return [];
    return (messagesByConv[activeConvId] || [])
      .filter((message) => message.attachment?.kind === 'image' || message.attachment?.kind === 'video')
      .map((message) => message.attachment!)
      .reverse()
      .slice(0, 4);
  }, [activeConvId, conversations, messagesByConv, profileViewer]);

  // External share handler (Web Share API with fallback modal)
  const handleShare = useCallback(async (payload: SharePayload) => {
    const status = await tryNativeShare(payload);
    if (status === 'fallback') {
      setSharePayload(payload);
    }
  }, []);

  const handleShareApp = useCallback(() => {
    void handleShare({
      title: 'CORBEN',
      text: `${t.tagline} — CORBEN`,
      url: window.location.origin,
    });
  }, [handleShare, t.tagline]);

  // Real WebRTC Call Actions
  const startCall = useCallback(
    async (convId: string, peer: PublicUser, callType: CallType) => {
      const callId = crypto.randomUUID();
      setActiveCall({
        callId,
        conversationId: convId,
        callType,
        peer,
        direction: 'outgoing',
        phase: 'connecting',
      });
      try {
        await acquireLocalMedia(callType, 'user');
        setActiveCall((prev) =>
          prev?.callId === callId ? {...prev, phase: 'ringing'} : prev,
        );
        sendWs({
          type: 'call:invite',
          callId,
          conversationId: convId,
          toUserId: peer.id,
          callType,
        });
      } catch (err) {
        setActiveCall((prev) =>
          prev?.callId === callId
            ? {
                ...prev,
                phase: 'ended',
                endReason: err instanceof Error ? err.message : t.mediaUnavailable,
              }
            : prev,
        );
      }
    },
    [acquireLocalMedia, sendWs, t.mediaUnavailable],
  );

  const startCallWithUser = useCallback(
    async (peer: PublicUser, callType: CallType) => {
      try {
        const {conversation} = await api.openDirect(peer.id);
        clearChatTombstone(conversation.id);
        pinLocalConversation(conversation);
        setConversations((prev) =>
          prev.some((c) => c.id === conversation.id) ? prev : [conversation, ...prev],
        );
        await startCall(conversation.id, peer, callType);
      } catch {
        // Gracefully ignore transient network errors instead of throwing unhandled rejections.
      }
    },
    [clearChatTombstone, pinLocalConversation, startCall],
  );

  const acceptCall = useCallback(async () => {
    const call = activeCallRef.current;
    if (!call) return;
    setActiveCall((prev) => (prev ? {...prev, phase: 'connecting'} : null));
    try {
      await acquireLocalMedia(call.callType, facingMode);
      sendWs({type: 'call:accept', callId: call.callId});
    } catch (err) {
      sendWs({type: 'call:reject', callId: call.callId});
      cleanupCallMedia();
      setActiveCall((prev) =>
        prev?.callId === call.callId
          ? {
              ...prev,
              phase: 'ended',
              endReason: err instanceof Error ? err.message : t.mediaUnavailable,
            }
          : prev,
      );
    }
  }, [acquireLocalMedia, cleanupCallMedia, facingMode, sendWs, t.mediaUnavailable]);

  const rejectCall = useCallback(() => {
    const call = activeCallRef.current;
    if (call) sendWs({type: 'call:reject', callId: call.callId});
    cleanupCallMedia();
    setActiveCall(null);
  }, [cleanupCallMedia, sendWs]);

  const endCall = useCallback(() => {
    const call = activeCallRef.current;
    if (call) sendWs({type: 'call:end', callId: call.callId});
    cleanupCallMedia();
    setActiveCall(null);
  }, [cleanupCallMedia, sendWs]);

  const toggleAudio = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !audioEnabled;
    stream.getAudioTracks().forEach((tr) => {
      tr.enabled = next;
    });
    setAudioEnabled(next);
  }, [audioEnabled]);

  const toggleVideo = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !videoEnabled;
    stream.getVideoTracks().forEach((tr) => {
      tr.enabled = next;
    });
    setVideoEnabled(next);
  }, [videoEnabled]);

  const switchCamera = useCallback(async () => {
    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextMode);
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({video: {facingMode: nextMode}, audio: false});
      const newTrack = newStream.getVideoTracks()[0];
      if (!newTrack) return;
      const oldTrack = localStreamRef.current?.getVideoTracks()[0];
      if (oldTrack && localStreamRef.current) {
        localStreamRef.current.removeTrack(oldTrack);
        oldTrack.stop();
        localStreamRef.current.addTrack(newTrack);
      }
      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) await sender.replaceTrack(newTrack);
      if (localStreamRef.current) setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
    } catch {
      // ignore if single camera
    }
  }, [facingMode]);

  const toggleScreenShare = useCallback(async () => {
    if (!pcRef.current || !localStreamRef.current) return;
    if (screenSharing) {
      const camStream = await navigator.mediaDevices.getUserMedia({video: {facingMode}, audio: false}).catch(() => null);
      const camTrack = camStream?.getVideoTracks()[0];
      const sender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
      if (camTrack && sender) {
        await sender.replaceTrack(camTrack);
        const old = localStreamRef.current.getVideoTracks()[0];
        if (old) {
          localStreamRef.current.removeTrack(old);
          old.stop();
        }
        localStreamRef.current.addTrack(camTrack);
        setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
      }
      setScreenSharing(false);
    } else {
      try {
        const displayStream = await navigator.mediaDevices.getDisplayMedia({video: true, audio: false});
        const screenTrack = displayStream.getVideoTracks()[0];
        if (!screenTrack) return;
        const sender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) await sender.replaceTrack(screenTrack);
        const old = localStreamRef.current.getVideoTracks()[0];
        if (old) {
          localStreamRef.current.removeTrack(old);
          old.stop();
        }
        localStreamRef.current.addTrack(screenTrack);
        setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
        setScreenSharing(true);
        screenTrack.onended = () => {
          void toggleScreenShare();
        };
      } catch {
        // user cancelled screen share
      }
    }
  }, [facingMode, screenSharing]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const myId = currentUser?.id;
    return conversations
      .filter((c) => {
        if (deletedChatIdsRef.current.has(c.id)) return false;
        const hiddenAt = myId ? c.hiddenForUsers?.[myId] : undefined;
        if (hiddenAt && (!c.lastMessage || c.lastMessage.createdAt <= hiddenAt)) return false;
        if (filter === 'unread' && c.unreadCount === 0) return false;
        if (filter === 'direct' && c.type !== 'direct') return false;
        if (filter === 'group' && c.type !== 'group') return false;
        if (q && !c.name.toLowerCase().includes(q) && !(c.lastMessage?.text || '').toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt);
  }, [conversations, currentUser?.id, filter, searchQuery]);

  const filteredConversationsRef = useRef(filteredConversations);
  filteredConversationsRef.current = filteredConversations;

  const stopChatAutoScroll = useCallback(() => {
    if (chatAutoScrollRafRef.current !== null) {
      cancelAnimationFrame(chatAutoScrollRafRef.current);
      chatAutoScrollRafRef.current = null;
    }
  }, []);

  const clearChatDragArm = useCallback(() => {
    if (chatDragArmTimerRef.current) {
      clearTimeout(chatDragArmTimerRef.current);
      chatDragArmTimerRef.current = null;
    }
    chatDragArmOriginRef.current = null;
  }, []);

  const applyChatSelectionRange = useCallback((targetId: string, mode: 'select' | 'deselect', fromId: string | null) => {
    const list = filteredConversationsRef.current;
    const toIdx = list.findIndex((c) => c.id === targetId);
    if (toIdx < 0) return;
    const fromIdx = fromId ? list.findIndex((c) => c.id === fromId) : toIdx;
    const startIdx = fromIdx >= 0 ? Math.min(fromIdx, toIdx) : toIdx;
    const endIdx = fromIdx >= 0 ? Math.max(fromIdx, toIdx) : toIdx;
    const rangeIds = list.slice(startIdx, endIdx + 1).map((c) => c.id);

    let changed = false;
    setSelectedChatIds((prev) => {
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

  const runChatAutoScroll = useCallback(() => {
    const drag = chatDragSelectRef.current;
    const scroller = chatListScrollRef.current;
    if (!drag.active || !scroller) {
      chatAutoScrollRafRef.current = null;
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
        applyChatSelectionRange(hitId, drag.mode, drag.lastId);
        drag.lastId = hitId;
      }
    }
    chatAutoScrollRafRef.current = requestAnimationFrame(runChatAutoScroll);
  }, [applyChatSelectionRange]);

  const startChatDragSelect = useCallback((convId: string, pointerId?: number) => {
    clearChatDragArm();
    const alreadyChecked = selectedChatIdsRef.current.includes(convId);
    const mode: 'select' | 'deselect' = alreadyChecked ? 'deselect' : 'select';
    chatDragSelectRef.current = {
      active: true,
      mode,
      lastId: convId,
      lastClientY: chatDragSelectRef.current.lastClientY,
      pointerId: pointerId ?? null,
    };
    suppressChatClickUntilRef.current = Date.now() + 450;
    setIsSwipeSelectingChats(true);
    applyChatSelectionRange(convId, mode, convId);
    if (chatAutoScrollRafRef.current === null) {
      chatAutoScrollRafRef.current = requestAnimationFrame(runChatAutoScroll);
    }
  }, [applyChatSelectionRange, clearChatDragArm, runChatAutoScroll]);

  const updateChatDragSelect = useCallback((clientX: number, clientY: number) => {
    const drag = chatDragSelectRef.current;
    if (!drag.active) return;
    drag.lastClientY = clientY;
    const hit = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('[data-select-id]');
    const hitId = hit?.getAttribute('data-select-id');
    if (hitId && hitId !== drag.lastId) {
      applyChatSelectionRange(hitId, drag.mode, drag.lastId);
      drag.lastId = hitId;
    }
  }, [applyChatSelectionRange]);

  const endChatDragSelect = useCallback(() => {
    clearChatDragArm();
    stopChatAutoScroll();
    if (chatDragSelectRef.current.active) {
      chatDragSelectRef.current.active = false;
      chatDragSelectRef.current.lastId = null;
      chatDragSelectRef.current.pointerId = null;
      suppressChatClickUntilRef.current = Date.now() + 360;
      setIsSwipeSelectingChats(false);
    }
  }, [clearChatDragArm, stopChatAutoScroll]);

  const handleArmChatRowDrag = useCallback((convId: string, clientX: number, clientY: number) => {
    clearChatDragArm();
    chatDragArmOriginRef.current = {id: convId, x: clientX, y: clientY};
    chatDragSelectRef.current.lastClientY = clientY;
  }, [clearChatDragArm]);

  const handleCancelOrMoveChatRowDrag = useCallback((clientX?: number, clientY?: number) => {
    if (chatDragSelectRef.current.active) {
      if (typeof clientX === 'number' && typeof clientY === 'number') {
        updateChatDragSelect(clientX, clientY);
      }
      return;
    }
    const origin = chatDragArmOriginRef.current;
    if (origin && typeof clientX === 'number' && typeof clientY === 'number') {
      if (Math.hypot(clientX - origin.x, clientY - origin.y) > 8) {
        startChatDragSelect(origin.id);
        updateChatDragSelect(clientX, clientY);
      }
    }
  }, [startChatDragSelect, updateChatDragSelect]);

  const shouldSuppressChatClick = useCallback(() => Date.now() < suppressChatClickUntilRef.current, []);

  // Attach a non-passive touchmove listener on the chat list while in selection mode
  // so sliding across ANY row locks vertical scroll instantaneously on frame 1.
  useEffect(() => {
    if (!chatSelectionMode) return;
    const scroller = chatListScrollRef.current;
    if (!scroller) return;
    const onNativeTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch) return;
      if (chatDragSelectRef.current.active) {
        event.preventDefault();
        updateChatDragSelect(touch.clientX, touch.clientY);
        return;
      }
      const origin = chatDragArmOriginRef.current;
      if (origin && Math.hypot(touch.clientX - origin.x, touch.clientY - origin.y) > 8) {
        event.preventDefault();
        startChatDragSelect(origin.id);
        updateChatDragSelect(touch.clientX, touch.clientY);
      }
    };
    scroller.addEventListener('touchmove', onNativeTouchMove, {passive: false});
    return () => {
      scroller.removeEventListener('touchmove', onNativeTouchMove);
    };
  }, [chatSelectionMode, startChatDragSelect, updateChatDragSelect]);

  useEffect(() => {
    if (!isSwipeSelectingChats) return;
    const onWinPointerMove = (event: PointerEvent) => {
      if (chatDragSelectRef.current.active) {
        updateChatDragSelect(event.clientX, event.clientY);
      }
    };
    const onWinTouchMove = (event: TouchEvent) => {
      if (!chatDragSelectRef.current.active) return;
      const touch = event.touches[0];
      if (!touch) return;
      event.preventDefault();
      updateChatDragSelect(touch.clientX, touch.clientY);
    };
    const onWinPointerUp = () => endChatDragSelect();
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
  }, [endChatDragSelect, isSwipeSelectingChats, updateChatDragSelect]);

  useEffect(() => () => {
    clearChatDragArm();
    stopChatAutoScroll();
  }, [clearChatDragArm, stopChatAutoScroll]);

  const closeChatContextMenu = useCallback(() => {
    setChatContextMenu(null);
  }, []);

  const openChatContextMenu = useCallback((conv: Conversation, rect: DOMRect) => {
    setFabOpen(false);
    const menuWidth = Math.min(228, window.innerWidth - 24);
    const hasUnread = conv.unreadCount > 0;
    const rowCount = 4 + (hasUnread ? 1 : 0);
    const estimatedHeight = rowCount * 44 + 26;

    const alignRight = isRtl;
    const rawX = alignRight ? rect.right - menuWidth : rect.left;
    const x = Math.max(12, Math.min(rawX, window.innerWidth - menuWidth - 12));

    const spaceBelow = window.innerHeight - rect.bottom - 20;
    const openedAbove = spaceBelow < estimatedHeight && rect.top - 16 >= spaceBelow;
    const rawY = openedAbove ? rect.top - estimatedHeight - 8 : rect.bottom + 8;
    const y = Math.max(12, Math.min(rawY, window.innerHeight - estimatedHeight - 12));

    setChatContextMenu({
      conversationId: conv.id,
      x,
      y,
      origin: `${alignRight ? 'right' : 'left'} ${openedAbove ? 'bottom' : 'top'}`,
      anchor: 'row',
    });
    try {
      navigator.vibrate?.(10);
    } catch {
      // ignore unsupported vibration
    }
  }, [isRtl]);

  const toggleChatHeaderMenu = useCallback(() => {
    if (chatContextMenu) {
      closeChatContextMenu();
      return;
    }
    const anchorId = selectedChatIdsRef.current[0];
    if (!anchorId) return;
    const btnRect = chatMenuBtnRef.current?.getBoundingClientRect();
    const menuWidth = Math.min(228, window.innerWidth - 24);
    const x = btnRect
      ? Math.max(12, Math.min(isRtl ? btnRect.left : btnRect.right - menuWidth, window.innerWidth - menuWidth - 12))
      : Math.max(12, window.innerWidth - menuWidth - 12);
    const y = btnRect ? Math.min(btnRect.bottom + 8, window.innerHeight - 240) : 72;
    setChatContextMenu({
      conversationId: anchorId,
      x,
      y,
      origin: `${isRtl ? 'left' : 'right'} top`,
      anchor: 'header',
    });
  }, [chatContextMenu, closeChatContextMenu, isRtl]);

  const openChatLongPressMenu = useCallback((conv: Conversation, rect: DOMRect) => {
    setFabOpen(false);
    setChatSelectionMode(true);
    setSelectedChatIds((prev) => (prev.includes(conv.id) ? prev : [...prev, conv.id]));
    openChatContextMenu(conv, rect);
  }, [openChatContextMenu]);

  const promoteLongPressToChatDrag = useCallback((convId: string, clientX: number, clientY: number) => {
    clearChatDragArm();
    chatDragSelectRef.current = {
      active: true,
      mode: 'select',
      lastId: convId,
      lastClientY: clientY,
      pointerId: null,
    };
    suppressChatClickUntilRef.current = Date.now() + 450;
    setIsSwipeSelectingChats(true);
    applyChatSelectionRange(convId, 'select', convId);
    if (chatAutoScrollRafRef.current === null) {
      chatAutoScrollRafRef.current = requestAnimationFrame(runChatAutoScroll);
    }
    updateChatDragSelect(clientX, clientY);
  }, [applyChatSelectionRange, clearChatDragArm, runChatAutoScroll, updateChatDragSelect]);

  const enterChatSelectionMode = useCallback((convId: string) => {
    setFabOpen(false);
    setChatContextMenu(null);
    setChatSelectionMode(true);
    setSelectedChatIds((prev) => (prev.includes(convId) ? prev : [...prev, convId]));
  }, []);

  const exitChatSelectionMode = useCallback(() => {
    endChatDragSelect();
    setChatContextMenu(null);
    setChatSelectionMode(false);
    setSelectedChatIds([]);
  }, [endChatDragSelect]);

  useEffect(() => {
    if (!chatContextMenu && !chatSelectionMode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (chatContextMenu) closeChatContextMenu();
        else if (!chatDeleteConfirmIds) exitChatSelectionMode();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!chatContextMenu) return;
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (chatMenuRef.current?.contains(target)) return;
      if (chatMenuBtnRef.current?.contains(target)) return;
      if (target.closest('[data-select-id]')) return;
      closeChatContextMenu();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [chatContextMenu, chatDeleteConfirmIds, chatSelectionMode, closeChatContextMenu, exitChatSelectionMode]);

  const toggleChatSelected = useCallback((convId: string) => {
    setSelectedChatIds((prev) => {
      const next = prev.includes(convId) ? prev.filter((id) => id !== convId) : [...prev, convId];
      if (next.length === 0) {
        setChatContextMenu(null);
        setChatSelectionMode(false);
      }
      return next;
    });
  }, []);

  const selectedChatIdSet = useMemo(() => new Set(selectedChatIds), [selectedChatIds]);
  const selectedChats = useMemo(
    () => conversations.filter((c) => selectedChatIdSet.has(c.id)),
    [conversations, selectedChatIdSet],
  );
  const activeMenuConversation = useMemo(
    () => (chatContextMenu ? conversations.find((c) => c.id === chatContextMenu.conversationId) || null : null),
    [chatContextMenu, conversations],
  );
  const allFilteredSelected = filteredConversations.length > 0 && filteredConversations.every((c) => selectedChatIdSet.has(c.id));
  const toggleSelectAllChats = useCallback(() => {
    if (allFilteredSelected) {
      setSelectedChatIds([]);
    } else {
      setSelectedChatIds(filteredConversations.map((c) => c.id));
    }
  }, [allFilteredSelected, filteredConversations]);

  const hasSelectedUnread = selectedChats.some((c) => c.unreadCount > 0);
  const allSelectedPinned = selectedChats.length > 0 && selectedChats.every((c) => Boolean(c.pinned));
  const allSelectedMuted = selectedChats.length > 0 && selectedChats.every((c) => Boolean(c.muted));

  const runChatBulkAction = useCallback(async (
    action: 'read' | 'pin' | 'unpin' | 'mute' | 'unmute' | 'delete_me' | 'delete_both',
    explicitIds?: string[],
  ) => {
    const ids = explicitIds && explicitIds.length > 0 ? explicitIds : selectedChatIds;
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const prevConvs = conversations;
    const prevActive = activeConvId;

    setChatDeleteConfirmIds(null);
    exitChatSelectionMode();
    lastActionAtRef.current = Date.now();
    beginMutation();

    if (action === 'delete_me' || action === 'delete_both') {
      tombstoneChatIds(ids);
      unpinLocalConversations(ids);
      setConversations((prev) => {
        const next = prev.filter((c) => !idSet.has(c.id));
        conversationsRef.current = next;
        try {
          localStorage.setItem('corben_cached_convs_v1', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      setMessagesByConv((prev) => {
        const next = {...prev};
        for (const id of ids) delete next[id];
        return next;
      });
      if (prevActive && idSet.has(prevActive)) {
        lockedActiveConvRef.current = null;
        activeConvIdRef.current = null;
        setActiveConvSnapshot(null);
        setActiveConvId(null);
      }
      for (const id of ids) {
        saveLocalMessagesSync(id, []);
        void removeConversationCache(id);
      }
    } else if (action === 'read') {
      setConversations((prev) => prev.map((c) => (idSet.has(c.id) ? {...c, unreadCount: 0, markedUnread: false} : c)));
    } else if (action === 'pin' || action === 'unpin') {
      const pinned = action === 'pin';
      setConversations((prev) =>
        prev
          .map((c) => (idSet.has(c.id) ? {...c, pinned} : c))
          .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt),
      );
    } else if (action === 'mute' || action === 'unmute') {
      const muted = action === 'mute';
      setConversations((prev) => prev.map((c) => (idSet.has(c.id) ? {...c, muted} : c)));
    }

    try {
      await api.bulkConversationAction(ids, action);
    } catch {
      if (action !== 'delete_me' && action !== 'delete_both') {
        setConversations(prevConvs);
        conversationsRef.current = prevConvs;
        void loadConversations();
      }
    } finally {
      endMutation();
    }
  }, [activeConvId, beginMutation, conversations, endMutation, exitChatSelectionMode, loadConversations, selectedChatIds, tombstoneChatIds, unpinLocalConversations]);

  const activeConv = useMemo(
    () =>
      conversations.find((c) => c.id === activeConvId) ||
      (activeConvSnapshot?.id === activeConvId ? activeConvSnapshot : null) ||
      (lockedActiveConvRef.current?.id === activeConvId ? lockedActiveConvRef.current : null),
    [conversations, activeConvId, activeConvSnapshot],
  );
  const activeMessages = useMemo(() => {
    if (!activeConv) return [];
    const list = messagesByConv[activeConv.id] || [];
    if (deletedMessageIdsRef.current.size === 0) return list;
    return list.filter((m) => !deletedMessageIdsRef.current.has(m.id));
  }, [activeConv, messagesByConv]);
  const handleMessageSent = useCallback((message: Message, replaceTempId?: string) => {
    lastActionAtRef.current = Date.now();
    bumpMutationGeneration();
    clearChatTombstone(message.conversationId);
    if (deletedMessageIdsRef.current.delete(message.id)) {
      saveTombstoneSet(DELETED_MSGS_STORAGE_KEY, deletedMessageIdsRef.current);
    }
    if (replaceTempId && replaceTempId !== message.id) {
      pendingSentMessageIdsRef.current.delete(replaceTempId);
    }
    pendingSentMessageIdsRef.current.set(message.id, Date.now());
    setMessagesByConv((prev) => {
      const current = prev[message.conversationId] || [];
      let next: Message[];
      if (replaceTempId && replaceTempId !== message.id && current.some((item) => item.id === replaceTempId)) {
        const mapped = current.map((item) => (item.id === replaceTempId ? message : item));
        const deduped = new Map(mapped.map((item) => [item.id, item]));
        next = Array.from(deduped.values()).sort((a, b) => a.createdAt - b.createdAt);
      } else if (current.some((item) => item.id === message.id)) {
        next = current.map((item) => (item.id === message.id ? message : item)).sort((a, b) => a.createdAt - b.createdAt);
      } else {
        next = [...current, message].sort((a, b) => a.createdAt - b.createdAt);
      }
      if (currentUserIdRef.current && !message.conversationId.startsWith('temp_') && !message.attachment?.url?.startsWith('blob:')) {
        saveLocalMessagesSync(message.conversationId, next);
        void saveCachedConversationMessages(currentUserIdRef.current, message.conversationId, next);
      }
      return {...prev, [message.conversationId]: next};
    });
    setConversations((prev) => {
      const target = prev.find((c) => c.id === message.conversationId) || (lockedActiveConvRef.current?.id === message.conversationId ? lockedActiveConvRef.current : null);
      if (!target) return prev;
      const lastMessage: Conversation['lastMessage'] = {
        id: message.id,
        senderId: message.senderId,
        text: message.text,
        attachmentKind: message.attachment?.kind ?? (message.type === 'audio' ? 'audio' : null),
        attachmentName: message.attachment?.name ?? null,
        createdAt: message.createdAt,
      };
      const updated: Conversation = {
        ...target,
        lastMessage,
        updatedAt: Math.max(target.updatedAt, message.createdAt),
      };
      if (lockedActiveConvRef.current?.id === updated.id) {
        lockedActiveConvRef.current = updated;
        setActiveConvSnapshot(updated);
      }
      return [updated, ...prev.filter((c) => c.id !== message.conversationId)]
        .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt);
    });
  }, []);
  const handleOptimisticMessageDiscard = useCallback((conversationId: string, messageId: string) => {
    pendingSentMessageIdsRef.current.delete(messageId);
    setMessagesByConv((prev) => {
      const current = prev[conversationId] || [];
      const next = current.filter((message) => message.id !== messageId);
      return next.length === current.length ? prev : {...prev, [conversationId]: next};
    });
  }, []);
  const handleMessageUpdated = useCallback((message: Message) => {
    bumpMutationGeneration();
    setMessagesByConv((prev) => {
      const current = prev[message.conversationId] || [];
      if (!current.some((item) => item.id === message.id && (
        item.text !== message.text ||
        item.editedAt !== message.editedAt ||
        item.deletedForOthers !== message.deletedForOthers
      ))) return prev;
      const next = current.map((item) => item.id === message.id ? message : item);
      if (currentUserIdRef.current) {
        saveLocalMessagesSync(message.conversationId, next);
        void saveCachedConversationMessages(currentUserIdRef.current, message.conversationId, next);
      }
      return {...prev, [message.conversationId]: next};
    });
  }, [bumpMutationGeneration]);
  const handleMessagesDeleted = useCallback((messageIds: string[], scope?: 'me' | 'other' | 'everyone') => {
    if (messageIds.length === 0) return;
    lastActionAtRef.current = Date.now();
    bumpMutationGeneration();
    const idSet = new Set(messageIds);
    const convId = activeConvIdRef.current || activeConvId;
    if (!convId) return;

    if (scope === 'other') {
      const conv = conversations.find((c) => c.id === convId);
      const isGroupAdmin = Boolean(conv && conv.type === 'group' && currentUser && conv.adminIds.includes(currentUser.id));
      let nextLastMessage: Conversation['lastMessage'] | undefined;
      let shouldUpdateLast = false;
      setMessagesByConv((prev) => {
        const current = prev[convId] || [];
        const next: Message[] = [];
        for (const item of current) {
          if (!idSet.has(item.id)) {
            next.push(item);
            continue;
          }
          if (item.senderId === currentUser?.id || isGroupAdmin) {
            next.push({...item, deletedForOthers: true});
          } else {
            tombstoneMessageIds([item.id]);
          }
        }
        if (currentUserIdRef.current) {
          saveLocalMessagesSync(convId, next);
          void saveCachedConversationMessages(currentUserIdRef.current, convId, next);
        }
        const prevLastId = current[current.length - 1]?.id;
        if (prevLastId && idSet.has(prevLastId) && !next.some((m) => m.id === prevLastId)) {
          shouldUpdateLast = true;
          const last = next[next.length - 1];
          nextLastMessage = last
            ? {
                id: last.id,
                senderId: last.senderId,
                text: last.text,
                attachmentKind: last.attachment?.kind ?? (last.type === 'audio' ? 'audio' : null),
                attachmentName: last.attachment?.name ?? null,
                createdAt: last.createdAt,
              }
            : null;
        }
        return {...prev, [convId]: next};
      });
      if (shouldUpdateLast) {
        setConversations((prev) => prev.map((c) => (
          c.id === convId && c.lastMessage && idSet.has(c.lastMessage.id)
            ? {...c, lastMessage: nextLastMessage ?? null}
            : c
        )));
      }
      return;
    }

    tombstoneMessageIds(messageIds);
    let nextLastMessage: Conversation['lastMessage'] | undefined;
    let shouldUpdateLast = false;
    setMessagesByConv((prev) => {
      const current = prev[convId] || [];
      const next = current.filter((item) => !idSet.has(item.id));
      if (next.length === current.length) return prev;
      if (currentUserIdRef.current) {
        saveLocalMessagesSync(convId, next);
        void saveCachedConversationMessages(currentUserIdRef.current, convId, next);
      }
      const prevLastId = current[current.length - 1]?.id;
      if (prevLastId && idSet.has(prevLastId)) {
        shouldUpdateLast = true;
        const last = next[next.length - 1];
        nextLastMessage = last
          ? {
              id: last.id,
              senderId: last.senderId,
              text: last.text,
              attachmentKind: last.attachment?.kind ?? (last.type === 'audio' ? 'audio' : null),
              attachmentName: last.attachment?.name ?? null,
              createdAt: last.createdAt,
            }
          : null;
      }
      return {...prev, [convId]: next};
    });
    if (shouldUpdateLast) {
      setConversations((prev) => prev.map((c) => (
        c.id === convId && c.lastMessage && idSet.has(c.lastMessage.id)
          ? {...c, lastMessage: nextLastMessage ?? null}
          : c
      )));
    }
  }, [activeConvId, bumpMutationGeneration, conversations, currentUser, tombstoneMessageIds]);
  const handleMessageDeleted = useCallback((messageId: string, scope?: 'me' | 'other' | 'everyone') => {
    handleMessagesDeleted([messageId], scope);
  }, [handleMessagesDeleted]);
  const handleStoriesChanged = useCallback(() => void loadStories(), [loadStories]);
  const handleStoryOverlayChange = useCallback((open: boolean) => {
    setStoryOverlayOpen(open);
    if (open) setFabOpen(false);
  }, []);
  const handleStoryPublishing = useCallback((story: Story) => {
    if (story.clientId) pendingStoriesRef.current.set(story.clientId, story);
    setStories((previous) => {
      const filtered = previous.filter((item) => !deletedStoryIdsRef.current.has(String(item.id)));
      if (filtered.some((item) => item.id === story.id || (story.clientId && item.clientId === story.clientId))) {
        return filtered;
      }
      return [story, ...filtered];
    });
  }, []);
  const handleStoryPublished = useCallback((optimisticId: string, story: Story) => {
    if (deletedStoryIdsRef.current.has(String(optimisticId)) || deletedStoryIdsRef.current.has(String(story.id))) {
      if (story.clientId) pendingStoriesRef.current.delete(story.clientId);
      return;
    }
    if (story.clientId) pendingStoriesRef.current.set(story.clientId, story);
    setStories((previous) => {
      const next = previous.filter(
        (item) =>
          !deletedStoryIdsRef.current.has(String(item.id)) &&
          item.id !== optimisticId &&
          (!story.clientId || item.clientId !== story.clientId),
      );
      return [...next, story].sort((left, right) => left.createdAt - right.createdAt);
    });
  }, []);
  const handleStoryPublishFailed = useCallback((optimisticId: string) => {
    for (const [clientId, story] of pendingStoriesRef.current) {
      if (story.id === optimisticId) pendingStoriesRef.current.delete(clientId);
    }
    setStories((previous) => previous.filter((story) => story.id !== optimisticId));
  }, []);
  const handleStoryDeleted = useCallback((storyId: string) => {
    const deletedId = String(storyId);
    deletedStoryIdsRef.current.add(deletedId);
    saveTombstoneSet(DELETED_STORIES_STORAGE_KEY, deletedStoryIdsRef.current);
    for (const [clientId, story] of pendingStoriesRef.current) {
      if (String(story.id) === deletedId) pendingStoriesRef.current.delete(clientId);
    }
    setStories((previous) => {
      const next = previous.filter((story) => String(story.id) !== deletedId);
      if (currentUserIdRef.current) saveCachedStories(next, deletedStoryIdsRef.current);
      return next;
    });
  }, []);
  const handleStoryDeleteFailed = useCallback((story: Story) => {
    deletedStoryIdsRef.current.delete(String(story.id));
    saveTombstoneSet(DELETED_STORIES_STORAGE_KEY, deletedStoryIdsRef.current);
    setStories((previous) => previous.some((item) => item.id === story.id)
      ? previous
      : [...previous, story].sort((left, right) => left.createdAt - right.createdAt));
    void loadStories();
  }, [loadStories]);
  useEffect(() => {
    if (!currentUser) return;
    saveCachedStories(stories, deletedStoryIdsRef.current);
  }, [currentUser, stories]);
  const visibleStories = useMemo(() => {
    const now = Date.now();
    return stories.filter(
      (story) =>
        !deletedStoryIdsRef.current.has(String(story.id)) &&
        (typeof story.expiresAt !== 'number' || story.expiresAt > now),
    );
  }, [stories]);
  const applyLanguage = useCallback((nextLang: string) => {
    const nextOption = getLanguageOption(nextLang);
    document.documentElement.lang = nextOption.code;
    document.documentElement.dir = nextOption.dir;
    localStorage.setItem('corben_lang', nextLang);
    setLang(nextLang);
  }, []);
  const handleLanguageChanged = useCallback(async (nextLang: string) => {
    applyLanguage(nextLang);
    if (!currentUser) return;
    const {user} = await api.updateProfile({language: nextLang});
    handleUserUpdated(user);
  }, [applyLanguage, currentUser, handleUserUpdated]);
  const handleStoryReply = useCallback((conversation: Conversation) => {
    setConversations((prev) => [conversation, ...prev.filter((item) => item.id !== conversation.id)]);
    void openConversation(conversation);
  }, [openConversation]);
  const handleBackConversation = useCallback(() => {
    lockedActiveConvRef.current = null;
    activeConvIdRef.current = null;
    setActiveConvSnapshot(null);
    setActiveConvId(null);
  }, []);
  const handleConversationResolved = useCallback((resolved: Conversation) => {
    clearChatTombstone(resolved.id);
    pinLocalConversation(resolved);
    lockedActiveConvRef.current = resolved;
    activeConvIdRef.current = resolved.id;
    setActiveConvSnapshot(resolved);
    setActiveConvId(resolved.id);
    setConversations((prev) => [resolved, ...prev.filter((c) => c.id !== resolved.id)]
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt));
  }, [clearChatTombstone, pinLocalConversation]);
  const handleConversationCall = useCallback((callType: CallType) => {
    if (activeConv?.peer) void startCall(activeConv.id, activeConv.peer, callType);
  }, [activeConv, startCall]);
  const handleUnblock = useCallback(async () => {
    const peer = activeConv?.peer;
    if (!peer) return;
    await api.unblockUser(peer.id);
    handleBlockChanged(peer.id, false);
  }, [activeConv?.peer, handleBlockChanged]);
  const handleOpenGroupInfo = useCallback(() => setShowGroupInfo(true), []);
  const typingConversationId = activeConv?.id;
  const handleTyping = useCallback((active: boolean) => {
    if (!typingConversationId || typingConversationId.startsWith('temp_')) return;
    sendWs({type: active ? 'typing:start' : 'typing:stop', conversationId: typingConversationId});
  }, [sendWs, typingConversationId]);

  // Render Onboarding
  if (view === 'onboarding') {
    return (
      <>
        <OnboardingScreen
          lang={lang}
          theme={theme}
          t={t}
          onStart={() => setView('auth')}
          onOpenLanguage={() => setShowLanguage(true)}
        />
        <LanguageModal
          open={showLanguage}
          currentLang={lang}
          onSelect={applyLanguage}
          onClose={() => setShowLanguage(false)}
          t={t}
        />
        <OfflineIndicator />
      </>
    );
  }

  // Render Authentication
  if (view === 'auth' || !currentUser) {
    return (
      <>
        <AuthScreen
          lang={lang}
          theme={theme}
          t={t}
          onToggleTheme={toggleTheme}
          onOpenLanguage={() => setShowLanguage(true)}
          onBack={() => setView('onboarding')}
          onAuthenticated={handleAuthenticated}
        />
        <LanguageModal
          open={showLanguage}
          currentLang={lang}
          onSelect={applyLanguage}
          onClose={() => setShowLanguage(false)}
          t={t}
        />
        <OfflineIndicator />
      </>
    );
  }

  const filterTabs: {key: ChatFilter; label: string}[] = [
    {key: 'all', label: t.filterAll},
    {key: 'unread', label: t.filterUnread},
    {key: 'direct', label: t.filterDirect},
    {key: 'group', label: t.filterGroups},
  ];

  const isDark = theme === 'dark';
  const anyOverlayOpen =
    drawerOpen ||
    showLanguage ||
    showPeople ||
    showNewGroup ||
    showGroupInfo ||
    showContacts ||
    showCallsHistory ||
    showSettings ||
    Boolean(profileViewer) ||
    Boolean(chatDeleteConfirmIds?.length) ||
    Boolean(chatContextMenu) ||
    storyOverlayOpen;

  return (
    <div
      className={`isolate h-[100dvh] min-h-[100dvh] w-full max-w-full flex flex-col md:flex-row overflow-hidden overflow-x-hidden ${
        isDark ? 'bg-[#151c38] text-white' : 'bg-[#edf0f6] text-[#141d3c]'
      }`}
    >
      {/* Left/Start Sidebar — Chats List (exact CORBEN screenshot 9 & 10 styling!) */}
      <section
        className={`relative flex-col flex-1 md:flex-none min-h-0 h-full w-full md:w-[340px] lg:w-[390px] xl:w-[420px] shrink-0 border-e border-black/8 dark:border-white/10 ${
          activeConvId ? 'hidden md:flex' : 'flex'
        } ${isDark ? 'corben-dark-canvas' : 'corben-light-canvas'}`}
      >
        {/* Atmospheric Metallic Header */}
        <div className={isDark ? 'corben-navy-header' : 'corben-light-header'}>
          {chatSelectionMode ? (
            <header className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 pt-4 pb-3 pt-safe">
              <div className="flex items-center justify-start">
                <button
                  type="button"
                  onClick={exitChatSelectionMode}
                  className="corben-metal-icon corben-action-tap w-10 h-10 rounded-full flex items-center justify-center shrink-0"
                  aria-label={t.close}
                >
                  <X className="w-[18px] h-[18px]" />
                </button>
              </div>
              <div className="flex items-center justify-center gap-2 rounded-full bg-white/75 px-3.5 py-1.5 text-xs font-bold shadow-xs dark:bg-white/10">
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#1f2c56] px-1.5 text-[11px] font-bold text-white tabular-nums dark:bg-[#f5ebca] dark:text-[#141d3c]">
                  {selectedChatIds.length}
                </span>
                <span className="whitespace-nowrap">
                  {isRtl
                    ? selectedChatIds.length === 1 ? 'محادثة محددة' : 'محادثات محددة'
                    : selectedChatIds.length === 1 ? 'chat selected' : 'chats selected'}
                </span>
              </div>
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={toggleSelectAllChats}
                  className="corben-metal-icon corben-action-tap h-10 px-3 rounded-full inline-flex items-center gap-1.5 text-xs font-bold whitespace-nowrap"
                >
                  <CheckCircle2 size={17} strokeWidth={1.75} className={allFilteredSelected ? 'fill-current/15' : ''} />
                  <span>{allFilteredSelected ? (isRtl ? 'إلغاء الكل' : 'Clear') : (isRtl ? 'الكل' : 'All')}</span>
                </button>
                <button
                  ref={chatMenuBtnRef}
                  type="button"
                  disabled={selectedChatIds.length === 0}
                  onClick={toggleChatHeaderMenu}
                  aria-label={isRtl ? 'إجراءات المحادثات المحددة' : 'Selected chat actions'}
                  aria-expanded={Boolean(chatContextMenu)}
                  className={`corben-action-tap w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition disabled:opacity-40 ${
                    chatContextMenu
                      ? 'bg-[#1f2c56] text-white dark:bg-[#f5ebca] dark:text-[#141d3c] shadow-sm'
                      : 'corben-metal-icon'
                  }`}
                >
                  <MoreVertical className="w-[18px] h-[18px]" strokeWidth={2} />
                </button>
              </div>
            </header>
          ) : (
            <header className="flex items-center justify-between gap-2 px-3 sm:px-4 pt-3 pb-2.5 pt-safe">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  onClick={() => setDrawerOpen(true)}
                  className="corben-metal-icon w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center shrink-0"
                  aria-label="Menu"
                >
                  <Menu className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    const icon = e.currentTarget.querySelector('svg');
                    if (icon) {
                      icon.animate([{transform: 'rotate(0deg)'}, {transform: 'rotate(360deg)'}], {
                        duration: 500,
                        easing: 'ease-out',
                      });
                    }
                    setActiveConvId(null);
                    setFilter('all');
                    setSearchOpen(false);
                    setSearchQuery('');
                    setFabOpen(false);
                    setDrawerOpen(false);
                    void loadConversations();
                  }}
                  className="relative z-20 flex items-center gap-2 min-w-0 rounded-2xl py-1 px-1.5 -ms-1 md:cursor-pointer hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-all select-none focus:outline-none"
                  aria-label="CORBEN Home"
                  title="تحديث والعودة إلى الرئيسية"
                >
                  <CorbenLogo size={34} className="shrink-0 pointer-events-none" />
                  <span className="font-brand text-[16px] sm:text-lg font-extrabold tracking-[0.08em] whitespace-nowrap truncate">
                    CORBEN
                  </span>
                </button>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => {
                    setSearchOpen((v) => !v);
                    setSearchQuery('');
                  }}
                  className="corben-metal-icon w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center shrink-0"
                  aria-label="Search"
                >
                  {searchOpen ? <X className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]" /> : <Search className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]" />}
                </button>
                <button
                  type="button"
                  onClick={() => setShowPeople(true)}
                  className="corben-metal-icon corben-action-tap relative h-9 sm:h-10 px-2.5 py-1 rounded-full flex items-center justify-center gap-1.5 text-[11px] shrink-0 whitespace-nowrap"
                  aria-label={incomingRequests.length > 0 ? `${t.additions} (${incomingRequests.length})` : t.additions}
                  title={t.additions}
                >
                  <FluidAdditionsIcon className="w-[16px] h-[16px] shrink-0" />
                  <span className="text-[11px] font-bold leading-none">{t.additions}</span>
                  {incomingRequests.length > 0 && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -top-0.5 -end-0.5 flex h-2.5 w-2.5"
                    >
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-60" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-white dark:ring-[#0c1226] shadow-sm" />
                    </span>
                  )}
                </button>
              </div>
            </header>
          )}

          {searchOpen && (
            <div className="px-4 pb-3">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.searchPlaceholder}
                className="w-full min-h-[42px] px-4 rounded-full bg-white/90 dark:bg-[#141b35]/90 text-[#141d3c] dark:text-white text-sm outline-none border border-white/20"
                autoFocus
              />
            </div>
          )}

          {/* Segmented Filter Pills matching screenshot 9 & 10 */}
          <div className="px-4 pb-3.5">
            <div
              ref={filterTabsSwipe.containerRef}
              {...filterTabsSwipe.handlers}
              className={`p-1 rounded-full grid grid-cols-4 gap-1 will-change-transform ${
                isDark ? 'corben-filter-track' : 'corben-filter-track-light'
              }`}
            >
              {filterTabs.map((tab) => {
                const active = filter === tab.key;
                return (
                  <button
                    key={tab.key}
                    onClick={() => setFilter(tab.key)}
                    className={`min-h-[38px] rounded-full text-xs sm:text-[13px] font-bold whitespace-nowrap px-2 transition ${
                      active
                        ? 'corben-metal-btn'
                        : isDark
                          ? 'text-slate-100/85 hover:text-white'
                          : 'text-[#141d3c]/75 hover:text-[#141d3c]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Chats List or Focused Moments View with Horizontal Swipe Tabs */}
        <div
          ref={(node) => {
            chatListScrollRef.current = node;
            mainSwipeTabs.containerRef.current = node;
          }}
          {...mainSwipeTabs.handlers}
          onPointerMove={(event) => {
            if (!chatSelectionMode) return;
            if (chatDragSelectRef.current.active) {
              updateChatDragSelect(event.clientX, event.clientY);
            } else if (
              event.pointerType === 'mouse' &&
              chatDragArmOriginRef.current &&
              Math.hypot(event.clientX - chatDragArmOriginRef.current.x, event.clientY - chatDragArmOriginRef.current.y) > 8
            ) {
              startChatDragSelect(chatDragArmOriginRef.current.id, event.pointerId);
              updateChatDragSelect(event.clientX, event.clientY);
            }
          }}
          onPointerUp={() => {
            if (chatSelectionMode) endChatDragSelect();
          }}
          onPointerCancel={() => {
            if (chatSelectionMode) endChatDragSelect();
          }}
          onTouchMove={(event) => {
            if (!chatSelectionMode || !chatDragSelectRef.current.active) return;
            const touch = event.touches[0];
            if (!touch) return;
            updateChatDragSelect(touch.clientX, touch.clientY);
          }}
          className={`corben-list-scroll touch-pan-y flex-1 overflow-y-auto corben-scroll px-3 py-3 will-change-transform ${
            isSwipeSelectingChats ? 'corben-swipe-selecting' : ''
          }`}
        >
          {mainSwipeTab === 'moments' && !chatSelectionMode && (
            <div className="mb-2 flex items-center justify-between px-2 pt-0.5">
              <span className="text-xs font-bold uppercase tracking-wider opacity-65">
                {isRtl ? 'اللحظات (Moments)' : 'Moments'}
              </span>
              <button
                type="button"
                onClick={() => setMainSwipeTab('chats')}
                className="corben-action-tap rounded-full bg-[#1f2c56]/[0.08] px-3 py-1 text-[11px] font-bold transition hover:bg-[#1f2c56]/[0.14] dark:bg-white/10 dark:hover:bg-white/15"
              >
                {isRtl ? 'العودة للمحادثات' : 'Back to Chats'}
              </button>
            </div>
          )}
          <StoriesBar
            stories={visibleStories}
            currentUser={currentUser}
            lang={lang}
            isRtl={isRtl}
            t={t}
            onStoriesChanged={handleStoriesChanged}
            onStoryDeleted={handleStoryDeleted}
            onStoryDeleteFailed={handleStoryDeleteFailed}
            onStoryPublishing={handleStoryPublishing}
            onStoryPublished={handleStoryPublished}
            onStoryPublishFailed={handleStoryPublishFailed}
            onReplySent={handleStoryReply}
            onOpenProfile={setProfileViewer}
            onOverlayChange={handleStoryOverlayChange}
          />
          {mainSwipeTab === 'moments' && !chatSelectionMode ? (
            <div className="space-y-2 px-1 pb-32 pt-3">
              {visibleStories.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-center opacity-65">
                  <p className="text-sm font-bold">{isRtl ? 'لا توجد لحظات بعد' : 'No moments yet'}</p>
                  <p className="mt-1 text-xs">{isRtl ? 'اضغط + لإضافة لحظتك الأولى أو اسحب للعودة' : 'Tap + to post a moment or swipe back'}</p>
                </div>
              ) : (
                visibleStories.map((story) => (
                  <div
                    key={story.id}
                    className="flex items-center gap-3 rounded-2xl bg-white/75 p-3 shadow-xs transition hover:bg-white dark:bg-white/[0.06] dark:hover:bg-white/[0.1]"
                  >
                    <button
                      type="button"
                      onClick={() => setProfileViewer(story.user)}
                      className="shrink-0"
                    >
                      <Avatar
                        name={story.user.displayName}
                        color={story.user.avatarColor}
                        size={44}
                        online={story.user.online}
                        showOfflineDot
                        presenceStatus={story.user.presenceStatus}
                        src={story.user.avatarUrl}
                      />
                    </button>
                    <div className="min-w-0 flex-1 text-start">
                      <div className="truncate text-sm font-bold">{story.user.displayName}</div>
                      <div className="truncate text-xs opacity-65">
                        {story.text || (story.attachment?.kind === 'image' ? (isRtl ? 'صورة' : 'Photo') : (isRtl ? 'رسالة صوتية' : 'Voice note'))}
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] opacity-55 tabular-nums">
                      {formatAppTime(story.createdAt, lang)}
                    </span>
                  </div>
                ))
              )}
            </div>
          ) : (
            <>
              {userSearchResults.length > 0 && (
                <div className="mb-3 space-y-1.5">
                  {userSearchResults.map((user) => (
                    <div key={user.id} className="flex items-center gap-3 rounded-2xl bg-white/70 p-3 dark:bg-white/[.05]">
                      <button type="button" onClick={() => setProfileViewer(user)} aria-label={`View ${user.contactName || user.displayName}'s profile`}><Avatar name={user.contactName || user.displayName} color={user.avatarColor} size={42} online={user.online} showOfflineDot presenceStatus={user.presenceStatus} src={user.avatarUrl} /></button>
                      <button type="button" onClick={() => void startDirectWithUser(user)} className="min-w-0 flex-1 text-start">
                        <span className="block truncate text-sm font-bold">{user.contactName || user.displayName}</span>
                        <span className="block truncate text-xs opacity-60" dir="ltr">@{user.username}</span>
                      </button>
                      <button type="button" onClick={() => setProfileViewer(user)} className="rounded-full bg-white/70 px-3 py-2 text-xs font-semibold dark:bg-white/10">{isRtl ? 'الملف' : 'Profile'}</button>
                    </div>
                  ))}
                </div>
              )}
              {filteredConversations.length === 0 && userSearchResults.length === 0 ? (
                <div className="h-full min-h-[320px] flex flex-col items-center justify-center text-center px-6 pb-20">
                  <div className="corben-metal-icon w-16 h-16 rounded-2xl flex items-center justify-center mb-5">
                    <FluidChatsIcon active className="w-8 h-8" />
                  </div>
                  <h2 className="text-lg font-bold mb-2">{t.noChatsTitle}</h2>
                  <p className="text-xs sm:text-sm opacity-65 max-w-[260px] leading-relaxed mb-6">
                    {t.noChatsDesc}
                  </p>
                  <button
                    onClick={() => setShowPeople(true)}
                    className="corben-metal-btn min-h-[48px] px-7 rounded-2xl text-sm font-bold inline-flex items-center gap-2.5"
                  >
                    <FluidAdditionsIcon className="w-[18px] h-[18px]" />
                    <span>{t.additions}</span>
                  </button>
                </div>
              ) : (
                <div className="corben-list-content space-y-1.5 pb-32">
                  {filteredConversations.map((conv) => {
                    return (
                      <ConversationListItem
                        key={conv.id}
                        conversation={conv}
                        selected={conv.id === activeConvId}
                        selectionMode={chatSelectionMode}
                        isChecked={selectedChatIdSet.has(conv.id)}
                        isMenuHighlighted={chatContextMenu?.anchor !== 'header' && chatContextMenu?.conversationId === conv.id}
                        isDark={isDark}
                        lang={lang}
                        membersLabel={t.members}
                        unreadCount={conv.unreadCount}
                        onSelect={openConversation}
                        onToggleSelect={toggleChatSelected}
                        onLongPressSelect={openChatLongPressMenu}
                        onPromoteLongPressToDrag={promoteLongPressToChatDrag}
                        onStartHandleDrag={startChatDragSelect}
                        onArmRowDrag={handleArmChatRowDrag}
                        onCancelRowDrag={handleCancelOrMoveChatRowDrag}
                        shouldSuppressClick={shouldSuppressChatClick}
                        onOpenProfile={setProfileViewer}
                      />
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Bottom Floating Speed-Dial FAB matching Screenshot 10 */}
        {!chatSelectionMode && !storyOverlayOpen && (
          <div
            className={`absolute bottom-[calc(86px+env(safe-area-inset-bottom))] end-5 z-30 flex flex-col items-end gap-2.5 transition-opacity duration-150 ${
              anyOverlayOpen ? 'pointer-events-none opacity-0' : 'pointer-events-none opacity-100'
            }`}
          >
            {fabOpen && (
              <div className="corben-menu-panel pointer-events-auto p-2 rounded-[22px] bg-[#1b2342]/92 dark:bg-[#18203f]/95 border border-white/15 shadow-2xl flex flex-col gap-2 min-w-[180px] backdrop-blur-md">
                <button
                  onClick={() => {
                    setFabOpen(false);
                    setShowNewGroup(true);
                  }}
                  className="corben-metal-btn min-h-[46px] px-4 rounded-2xl text-sm font-bold flex items-center justify-between gap-3"
                >
                  <span>{t.newGroup}</span>
                  <Users className="w-4 h-4" />
                </button>
                <button
                  onClick={() => {
                    setFabOpen(false);
                    setShowPeople(true);
                  }}
                  className="corben-metal-btn min-h-[46px] px-4 rounded-2xl text-sm font-bold flex items-center justify-between gap-3"
                >
                  <span>{t.newChat}</span>
                  <UserPlus className="w-4 h-4" />
                </button>
              </div>
            )}

            <button
              onClick={() => setFabOpen((v) => !v)}
              className="corben-metal-icon pointer-events-auto w-14 h-14 rounded-2xl flex items-center justify-center shadow-2xl"
              aria-label={fabOpen ? t.close : t.newChat}
            >
              {fabOpen ? <X className="w-6 h-6" /> : <Pencil className="w-5 h-5" />}
            </button>
          </div>
        )}

        {!chatSelectionMode && (
          <nav
            aria-label={isRtl ? 'التنقل الرئيسي' : 'Main navigation'}
            className={`absolute bottom-[max(10px,env(safe-area-inset-bottom))] inset-x-3 z-20 mx-auto flex max-w-[396px] items-center justify-around gap-1 rounded-[26px] border border-white/70 bg-white/80 px-2 py-1.5 shadow-[0_14px_38px_rgba(20,29,60,0.18)] backdrop-blur-xl dark:border-white/12 dark:bg-[#141d3c]/88 transition-opacity duration-150 ${
              anyOverlayOpen ? 'pointer-events-none opacity-60' : 'pointer-events-auto opacity-100'
            }`}
          >
            {([
              {id: 'contacts', icon: FluidContactsIcon, anim: 'corben-anim-pop', label: isRtl ? 'جهات الاتصال' : 'Contacts', action: () => { setBottomTab('contacts'); setShowContacts(true); }},
              {id: 'calls', icon: FluidCallsIcon, anim: 'corben-anim-ring', label: isRtl ? 'المكالمات' : 'Calls', action: () => { setBottomTab('calls'); setMainSwipeTab('calls'); setShowCallsHistory(true); }},
              {id: 'chats', icon: FluidChatsIcon, anim: 'corben-anim-bubble', label: isRtl ? 'المحادثات' : 'Chats', action: () => { setBottomTab('chats'); setMainSwipeTab('chats'); setActiveConvId(null); }},
              {id: 'settings', icon: FluidSettingsIcon, anim: 'corben-anim-spin', label: isRtl ? 'الإعدادات' : 'Settings', action: () => { setBottomTab('settings'); setShowSettings(true); }},
            ] as const).map(({id, icon: Icon, anim, label, action}) => {
              const active = bottomTab === id;
              const pulseKey = tabPulse.id === id ? `${id}-${tabPulse.seq}` : id;
              const unread = id === 'chats' ? conversations.reduce((sum, item) => sum + item.unreadCount, 0) : 0;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setTabPulse((prev) => ({id, seq: prev.seq + 1}));
                    action();
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`corben-action-tap relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-[20px] px-1 py-2 text-[10px] font-semibold transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] transform-gpu ${
                    active ? 'corben-nav-active' : 'opacity-65 hover:opacity-100 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                  }`}
                >
                  <span key={pulseKey} className={`relative flex items-center justify-center ${tabPulse.id === id && tabPulse.seq > 0 ? anim : ''}`}>
                    <Icon active={active} className="h-[22px] w-[22px]" />
                    {unread > 0 && <span className="absolute -end-3 -top-1.5 min-w-4 rounded-full border border-white bg-[#1f2c56] px-1 text-[9px] leading-4 text-white shadow-sm dark:border-[#141d3c]">{unread > 99 ? '99+' : unread}</span>}
                  </span>
                  <span className="max-w-full truncate leading-[1.35] pb-0.5">{label}</span>
                </button>
              );
            })}
          </nav>
        )}
      </section>

      {/* Main Conversation Pane (Desktop two-pane / Mobile full view) */}
      <main className={`corben-screen-pane flex-1 min-h-0 h-full min-w-0 w-full max-w-full overflow-x-hidden ${activeConvId ? 'flex' : 'hidden md:flex'}`}>
        {activeConv ? (
          <ConversationView
            conversation={activeConv}
            messages={activeMessages}
            isMessagesLoaded={loadedConvIds.has(activeConv.id)}
            currentUser={currentUser}
            typingUserIds={typingByConv[activeConv.id] || []}
            lang={lang}
            isRtl={isRtl}
            t={t}
            onBack={handleBackConversation}
            onCall={handleConversationCall}
            onOpenGroupInfo={handleOpenGroupInfo}
            onOpenProfile={handleOpenProfile}
            onUnblock={handleUnblock}
            onShare={handleShare}
            onTyping={handleTyping}
            onMessageSent={handleMessageSent}
            onOptimisticMessageDiscard={handleOptimisticMessageDiscard}
            onMessageUpdated={handleMessageUpdated}
            onDeleteMessage={handleMessageDeleted}
            onDeleteMessages={handleMessagesDeleted}
            onMutationStart={beginMutation}
            onMutationEnd={endMutation}
            onConversationResolved={handleConversationResolved}
            resolveConversationId={resolveConversationId}
          />
        ) : (
          <div
            className={`w-full h-full flex flex-col items-center justify-center text-center px-8 ${
              isDark ? 'corben-dark-canvas' : 'corben-light-canvas'
            }`}
          >
            <CorbenLogo size={96} className="mb-6 opacity-90" />
            <h2 className="font-brand text-3xl font-extrabold tracking-tight mb-2">CORBEN</h2>
            <p className="text-sm opacity-65 max-w-sm leading-relaxed">{t.tagline}</p>
          </div>
        )}
      </main>

      {/* Navigation Drawer & Modals */}
      <SideDrawer
        open={drawerOpen}
        user={currentUser}
        lang={lang}
        theme={theme}
        t={t}
        onClose={() => setDrawerOpen(false)}
        onToggleTheme={toggleTheme}
        onNewGroup={() => setShowNewGroup(true)}
        onOpenContacts={() => setShowContacts(true)}
        onOpenCalls={() => setShowCallsHistory(true)}
        onOpenLanguage={() => setShowLanguage(true)}
        onOpenSettings={() => setShowSettings(true)}
        onShareApp={handleShareApp}
        onSignOut={handleSignOut}
        onUpdatePresenceStatus={handleUpdatePresenceStatus}
      />

      <LanguageModal
        open={showLanguage}
        currentLang={lang}
        onSelect={applyLanguage}
        onClose={() => setShowLanguage(false)}
        t={t}
      />

      <PeopleModal
        open={showPeople}
        t={t}
        isRtl={isRtl}
        currentUserId={currentUser?.id}
        incomingRequests={incomingRequests.filter((item) => !isRequestCanceled(item))}
        outgoingRequests={outgoingRequests.filter((item) => !isRequestCanceled(item))}
        onClose={() => setShowPeople(false)}
        onStartChat={(u) => void startDirectWithUser(u)}
        onStartCall={(u, type) => void startCallWithUser(u, type)}
        onFriendsChanged={() => {
          lastActionAtRef.current = Date.now();
          void loadFriendRequests();
          void loadConversations();
        }}
        onFriendMutationStart={() => {
          const now = Date.now();
          lastActionAtRef.current = now;
          friendMutationsInFlightRef.current += 1;
          lastFriendMutationAtRef.current = now;
          beginMutation();
        }}
        onFriendMutationEnd={() => {
          const now = Date.now();
          lastActionAtRef.current = now;
          friendMutationsInFlightRef.current = Math.max(0, friendMutationsInFlightRef.current - 1);
          lastFriendMutationAtRef.current = now;
          endMutation();
        }}
        onFriendSnapshotUpdated={(snapshot) => {
          const now = Date.now();
          lastActionAtRef.current = now;
          lastFriendMutationAtRef.current = now;
          bumpMutationGeneration();
          if (snapshot.incomingRequests) {
            setIncomingRequests(snapshot.incomingRequests.filter((item) => !isRequestCanceled(item)));
          }
          if (snapshot.outgoingRequests) {
            setOutgoingRequests(snapshot.outgoingRequests.filter((item) => !isRequestCanceled(item)));
          }
          if (snapshot.friends) {
            setOptimisticContacts(snapshot.friends);
          }
        }}
        onRequestAdded={(req) => {
          lastFriendMutationAtRef.current = Date.now();
          bumpMutationGeneration();
          clearCanceledRequestKeys([req.id, `pair:${req.fromUserId}->${req.toUserId}:${req.createdAt}`]);
          setOutgoingRequests((prev) => [req, ...prev.filter((item) => item.id !== req.id && item.toUserId !== req.toUserId)]);
        }}
        onReplaceRequest={(tempId, realReq) => {
          lastFriendMutationAtRef.current = Date.now();
          bumpMutationGeneration();
          clearCanceledRequestKeys([realReq.id, `pair:${realReq.fromUserId}->${realReq.toUserId}:${realReq.createdAt}`]);
          setOutgoingRequests((prev) => {
            const without = prev.filter((item) => item.id !== tempId && item.id !== realReq.id);
            return [realReq, ...without];
          });
        }}
        onOptimisticRemoveRequest={(requestId, list) => {
          lastFriendMutationAtRef.current = Date.now();
          bumpMutationGeneration();
          let removed: FriendRequest | undefined;
          if (list === 'incoming') {
            removed = incomingRequests.find((item) => item.id === requestId);
            setIncomingRequests((prev) => prev.filter((item) => item.id !== requestId));
          } else {
            removed = outgoingRequests.find((item) => item.id === requestId);
            setOutgoingRequests((prev) => prev.filter((item) => item.id !== requestId));
          }
          const keysToTombstone = [requestId];
          if (removed) {
            keysToTombstone.push(`pair:${removed.fromUserId}->${removed.toUserId}:${removed.createdAt}`);
          }
          tombstoneCanceledRequests(keysToTombstone);
          return removed;
        }}
        onRestoreRequest={(req, list) => {
          lastFriendMutationAtRef.current = Date.now();
          clearCanceledRequestKeys([req.id, `pair:${req.fromUserId}->${req.toUserId}:${req.createdAt}`]);
          if (list === 'incoming') {
            setIncomingRequests((prev) => [req, ...prev.filter((item) => item.id !== req.id)]);
          } else {
            setOutgoingRequests((prev) => [req, ...prev.filter((item) => item.id !== req.id)]);
          }
        }}
        onOptimisticFriendAccepted={(user) => {
          setOptimisticContacts((prev) => [user, ...prev.filter((item) => item.id !== user.id)]);
        }}
        onRollbackFriendAccepted={(userId) => {
          setOptimisticContacts((prev) => prev.filter((item) => item.id !== userId));
        }}
        onConversationCreated={(conv) => {
          setConversations((prev) => [conv, ...prev.filter((c) => c.id !== conv.id)]);
        }}
        onOpenProfile={setProfileViewer}
      />

      <NewGroupModal
        open={showNewGroup}
        isRtl={isRtl}
        t={t}
        onClose={() => setShowNewGroup(false)}
        onCreated={(conv) => {
          setConversations((prev) => [conv, ...prev.filter((c) => c.id !== conv.id)]);
          void openConversation(conv);
        }}
      />

      <GroupInfoModal
        conversation={showGroupInfo ? activeConv : null}
        currentUserId={currentUser.id}
        t={t}
        onClose={() => setShowGroupInfo(false)}
        onOpenProfile={setProfileViewer}
        onUpdated={(conv) =>
          setConversations((prev) => prev.map((c) => (c.id === conv.id ? conv : c)))
        }
        onLeft={(convId) => {
          lastActionAtRef.current = Date.now();
          bumpMutationGeneration();
          tombstoneChatIds([convId]);
          unpinLocalConversations([convId]);
          setConversations((prev) => {
            const next = prev.filter((c) => c.id !== convId);
            conversationsRef.current = next;
            try {
              localStorage.setItem('corben_cached_convs_v1', JSON.stringify(next));
            } catch {
              // ignore
            }
            return next;
          });
          setMessagesByConv((prev) => {
            if (!(convId in prev)) return prev;
            const next = {...prev};
            delete next[convId];
            return next;
          });
          saveLocalMessagesSync(convId, []);
          void removeConversationCache(convId);
          if (activeConvIdRef.current === convId || activeConvId === convId) {
            lockedActiveConvRef.current = null;
            activeConvIdRef.current = null;
            setActiveConvSnapshot(null);
            setActiveConvId(null);
          }
        }}
      />

      <ContactsModal
        open={showContacts}
        t={t}
        onClose={() => setShowContacts(false)}
        onStartChat={(u) => void startDirectWithUser(u)}
        onStartCall={(u, type) => void startCallWithUser(u, type)}
        onOpenPeople={() => setShowPeople(true)}
        onToggleContact={async (u) => {
          if (u.isContact) {
            setOptimisticContacts((prev) => prev.filter((item) => item.id !== u.id));
            await api.removeContact(u.id);
          } else {
            await api.addContact(u.id);
          }
        }}
        stories={visibleStories}
        optimisticContacts={optimisticContacts}
        onOpenProfile={setProfileViewer}
      />

      <CallHistoryModal
        open={showCallsHistory}
        lang={lang}
        isRtl={isRtl}
        t={t}
        onClose={() => {
          setShowCallsHistory(false);
          setMainSwipeTab('chats');
          setBottomTab('chats');
        }}
        onCall={(peer, type) => void startCallWithUser(peer, type)}
        onOpenProfile={setProfileViewer}
      />

      <SettingsModal
        open={showSettings}
        user={currentUser}
        theme={theme}
        lang={lang}
        isRtl={isRtl}
        t={t}
        onClose={closeSettings}
        onToggleTheme={toggleTheme}
        onUserUpdated={handleUserUpdated}
        onShareApp={handleShareApp}
        onLanguageChanged={handleLanguageChanged}
      />

      <ShareModal payload={sharePayload} onClose={() => setSharePayload(null)} t={t} />

      {profileViewer && (() => {
        const directConv = conversations.find(
          (c) => c.type === 'direct' && (c.peer?.id === profileViewer.id || c.memberIds.includes(profileViewer.id)),
        );
        return (
          <ProfileViewerSheet
            user={profileViewer}
            sharedMedia={profileMedia}
            lang={lang}
            t={t}
            onClose={() => setProfileViewer(null)}
            onMessage={() => { const user = profileViewer; setProfileViewer(null); void startDirectWithUser(user); }}
            onCall={(type) => { const user = profileViewer; setProfileViewer(null); void startCallWithUser(user, type); }}
            onBlockChanged={handleBlockChanged}
            onDeleteChat={directConv ? () => {
              setProfileViewer(null);
              setChatDeleteConfirmIds([directConv.id]);
            } : undefined}
          />
        );
      })()}

      {chatContextMenu && activeMenuConversation && (() => {
        const targetIds = selectedChatIds.length > 0 ? selectedChatIds : [activeMenuConversation.id];
        const targetHasUnread = selectedChatIds.length > 0 ? hasSelectedUnread : activeMenuConversation.unreadCount > 0;
        const targetAllPinned = selectedChatIds.length > 0 ? allSelectedPinned : Boolean(activeMenuConversation.pinned);
        const targetAllMuted = selectedChatIds.length > 0 ? allSelectedMuted : Boolean(activeMenuConversation.muted);
        const targetCount = targetIds.length;
        return (
          <div
            ref={chatMenuRef}
            role="menu"
            className={`corben-tg-menu fixed z-50 w-[228px] max-w-[calc(100vw-24px)] rounded-[20px] border border-black/[0.08] bg-white/95 p-1.5 text-[#141d3c] shadow-[0_16px_44px_rgba(16,24,52,0.22)] backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#1b2342]/95 dark:text-white ${
              isSwipeSelectingChats ? 'pointer-events-none opacity-85' : ''
            }`}
            style={{left: chatContextMenu.x, top: chatContextMenu.y, transformOrigin: chatContextMenu.origin}}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex flex-col gap-0.5">
              {targetHasUnread && (
                <button
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    const ids = [...targetIds];
                    closeChatContextMenu();
                    void runChatBulkAction('read', ids);
                  }}
                  className="corben-action-tap flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-[13.5px] font-semibold transition-colors hover:bg-[#141d3c]/[0.06] active:bg-[#141d3c]/[0.1] dark:hover:bg-white/[0.09] dark:active:bg-white/[0.14]"
                >
                  <CheckCheck size={17} strokeWidth={1.75} className="shrink-0 opacity-85" />
                  <span className="flex-1 text-start truncate">{isRtl ? 'تحديد كمقروء' : 'Mark as Read'}</span>
                </button>
              )}

              <button
                role="menuitem"
                type="button"
                onClick={() => {
                  const ids = [...targetIds];
                  const nextAction = targetAllPinned ? 'unpin' : 'pin';
                  closeChatContextMenu();
                  void runChatBulkAction(nextAction, ids);
                }}
                className="corben-action-tap flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-[13.5px] font-semibold transition-colors hover:bg-[#141d3c]/[0.06] active:bg-[#141d3c]/[0.1] dark:hover:bg-white/[0.09] dark:active:bg-white/[0.14]"
              >
                {targetAllPinned ? (
                  <PinOff size={17} strokeWidth={1.75} className="shrink-0 opacity-85" />
                ) : (
                  <Pin size={17} strokeWidth={1.75} className="shrink-0 opacity-85" />
                )}
                <span className="flex-1 text-start truncate">
                  {targetAllPinned
                    ? (isRtl ? 'إلغاء التثبيت' : 'Unpin')
                    : (isRtl ? 'تثبيت' : 'Pin')}
                </span>
              </button>

              <button
                role="menuitem"
                type="button"
                onClick={() => {
                  const ids = [...targetIds];
                  const nextAction = targetAllMuted ? 'unmute' : 'mute';
                  closeChatContextMenu();
                  void runChatBulkAction(nextAction, ids);
                }}
                className="corben-action-tap flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-[13.5px] font-semibold transition-colors hover:bg-[#141d3c]/[0.06] active:bg-[#141d3c]/[0.1] dark:hover:bg-white/[0.09] dark:active:bg-white/[0.14]"
              >
                {targetAllMuted ? (
                  <Bell size={17} strokeWidth={1.75} className="shrink-0 opacity-85" />
                ) : (
                  <BellOff size={17} strokeWidth={1.75} className="shrink-0 opacity-85" />
                )}
                <span className="flex-1 text-start truncate">
                  {targetAllMuted
                    ? (isRtl ? 'إلغاء الكتم' : 'Unmute')
                    : (isRtl ? 'كتم' : 'Mute')}
                </span>
              </button>

              {targetCount === 1 && (
                <button
                  role="menuitem"
                  type="button"
                  onClick={() => enterChatSelectionMode(activeMenuConversation.id)}
                  className="corben-action-tap flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-[13.5px] font-semibold transition-colors hover:bg-[#141d3c]/[0.06] active:bg-[#141d3c]/[0.1] dark:hover:bg-white/[0.09] dark:active:bg-white/[0.14]"
                >
                  <CheckCircle2 size={17} strokeWidth={1.75} className="shrink-0 opacity-85" />
                  <span className="flex-1 text-start truncate">{isRtl ? 'تحديد متعدد' : 'Select Multiple'}</span>
                </button>
              )}

              <div className="my-1 mx-2 h-px bg-black/[0.07] dark:bg-white/[0.1]" />

              <button
                role="menuitem"
                type="button"
                onClick={() => {
                  const ids = [...targetIds];
                  closeChatContextMenu();
                  setChatDeleteConfirmIds(ids);
                }}
                className="corben-action-tap flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-[13.5px] font-semibold text-rose-600 transition-colors hover:bg-rose-500/[0.09] active:bg-rose-500/[0.15] dark:text-rose-400 dark:hover:bg-rose-500/[0.14]"
              >
                <Trash2 size={17} strokeWidth={1.75} className="shrink-0" />
                <span className="flex-1 text-start truncate">
                  {targetCount > 1
                    ? (isRtl ? `حذف (${targetCount})` : `Delete (${targetCount})`)
                    : (isRtl ? 'حذف' : 'Delete')}
                </span>
              </button>
            </div>
          </div>
        );
      })()}

      {chatDeleteConfirmIds && chatDeleteConfirmIds.length > 0 && (() => {
        const targetConvs = conversations.filter((c) => chatDeleteConfirmIds.includes(c.id));
        const canDeleteForBoth = targetConvs.length > 0 && targetConvs.every(
          (c) => c.type === 'direct' || c.adminIds.includes(currentUser.id) || c.createdBy === currentUser.id,
        );
        const count = chatDeleteConfirmIds.length;
        return (
          <div
            ref={chatDeleteSwipe.backdropRef}
            className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4"
            onClick={() => setChatDeleteConfirmIds(null)}
            role="dialog"
            aria-modal="true"
            aria-label={isRtl ? 'تأكيد حذف المحادثة' : 'Confirm chat deletion'}
          >
            <div
              ref={chatDeleteSwipe.sheetRef}
              {...chatDeleteSwipe.handlers}
              className="corben-modal-panel w-full sm:max-w-sm flex flex-col rounded-t-[22px] sm:rounded-[22px] bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white shadow-2xl overflow-hidden pb-safe touch-pan-y will-change-transform"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mt-3 sm:hidden" />

              <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-white/10">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-rose-500/12 text-rose-600 dark:text-rose-400">
                    <Trash2 size={17} strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0 text-start">
                    <h3 className="text-[15px] font-bold truncate">
                      {isRtl
                        ? count === 1
                          ? 'حذف هذه المحادثة؟'
                          : count === 2
                            ? 'حذف محادثتين؟'
                            : `حذف ${count} محادثات؟`
                        : count === 1
                          ? 'Delete this chat?'
                          : `Delete ${count} chats?`}
                    </h3>
                    <p className="text-[11px] opacity-65 truncate">
                      {isRtl ? 'اختر نطاق الحذف' : 'Choose how to delete'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setChatDeleteConfirmIds(null)}
                  className="corben-action-tap w-10 h-10 shrink-0 flex items-center justify-center rounded-2xl border border-slate-200/80 bg-white/70 hover:bg-white dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10 transition"
                  aria-label={t.close}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 space-y-2.5">
                {canDeleteForBoth && (
                  <button
                    type="button"
                    onClick={() => void runChatBulkAction('delete_both', chatDeleteConfirmIds)}
                    className="corben-action-tap w-full min-h-[54px] px-3.5 py-2.5 rounded-[22px] bg-rose-500/12 hover:bg-rose-500/18 text-rose-600 dark:text-rose-400 flex items-center gap-3 text-start transition"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-rose-500/15">
                      <Trash2 size={17} strokeWidth={1.75} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold">
                        {isRtl ? 'حذف للطرفين' : 'Delete for both'}
                      </span>
                      <span className="block text-[11px] font-medium opacity-75 truncate">
                        {isRtl ? 'تُحذف المحادثة وجميع رسائلها نهائيًا للطرفين' : 'Permanently deletes chats and messages for both sides'}
                      </span>
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void runChatBulkAction('delete_me', chatDeleteConfirmIds)}
                  className="corben-action-tap w-full min-h-[54px] px-3.5 py-2.5 rounded-[22px] bg-white/85 hover:bg-white dark:bg-white/[0.06] dark:hover:bg-white/[0.1] border border-black/5 dark:border-white/10 text-rose-600 dark:text-rose-400 flex items-center gap-3 text-start transition"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-rose-500/10">
                    <Trash2 size={17} strokeWidth={1.75} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold">
                      {isRtl ? 'حذف لديّ فقط' : 'Delete for me'}
                    </span>
                    <span className="block text-[11px] font-medium opacity-70 truncate">
                      {isRtl ? 'تختفي من قائمة محادثاتك فقط' : 'Removes only from your chats list'}
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setChatDeleteConfirmIds(null)}
                  className="corben-action-tap w-full min-h-[48px] rounded-[22px] bg-[#141d3c]/[0.06] hover:bg-[#141d3c]/[0.1] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-sm font-bold transition"
                >
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      <ShareTargetModal
        shared={incomingShare}
        conversations={conversations}
        t={t}
        onClose={() => setIncomingShare(null)}
        onSendToConversation={async (convId, text) => {
          const conv = conversations.find((c) => c.id === convId);
          const recipientId = conv?.type === 'direct'
            ? (conv.peer?.id || conv.memberIds.find((id) => id !== currentUser?.id))
            : undefined;
          await api.sendMessage(convId, {
            text,
            ...(recipientId ? {recipientId, participantIds: conv?.memberIds} : {}),
          });
          if (conv) await openConversation(conv);
        }}
      />

      <CallsModal
        activeCall={activeCall}
        localStream={localStream}
        remoteStream={remoteStream}
        audioEnabled={audioEnabled}
        videoEnabled={videoEnabled}
        screenSharing={screenSharing}
        t={t}
        onAccept={() => void acceptCall()}
        onReject={rejectCall}
        onEnd={endCall}
        onToggleAudio={toggleAudio}
        onToggleVideo={toggleVideo}
        onToggleScreenShare={() => void toggleScreenShare()}
        onSwitchCamera={() => void switchCamera()}
        onOpenProfile={setProfileViewer}
      />

      <OfflineIndicator />
    </div>
  );
}

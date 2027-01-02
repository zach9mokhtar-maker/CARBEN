import nodemailer from 'nodemailer';
import express from 'express';

import http from 'http';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {WebSocketServer, WebSocket} from 'ws';
import type {Request, Response, NextFunction} from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const DATA_DIR = path.resolve('/tmp', 'data');

const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB exact limit
const MAX_STORY_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB direct Supabase upload limit
const SUPABASE_STORAGE_BUCKET = process.env.SUPABASE_STORAGE_BUCKET || 'stories';

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, {recursive: true});
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, {recursive: true});

const ALLOWED_UPLOAD_TYPES: Record<string, {ext: string; inlineSafe: boolean}> = {
  'image/png': {ext: '.png', inlineSafe: true},
  'image/jpeg': {ext: '.jpg', inlineSafe: true},
  'image/webp': {ext: '.webp', inlineSafe: true},
  'image/gif': {ext: '.gif', inlineSafe: true},
  'application/pdf': {ext: '.pdf', inlineSafe: false},
  'text/plain': {ext: '.txt', inlineSafe: false},
  'application/zip': {ext: '.zip', inlineSafe: false},
  'application/x-zip-compressed': {ext: '.zip', inlineSafe: false},
  'application/msword': {ext: '.doc', inlineSafe: false},
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {ext: '.docx', inlineSafe: false},
  'application/vnd.ms-excel': {ext: '.xls', inlineSafe: false},
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {ext: '.xlsx', inlineSafe: false},
  'audio/mpeg': {ext: '.mp3', inlineSafe: false},
  'audio/mp4': {ext: '.m4a', inlineSafe: true},
  'audio/x-m4a': {ext: '.m4a', inlineSafe: true},
  'audio/aac': {ext: '.aac', inlineSafe: true},
  'audio/3gpp': {ext: '.3gp', inlineSafe: true},
  'audio/webm': {ext: '.webm', inlineSafe: true},
  'audio/ogg': {ext: '.ogg', inlineSafe: false},
  'audio/wav': {ext: '.wav', inlineSafe: false},
  'video/mp4': {ext: '.mp4', inlineSafe: false},
  'video/webm': {ext: '.webm', inlineSafe: false},
  'video/quicktime': {ext: '.mov', inlineSafe: false},
};

type AuthMethod = 'phone' | 'email';
type ConversationType = 'direct' | 'group';
type CallType = 'audio' | 'video';
type CallStatus = 'ringing' | 'active' | 'completed' | 'missed' | 'rejected' | 'cancelled';
type CallLogStatus = 'completed' | 'missed' | 'declined';

interface SyncedPhoneContact {
  name: string;
  phone: string;
  addedAt: number;
}

interface StoredFriendRequest {
  id: string;
  fromUserId: string;
  toUserId: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: number;
  respondedAt?: number;
}

interface StoredUser {
  id: string;
  identifier: string; // normalized email or E.164-like phone (+2010...)
  authMethod: AuthMethod;
  phoneCode?: string;
  displayName: string;
  username?: string;
  bio: string;
  avatarColor: string;
  avatarUrl?: string;
  language: string;
  passwordSalt: string;
  passwordHash: string;
  createdAt: number;
  lastSeen: number;
  contactIds: string[];
  syncedContacts?: SyncedPhoneContact[];
  blockedIds?: string[];
  showLastSeen?: boolean;
  showOnline?: boolean;
  showPhoneNumber?: boolean;
  onlyFriendsCanMessage?: boolean;
  presenceStatus?: 'available' | 'away' | 'dnd' | 'busy';
}

interface StoredAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  url: string;
  kind: 'image' | 'video' | 'audio' | 'file';
}

interface StoredMessage {
  id: string;
  conversationId: string;
  senderId: string;
  text: string;
  attachment?: StoredAttachment;
  replyToId?: string;
  readBy: string[];
  createdAt: number;
  type?: 'audio';
  deleted?: boolean;
  deletedForOthers?: boolean;
  editedAt?: number;
  deletedForUserIds?: string[];
  callId?: string;
  callType?: CallType;
  callStatus?: CallLogStatus;
  durationSeconds?: number;
  system?: boolean;
}

interface StoredStory {
  id: string;
  clientId?: string;
  userId: string;
  ownerId?: string;
  text: string;
  attachment?: StoredAttachment;
  audioAttachment?: StoredAttachment;
  createdAt: number;
  expiresAt: number;
  viewerIds: string[];
  viewerTimestamps?: Record<string, number>;
  background?: string;
  fontStyle?: 'sans' | 'serif';
  scale?: number;
  fit?: 'contain' | 'cover';
}

interface ConversationUserPrefs {
  pinned?: boolean;
  muted?: boolean;
  markedUnread?: boolean;
  hiddenAt?: number;
  updatedAt: number;
}

interface StoredConversation {
  id: string;
  type: ConversationType;
  name: string;
  description: string;
  avatarColor: string;
  memberIds: string[];
  adminIds: string[];
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
  deletedAt?: number;
  hiddenForUsers?: Record<string, number>;
  userPrefs?: Record<string, ConversationUserPrefs>;
}

interface StoredCall {
  id: string;
  conversationId: string;
  callerId: string;
  calleeId: string;
  type: CallType;
  status: CallStatus;
  startedAt: number;
  answeredAt?: number;
  endedAt?: number;
  durationSec: number;
}


interface StoreData {
  stateVersion?: number;
  users: StoredUser[];
  conversations: StoredConversation[];
  messages: StoredMessage[];
  calls: StoredCall[];
  stories?: StoredStory[];
  deletedStoryIds?: string[];
  deletedMessageIds?: string[];
  deletedConversationIds?: string[];
  deletedMessagesByUser?: Record<string, string[]>;
  deletedConversationsByUser?: Record<string, string[]>;
  resolvedFriendRequestKeys?: string[];
  friendRequests?: StoredFriendRequest[];
  uploads: Record<string, {name: string; mimeType: string; size: number; ownerId: string; fileName: string; url?: string; storagePath?: string}>;
  callSignals?: Array<{id: string; toUserId: string; event: Record<string, unknown>; createdAt: number}>;
}


interface AuthedRequest extends Request {
  userId?: string;
}

const DEFAULT_STORE: StoreData = {
  stateVersion: 0,
  users: [],
  conversations: [],
  messages: [],
  calls: [],
  stories: [],
  deletedStoryIds: [],
  deletedMessageIds: [],
  deletedConversationIds: [],
  deletedMessagesByUser: {},
  deletedConversationsByUser: {},
  resolvedFriendRequestKeys: [],
  friendRequests: [],
  uploads: {},
};

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_KEY || '';

let store: StoreData = structuredClone(DEFAULT_STORE);
let isDirty = false;
let saveInProgress: Promise<void> | null = null;

function mergeById<T extends {id: string}>(base: T[], incoming: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of base) map.set(item.id, item);
  for (const item of incoming) map.set(item.id, item);
  return Array.from(map.values());
}

function mergeStoredUsers(base: StoredUser[], incoming: StoredUser[]): StoredUser[] {
  const map = new Map<string, StoredUser>();
  for (const u of base) map.set(u.id, u);
  for (const next of incoming) {
    const prev = map.get(next.id);
    if (!prev) {
      map.set(next.id, next);
      continue;
    }
    const contactIds = Array.from(new Set([...(prev.contactIds || []), ...(next.contactIds || [])]));
    const blockedIds = Array.from(new Set([...(prev.blockedIds || []), ...(next.blockedIds || [])]));
    map.set(next.id, {
      ...prev,
      ...next,
      contactIds,
      blockedIds: blockedIds.length > 0 ? blockedIds : prev.blockedIds,
      lastSeen: Math.max(prev.lastSeen || 0, next.lastSeen || 0),
    });
  }
  return Array.from(map.values());
}

function getFriendRequestTombstoneKeys(
  req: Pick<StoredFriendRequest, 'id' | 'fromUserId' | 'toUserId' | 'createdAt'>,
): string[] {
  return [
    req.id,
    `id:${req.id}`,
    `pair:${req.fromUserId}->${req.toUserId}:${req.createdAt}`,
  ];
}

function isFriendRequestTombstoned(
  req: Pick<StoredFriendRequest, 'id' | 'fromUserId' | 'toUserId' | 'createdAt'>,
  resolvedKeySet: Set<string>,
): boolean {
  if (resolvedKeySet.size === 0) return false;
  return (
    resolvedKeySet.has(req.id) ||
    resolvedKeySet.has(`id:${req.id}`) ||
    resolvedKeySet.has(`pair:${req.fromUserId}->${req.toUserId}:${req.createdAt}`)
  );
}

function recordResolvedFriendRequestKeys(
  requests: Array<Pick<StoredFriendRequest, 'id' | 'fromUserId' | 'toUserId' | 'createdAt'>>,
): void {
  const keys = requests.flatMap((r) => getFriendRequestTombstoneKeys(r));
  if (keys.length === 0) return;
  store.resolvedFriendRequestKeys = mergeIdLists(store.resolvedFriendRequestKeys, keys).slice(-5000);
}

function filterFriendRequestsAgainstTombstones(
  requests: StoredFriendRequest[],
  resolvedFriendRequestKeys?: string[],
): StoredFriendRequest[] {
  const resolvedKeySet = new Set(resolvedFriendRequestKeys || []);
  if (resolvedKeySet.size === 0) return requests;
  return requests.filter((req) => {
    const isPending = !req.status || req.status === 'pending';
    if (isPending && isFriendRequestTombstoned(req, resolvedKeySet)) {
      return false;
    }
    return true;
  });
}

function mergeStoredFriendRequests(
  base: StoredFriendRequest[],
  incoming: StoredFriendRequest[],
  resolvedKeySet?: Set<string>,
): StoredFriendRequest[] {
  const map = new Map<string, StoredFriendRequest>();
  for (const req of base) map.set(req.id, req);
  for (const next of incoming) {
    const prev = map.get(next.id);
    if (!prev) {
      map.set(next.id, next);
      continue;
    }
    const prevResolved = Boolean(prev.status && prev.status !== 'pending');
    const nextResolved = Boolean(next.status && next.status !== 'pending');
    if (prevResolved && !nextResolved) {
      continue;
    }
    if (!prevResolved && nextResolved) {
      map.set(next.id, next);
      continue;
    }
    if ((next.respondedAt || next.createdAt) >= (prev.respondedAt || prev.createdAt)) {
      map.set(next.id, next);
    }
  }
  const merged = Array.from(map.values());
  if (!resolvedKeySet || resolvedKeySet.size === 0) return merged;
  return merged.filter((req) => {
    const isPending = !req.status || req.status === 'pending';
    return !(isPending && isFriendRequestTombstoned(req, resolvedKeySet));
  });
}

function mergeStoredMessages(base: StoredMessage[], incoming: StoredMessage[]): StoredMessage[] {
  const map = new Map<string, StoredMessage>();
  for (const msg of base) {
    map.set(msg.id, msg);
  }
  for (const next of incoming) {
    const prev = map.get(next.id);
    if (!prev) {
      map.set(next.id, next);
      continue;
    }
    const isDeleted = Boolean(prev.deleted || next.deleted);
    const isDeletedForOthers = Boolean(prev.deletedForOthers || next.deletedForOthers);
    const deletedForUserIds = Array.from(
      new Set([...(prev.deletedForUserIds || []), ...(next.deletedForUserIds || [])]),
    );
    const readBy = Array.from(new Set([...(prev.readBy || []), ...(next.readBy || [])]));
    const usePrevEdit = (prev.editedAt || 0) > (next.editedAt || 0);
    const winner = usePrevEdit ? prev : next;
    map.set(next.id, {
      ...winner,
      text: isDeleted ? '' : winner.text,
      attachment: isDeleted ? undefined : winner.attachment,
      deleted: isDeleted ? true : undefined,
      deletedForOthers: isDeletedForOthers ? true : undefined,
      deletedForUserIds: deletedForUserIds.length > 0 ? deletedForUserIds : undefined,
      readBy,
      editedAt: Math.max(prev.editedAt || 0, next.editedAt || 0) || undefined,
    });
  }
  return Array.from(map.values()).sort((a, b) => a.createdAt - b.createdAt);
}

function mergeStoredConversations(base: StoredConversation[], incoming: StoredConversation[]): StoredConversation[] {
  const map = new Map<string, StoredConversation>();
  for (const conv of base) {
    map.set(conv.id, conv);
  }
  for (const next of incoming) {
    const prev = map.get(next.id);
    if (!prev) {
      map.set(next.id, next);
      continue;
    }
    const isDeleted = Boolean(prev.deleted || next.deleted);
    const mergedPrefs: Record<string, ConversationUserPrefs> = {};
    const prefKeys = new Set([
      ...Object.keys(prev.userPrefs || {}),
      ...Object.keys(next.userPrefs || {}),
    ]);
    for (const key of prefKeys) {
      const a = prev.userPrefs?.[key];
      const b = next.userPrefs?.[key];
      if (a && b) {
        mergedPrefs[key] = b.updatedAt >= a.updatedAt ? b : a;
      } else if (a || b) {
        mergedPrefs[key] = (a || b)!;
      }
    }
    const winner = next.updatedAt >= prev.updatedAt ? next : prev;
    const mergedHidden: Record<string, number> = {};
    const hiddenKeys = new Set([
      ...Object.keys(prev.hiddenForUsers || {}),
      ...Object.keys(next.hiddenForUsers || {}),
    ]);
    for (const key of hiddenKeys) {
      const winnerHidden = winner.hiddenForUsers?.[key];
      const pref = mergedPrefs[key];
      if (pref && !pref.hiddenAt && pref.updatedAt >= Math.max(prev.hiddenForUsers?.[key] || 0, next.hiddenForUsers?.[key] || 0)) {
        continue;
      }
      if (typeof winnerHidden === 'number' && winnerHidden > 0) {
        mergedHidden[key] = winnerHidden;
      }
    }
    map.set(next.id, {
      ...winner,
      updatedAt: Math.max(prev.updatedAt, next.updatedAt),
      deleted: isDeleted ? true : undefined,
      deletedAt: isDeleted ? Math.max(prev.deletedAt || 0, next.deletedAt || 0) || Date.now() : undefined,
      hiddenForUsers: Object.keys(mergedHidden).length > 0 ? mergedHidden : undefined,
      userPrefs: Object.keys(mergedPrefs).length > 0 ? mergedPrefs : undefined,
    });
  }
  return Array.from(map.values());
}

function mergeDeletedStoryIds(...ids: Array<string[] | undefined>): string[] {
  return [...new Set(ids.flatMap((list) => list || []))];
}

function mergeIdLists(...ids: Array<string[] | undefined>): string[] {
  return [...new Set(ids.flatMap((list) => list || []))];
}

function mergePerUserIdLists(
  base?: Record<string, string[]>,
  incoming?: Record<string, string[]>,
): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  const keys = new Set([...Object.keys(base || {}), ...Object.keys(incoming || {})]);
  for (const key of keys) {
    result[key] = mergeIdLists(base?.[key], incoming?.[key]);
  }
  return result;
}

function addUserTombstone(map: Record<string, string[]> | undefined, userId: string, id: string): Record<string, string[]> {
  const next = map ? {...map} : {};
  const list = next[userId] || [];
  if (!list.includes(id)) {
    next[userId] = [...list, id].slice(-5000);
  }
  return next;
}

function removeUserTombstone(map: Record<string, string[]> | undefined, userId: string, id: string): void {
  if (!map?.[userId]) return;
  const filtered = map[userId].filter((item) => item !== id);
  if (filtered.length > 0) map[userId] = filtered;
  else delete map[userId];
}

function withoutDeletedStories(stories: StoredStory[], deletedStoryIds: string[]): StoredStory[] {
  const deleted = new Set(deletedStoryIds);
  return stories.filter((story) => !deleted.has(String(story.id)));
}

function applyTombstonesToStore(target: StoreData): StoreData {
  const deletedStoryIds = mergeDeletedStoryIds(target.deletedStoryIds).slice(-5000);
  const deletedMessageIds = mergeIdLists(target.deletedMessageIds).slice(-5000);
  const deletedConversationIds = mergeIdLists(target.deletedConversationIds).slice(-5000);
  const resolvedFriendRequestKeys = mergeIdLists(target.resolvedFriendRequestKeys).slice(-5000);
  const deletedConvSet = new Set(deletedConversationIds);
  const deletedMsgSet = new Set(deletedMessageIds);
  const resolvedReqKeySet = new Set(resolvedFriendRequestKeys);
  const now = Date.now();
  return {
    ...target,
    stateVersion: Math.max(0, Number(target.stateVersion) || 0),
    conversations: target.conversations.filter((conv) => !deletedConvSet.has(conv.id) && !conv.deleted),
    messages: target.messages.filter(
      (msg) => !deletedConvSet.has(msg.conversationId) && !deletedMsgSet.has(msg.id) && !msg.deleted,
    ),
    stories: withoutDeletedStories(
      (target.stories || []).filter((story) => story.expiresAt > now),
      deletedStoryIds,
    ),
    deletedStoryIds,
    deletedMessageIds,
    deletedConversationIds,
    deletedMessagesByUser: target.deletedMessagesByUser || {},
    deletedConversationsByUser: target.deletedConversationsByUser || {},
    resolvedFriendRequestKeys,
    friendRequests: filterFriendRequestsAgainstTombstones(target.friendRequests || [], Array.from(resolvedReqKeySet)),
    callSignals: (target.callSignals || []).filter((signal) => signal.createdAt > now - 60_000),
  };
}

function reconcileStoreWithCloud(base: StoreData, incoming: StoreData): StoreData {
  const deletedStoryIds = mergeDeletedStoryIds(base.deletedStoryIds, incoming.deletedStoryIds).slice(-5000);
  const deletedMessageIds = mergeIdLists(base.deletedMessageIds, incoming.deletedMessageIds).slice(-5000);
  const deletedConversationIds = mergeIdLists(base.deletedConversationIds, incoming.deletedConversationIds).slice(-5000);
  const deletedMessagesByUser = mergePerUserIdLists(base.deletedMessagesByUser, incoming.deletedMessagesByUser);
  const deletedConversationsByUser = mergePerUserIdLists(base.deletedConversationsByUser, incoming.deletedConversationsByUser);
  const resolvedFriendRequestKeys = mergeIdLists(base.resolvedFriendRequestKeys, incoming.resolvedFriendRequestKeys).slice(-5000);
  const deletedConvSet = new Set(deletedConversationIds);
  const deletedMsgSet = new Set(deletedMessageIds);
  const resolvedReqKeySet = new Set(resolvedFriendRequestKeys);
  const now = Date.now();

  const mergedConversations = mergeStoredConversations(base.conversations, incoming.conversations).filter(
    (conv) => !deletedConvSet.has(conv.id) && !conv.deleted,
  );
  const mergedMessages = mergeStoredMessages(base.messages, incoming.messages).filter(
    (msg) => !deletedConvSet.has(msg.conversationId) && !deletedMsgSet.has(msg.id) && !msg.deleted,
  );
  const mergedFriendRequests = mergeStoredFriendRequests(
    base.friendRequests || [],
    incoming.friendRequests || [],
    resolvedReqKeySet,
  );

  return {
    stateVersion: Math.max(Number(base.stateVersion) || 0, Number(incoming.stateVersion) || 0),
    users: mergeStoredUsers(base.users, incoming.users),
    conversations: mergedConversations,
    messages: mergedMessages,
    calls: mergeById(base.calls, incoming.calls),
    stories: withoutDeletedStories(
      mergeById(base.stories || [], incoming.stories || []).filter((story) => story.expiresAt > now),
      deletedStoryIds,
    ),
    deletedStoryIds,
    deletedMessageIds,
    deletedConversationIds,
    deletedMessagesByUser,
    deletedConversationsByUser,
    resolvedFriendRequestKeys,
    friendRequests: mergedFriendRequests,
    uploads: {...base.uploads, ...incoming.uploads},
    callSignals: mergeById(base.callSignals || [], incoming.callSignals || []).filter(
      (signal) => signal.createdAt > now - 60_000,
    ),
  };
}

function parsePerUserIdMap(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (Array.isArray(value)) {
      result[key] = value.filter((id): id is string => typeof id === 'string');
    }
  }
  return result;
}

async function fetchLatestCloudStore(): Promise<StoreData | null> {
  if (!SUPABASE_URL || !SUPABASE_KEY) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/app_store?id=eq.main&select=data`, {
      cache: 'no-store',
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{data: Partial<StoreData>}>;
    if (rows.length > 0 && rows[0].data) {
      const parsed = rows[0].data;
      return applyTombstonesToStore({
        stateVersion: typeof parsed.stateVersion === 'number' && Number.isFinite(parsed.stateVersion)
          ? Math.max(0, Math.floor(parsed.stateVersion))
          : 0,
        users: Array.isArray(parsed.users) ? parsed.users : [],
        conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
        messages: Array.isArray(parsed.messages) ? parsed.messages : [],
        calls: Array.isArray(parsed.calls) ? parsed.calls : [],
        stories: Array.isArray(parsed.stories) ? parsed.stories : [],
        deletedStoryIds: Array.isArray(parsed.deletedStoryIds)
          ? parsed.deletedStoryIds.filter((id): id is string => typeof id === 'string')
          : [],
        deletedMessageIds: Array.isArray(parsed.deletedMessageIds)
          ? parsed.deletedMessageIds.filter((id): id is string => typeof id === 'string')
          : [],
        deletedConversationIds: Array.isArray(parsed.deletedConversationIds)
          ? parsed.deletedConversationIds.filter((id): id is string => typeof id === 'string')
          : [],
        deletedMessagesByUser: parsePerUserIdMap(parsed.deletedMessagesByUser),
        deletedConversationsByUser: parsePerUserIdMap(parsed.deletedConversationsByUser),
        resolvedFriendRequestKeys: Array.isArray(parsed.resolvedFriendRequestKeys)
          ? parsed.resolvedFriendRequestKeys.filter((id): id is string => typeof id === 'string')
          : [],
        friendRequests: Array.isArray(parsed.friendRequests) ? parsed.friendRequests : [],
        uploads: parsed.uploads && typeof parsed.uploads === 'object' ? parsed.uploads : {},
        callSignals: Array.isArray(parsed.callSignals) ? parsed.callSignals : [],
      });
    }
    return structuredClone(DEFAULT_STORE);
  } catch (err) {
    console.error('Supabase fetch error:', err);
    return null;
  }
}

let isLoaded = false;
let lastCloudSyncAt = 0;
let syncInProgress: Promise<void> | null = null;
let ensureLoadInProgress: Promise<void> | null = null;
let needsImmediateFlush = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
const READ_CLOUD_SYNC_TTL_MS = 5_000;
const DEBOUNCED_SAVE_DELAY_MS = 3_000;

async function syncFromSupabase(force = false, ttlMs = READ_CLOUD_SYNC_TTL_MS) {
  if (isDirty || saveInProgress) return;
  if (!SUPABASE_URL || !SUPABASE_KEY) return;
  if (!force && isLoaded && Date.now() - lastCloudSyncAt < ttlMs) {
    return;
  }
  if (syncInProgress) {
    await syncInProgress;
    return;
  }
  syncInProgress = (async () => {
    const cloud = await fetchLatestCloudStore();
    if (cloud && !isDirty && !saveInProgress) {
      store = reconcileStoreWithCloud(cloud, {
        ...store,
        // Respect cloud as authoritative when local is clean and cloud version is newer
        conversations: (cloud.stateVersion || 0) >= (store.stateVersion || 0) ? cloud.conversations : store.conversations,
        messages: (cloud.stateVersion || 0) >= (store.stateVersion || 0) ? cloud.messages : store.messages,
        friendRequests: (cloud.stateVersion || 0) >= (store.stateVersion || 0) ? cloud.friendRequests : store.friendRequests,
      });
      isLoaded = true;
      lastCloudSyncAt = Date.now();
      searchSnapshotCache = {
        users: store.users,
        friendRequests: store.friendRequests || [],
        resolvedFriendRequestKeys: store.resolvedFriendRequestKeys || [],
      };
      lastSearchSnapshotAt = lastCloudSyncAt;
    }
  })();
  try {
    await syncInProgress;
  } finally {
    syncInProgress = null;
  }
}

let lastSearchSnapshotAt = 0;
let searchSnapshotCache: {
  users: StoredUser[];
  friendRequests: StoredFriendRequest[];
  resolvedFriendRequestKeys: string[];
} | null = null;
const SEARCH_SNAPSHOT_TTL_MS = 15_000;

async function fetchSearchSnapshotFromSupabase(force = false): Promise<{
  users: StoredUser[];
  friendRequests: StoredFriendRequest[];
  resolvedFriendRequestKeys: string[];
} | null> {
  if (!SUPABASE_URL || !SUPABASE_KEY) return null;
  if (!force && searchSnapshotCache && Date.now() - lastSearchSnapshotAt < SEARCH_SNAPSHOT_TTL_MS) {
    return searchSnapshotCache;
  }
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/app_store?id=eq.main&select=users:data->users,friendRequests:data->friendRequests,resolvedFriendRequestKeys:data->resolvedFriendRequestKeys`,
      {
        cache: 'no-store',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
      },
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{
      users?: StoredUser[] | null;
      friendRequests?: StoredFriendRequest[] | null;
      resolvedFriendRequestKeys?: string[] | null;
    }>;
    if (rows.length === 0) return {users: [], friendRequests: [], resolvedFriendRequestKeys: []};
    const snapshot = {
      users: Array.isArray(rows[0].users) ? rows[0].users : [],
      friendRequests: Array.isArray(rows[0].friendRequests) ? rows[0].friendRequests : [],
      resolvedFriendRequestKeys: Array.isArray(rows[0].resolvedFriendRequestKeys)
        ? rows[0].resolvedFriendRequestKeys.filter((id): id is string => typeof id === 'string')
        : [],
    };
    searchSnapshotCache = snapshot;
    lastSearchSnapshotAt = Date.now();
    return snapshot;
  } catch (err) {
    console.error('Supabase lightweight search fetch error:', err);
    return null;
  }
}

async function ensureLoadedFromSupabase(force = false): Promise<void> {
  if (saveInProgress) {
    await saveInProgress;
  }
  if (!SUPABASE_URL || !SUPABASE_KEY) return;
  if (!force && isLoaded && Date.now() - lastCloudSyncAt < READ_CLOUD_SYNC_TTL_MS) {
    return;
  }
  if (ensureLoadInProgress) {
    await ensureLoadInProgress;
    return;
  }
  ensureLoadInProgress = (async () => {
    const cloud = await fetchLatestCloudStore();
    if (!cloud) return;
    store = reconcileStoreWithCloud(cloud, store);
    isLoaded = true;
    lastCloudSyncAt = Date.now();
    searchSnapshotCache = {
      users: store.users,
      friendRequests: store.friendRequests || [],
      resolvedFriendRequestKeys: store.resolvedFriendRequestKeys || [],
    };
    lastSearchSnapshotAt = lastCloudSyncAt;
  })();
  try {
    await ensureLoadInProgress;
  } finally {
    ensureLoadInProgress = null;
  }
}

async function ensureLoaded(): Promise<void> {
  await flushSaveToSupabase();
  if (!SUPABASE_URL || !SUPABASE_KEY) return;
  const cloud = await fetchLatestCloudStore();
  if (!cloud) throw new Error('Could not load the latest story state');
  store = reconcileStoreWithCloud(cloud, {
    ...store,
    conversations: cloud.conversations,
    messages: cloud.messages,
    friendRequests: cloud.friendRequests,
  });
  isLoaded = true;
  lastCloudSyncAt = Date.now();
}

function scheduleSaveToSupabase(delayMs = DEBOUNCED_SAVE_DELAY_MS) {
  isDirty = true;
  if (!SUPABASE_URL || !SUPABASE_KEY) return;
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (!isDirty) return;
    void flushSaveToSupabase().catch((err) => {
      console.error('Debounced Supabase save failed:', err);
    });
  }, delayMs);
  if (typeof saveTimer.unref === 'function') {
    saveTimer.unref();
  }
}

function scheduleSave(immediate = false) {
  if (immediate) {
    isDirty = true;
    needsImmediateFlush = true;
    return;
  }
  scheduleSaveToSupabase();
}

async function flushSaveToSupabase(): Promise<void> {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (saveInProgress) {
    await saveInProgress;
    if (isDirty) await flushSaveToSupabase();
    return;
  }
  if (!isDirty || !SUPABASE_URL || !SUPABASE_KEY) {
    needsImmediateFlush = false;
    return;
  }
  isDirty = false;
  needsImmediateFlush = false;

  saveInProgress = (async () => {
    const latestCloud = await fetchLatestCloudStore();
    if (latestCloud) {
      store = reconcileStoreWithCloud(latestCloud, store);
    } else {
      store = applyTombstonesToStore(store);
    }
    store.stateVersion = Math.max(Number(latestCloud?.stateVersion) || 0, Number(store.stateVersion) || 0) + 1;

    let lastError: Error | null = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/app_store`, {
          method: 'POST',
          headers: {
            apikey: SUPABASE_KEY,
            Authorization: `Bearer ${SUPABASE_KEY}`,
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates',
          },
          body: JSON.stringify({id: 'main', data: store}),
        });
        if (res.ok) {
          isLoaded = true;
          lastCloudSyncAt = Date.now();
          searchSnapshotCache = {
            users: store.users,
            friendRequests: store.friendRequests || [],
            resolvedFriendRequestKeys: store.resolvedFriendRequestKeys || [],
          };
          lastSearchSnapshotAt = lastCloudSyncAt;
          return;
        }
        lastError = new Error(`Supabase save failed with HTTP ${res.status}`);
        console.error(`Supabase save attempt ${attempt} failed:`, lastError.message);
      } catch (err) {
        console.error(`Supabase save attempt ${attempt} failed:`, err);
        lastError = err instanceof Error ? err : new Error('Supabase save failed');
      }
    }
    isDirty = true;
    throw lastError || new Error('Supabase save failed');
  })();

  try {
    await saveInProgress;
  } finally {
    saveInProgress = null;
  }
  if (isDirty) {
    if (needsImmediateFlush) {
      await flushSaveToSupabase();
    } else {
      scheduleSaveToSupabase();
    }
  }
}

async function persistChanges(res: Response): Promise<boolean> {
  try {
    await flushSaveToSupabase();
    return true;
  } catch (err) {
    console.error('Could not persist request changes:', err);
    res.status(503).json({error: 'Could not persist changes. Please retry.'});
    return false;
  }
}

        




function hashPassword(password: string, salt?: string): {salt: string; hash: string} {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return {salt: actualSalt, hash: derived};
}

function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function signToken(userId: string): string {
  const payload = Buffer.from(JSON.stringify({sub: userId, iat: Date.now(), exp: Date.now() + 1000 * 60 * 60 * 24 * 30})).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token: string): string | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payload, sig] = parts;
    const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {sub?: string; exp?: number};
    if (!decoded.sub || typeof decoded.exp !== 'number' || decoded.exp < Date.now()) return null;
    return decoded.sub;
  } catch {
    return null;
  }
}

function normalizeIdentifier(raw: string, method: AuthMethod, phoneCode?: string): string {
  const trimmed = raw.trim();
  if (method === 'email') {
    return trimmed.toLowerCase();
  }
  const digits = trimmed.replace(/[^\d]/g, '');
  const code = (phoneCode || '+20').replace(/[^\d+]/g, '');
  const normalizedCode = code.startsWith('+') ? code : `+${code}`;
  if (trimmed.startsWith('+')) {
    return `+${digits}`;
  }
  return `${normalizedCode}${digits.replace(/^0+/, '')}`;
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 160;
}

function isValidPhone(phone: string): boolean {
  return /^\+\d{7,16}$/.test(phone);
}

const AVATAR_PALETTE = ['#a79df0', '#6366f1', '#22a094', '#eb8a34', '#34c759', '#3b82f6', '#ec4899', '#64748b'];

// Active WebSocket connections per user
const socketsByUser = new Map<string, Set<WebSocket>>();
const userBySocket = new Map<WebSocket, string>();

function isUserOnline(userId: string): boolean {
  const set = socketsByUser.get(userId);
  const user = store.users.find((item) => item.id === userId);
  return (!!set && set.size > 0) || Boolean(user && Date.now() - user.lastSeen <= 15_000);
}

function sendToUser(userId: string, event: unknown) {
  const set = socketsByUser.get(userId);
  if (!set) return;
  const raw = JSON.stringify(event);
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(raw);
    }
  }
}

function broadcastToUsers(userIds: string[], event: unknown, excludeUserId?: string) {
  const unique = new Set(userIds);
  for (const uid of unique) {
    if (excludeUserId && uid === excludeUserId) continue;
    sendToUser(uid, event);
  }
}

function normalizeSearchText(raw: string): string {
  return raw
    .trim()
    .replace(/^@+/, '')
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function sanitizeUser(u: StoredUser, viewerId?: string) {
  const showPhoneNumber = u.showPhoneNumber === true;
  const isSelf = Boolean(viewerId && u.id === viewerId);
  const canSeePhone = isSelf || showPhoneNumber;
  const isPhoneAuth = u.authMethod === 'phone';
  return {
    id: u.id,
    identifier: isPhoneAuth ? (canSeePhone ? u.identifier : '') : u.identifier,
    phone: isPhoneAuth && canSeePhone ? u.identifier : '',
    authMethod: u.authMethod,
    displayName: u.displayName,
    username: u.username || `user${u.id.replace(/-/g, '').slice(0, 12)}`,
    bio: u.bio,
    avatarColor: u.avatarColor,
    avatarUrl: u.avatarUrl,
    language: u.language,
    online: u.showOnline !== false && isUserOnline(u.id),
    lastSeen: u.showLastSeen === false ? 0 : u.lastSeen,
    createdAt: u.createdAt,
    showLastSeen: u.showLastSeen !== false,
    showOnline: u.showOnline !== false,
    showPhoneNumber,
    onlyFriendsCanMessage: u.onlyFriendsCanMessage === true,
    presenceStatus: u.presenceStatus || 'available',
  };
}

function toPublicUser(u: StoredUser, viewerId?: string) {
  return sanitizeUser(u, viewerId);
}

function usersBlockEachOther(firstId: string, secondId: string): boolean {
  const first = store.users.find((item) => item.id === firstId);
  const second = store.users.find((item) => item.id === secondId);
  return Boolean(first?.blockedIds?.includes(secondId) || second?.blockedIds?.includes(firstId));
}

function normalizePhoneForSync(raw: string, fallbackCode = '+20'): string | null {
  const trimmed = raw.trim().replace(/[\s\-().]/g, '');
  if (!trimmed) return null;
  if (trimmed.startsWith('+')) {
    const digits = trimmed.slice(1).replace(/\D/g, '');
    return digits.length >= 7 && digits.length <= 16 ? `+${digits}` : null;
  }
  if (trimmed.startsWith('00')) {
    const digits = trimmed.slice(2).replace(/\D/g, '');
    return digits.length >= 7 && digits.length <= 16 ? `+${digits}` : null;
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 16) return null;
  const code = (fallbackCode || '+20').replace(/[^\d+]/g, '');
  const normCode = code.startsWith('+') ? code : `+${code}`;
  return `${normCode}${digits.replace(/^0+/, '')}`;
}

function phoneNumbersMatch(contactPhone: string, userIdentifier: string): boolean {
  const a = contactPhone.replace(/\D/g, '');
  const b = userIdentifier.replace(/\D/g, '');
  if (a.length < 7 || b.length < 7) return false;
  if (a === b) return true;
  if (a.length >= 9 && b.length >= 9) {
    return a.slice(-10) === b.slice(-10);
  }
  return false;
}

function getSyncedContactForUser(owner: StoredUser, target: StoredUser): SyncedPhoneContact | undefined {
  if (target.authMethod !== 'phone' || !owner.syncedContacts?.length) return undefined;
  return owner.syncedContacts.find((entry) => phoneNumbersMatch(entry.phone, target.identifier));
}

function getVisibleKnownIds(owner: StoredUser): Set<string> {
  const ids = new Set<string>(owner.contactIds || []);
  if (owner.syncedContacts?.length) {
    for (const candidate of store.users) {
      if (candidate.id === owner.id) continue;
      if (usersBlockEachOther(owner.id, candidate.id)) continue;
      if (getSyncedContactForUser(owner, candidate)) {
        ids.add(candidate.id);
      }
    }
  }
  return ids;
}

function getFriendRelation(me: StoredUser, other: StoredUser): {
  friendStatus: 'none' | 'friends' | 'incoming' | 'outgoing';
  pendingRequestId?: string;
} {
  if (me.contactIds.includes(other.id) || Boolean(getSyncedContactForUser(me, other))) {
    return {friendStatus: 'friends'};
  }
  const resolvedKeySet = new Set(store.resolvedFriendRequestKeys || []);
  const requests = store.friendRequests || [];
  const incoming = requests.find(
    (req) => isRequestPending(req) && !isFriendRequestTombstoned(req, resolvedKeySet) && req.fromUserId === other.id && req.toUserId === me.id,
  );
  if (incoming) {
    return {friendStatus: 'incoming', pendingRequestId: incoming.id};
  }
  const outgoing = requests.find(
    (req) => isRequestPending(req) && !isFriendRequestTombstoned(req, resolvedKeySet) && req.fromUserId === me.id && req.toUserId === other.id,
  );
  if (outgoing) {
    return {friendStatus: 'outgoing', pendingRequestId: outgoing.id};
  }
  return {friendStatus: 'none'};
}

function ensureDirectConversation(userAId: string, userB: StoredUser): {conversation: StoredConversation; created: boolean} {
  let existing = store.conversations.find(
    (c) => !c.deleted && c.type === 'direct' && c.memberIds.length === 2 && c.memberIds.includes(userAId) && c.memberIds.includes(userB.id),
  );
  if (existing) return {conversation: existing, created: false};
  existing = {
    id: crypto.randomUUID(),
    type: 'direct',
    name: '',
    description: '',
    avatarColor: userB.avatarColor,
    memberIds: [userAId, userB.id],
    adminIds: [userAId, userB.id],
    createdBy: userAId,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  store.conversations.push(existing);
  return {conversation: existing, created: true};
}

function createJoinedSystemNotification(owner: StoredUser, joinedUser: StoredUser, contactName: string): void {
  const {conversation} = ensureDirectConversation(owner.id, joinedUser);
  const label = (contactName || joinedUser.displayName).trim().slice(0, 60);
  const isArabic = (owner.language || 'ar').startsWith('ar');
  const text = isArabic ? `${label} انضم إلى CORBEN` : `${label} joined CORBEN`;
  const alreadyNotified = store.messages.some(
    (m) => m.conversationId === conversation.id && m.system && m.text === text,
  );
  if (alreadyNotified) return;
  const now = Date.now();
  const sysMessage: StoredMessage = {
    id: crypto.randomUUID(),
    conversationId: conversation.id,
    senderId: joinedUser.id,
    text,
    readBy: [joinedUser.id],
    createdAt: now,
    system: true,
  };
  store.messages.push(sysMessage);
  conversation.updatedAt = now;
  sendToUser(owner.id, {type: 'conversation:updated', conversation: buildConversationDto(conversation, owner.id)});
  sendToUser(owner.id, {type: 'message:created', message: sysMessage});
}

function notifyContactsAboutNewPhoneUser(newUser: StoredUser): void {
  if (newUser.authMethod !== 'phone') return;
  for (const owner of store.users) {
    if (owner.id === newUser.id) continue;
    if (usersBlockEachOther(owner.id, newUser.id)) continue;
    const matched = getSyncedContactForUser(owner, newUser);
    if (!matched) continue;
    createJoinedSystemNotification(owner, newUser, matched.name);
  }
}

function toFriendRequestDto(req: StoredFriendRequest, viewerId: string) {
  const otherId = req.fromUserId === viewerId ? req.toUserId : req.fromUserId;
  const other = store.users.find((u) => u.id === otherId);
  if (!other || usersBlockEachOther(viewerId, otherId)) return null;
  return {
    id: req.id,
    fromUserId: req.fromUserId,
    toUserId: req.toUserId,
    status: req.status,
    createdAt: req.createdAt,
    respondedAt: req.respondedAt,
    user: toPublicUser(other, viewerId),
  };
}

function buildConversationDto(c: StoredConversation, viewerId: string) {
  const convMsgs = store.messages.filter(
    (m) => m.conversationId === c.id && !m.deleted && !m.deletedForUserIds?.includes(viewerId),
  );
  const lastMessage = convMsgs.length > 0 ? convMsgs[convMsgs.length - 1] : null;
  const prefs = c.userPrefs?.[viewerId];
  const rawUnread = convMsgs.filter((m) => m.senderId !== viewerId && !m.readBy.includes(viewerId)).length;
  const markedUnread = Boolean(prefs?.markedUnread);
  const unreadCount = markedUnread && rawUnread === 0 ? 1 : rawUnread;
  const members = c.memberIds
    .map((id) => store.users.find((u) => u.id === id))
    .filter((u): u is StoredUser => Boolean(u))
    .map((u) => toPublicUser(u, viewerId));
  const viewer = store.users.find((item) => item.id === viewerId);
  const rawPeer = c.type === 'direct' ? members.find((m) => m.id !== viewerId) || members[0] || null : null;
  const peerRecord = rawPeer ? store.users.find((item) => item.id === rawPeer.id) : null;
  const syncedMatch = viewer && peerRecord ? getSyncedContactForUser(viewer, peerRecord) : undefined;
  const peer = rawPeer && syncedMatch
    ? {...rawPeer, contactName: syncedMatch.name, isSyncedContact: true}
    : rawPeer;

  return {
    id: c.id,
    type: c.type,
    name: c.type === 'direct' && peer ? (syncedMatch?.name || peer.displayName) : c.name,
    description: c.description,
    avatarColor: c.type === 'direct' && peer ? peer.avatarColor : c.avatarColor,
    memberIds: c.memberIds,
    adminIds: c.adminIds,
    members,
    peer,
    blockedByMe: Boolean(peer && (viewer?.blockedIds || []).includes(peer.id)),
    blockedByPeer: Boolean(peer && (peerRecord?.blockedIds || []).includes(viewerId)),
    lastMessage: lastMessage
      ? {
          id: lastMessage.id,
          senderId: lastMessage.senderId,
          text: lastMessage.text,
          attachmentKind: lastMessage.attachment?.kind || null,
          attachmentName: lastMessage.attachment?.name || null,
          createdAt: lastMessage.createdAt,
        }
      : null,
    unreadCount,
    pinned: Boolean(prefs?.pinned),
    muted: Boolean(prefs?.muted),
    markedUnread,
    createdBy: c.createdBy,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

function addCallLogMessage(call: StoredCall, status: CallLogStatus, actorId: string): StoredMessage | null {
  const conversation = store.conversations.find((item) => item.id === call.conversationId);
  if (!conversation || conversation.type !== 'direct' || !conversation.memberIds.includes(call.callerId) ||
      !conversation.memberIds.includes(call.calleeId) || store.messages.some((item) => item.callId === call.id)) {
    return null;
  }
  const durationSeconds = status === 'completed' && call.answeredAt && call.endedAt
    ? Math.max(0, Math.floor((call.endedAt - call.answeredAt) / 1000))
    : 0;
  const minutes = Math.floor(durationSeconds / 60).toString().padStart(2, '0');
  const seconds = (durationSeconds % 60).toString().padStart(2, '0');
  const message: StoredMessage = {
    id: `call-${call.id}`,
    conversationId: conversation.id,
    senderId: call.callerId,
    text: `${call.type === 'video' ? 'Video' : 'Audio'} call · ${status} · ${minutes}:${seconds}`,
    readBy: [actorId],
    createdAt: call.endedAt || Date.now(),
    callId: call.id,
    callType: call.type,
    callStatus: status,
    durationSeconds,
  };
  store.messages.push(message);
  conversation.updatedAt = message.createdAt;
  return message;
}

function broadcastCallLogMessage(message: StoredMessage) {
  const conversation = store.conversations.find((item) => item.id === message.conversationId);
  if (!conversation) return;
  broadcastToUsers(conversation.memberIds, {type: 'message:created', message});
  for (const memberId of conversation.memberIds) {
    sendToUser(memberId, {type: 'conversation:updated', conversation: buildConversationDto(conversation, memberId)});
  }
}

function sanitizeFileName(raw: string): string {
  const base = path.basename(raw || 'file').replace(/[^\w.\-\u0600-\u06FF ]+/g, '_').trim();
  return base.slice(0, 120) || 'file';
}

const app = express();
app.use(async (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  const isHealth = req.method === 'GET' && req.path === '/api/health';
  const isFastSearch = req.method === 'GET' && req.path === '/api/users/search';
  const isFriendRoute =
    (req.method === 'GET' && (req.path === '/api/friends/requests' || req.path === '/api/friends')) ||
    (req.method === 'POST' && (req.path === '/api/friends/request' || req.path === '/api/friends/respond' || req.path === '/api/friends/cancel')) ||
    (req.method === 'DELETE' && req.path.startsWith('/api/friends/request/'));
  if (!isHealth && !isFastSearch && !isFriendRoute) {
    await syncFromSupabase(false, READ_CLOUD_SYNC_TTL_MS);
  }

  const attachStateVersion = (body?: unknown): unknown => {
    if (body && typeof body === 'object' && !Array.isArray(body) && res.statusCode < 400) {
      const rec = body as Record<string, unknown>;
      if (rec.stateVersion === undefined) {
        return {...rec, stateVersion: store.stateVersion || 0};
      }
    }
    return body;
  };

  const originalJson = res.json.bind(res);
  res.json = ((body?: unknown) => {
    if (!isDirty || !needsImmediateFlush || res.statusCode >= 400) {
      return originalJson(attachStateVersion(body));
    }
    flushSaveToSupabase()
      .then(() => originalJson(attachStateVersion(body)))
      .catch((err: unknown) => {
        console.error('Could not persist response changes:', err);
        res.status(503);
        originalJson({error: 'Could not persist changes. Please retry.'});
      });
    return res;
  }) as typeof res.json;

  next();
});


app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({limit: '8mb'}));

function authMiddleware(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({error: 'Authentication required'});
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const userId = verifyToken(token);
  if (!userId) {
    res.status(401).json({error: 'Invalid or expired session'});
    return;
  }
  const user = store.users.find((u) => u.id === userId);
  if (!user) {
    res.status(401).json({error: 'Account not found'});
    return;
  }
  if (Date.now() - user.lastSeen > 5_000) {
    user.lastSeen = Date.now();
    scheduleSaveToSupabase();
  }
  req.userId = user.id;
  next();
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ok: true});
});

// Auth routes
app.post('/api/auth/check-identifier', (req, res) => {
  const {identifier, authMethod, phoneCode} = req.body || {};
  if (typeof identifier !== 'string' || (authMethod !== 'email' && authMethod !== 'phone')) {
    res.status(400).json({error: 'Invalid input'});
    return;
  }
  const norm = normalizeIdentifier(identifier, authMethod, typeof phoneCode === 'string' ? phoneCode : undefined);
  const valid = authMethod === 'email' ? isValidEmail(norm) : isValidPhone(norm);
  if (!valid) {
    res.status(400).json({error: authMethod === 'email' ? 'Invalid email address' : 'Invalid phone number'});
    return;
  }
  const exists = store.users.some((u) => u.identifier === norm);
  res.json({exists, normalizedIdentifier: norm});
});

const otpStore = new Map<string, {hash: string; expiresAt: number; attempts: number}>();

function hashOtp(identifier: string, code: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(`${identifier}:${code}`).digest('hex');
}

app.post('/api/auth/send-otp', async (req, res) => {
  const {identifier, authMethod, phoneCode, language} = req.body || {};
  if (typeof identifier !== 'string' || (authMethod !== 'email' && authMethod !== 'phone')) {
    res.status(400).json({error: 'Invalid input'});
    return;
  }
  const norm = normalizeIdentifier(identifier, authMethod, typeof phoneCode === 'string' ? phoneCode : undefined);
  const valid = authMethod === 'email' ? isValidEmail(norm) : isValidPhone(norm);
  if (!valid) {
    res.status(400).json({error: authMethod === 'email' ? 'Invalid email address' : 'Invalid phone number'});
    return;
  }
  if (store.users.some((u) => u.identifier === norm)) {
    res.status(409).json({error: 'Account already exists'});
    return;
  }

  if (authMethod === 'phone') {
    res.json({ok: true, delivery: 'pending_sms'});
    return;
  }

  const gmailUser = (process.env.GMAIL_USER || '').trim();
  const gmailPass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  if (!gmailUser || !gmailPass) {
    res.status(500).json({error: 'Gmail service (GMAIL_USER / GMAIL_APP_PASSWORD) is not configured on server'});
    return;
  }

  const now = Date.now();
  for (const [key, entry] of otpStore.entries()) {
    if (entry.expiresAt < now) otpStore.delete(key);
  }
  const code = String(crypto.randomInt(100000, 1000000));
  otpStore.set(norm, {
    hash: hashOtp(norm, code),
    expiresAt: now + 10 * 60 * 1000,
    attempts: 0,
  });

  const isAr = typeof language === 'string' && language.startsWith('ar');
  const subject = isAr ? `كود التحقق الخاص بك في CORBEN: ${code}` : `Your CORBEN verification code: ${code}`;
  const html = isAr
    ? `<div dir="rtl" style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px">
        <h2 style="color:#172041;margin-bottom:8px">مرحباً بك في CORBEN</h2>
        <p style="color:#475569;font-size:15px">استخدم كود التحقق التالي لإكمال إنشاء حسابك (صالح لمدة 10 دقائق):</p>
        <div style="background:#f1f5f9;padding:16px;border-radius:12px;text-align:center;font-size:28px;font-weight:bold;letter-spacing:8px;color:#172041;margin:20px 0">${code}</div>
        <p style="color:#94a3b8;font-size:12px">إذا لم تطلب هذا الكود، يمكنك تجاهل هذه الرسالة بأمان.</p>
      </div>`
    : `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px">
        <h2 style="color:#172041;margin-bottom:8px">Welcome to CORBEN</h2>
        <p style="color:#475569;font-size:15px">Use the following verification code to complete your registration (valid for 10 minutes):</p>
        <div style="background:#f1f5f9;padding:16px;border-radius:12px;text-align:center;font-size:28px;font-weight:bold;letter-spacing:8px;color:#172041;margin:20px 0">${code}</div>
        <p style="color:#94a3b8;font-size:12px">If you did not request this code, you can safely ignore this email.</p>
      </div>`;

  try {
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: gmailUser,
        pass: gmailPass,
      },
    });
    await transporter.sendMail({
      from: `"CORBEN" <${gmailUser}>`,
      to: norm,
      subject,
      html,
    });
    res.json({ok: true, delivery: 'email'});
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'SMTP error';
    res.status(502).json({error: `Email delivery failed: ${detail}`});
  }
});
app.post('/api/auth/register', async (req, res) => {

  const {identifier, authMethod, phoneCode, password, displayName, language, otp} = req.body || {};
  if (
    typeof identifier !== 'string' ||
    typeof password !== 'string' ||
    typeof displayName !== 'string' ||
    (authMethod !== 'email' && authMethod !== 'phone')
  ) {
    res.status(400).json({error: 'Missing required fields'});
    return;
  }
  const norm = normalizeIdentifier(identifier, authMethod, typeof phoneCode === 'string' ? phoneCode : undefined);
  if (authMethod === 'email' ? !isValidEmail(norm) : !isValidPhone(norm)) {
    res.status(400).json({error: authMethod === 'email' ? 'Invalid email address' : 'Invalid phone number'});
    return;
  }

  if (authMethod === 'email') {
    const isAr = typeof language === 'string' && language.startsWith('ar');
    const cleanOtp = typeof otp === 'string' ? otp.trim() : '';
    const record = otpStore.get(norm);
    if (!record || record.expiresAt < Date.now()) {
      otpStore.delete(norm);
      res.status(400).json({error: isAr ? 'انتهت صلاحية كود التحقق، يرجى طلب كود جديد.' : 'Verification code expired. Please request a new one.'});
      return;
    }
    if (record.attempts >= 5) {
      otpStore.delete(norm);
      res.status(429).json({error: isAr ? 'تم تجاوز عدد المحاولات المسموحة.' : 'Too many attempts. Request a new code.'});
      return;
    }
    const providedBuf = Buffer.from(hashOtp(norm, cleanOtp), 'hex');
    const expectedBuf = Buffer.from(record.hash, 'hex');
    if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
      record.attempts += 1;
      res.status(400).json({error: isAr ? 'كود التحقق غير صحيح.' : 'Invalid verification code.'});
      return;
    }
    otpStore.delete(norm);
  }

  if (password.length < 6 || password.length > 128) {
    res.status(400).json({error: 'Password must be between 6 and 128 characters'});
    return;
  }
  const cleanName = displayName.trim().slice(0, 60);
  if (cleanName.length < 2) {
    res.status(400).json({error: 'Display name must be at least 2 characters'});
    return;
  }
  if (store.users.some((u) => u.identifier === norm)) {
    res.status(409).json({error: 'Account already exists'});
    return;
  }

  const {salt, hash} = hashPassword(password);
  let username = `user${crypto.randomBytes(4).toString('hex')}`;
  while (store.users.some((item) => item.username?.toLowerCase() === username)) {
    username = `user${crypto.randomBytes(4).toString('hex')}`;
  }
  const user: StoredUser = {
    id: crypto.randomUUID(),
    identifier: norm,
    authMethod,
    phoneCode: authMethod === 'phone' && typeof phoneCode === 'string' ? phoneCode : undefined,
    displayName: cleanName,
    username,
    bio: '',
    avatarColor: AVATAR_PALETTE[store.users.length % AVATAR_PALETTE.length],
    language: typeof language === 'string' ? language.slice(0, 10) : 'ar',
    passwordSalt: salt,
    passwordHash: hash,
    createdAt: Date.now(),
    lastSeen: Date.now(),
    contactIds: [],
    syncedContacts: [],
  };
  store.users.push(user);
  notifyContactsAboutNewPhoneUser(user);
  scheduleSave();
  await flushSaveToSupabase().catch(() => {});

  const token = signToken(user.id);
  res.status(201).json({token, user: toPublicUser(user, user.id), contactIds: user.contactIds});
});

app.post('/api/auth/login', (req, res) => {
  const {identifier, authMethod, phoneCode, password} = req.body || {};
  if (
    typeof identifier !== 'string' ||
    typeof password !== 'string' ||
    (authMethod !== 'email' && authMethod !== 'phone')
  ) {
    res.status(400).json({error: 'Missing required fields'});
    return;
  }
  const norm = normalizeIdentifier(identifier, authMethod, typeof phoneCode === 'string' ? phoneCode : undefined);
  const user = store.users.find((u) => u.identifier === norm);
  if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
    res.status(401).json({error: 'Invalid credentials'});
    return;
  }
  user.lastSeen = Date.now();
  scheduleSave();

  const token = signToken(user.id);
  res.json({token, user: toPublicUser(user, user.id), contactIds: user.contactIds});
});

app.get('/api/auth/me', authMiddleware, (req: AuthedRequest, res) => {
  const user = store.users.find((u) => u.id === req.userId)!;
  res.json({user: toPublicUser(user, user.id), contactIds: user.contactIds});
});

app.patch('/api/auth/profile', authMiddleware, async (req: AuthedRequest, res) => {
  const user = store.users.find((u) => u.id === req.userId)!;
  const {displayName, username, bio, avatarColor, language} = req.body || {};
  const avatarUrl = req.body?.avatarUrl ?? req.body?.avatar;
  if (typeof username === 'string') {
    const cleanUsername = username.trim().replace(/^@/, '').toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(cleanUsername)) {
      res.status(400).json({error: 'Username must be 3–24 characters: a-z, 0-9, or _'});
      return;
    }
    if (store.users.some((item) => item.id !== user.id && toPublicUser(item).username.toLowerCase() === cleanUsername)) {
      res.status(409).json({error: 'That username is already taken'});
      return;
    }
  }
  let nextAvatarUrl = user.avatarUrl;
  if (typeof avatarUrl === 'string') {
    if (avatarUrl === '') {
      nextAvatarUrl = undefined;
    } else {
      const avatarId = avatarUrl.match(/^\/api\/uploads\/([a-f0-9-]+)$/i)?.[1];
      const upload = avatarId ? store.uploads[avatarId] : undefined;
      const dataUrlMatch = avatarUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/i);
      const dataUrlBytes = dataUrlMatch ? Buffer.from(dataUrlMatch[2], 'base64') : null;
      const isValidDataUrl = Boolean(avatarUrl.length <= 500_000 && dataUrlMatch && dataUrlBytes &&
        dataUrlBytes.toString('base64') === dataUrlMatch[2]);
      let isHttpUrl = false;
      try {
        const parsedUrl = new URL(avatarUrl);
        isHttpUrl = parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:';
      } catch {
        isHttpUrl = false;
      }
      if (isValidDataUrl || isHttpUrl) {
        nextAvatarUrl = avatarUrl;
      } else if (upload?.ownerId === user.id && upload.mimeType.startsWith('image/')) {
        nextAvatarUrl = `/api/uploads/${avatarId}`;
      } else {
        res.status(400).json({error: 'Profile photo must be an image uploaded by you'});
        return;
      }
    }
  }
  if (typeof username === 'string') user.username = username.trim().replace(/^@/, '').toLowerCase();
  user.avatarUrl = nextAvatarUrl;
  if (typeof req.body?.showLastSeen === 'boolean') user.showLastSeen = req.body.showLastSeen;
  if (typeof req.body?.showOnline === 'boolean') user.showOnline = req.body.showOnline;
  if (typeof req.body?.showPhoneNumber === 'boolean') user.showPhoneNumber = req.body.showPhoneNumber;
  if (typeof req.body?.onlyFriendsCanMessage === 'boolean') user.onlyFriendsCanMessage = req.body.onlyFriendsCanMessage;
  const rawPresenceStatus = req.body?.presenceStatus;
  if (rawPresenceStatus === 'available' || rawPresenceStatus === 'away' || rawPresenceStatus === 'dnd' || rawPresenceStatus === 'busy') {
    user.presenceStatus = rawPresenceStatus;
  }
  if (typeof displayName === 'string') {
    const clean = displayName.trim().slice(0, 60);
    if (clean.length >= 2) user.displayName = clean;
  }
  if (typeof bio === 'string') {
    user.bio = bio.trim().slice(0, 180);
  }
  if (typeof avatarColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(avatarColor)) {
    user.avatarColor = avatarColor;
  }
  if (typeof language === 'string' && /^[a-z]{2}(-[A-Z]{2})?$/.test(language)) {
    user.language = language;
  }
  scheduleSave(true);
  if (!(await persistChanges(res))) return;
  broadcastPresence(user.id);
  res.json({user: toPublicUser(user, user.id)});
});

app.post('/api/auth/change-password', authMiddleware, (req: AuthedRequest, res) => {
  const user = store.users.find((item) => item.id === req.userId)!;
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (!verifyPassword(currentPassword, user.passwordSalt, user.passwordHash)) {
    res.status(403).json({error: 'Current password is incorrect'});
    return;
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    res.status(400).json({error: 'New password must be between 8 and 128 characters'});
    return;
  }
  const next = hashPassword(newPassword);
  user.passwordSalt = next.salt;
  user.passwordHash = next.hash;
  scheduleSave(true);
  res.json({ok: true});
});

app.get('/api/blocked', authMiddleware, (req: AuthedRequest, res) => {
  const user = store.users.find((item) => item.id === req.userId)!;
  const blocked = (user.blockedIds || [])
    .map((id) => store.users.find((item) => item.id === id))
    .filter((item): item is StoredUser => Boolean(item))
    .map((item) => toPublicUser(item, user.id));
  res.json({users: blocked});
});

app.post('/api/blocked/:userId', authMiddleware, (req: AuthedRequest, res) => {
  const user = store.users.find((item) => item.id === req.userId)!;
  const targetId = String(req.params.userId);
  if (targetId === user.id || !store.users.some((item) => item.id === targetId)) {
    res.status(400).json({error: 'Invalid user to block'});
    return;
  }
  user.blockedIds = Array.from(new Set([...(user.blockedIds || []), targetId]));
  scheduleSave(true);
  res.json({ok: true});
});

app.delete('/api/blocked/:userId', authMiddleware, (req: AuthedRequest, res) => {
  const user = store.users.find((item) => item.id === req.userId)!;
  user.blockedIds = (user.blockedIds || []).filter((id) => id !== String(req.params.userId));
  scheduleSave(true);
  res.json({ok: true});
});

// Users & Contacts
app.get('/api/user/:id/profile', authMiddleware, (req: AuthedRequest, res) => {
  const target = store.users.find((item) => item.id === String(req.params.id));
  if (!target) {
    res.status(404).json({error: 'User not found'});
    return;
  }
  const viewer = store.users.find((item) => item.id === req.userId)!;
  res.json({
    user: toPublicUser(target, viewer.id),
    blockedByMe: (viewer.blockedIds || []).includes(target.id),
    blockedByThem: (target.blockedIds || []).includes(viewer.id),
  });
});

app.post('/api/users/:id/block', authMiddleware, async (req: AuthedRequest, res) => {
  const user = store.users.find((item) => item.id === req.userId)!;
  const target = store.users.find((item) => item.id === String(req.params.id));
  if (!target || target.id === user.id) {
    res.status(400).json({error: 'Invalid user to block'});
    return;
  }
  user.blockedIds = Array.from(new Set([...(user.blockedIds || []), target.id]));
  scheduleSave();
  if (!(await persistChanges(res))) return;
  res.json({ok: true});
});

app.post('/api/users/:id/unblock', authMiddleware, async (req: AuthedRequest, res) => {
  const user = store.users.find((item) => item.id === req.userId)!;
  user.blockedIds = (user.blockedIds || []).filter((id) => id !== String(req.params.id));
  scheduleSave();
  if (!(await persistChanges(res))) return;
  res.json({ok: true});
});

app.get('/api/users/search', authMiddleware, async (req: AuthedRequest, res) => {
  const rawQ = typeof req.query.q === 'string' ? req.query.q : '';
  const qNormalized = normalizeSearchText(rawQ);
  const qDigits = qNormalized.replace(/\D/g, '');
  const scope = req.query.scope === 'discover' ? 'discover' : 'known';

  // Reuse TTL-cached lightweight user + friendRequests projection from Supabase
  // to avoid hammering disk IO on every search keystroke.
  const snapshot = await fetchSearchSnapshotFromSupabase(false);
  if (snapshot) {
    if (!isDirty && !saveInProgress) {
      store.users = mergeStoredUsers(snapshot.users, store.users);
      store.resolvedFriendRequestKeys = mergeIdLists(
        store.resolvedFriendRequestKeys,
        snapshot.resolvedFriendRequestKeys,
      ).slice(-5000);
      store.friendRequests = mergeStoredFriendRequests(
        snapshot.friendRequests,
        store.friendRequests || [],
        new Set(store.resolvedFriendRequestKeys),
      );
    }
  } else {
    await ensureLoadedFromSupabase(false);
  }

  const me = store.users.find((u) => u.id === req.userId);
  if (!me) {
    res.status(401).json({error: 'User not found'});
    return;
  }
  const knownIds = getVisibleKnownIds(me);

  if (scope === 'discover' && !qNormalized) {
    res.json({users: []});
    return;
  }

  const normalizedQueryPhone = qDigits.length >= 7 ? normalizePhoneForSync(rawQ, me.phoneCode || '+20') : null;

  const getRank = (usernameNorm: string, displayNorm: string, syncedNorm: string): number => {
    if (!qNormalized) return 5;
    if (usernameNorm === qNormalized) return 0;
    if (usernameNorm.startsWith(qNormalized)) return 1;
    if (displayNorm === qNormalized) return 2;
    if (displayNorm.startsWith(qNormalized)) return 3;
    if (syncedNorm && (syncedNorm === qNormalized || syncedNorm.startsWith(qNormalized))) return 3;
    if (usernameNorm.includes(qNormalized) || displayNorm.includes(qNormalized) || (syncedNorm && syncedNorm.includes(qNormalized))) return 4;
    return 5;
  };

  const candidates = store.users
    .filter((u) => u.id !== me.id)
    .filter((u) => !usersBlockEachOther(me.id, u.id))
    .filter((u) => (scope === 'discover' ? true : knownIds.has(u.id)))
    .map((u) => {
      const usernameNorm = normalizeSearchText(u.username || `user${u.id.replace(/-/g, '').slice(0, 12)}`);
      const displayNorm = normalizeSearchText(u.displayName);
      const synced = getSyncedContactForUser(me, u);
      const syncedNorm = synced ? normalizeSearchText(synced.name) : '';
      const canMatchPartialPhone = u.authMethod !== 'phone' || u.showPhoneNumber === true;
      const userDigits = u.identifier.replace(/\D/g, '');
      const isExactPhoneMatch =
        u.authMethod === 'phone' &&
        u.showPhoneNumber === true &&
        qDigits.length >= 7 &&
        (userDigits === qDigits || Boolean(normalizedQueryPhone && u.identifier === normalizedQueryPhone));
      let matched = !qNormalized;
      if (!matched) {
        if (usernameNorm.includes(qNormalized)) matched = true;
        else if (displayNorm.includes(qNormalized)) matched = true;
        else if (syncedNorm && syncedNorm.includes(qNormalized)) matched = true;
        else if (isExactPhoneMatch) matched = true;
        else if (scope === 'known' && canMatchPartialPhone && u.identifier.toLowerCase().includes(qNormalized)) matched = true;
        else if (u.authMethod === 'phone' && u.showPhoneNumber === true && qDigits.length >= 4 && userDigits.includes(qDigits)) matched = true;
      }
      return matched ? {user: u, synced, rank: getRank(usernameNorm, displayNorm, syncedNorm)} : null;
    })
    .filter((item): item is {user: StoredUser; synced: SyncedPhoneContact | undefined; rank: number} => Boolean(item))
    .sort((a, b) => a.rank - b.rank || a.user.displayName.localeCompare(b.user.displayName))
    .slice(0, 30)
    .map(({user: u, synced}) => {
      const relation = getFriendRelation(me, u);
      return {
        ...toPublicUser(u, me.id),
        isContact: knownIds.has(u.id),
        contactName: synced?.name,
        isSyncedContact: Boolean(synced),
        friendStatus: relation.friendStatus,
        pendingRequestId: relation.pendingRequestId,
      };
    });
  res.json({users: candidates});
});

app.get('/api/contacts', authMiddleware, (req: AuthedRequest, res) => {
  const me = store.users.find((u) => u.id === req.userId)!;
  const knownIds = getVisibleKnownIds(me);
  const contacts = Array.from(knownIds)
    .map((id) => store.users.find((u) => u.id === id))
    .filter((u): u is StoredUser => Boolean(u))
    .filter((u) => !usersBlockEachOther(me.id, u.id))
    .map((u) => {
      const synced = getSyncedContactForUser(me, u);
      return {
        ...toPublicUser(u, me.id),
        isContact: true,
        contactName: synced?.name,
        isSyncedContact: Boolean(synced),
        friendStatus: 'friends' as const,
      };
    });
  res.json({contacts});
});

app.post('/api/contacts/sync', authMiddleware, async (req: AuthedRequest, res) => {
  const me = store.users.find((u) => u.id === req.userId)!;
  const incoming = Array.isArray(req.body?.contacts) ? req.body.contacts : null;
  if (!incoming) {
    res.status(400).json({error: 'Contacts array is required'});
    return;
  }
  const previousMatchedIds = new Set<string>(
    store.users
      .filter((u) => u.id !== me.id && Boolean(getSyncedContactForUser(me, u)))
      .map((u) => u.id),
  );
  const byPhone = new Map<string, SyncedPhoneContact>();
  for (const existing of me.syncedContacts || []) {
    byPhone.set(existing.phone, existing);
  }
  const now = Date.now();
  const capped = incoming.slice(0, 500);
  let validAdded = 0;
  for (const entry of capped) {
    const rawPhone = typeof entry?.phone === 'string' ? entry.phone : '';
    const rawName = typeof entry?.name === 'string' ? entry.name.trim().slice(0, 80) : '';
    const normalized = normalizePhoneForSync(rawPhone, me.phoneCode || '+20');
    if (!normalized) continue;
    validAdded += 1;
    const prev = byPhone.get(normalized);
    byPhone.set(normalized, {
      phone: normalized,
      name: rawName || prev?.name || normalized,
      addedAt: prev?.addedAt || now,
    });
  }
  if (validAdded === 0 && incoming.length > 0) {
    res.status(400).json({error: 'No valid phone numbers found'});
    return;
  }
  me.syncedContacts = Array.from(byPhone.values()).slice(-500);

  const matchedUsers = store.users
    .filter((u) => u.id !== me.id && u.authMethod === 'phone' && !usersBlockEachOther(me.id, u.id))
    .map((u) => ({user: u, synced: getSyncedContactForUser(me, u)}))
    .filter((entry): entry is {user: StoredUser; synced: SyncedPhoneContact} => Boolean(entry.synced));

  for (const {user: matchedUser, synced} of matchedUsers) {
    if (!previousMatchedIds.has(matchedUser.id)) {
      createJoinedSystemNotification(me, matchedUser, synced.name);
    }
  }

  scheduleSave();
  if (!(await persistChanges(res))) return;

  res.json({
    syncedCount: me.syncedContacts.length,
    matched: matchedUsers.map(({user: u, synced}) => ({
      ...sanitizeUser(u, me.id),
      isContact: true,
      contactName: synced.name,
      isSyncedContact: true,
      friendStatus: 'friends' as const,
    })),
  });
});

function isRequestPending(r: StoredFriendRequest): boolean {
  if (r.status && r.status !== 'pending') return false;
  const resolvedKeySet = new Set(store.resolvedFriendRequestKeys || []);
  return !isFriendRequestTombstoned(r, resolvedKeySet);
}

function buildFriendsSnapshot(uid: string) {
  const requests = store.friendRequests || [];
  const incomingRequests = requests
    .filter((r) => isRequestPending(r) && r.toUserId === uid)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((r) => toFriendRequestDto(r, uid))
    .filter((r): r is NonNullable<typeof r> => Boolean(r));
  const outgoingRequests = requests
    .filter((r) => isRequestPending(r) && r.fromUserId === uid)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((r) => toFriendRequestDto(r, uid))
    .filter((r): r is NonNullable<typeof r> => Boolean(r));
  const me = store.users.find((u) => u.id === uid);
  const friends = me
    ? Array.from(getVisibleKnownIds(me))
        .map((id) => store.users.find((u) => u.id === id))
        .filter((u): u is StoredUser => Boolean(u))
        .filter((u) => !usersBlockEachOther(me.id, u.id))
        .map((u) => {
          const synced = getSyncedContactForUser(me, u);
          return {
            ...toPublicUser(u, me.id),
            isContact: true,
            contactName: synced?.name,
            isSyncedContact: Boolean(synced),
            friendStatus: 'friends' as const,
          };
        })
    : [];
  return {incomingRequests, outgoingRequests, friends};
}

app.get('/api/friends', authMiddleware, async (req: AuthedRequest, res) => {
  await ensureLoadedFromSupabase(false);
  const uid = req.userId!;
  const snapshot = buildFriendsSnapshot(uid);
  res.json({
    ...snapshot,
    incoming: snapshot.incomingRequests,
    outgoing: snapshot.outgoingRequests,
    pendingCount: snapshot.incomingRequests.length,
  });
});

app.get('/api/friends/requests', authMiddleware, async (req: AuthedRequest, res) => {
  await ensureLoadedFromSupabase(false);
  const uid = req.userId!;
  const {incomingRequests, outgoingRequests, friends} = buildFriendsSnapshot(uid);
  res.json({
    incoming: incomingRequests,
    outgoing: outgoingRequests,
    incomingRequests,
    outgoingRequests,
    friends,
    pendingCount: incomingRequests.length,
  });
});

app.post('/api/friends/request', authMiddleware, async (req: AuthedRequest, res) => {
  await ensureLoadedFromSupabase(false);
  const uid = req.userId!;
  const me = store.users.find((u) => u.id === uid);
  if (!me) {
    res.status(401).json({error: 'User not found'});
    return;
  }
  const targetUserId = typeof req.body?.targetUserId === 'string' ? req.body.targetUserId : '';
  if (!targetUserId || targetUserId === uid) {
    res.status(400).json({error: 'Invalid target user'});
    return;
  }
  const target = store.users.find((u) => u.id === targetUserId);
  if (!target) {
    res.status(404).json({error: 'User not found'});
    return;
  }
  if (usersBlockEachOther(uid, targetUserId)) {
    res.status(403).json({error: 'This user is blocked'});
    return;
  }
  if (me.contactIds.includes(targetUserId) || Boolean(getSyncedContactForUser(me, target))) {
    res.json({status: 'friends', ...buildFriendsSnapshot(uid)});
    return;
  }
  if (!store.friendRequests) store.friendRequests = [];

  const reversePending = store.friendRequests.find(
    (r) => isRequestPending(r) && r.fromUserId === targetUserId && r.toUserId === uid,
  );
  if (reversePending) {
    reversePending.status = 'accepted';
    reversePending.respondedAt = Date.now();
    recordResolvedFriendRequestKeys([reversePending]);
    if (!me.contactIds.includes(targetUserId)) me.contactIds.push(targetUserId);
    if (!target.contactIds.includes(uid)) target.contactIds.push(uid);
    const {conversation} = ensureDirectConversation(uid, target);
    scheduleSave();
    if (!(await persistChanges(res))) return;
    sendToUser(uid, {type: 'friends:updated'});
    sendToUser(targetUserId, {type: 'friends:updated'});
    sendToUser(uid, {type: 'conversation:updated', conversation: buildConversationDto(conversation, uid)});
    sendToUser(targetUserId, {type: 'conversation:updated', conversation: buildConversationDto(conversation, targetUserId)});
    res.json({
      status: 'accepted',
      request: toFriendRequestDto(reversePending, uid),
      conversation: buildConversationDto(conversation, uid),
      ...buildFriendsSnapshot(uid),
    });
    return;
  }

  const existingOutgoing = store.friendRequests.find(
    (r) => isRequestPending(r) && r.fromUserId === uid && r.toUserId === targetUserId,
  );
  if (existingOutgoing) {
    res.json({status: 'pending', request: toFriendRequestDto(existingOutgoing, uid), ...buildFriendsSnapshot(uid)});
    return;
  }

  const request: StoredFriendRequest = {
    id: crypto.randomUUID(),
    fromUserId: uid,
    toUserId: targetUserId,
    status: 'pending',
    createdAt: Date.now(),
  };
  store.friendRequests.push(request);
  scheduleSave();
  if (!(await persistChanges(res))) return;
  const dtoForTarget = toFriendRequestDto(request, targetUserId);
  sendToUser(targetUserId, {type: 'friend:request', request: dtoForTarget});
  sendToUser(targetUserId, {type: 'friends:updated'});
  sendToUser(uid, {type: 'friends:updated'});
  res.status(201).json({
    status: 'pending',
    request: toFriendRequestDto(request, uid),
    ...buildFriendsSnapshot(uid),
  });
});

async function handleCancelOutgoingRequest(
  uid: string,
  params: {requestId?: string; targetUserId?: string},
  res: Response,
) {
  await ensureLoadedFromSupabase(false);
  const rawId = (params.requestId || '').trim();
  const rawTarget = (params.targetUserId || '').trim();
  const inferredTarget = rawTarget || (rawId.startsWith('temp-') ? rawId.replace(/^temp-/, '') : '');
  const findMatched = () => (store.friendRequests || []).filter((r) => {
    if (r.fromUserId !== uid) return false;
    if (rawId && r.id === rawId) return true;
    if (inferredTarget && r.toUserId === inferredTarget && isRequestPending(r)) return true;
    if (rawId && r.toUserId === rawId && isRequestPending(r)) return true;
    return false;
  });

  let matched = findMatched();
  if (matched.length === 0) {
    await ensureLoadedFromSupabase(true);
    matched = findMatched();
  }

  const allRequests = store.friendRequests || [];
  if (matched.length === 0) {
    // Check if the request exists but belongs to another sender
    const foreign = rawId ? allRequests.find((r) => r.id === rawId && isRequestPending(r)) : undefined;
    if (foreign && foreign.fromUserId !== uid) {
      res.status(403).json({error: 'Only the sender can cancel this request'});
      return;
    }
    // Idempotent 200 OK when already cancelled/removed so client error rate stays zero
    res.json({ok: true, status: 'cancelled', ...buildFriendsSnapshot(uid)});
    return;
  }

  const now = Date.now();
  const notifyUserIds = new Set<string>([uid]);
  const prevKeysLen = (store.resolvedFriendRequestKeys || []).length;
  let changed = false;
  for (const item of matched) {
    if (isRequestPending(item)) {
      item.status = 'declined';
      item.respondedAt = now;
      changed = true;
    }
    recordResolvedFriendRequestKeys([item]);
    notifyUserIds.add(item.toUserId);
  }
  if ((store.resolvedFriendRequestKeys || []).length > prevKeysLen) {
    changed = true;
  }
  if (changed) {
    scheduleSave(true);
    if (!(await persistChanges(res))) return;
    for (const notifyId of notifyUserIds) {
      sendToUser(notifyId, {type: 'friends:updated'});
    }
  }
  res.json({ok: true, status: 'cancelled', ...buildFriendsSnapshot(uid)});
}

app.post('/api/friends/cancel', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const requestId =
    typeof req.body?.requestId === 'string'
      ? req.body.requestId
      : typeof req.body?.id === 'string'
        ? req.body.id
        : '';
  const targetUserId =
    typeof req.body?.targetUserId === 'string'
      ? req.body.targetUserId
      : typeof req.body?.toUserId === 'string'
        ? req.body.toUserId
        : '';
  if (!requestId.trim() && !targetUserId.trim()) {
    res.status(400).json({error: 'Missing requestId or targetUserId'});
    return;
  }
  await handleCancelOutgoingRequest(uid, {requestId, targetUserId}, res);
});

app.delete('/api/friends/request/:id', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const requestId = String(req.params.id || '');
  const targetUserId =
    typeof req.query?.targetUserId === 'string'
      ? req.query.targetUserId
      : typeof req.query?.toUserId === 'string'
        ? req.query.toUserId
        : typeof req.body?.targetUserId === 'string'
          ? req.body.targetUserId
          : typeof req.body?.toUserId === 'string'
            ? req.body.toUserId
            : '';
  await handleCancelOutgoingRequest(uid, {requestId, targetUserId}, res);
});

app.post('/api/friends/respond', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const requestId =
    typeof req.body?.requestId === 'string'
      ? req.body.requestId.trim()
      : typeof req.body?.id === 'string'
        ? req.body.id.trim()
        : '';
  const bodyFromUserId = typeof req.body?.fromUserId === 'string' ? req.body.fromUserId.trim() : '';
  const bodyToUserId =
    typeof req.body?.toUserId === 'string'
      ? req.body.toUserId.trim()
      : typeof req.body?.targetUserId === 'string'
        ? req.body.targetUserId.trim()
        : '';
  const rawAction = req.body?.action;
  const action = rawAction === 'withdraw' ? 'cancel' : rawAction;

  if (
    (!requestId && !bodyFromUserId && !bodyToUserId) ||
    (action !== 'accept' && action !== 'decline' && action !== 'cancel')
  ) {
    res.status(400).json({error: 'Invalid request response payload'});
    return;
  }

  if (action === 'cancel') {
    await handleCancelOutgoingRequest(uid, {requestId, targetUserId: bodyToUserId}, res);
    return;
  }

  await ensureLoadedFromSupabase(false);
  const findRequest = () => {
    const reqs = store.friendRequests || [];
    let found = requestId ? reqs.find((r) => r.id === requestId) : undefined;
    if (!found && bodyFromUserId) {
      found =
        reqs.find((r) => isRequestPending(r) && r.fromUserId === bodyFromUserId && r.toUserId === uid) ||
        reqs.find((r) => r.fromUserId === bodyFromUserId && r.toUserId === uid);
    }
    return found;
  };
  let request = findRequest();
  if (!request) {
    await ensureLoadedFromSupabase(true);
    request = findRequest();
  }

  if (!request) {
    if (action === 'decline') {
      res.json({ok: true, status: 'declined', ...buildFriendsSnapshot(uid)});
      return;
    }
    res.status(404).json({error: 'Pending friend request not found'});
    return;
  }
  if (request.status === 'accepted' && action === 'accept') {
    const fromUser = store.users.find((u) => u.id === request!.fromUserId);
    const toUser = store.users.find((u) => u.id === request!.toUserId);
    if (fromUser && toUser && (request.toUserId === uid || request.fromUserId === uid)) {
      if (!toUser.contactIds.includes(fromUser.id)) toUser.contactIds.push(fromUser.id);
      if (!fromUser.contactIds.includes(toUser.id)) fromUser.contactIds.push(toUser.id);
      const other = uid === fromUser.id ? toUser : fromUser;
      const {conversation} = ensureDirectConversation(uid, other);
      scheduleSave(true);
      if (!(await persistChanges(res))) return;
      res.json({
        ok: true,
        status: 'accepted',
        conversation: buildConversationDto(conversation, uid),
        ...buildFriendsSnapshot(uid),
      });
      return;
    }
  }
  if (!isRequestPending(request)) {
    if (action === 'decline') {
      res.json({ok: true, status: 'declined', ...buildFriendsSnapshot(uid)});
      return;
    }
    res.status(404).json({error: 'Pending friend request not found'});
    return;
  }
  if (request.toUserId !== uid) {
    res.status(403).json({error: 'Only the recipient can respond to this request'});
    return;
  }
  const fromUser = store.users.find((u) => u.id === request.fromUserId);
  const toUser = store.users.find((u) => u.id === request.toUserId);
  if (!fromUser || !toUser) {
    res.status(404).json({error: 'User not found'});
    return;
  }
  if (action === 'decline') {
    request.status = 'declined';
    request.respondedAt = Date.now();
    recordResolvedFriendRequestKeys([request]);
    scheduleSave(true);
    if (!(await persistChanges(res))) return;
    sendToUser(uid, {type: 'friends:updated'});
    sendToUser(fromUser.id, {type: 'friends:updated'});
    res.json({ok: true, status: 'declined', ...buildFriendsSnapshot(uid)});
    return;
  }

  request.status = 'accepted';
  request.respondedAt = Date.now();
  recordResolvedFriendRequestKeys([request]);
  if (!toUser.contactIds.includes(fromUser.id)) toUser.contactIds.push(fromUser.id);
  if (!fromUser.contactIds.includes(toUser.id)) fromUser.contactIds.push(toUser.id);
  const {conversation} = ensureDirectConversation(uid, fromUser);
  scheduleSave(true);
  if (!(await persistChanges(res))) return;
  sendToUser(uid, {type: 'friends:updated'});
  sendToUser(fromUser.id, {type: 'friends:updated'});
  sendToUser(uid, {type: 'conversation:updated', conversation: buildConversationDto(conversation, uid)});
  sendToUser(fromUser.id, {type: 'conversation:updated', conversation: buildConversationDto(conversation, fromUser.id)});
  res.json({
    ok: true,
    status: 'accepted',
    conversation: buildConversationDto(conversation, uid),
    ...buildFriendsSnapshot(uid),
  });
});

// Legacy endpoint: never auto-add friends — route safely into a pending friend request
app.post('/api/contacts/:contactId', authMiddleware, async (req: AuthedRequest, res) => {
  const me = store.users.find((u) => u.id === req.userId)!;
  const targetId = String(req.params.contactId);
  if (targetId === me.id) {
    res.status(400).json({error: 'Cannot add yourself'});
    return;
  }
  const target = store.users.find((u) => u.id === targetId);
  if (!target) {
    res.status(404).json({error: 'User not found'});
    return;
  }
  if (usersBlockEachOther(me.id, target.id)) {
    res.status(403).json({error: 'This user is blocked'});
    return;
  }
  if (me.contactIds.includes(targetId) || Boolean(getSyncedContactForUser(me, target))) {
    res.json({contact: {...sanitizeUser(target, me.id), isContact: true, friendStatus: 'friends'}});
    return;
  }
  if (!store.friendRequests) store.friendRequests = [];
  let request = store.friendRequests.find(
    (r) => r.status === 'pending' && r.fromUserId === me.id && r.toUserId === targetId,
  );
  if (!request) {
    request = {
      id: crypto.randomUUID(),
      fromUserId: me.id,
      toUserId: targetId,
      status: 'pending',
      createdAt: Date.now(),
    };
    store.friendRequests.push(request);
    scheduleSave();
    if (!(await persistChanges(res))) return;
    sendToUser(targetId, {type: 'friend:request', request: toFriendRequestDto(request, targetId)});
    sendToUser(targetId, {type: 'friends:updated'});
    sendToUser(me.id, {type: 'friends:updated'});
  }
  res.status(202).json({
    pending: true,
    status: 'pending',
    request: toFriendRequestDto(request, me.id),
  });
});

app.delete('/api/contacts/:contactId', authMiddleware, async (req: AuthedRequest, res) => {
  const me = store.users.find((u) => u.id === req.userId)!;
  const targetId = String(req.params.contactId);
  me.contactIds = me.contactIds.filter((id) => id !== targetId);
  const target = store.users.find((u) => u.id === targetId);
  if (target) {
    target.contactIds = target.contactIds.filter((id) => id !== me.id);
  }
  if (store.friendRequests) {
    const removed = store.friendRequests.filter(
      (r) => (
        (r.fromUserId === me.id && r.toUserId === targetId) ||
        (r.fromUserId === targetId && r.toUserId === me.id)
      ),
    );
    if (removed.length > 0) {
      recordResolvedFriendRequestKeys(removed);
    }
    store.friendRequests = store.friendRequests.filter(
      (r) => !(
        (r.fromUserId === me.id && r.toUserId === targetId) ||
        (r.fromUserId === targetId && r.toUserId === me.id)
      ),
    );
  }
  scheduleSave();
  if (!(await persistChanges(res))) return;
  sendToUser(me.id, {type: 'friends:updated'});
  sendToUser(targetId, {type: 'friends:updated'});
  res.json({ok: true});
});

// Conversations
app.get('/api/conversations', authMiddleware, (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const globalDeletedConvs = new Set(store.deletedConversationIds || []);
  const userDeletedConvs = new Set(store.deletedConversationsByUser?.[uid] || []);
  const globalDeletedMsgs = new Set(store.deletedMessageIds || []);
  const userDeletedMsgs = new Set(store.deletedMessagesByUser?.[uid] || []);
  const items = store.conversations
    .filter((c) => {
      if (c.deleted || globalDeletedConvs.has(c.id) || !c.memberIds.includes(uid)) return false;
      const rawHiddenForUser = c.hiddenForUsers?.[uid] || 0;
      const pref = c.userPrefs?.[uid];
      const explicitlyUnhidden = Boolean(pref && !pref.hiddenAt && pref.updatedAt >= rawHiddenForUser);
      const hiddenTs = explicitlyUnhidden ? 0 : Math.max(rawHiddenForUser, pref?.hiddenAt || 0);
      if (hiddenTs > 0 || (!explicitlyUnhidden && userDeletedConvs.has(c.id))) {
        const hasNewer = hiddenTs > 0
          ? store.messages.some(
              (m) =>
                m.conversationId === c.id &&
                !m.deleted &&
                !globalDeletedMsgs.has(m.id) &&
                !userDeletedMsgs.has(m.id) &&
                !m.deletedForUserIds?.includes(uid) &&
                m.createdAt > hiddenTs,
            )
          : false;
        if (!hasNewer) return false;
      }
      return true;
    })
    .map((c) => {
      const dto = buildConversationDto(c, uid);
      const myHiddenAt = c.hiddenForUsers?.[uid] || c.userPrefs?.[uid]?.hiddenAt;
      return myHiddenAt ? {...dto, hiddenForUsers: {[uid]: myHiddenAt}} : dto;
    })
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt);
  res.json({conversations: items});
});

async function executeConversationBulkAction(
  uid: string,
  action: 'read' | 'pin' | 'unpin' | 'mute' | 'unmute' | 'delete_me' | 'delete_both',
  uniqueIds: string[],
  res: Response,
): Promise<void> {
  const targetIdSet = new Set(uniqueIds);
  let targets = store.conversations.filter((c) => targetIdSet.has(c.id) && !c.deleted && c.memberIds.includes(uid));
  if (targets.length === 0) {
    await ensureLoadedFromSupabase(true);
    targets = store.conversations.filter((c) => targetIdSet.has(c.id) && !c.deleted && c.memberIds.includes(uid));
  }
  if (targets.length === 0) {
    if (action === 'delete_me' || action === 'delete_both') {
      const deletedSet = new Set(store.deletedConversationIds || []);
      const allAlreadyDeleted = uniqueIds.every((id) => deletedSet.has(id));
      if (allAlreadyDeleted) {
        res.json({ok: true, action, updatedIds: uniqueIds, skippedIds: []});
        return;
      }
    }
    res.status(403).json({error: 'No accessible conversations found'});
    return;
  }

  const now = Date.now();
  const updatedIds: string[] = [];
  const skippedIds: string[] = [];
  const deletedConvs: StoredConversation[] = [];

  for (const conv of targets) {
    const prev = conv.userPrefs?.[uid];
    if (action === 'delete_both') {
      const canDeleteForBoth = conv.type === 'direct' || conv.adminIds.includes(uid) || conv.createdBy === uid;
      if (!canDeleteForBoth) {
        skippedIds.push(conv.id);
        continue;
      }
      store.deletedConversationIds = mergeIdLists(store.deletedConversationIds, [conv.id]).slice(-5000);
      const removedMsgIds = store.messages
        .filter((msg) => msg.conversationId === conv.id)
        .map((msg) => msg.id);
      if (removedMsgIds.length > 0) {
        store.deletedMessageIds = mergeIdLists(store.deletedMessageIds, removedMsgIds).slice(-5000);
      }
      store.messages = store.messages.filter((msg) => msg.conversationId !== conv.id);
      store.conversations = store.conversations.filter((item) => item.id !== conv.id);
      deletedConvs.push({...conv, deleted: true, deletedAt: now, updatedAt: now});
      updatedIds.push(conv.id);
      continue;
    }

    if (!conv.userPrefs) conv.userPrefs = {};
    if (action === 'read') {
      for (const m of store.messages) {
        if (m.conversationId === conv.id && !m.deleted && !m.readBy.includes(uid)) {
          m.readBy.push(uid);
        }
      }
      conv.userPrefs[uid] = {...prev, markedUnread: false, updatedAt: now};
    } else if (action === 'pin') {
      conv.userPrefs[uid] = {...prev, pinned: true, updatedAt: now};
    } else if (action === 'unpin') {
      conv.userPrefs[uid] = {...prev, pinned: false, updatedAt: now};
    } else if (action === 'mute') {
      conv.userPrefs[uid] = {...prev, muted: true, updatedAt: now};
    } else if (action === 'unmute') {
      conv.userPrefs[uid] = {...prev, muted: false, updatedAt: now};
    } else if (action === 'delete_me') {
      conv.hiddenForUsers = {...(conv.hiddenForUsers || {}), [uid]: now};
      store.deletedConversationsByUser = addUserTombstone(store.deletedConversationsByUser, uid, conv.id);
      for (const m of store.messages) {
        if (m.conversationId === conv.id && !m.deleted && !m.deletedForUserIds?.includes(uid)) {
          m.deletedForUserIds = Array.from(new Set([...(m.deletedForUserIds || []), uid]));
          store.deletedMessagesByUser = addUserTombstone(store.deletedMessagesByUser, uid, m.id);
        }
      }
      conv.userPrefs[uid] = {...prev, hiddenAt: now, pinned: false, markedUnread: false, updatedAt: now};
    }
    updatedIds.push(conv.id);
  }

  if (updatedIds.length === 0) {
    res.status(403).json({error: 'Not allowed to perform this action on the selected chats'});
    return;
  }

  scheduleSave(true);
  if (!(await persistChanges(res))) return;

  if (action === 'delete_both') {
    for (const conv of deletedConvs) {
      broadcastToUsers(conv.memberIds, {type: 'conversation:deleted', conversationId: conv.id});
    }
  } else if (action === 'read') {
    for (const conv of targets) {
      if (!updatedIds.includes(conv.id)) continue;
      broadcastToUsers(conv.memberIds, {type: 'conversation:read', conversationId: conv.id, userId: uid});
      for (const mid of conv.memberIds) {
        sendToUser(mid, {type: 'conversation:updated', conversation: buildConversationDto(conv, mid)});
      }
    }
  } else if (action === 'delete_me') {
    for (const id of updatedIds) {
      sendToUser(uid, {type: 'conversation:deleted', conversationId: id});
    }
  } else {
    for (const conv of targets) {
      if (!updatedIds.includes(conv.id)) continue;
      sendToUser(uid, {type: 'conversation:updated', conversation: buildConversationDto(conv, uid)});
    }
  }

  res.json({ok: true, action, updatedIds, skippedIds});
}

app.post('/api/conversations/bulk-action', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const rawAction = req.body?.action;
  const validActions = ['read', 'pin', 'unpin', 'mute', 'unmute', 'delete_me', 'delete_both'] as const;
  type BulkAction = (typeof validActions)[number];
  if (typeof rawAction !== 'string' || !validActions.includes(rawAction as BulkAction)) {
    res.status(400).json({error: 'Invalid action'});
    return;
  }
  const action = rawAction as BulkAction;
  const rawIds = req.body?.conversationIds;
  if (!Array.isArray(rawIds) || rawIds.length === 0 || rawIds.length > 100) {
    res.status(400).json({error: 'Provide between 1 and 100 conversation IDs'});
    return;
  }
  const uniqueIds = Array.from(
    new Set(rawIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0 && id.length <= 128)),
  );
  if (uniqueIds.length === 0) {
    res.status(400).json({error: 'No valid conversation IDs provided'});
    return;
  }
  await executeConversationBulkAction(uid, action, uniqueIds, res);
});

app.post('/api/conversations/delete', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const scope = req.body?.scope === 'both' || req.body?.scope === 'everyone' ? 'delete_both' : 'delete_me';
  const rawIds: unknown[] = Array.isArray(req.body?.conversationIds)
    ? req.body.conversationIds
    : typeof req.body?.conversationId === 'string'
      ? [req.body.conversationId]
      : typeof req.body?.id === 'string'
        ? [req.body.id]
        : [];
  const uniqueIds = Array.from(
    new Set(rawIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0 && id.length <= 128)),
  );
  if (uniqueIds.length === 0) {
    res.status(400).json({error: 'No valid conversation IDs provided'});
    return;
  }
  await executeConversationBulkAction(uid, scope, uniqueIds, res);
});

app.delete('/api/conversations/:id', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const id = String(req.params.id || '').trim();
  const scope = req.query?.scope === 'both' || req.query?.scope === 'everyone' ? 'delete_both' : 'delete_me';
  if (!id) {
    res.status(400).json({error: 'Invalid conversation ID'});
    return;
  }
  await executeConversationBulkAction(uid, scope, [id], res);
});

app.post('/api/conversations/direct', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const {targetUserId} = req.body || {};
  if (typeof targetUserId !== 'string' || targetUserId === uid) {
    res.status(400).json({error: 'Invalid target user'});
    return;
  }
  let target = store.users.find((u) => u.id === targetUserId);
  if (!target) {
    await ensureLoadedFromSupabase(true);
    target = store.users.find((u) => u.id === targetUserId);
  }
  if (!target) {
    res.status(404).json({error: 'User not found'});
    return;
  }
  const user = store.users.find((item) => item.id === uid);
  if (!user) {
    res.status(401).json({error: 'User not found'});
    return;
  }
  if (usersBlockEachOther(uid, target.id)) {
    res.status(403).json({error: 'This user is blocked'});
    return;
  }
  const existing = store.conversations.find(
    (c) => !c.deleted && c.type === 'direct' && c.memberIds.length === 2 && c.memberIds.includes(uid) && c.memberIds.includes(targetUserId),
  );
  const sharesGroup = store.conversations.some(
    (c) => !c.deleted && c.type === 'group' && c.memberIds.includes(uid) && c.memberIds.includes(targetUserId),
  );
  const isKnown = getVisibleKnownIds(user).has(targetUserId);
  if (!existing && !isKnown && !sharesGroup && target.onlyFriendsCanMessage === true) {
    const isAr = (user.language || 'ar').startsWith('ar');
    res.status(403).json({
      error: isAr
        ? 'هذا المستخدم يسمح بالرسائل من الأصدقاء فقط. أرسل طلب صداقة أولاً.'
        : 'This user only accepts messages from friends. Send a friend request first.',
    });
    return;
  }
  const {conversation, created} = ensureDirectConversation(uid, target);
  let mutated = created;
  const now = Date.now();
  if (conversation.hiddenForUsers?.[uid]) {
    delete conversation.hiddenForUsers[uid];
    conversation.updatedAt = Math.max(conversation.updatedAt, now);
    mutated = true;
  }
  if (conversation.userPrefs?.[uid]?.hiddenAt) {
    conversation.userPrefs[uid] = {...conversation.userPrefs[uid], hiddenAt: undefined, updatedAt: now};
    conversation.updatedAt = Math.max(conversation.updatedAt, now);
    mutated = true;
  }
  if (store.deletedConversationsByUser?.[uid]?.includes(conversation.id)) {
    removeUserTombstone(store.deletedConversationsByUser, uid, conversation.id);
    conversation.userPrefs = {
      ...(conversation.userPrefs || {}),
      [uid]: {...conversation.userPrefs?.[uid], hiddenAt: undefined, updatedAt: now},
    };
    conversation.updatedAt = Math.max(conversation.updatedAt, now);
    mutated = true;
  }
  if (mutated || isDirty) {
    scheduleSave(true);
    try {
      await flushSaveToSupabase();
    } catch (error) {
      console.error('Could not persist direct conversation:', error);
      res.status(503).json({error: 'Could not start conversation. Please retry.'});
      return;
    }
  }
  if (created) {
    sendToUser(uid, {type: 'conversation:updated', conversation: buildConversationDto(conversation, uid)});
    sendToUser(targetUserId, {type: 'conversation:updated', conversation: buildConversationDto(conversation, targetUserId)});
  }
  res.json({conversation: buildConversationDto(conversation, uid)});
});

app.post('/api/conversations/group', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const {name, description, memberIds} = req.body || {};
  if (typeof name !== 'string' || name.trim().length < 2) {
    res.status(400).json({error: 'Group name must be at least 2 characters'});
    return;
  }
  const rawMembers = Array.isArray(memberIds) ? memberIds.filter((x): x is string => typeof x === 'string') : [];
  const validMembers = Array.from(
    new Set([uid, ...rawMembers.filter((id) => store.users.some((u) => u.id === id))]),
  ).slice(0, 100);

  const conv: StoredConversation = {
    id: crypto.randomUUID(),
    type: 'group',
    name: name.trim().slice(0, 80),
    description: typeof description === 'string' ? description.trim().slice(0, 240) : '',
    avatarColor: '#7261e6',
    memberIds: validMembers,
    adminIds: [uid],
    createdBy: uid,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  store.conversations.push(conv);
  scheduleSave(true);
  try {
    await flushSaveToSupabase();
  } catch (error) {
    console.error('Could not persist group conversation:', error);
    res.status(503).json({error: 'Could not create group. Please retry.'});
    return;
  }

  for (const mid of conv.memberIds) {
    sendToUser(mid, {type: 'conversation:updated', conversation: buildConversationDto(conv, mid)});
  }
  res.status(201).json({conversation: buildConversationDto(conv, uid)});
});

app.patch('/api/conversations/:id', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const conv = await resolveConversationForMember(String(req.params.id), uid, true);
  if (!conv) {
    res.status(404).json({error: 'Conversation not found'});
    return;
  }
  if (conv.type !== 'group' || !conv.adminIds.includes(uid)) {
    res.status(403).json({error: 'Admin permissions required'});
    return;
  }
  const {name, description} = req.body || {};
  if (typeof name === 'string' && name.trim().length >= 2) conv.name = name.trim().slice(0, 80);
  if (typeof description === 'string') conv.description = description.trim().slice(0, 240);
  conv.updatedAt = Date.now();
  scheduleSave(true);
  if (!(await persistChanges(res))) return;
  for (const mid of conv.memberIds) {
    sendToUser(mid, {type: 'conversation:updated', conversation: buildConversationDto(conv, mid)});
  }
  res.json({conversation: buildConversationDto(conv, uid)});
});

app.post('/api/conversations/:id/members', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const conv = await resolveConversationForMember(String(req.params.id), uid, true);
  if (!conv) {
    res.status(404).json({error: 'Conversation not found'});
    return;
  }
  if (conv.type !== 'group' || !conv.adminIds.includes(uid)) {
    res.status(403).json({error: 'Admin permissions required'});
    return;
  }
  const {memberId} = req.body || {};
  if (typeof memberId !== 'string' || !store.users.some((u) => u.id === memberId)) {
    res.status(400).json({error: 'Invalid user'});
    return;
  }
  if (!conv.memberIds.includes(memberId)) {
    conv.memberIds.push(memberId);
    conv.updatedAt = Date.now();
    scheduleSave(true);
    if (!(await persistChanges(res))) return;
  }
  for (const mid of conv.memberIds) {
    sendToUser(mid, {type: 'conversation:updated', conversation: buildConversationDto(conv, mid)});
  }
  res.json({conversation: buildConversationDto(conv, uid)});
});

app.delete('/api/conversations/:id/members/:memberId', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const targetId = String(req.params.memberId);
  const conv = await resolveConversationForMember(String(req.params.id), uid, true);
  if (!conv) {
    res.status(404).json({error: 'Conversation not found'});
    return;
  }
  if (conv.type !== 'group') {
    res.status(400).json({error: 'Cannot remove members from a direct chat'});
    return;
  }
  if (targetId !== uid && !conv.adminIds.includes(uid)) {
    res.status(403).json({error: 'Admin permissions required'});
    return;
  }
  conv.memberIds = conv.memberIds.filter((id) => id !== targetId);
  conv.adminIds = conv.adminIds.filter((id) => id !== targetId);
  if (conv.adminIds.length === 0 && conv.memberIds.length > 0) {
    conv.adminIds.push(conv.memberIds[0]);
  }
  conv.updatedAt = Date.now();
  scheduleSave(true);
  if (!(await persistChanges(res))) return;
  sendToUser(targetId, {type: 'conversation:removed', conversationId: conv.id});
  for (const mid of conv.memberIds) {
    sendToUser(mid, {type: 'conversation:updated', conversation: buildConversationDto(conv, mid)});
  }
  res.json({ok: true});
});

app.post('/api/conversations/:id/admins/:memberId', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const targetId = String(req.params.memberId);
  const conv = await resolveConversationForMember(String(req.params.id), uid, true);
  if (!conv) {
    res.status(404).json({error: 'Conversation not found'});
    return;
  }
  if (conv.type !== 'group' || !conv.adminIds.includes(uid)) {
    res.status(403).json({error: 'Admin permissions required'});
    return;
  }
  if (!conv.memberIds.includes(targetId)) {
    res.status(404).json({error: 'Member not found'});
    return;
  }
  if (conv.adminIds.includes(targetId)) {
    if (conv.adminIds.length > 1) {
      conv.adminIds = conv.adminIds.filter((id) => id !== targetId);
    }
  } else {
    conv.adminIds.push(targetId);
  }
  conv.updatedAt = Date.now();
  scheduleSave(true);
  if (!(await persistChanges(res))) return;
  for (const mid of conv.memberIds) {
    sendToUser(mid, {type: 'conversation:updated', conversation: buildConversationDto(conv, mid)});
  }
  res.json({conversation: buildConversationDto(conv, uid)});
});

async function resolveConversationForMember(
  conversationId: string,
  userId: string,
  includeDeleted = false,
): Promise<StoredConversation | null> {
  let conv = store.conversations.find((c) => c.id === conversationId);
  if (!conv || (!includeDeleted && conv.deleted) || !conv.memberIds.includes(userId)) {
    await ensureLoadedFromSupabase(true);
    conv = store.conversations.find((c) => c.id === conversationId);
  }
  if (!conv || (!includeDeleted && conv.deleted) || !conv.memberIds.includes(userId)) {
    return null;
  }
  return conv;
}

// Messages
app.get('/api/conversations/:id/messages', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const requestedId = String(req.params.id || '').trim();
  const recipientIdQuery = typeof req.query.recipientId === 'string' ? req.query.recipientId.trim() : '';
  let conv = await resolveConversationForMember(requestedId, uid);
  if (!conv) {
    const isDeletedGlobally = Boolean(requestedId && store.deletedConversationIds?.includes(requestedId));
    const collision = requestedId ? store.conversations.find((c) => c.id === requestedId) : undefined;
    if (collision && !collision.deleted && !collision.memberIds.includes(uid)) {
      res.status(403).json({error: 'Access denied'});
      return;
    }
    if (isDeletedGlobally) {
      res.json({messages: [], conversationDeleted: true});
      return;
    }
    if (recipientIdQuery && recipientIdQuery !== uid) {
      const targetUser = store.users.find((u) => u.id === recipientIdQuery);
      if (targetUser && !usersBlockEachOther(uid, targetUser.id)) {
        conv = store.conversations.find(
          (c) => !c.deleted && c.type === 'direct' && c.memberIds.length === 2 && c.memberIds.includes(uid) && c.memberIds.includes(recipientIdQuery),
        ) || null;
      }
      if (!conv) {
        res.json({messages: []});
        return;
      }
    } else {
      res.status(403).json({error: 'Access denied'});
      return;
    }
  }
  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 200);
  const globalDeletedMsgs = new Set(store.deletedMessageIds || []);
  const userDeletedMsgs = new Set(store.deletedMessagesByUser?.[uid] || []);
  const items = store.messages
    .filter(
      (m) =>
        m.conversationId === conv!.id &&
        !m.deleted &&
        !globalDeletedMsgs.has(m.id) &&
        !userDeletedMsgs.has(m.id) &&
        !m.deletedForUserIds?.includes(uid),
    )
    .slice(-limit);
  res.json({messages: items});
});

async function resolveOrCreateDirectConversationForSend(
  requestedConvId: string,
  uid: string,
  recipientIdRaw: unknown,
  participantIdsRaw: unknown,
): Promise<{conv: StoredConversation | null; errorStatus?: number; errorMessage?: string}> {
  const existing = requestedConvId ? await resolveConversationForMember(requestedConvId, uid) : null;
  if (existing) return {conv: existing};

  // Never hijack an existing conversation ID that belongs to other users.
  const collision = requestedConvId
    ? store.conversations.find((c) => c.id === requestedConvId)
    : undefined;
  if (collision && !collision.deleted && !collision.memberIds.includes(uid)) {
    return {conv: null, errorStatus: 403, errorMessage: 'Access denied'};
  }

  let resolvedRecipientId = typeof recipientIdRaw === 'string' ? recipientIdRaw.trim() : '';
  if (!resolvedRecipientId && Array.isArray(participantIdsRaw)) {
    const validIds = participantIdsRaw.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
    if (validIds.includes(uid)) {
      resolvedRecipientId = validIds.find((id) => id !== uid) || '';
    }
  }
  if (!resolvedRecipientId || resolvedRecipientId === uid) {
    return {conv: null, errorStatus: 403, errorMessage: 'Access denied'};
  }

  let recipient = store.users.find((u) => u.id === resolvedRecipientId);
  let sender = store.users.find((u) => u.id === uid);
  if (!recipient || !sender) {
    await ensureLoadedFromSupabase(true);
    recipient = store.users.find((u) => u.id === resolvedRecipientId);
    sender = store.users.find((u) => u.id === uid);
  }
  if (!recipient || !sender) {
    return {conv: null, errorStatus: 404, errorMessage: 'Recipient not found'};
  }
  if (usersBlockEachOther(uid, recipient.id)) {
    return {conv: null, errorStatus: 403, errorMessage: 'This user is blocked'};
  }

  const existingDirect = store.conversations.find(
    (c) => !c.deleted && c.type === 'direct' && c.memberIds.length === 2 && c.memberIds.includes(uid) && c.memberIds.includes(recipient!.id),
  );
  if (existingDirect) {
    removeUserTombstone(store.deletedConversationsByUser, uid, existingDirect.id);
    return {conv: existingDirect};
  }

  const sharesGroup = store.conversations.some(
    (c) => !c.deleted && c.type === 'group' && c.memberIds.includes(uid) && c.memberIds.includes(recipient!.id),
  );
  const isKnown = getVisibleKnownIds(sender).has(recipient.id);
  if (!isKnown && !sharesGroup && recipient.onlyFriendsCanMessage === true) {
    return {
      conv: null,
      errorStatus: 403,
      errorMessage: (sender.language || 'ar').startsWith('ar')
        ? 'هذا المستخدم يسمح بالرسائل من الأصدقاء فقط. أرسل طلب صداقة أولاً.'
        : 'This user only accepts messages from friends. Send a friend request first.',
    };
  }

  const isSafeUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestedConvId);
  const isDeletedConvId = Boolean(requestedConvId && store.deletedConversationIds?.includes(requestedConvId));
  const newId = isSafeUuid && !isDeletedConvId && !store.conversations.some((c) => c.id === requestedConvId)
    ? requestedConvId
    : crypto.randomUUID();
  const now = Date.now();
  const createdConv: StoredConversation = {
    id: newId,
    type: 'direct',
    name: '',
    description: '',
    avatarColor: recipient.avatarColor,
    memberIds: [uid, recipient.id],
    adminIds: [uid, recipient.id],
    createdBy: uid,
    createdAt: now,
    updatedAt: now,
  };
  store.conversations.push(createdConv);
  removeUserTombstone(store.deletedConversationsByUser, uid, createdConv.id);
  return {conv: createdConv};
}

const sendMessageHandler = async (req: AuthedRequest, res: Response, requestedConvId: string) => {
  const uid = req.userId!;
  const {recipientId, participantIds} = req.body || {};
  const resolved = await resolveOrCreateDirectConversationForSend(requestedConvId, uid, recipientId, participantIds);
  if (!resolved.conv) {
    res.status(resolved.errorStatus || 403).json({error: resolved.errorMessage || 'Access denied'});
    return;
  }
  const conv = resolved.conv;
  const sender = store.users.find((item) => item.id === uid);
  const blockedMember = conv.memberIds.some((id) => {
    if (id === uid) return false;
    const peer = store.users.find((item) => item.id === id);
    return sender?.blockedIds?.includes(id) || peer?.blockedIds?.includes(uid);
  });
  if (blockedMember) {
    res.status(403).json({error: 'This conversation is unavailable'});
    return;
  }
  const {text, attachmentId, audioDataUrl, replyToId, clientId, type, durationSeconds} = req.body || {};
  if (clientId !== undefined && (typeof clientId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientId))) {
    res.status(400).json({error: 'Invalid message ID'});
    return;
  }
  const existingMessage = typeof clientId === 'string'
    ? store.messages.find((message) => message.id === clientId)
    : undefined;
  if (existingMessage) {
    if (existingMessage.conversationId !== conv.id || existingMessage.senderId !== uid) {
      res.status(409).json({error: 'Message ID is already in use'});
      return;
    }
    res.json({message: existingMessage});
    return;
  }
  if (type !== undefined && type !== 'audio') {
    res.status(400).json({error: 'Unsupported message type'});
    return;
  }
  if (type === 'audio' && (!Number.isSafeInteger(durationSeconds) || durationSeconds < 0)) {
    res.status(400).json({error: 'Invalid audio duration'});
    return;
  }
  const cleanText = typeof text === 'string' ? text.trim().slice(0, 4000) : '';
  let attachment: StoredAttachment | undefined;

  if (audioDataUrl !== undefined) {
    if (type !== 'audio') {
      res.status(400).json({error: 'Data URL attachments must be audio messages'});
      return;
    }
    const dataUrlMatch = typeof audioDataUrl === 'string'
      ? audioDataUrl.match(/^data:(audio\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/i)
      : null;
    const rawDeclaredMime = dataUrlMatch?.[1].toLowerCase();
    const audioBytes = dataUrlMatch ? Buffer.from(dataUrlMatch[2], 'base64') : null;
    if (!dataUrlMatch || !rawDeclaredMime?.startsWith('audio/') || !audioBytes ||
        audioBytes.length === 0 || audioBytes.toString('base64') !== dataUrlMatch[2] || attachmentId !== undefined) {
      res.status(400).json({error: 'Invalid audio attachment'});
      return;
    }
    if (audioBytes.length > MAX_UPLOAD_BYTES) {
      res.status(413).json({error: 'Audio attachment must be 5 MB or smaller'});
      return;
    }
    // Preserve true recorded MIME type by inspecting magic bytes so iOS MP4 audio never gets labeled as audio/webm
    let sniffedMime = rawDeclaredMime === 'audio/x-m4a' ? 'audio/mp4' : rawDeclaredMime;
    if (audioBytes.length >= 8 && audioBytes.subarray(4, 8).toString('ascii') === 'ftyp') {
      sniffedMime = 'audio/mp4';
    } else if (audioBytes.length >= 4 && audioBytes[0] === 0x1a && audioBytes[1] === 0x45 && audioBytes[2] === 0xdf && audioBytes[3] === 0xa3) {
      sniffedMime = 'audio/webm';
    } else if (audioBytes.length >= 4 && audioBytes.subarray(0, 4).toString('ascii') === 'OggS') {
      sniffedMime = 'audio/ogg';
    } else if (audioBytes.length >= 4 && audioBytes.subarray(0, 4).toString('ascii') === 'RIFF') {
      sniffedMime = 'audio/wav';
    }
    const allowed = ALLOWED_UPLOAD_TYPES[sniffedMime];
    if (!allowed) {
      res.status(400).json({error: 'Invalid audio attachment'});
      return;
    }
    const normalizedDataUrl = sniffedMime === rawDeclaredMime
      ? audioDataUrl
      : `data:${sniffedMime};base64,${dataUrlMatch[2]}`;
    attachment = {
      id: typeof clientId === 'string' ? clientId : crypto.randomUUID(),
      name: `voice-message${allowed.ext}`,
      mimeType: sniffedMime,
      size: audioBytes.length,
      url: normalizedDataUrl,
      kind: 'audio',
    };
  }

  if (typeof attachmentId === 'string' && !store.uploads[attachmentId]) {
    await ensureLoadedFromSupabase(true);
  }
  if (typeof attachmentId === 'string' && store.uploads[attachmentId]) {
    const meta = store.uploads[attachmentId];
    if (meta.ownerId !== uid) {
      res.status(403).json({error: 'Attachment not owned by caller'});
      return;
    }
    const kind: StoredAttachment['kind'] = meta.mimeType.startsWith('image/')
      ? 'image'
      : meta.mimeType.startsWith('video/')
      ? 'video'
      : meta.mimeType.startsWith('audio/')
      ? 'audio'
      : 'file';
    attachment = {
      id: attachmentId,
      name: meta.name,
      mimeType: meta.mimeType,
      size: meta.size,
      url: `/api/uploads/${attachmentId}`,
      kind,
    };
  }

  if (!cleanText && !attachment) {
    res.status(400).json({error: 'Message cannot be empty'});
    return;
  }
  if (type === 'audio' && attachment?.kind !== 'audio') {
    res.status(400).json({error: 'Audio messages require an audio attachment'});
    return;
  }

  const messageId = typeof clientId === 'string' && clientId.trim() ? clientId.trim() : crypto.randomUUID();
  const existingMsg = store.messages.find((item) => item.id === messageId && item.conversationId === conv.id && item.senderId === uid);
  if (existingMsg) {
    res.status(200).json({message: existingMsg});
    return;
  }

  const msg: StoredMessage = {
    id: messageId,
    conversationId: conv.id,
    senderId: uid,
    text: cleanText,
    attachment,
    replyToId: typeof replyToId === 'string' ? replyToId : undefined,
    readBy: [uid],
    createdAt: Date.now(),
    type: type === 'audio' ? 'audio' : undefined,
    durationSeconds: type === 'audio' ? durationSeconds : undefined,
  };
  store.messages.push(msg);
  conv.updatedAt = msg.createdAt;
  for (const mid of conv.memberIds) {
    if (conv.hiddenForUsers?.[mid]) {
      delete conv.hiddenForUsers[mid];
    }
    if (conv.userPrefs?.[mid]?.hiddenAt) {
      conv.userPrefs[mid] = {...conv.userPrefs[mid], hiddenAt: undefined, updatedAt: msg.createdAt};
    }
    removeUserTombstone(store.deletedConversationsByUser, mid, conv.id);
  }
  scheduleSave(true);

  try {
    await flushSaveToSupabase();
  } catch (error) {
    console.error('Could not persist message:', error);
    res.status(503).json({error: 'Could not persist message. Please retry.'});
    return;
  }
  broadcastToUsers(conv.memberIds, {type: 'message:created', message: msg});
  for (const mid of conv.memberIds) {
    sendToUser(mid, {type: 'conversation:updated', conversation: buildConversationDto(conv, mid)});
  }
  res.status(201).json({message: msg, conversation: buildConversationDto(conv, uid)});
};

app.post('/api/conversations/:id/messages', authMiddleware, async (req: AuthedRequest, res) => {
  await sendMessageHandler(req, res, String(req.params.id || '').trim());
});

app.post('/api/messages', authMiddleware, async (req: AuthedRequest, res) => {
  const requestedConvId = typeof req.body?.conversationId === 'string' ? req.body.conversationId.trim() : '';
  await sendMessageHandler(req, res, requestedConvId);
});

app.post('/api/conversations/:id/read', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const requestedId = String(req.params.id || '').trim();
  const conv = await resolveConversationForMember(requestedId, uid);
  if (!conv) {
    const collision = requestedId ? store.conversations.find((c) => c.id === requestedId) : undefined;
    if (collision && !collision.deleted && !collision.memberIds.includes(uid)) {
      res.status(403).json({error: 'Access denied'});
      return;
    }
    res.json({ok: true});
    return;
  }
  let changed = false;
  for (const m of store.messages) {
    if (m.conversationId === conv.id && !m.deleted && !m.readBy.includes(uid)) {
      m.readBy.push(uid);
      changed = true;
    }
  }
  if (conv.userPrefs?.[uid]?.markedUnread) {
    conv.userPrefs[uid] = {...conv.userPrefs[uid], markedUnread: false, updatedAt: Date.now()};
    changed = true;
  }
  if (changed) {
    scheduleSaveToSupabase();
    broadcastToUsers(conv.memberIds, {type: 'conversation:read', conversationId: conv.id, userId: uid});
    for (const mid of conv.memberIds) {
      sendToUser(mid, {type: 'conversation:updated', conversation: buildConversationDto(conv, mid)});
    }
  }
  res.json({ok: true});
});

app.delete('/api/conversations/:id/messages/:messageId', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const rawScope = req.query.scope;
  const scope: 'me' | 'other' | 'everyone' = rawScope === 'me' ? 'me' : rawScope === 'other' ? 'other' : 'everyone';
  const conv = await resolveConversationForMember(String(req.params.id), uid);
  if (!conv) {
    res.status(403).json({error: 'Access denied'});
    return;
  }
  const msg = store.messages.find((m) => m.id === String(req.params.messageId) && m.conversationId === conv.id);
  if (!msg) {
    res.status(404).json({error: 'Message not found'});
    return;
  }
  if (scope === 'me') {
    msg.deletedForUserIds = Array.from(new Set([...(msg.deletedForUserIds || []), uid]));
    store.deletedMessagesByUser = addUserTombstone(store.deletedMessagesByUser, uid, msg.id);
    scheduleSave(true);
    if (!(await persistChanges(res))) return;
    sendToUser(uid, {type: 'conversation:updated', conversation: buildConversationDto(conv, uid)});
    res.json({ok: true, scope: 'me'});
    return;
  }
  const isGroupAdmin = conv.type === 'group' && conv.adminIds.includes(uid);
  if (msg.senderId !== uid && !isGroupAdmin) {
    res.status(403).json({error: 'Not allowed to delete this message for others'});
    return;
  }
  if (scope === 'other') {
    const otherMemberIds = conv.memberIds.filter((mid) => mid !== uid);
    msg.deletedForUserIds = Array.from(new Set([...(msg.deletedForUserIds || []), ...otherMemberIds]));
    for (const mid of otherMemberIds) {
      store.deletedMessagesByUser = addUserTombstone(store.deletedMessagesByUser, mid, msg.id);
    }
    msg.deletedForOthers = true;
    scheduleSave(true);
    if (!(await persistChanges(res))) return;
    broadcastToUsers(otherMemberIds, {type: 'message:deleted', conversationId: conv.id, messageId: msg.id});
    sendToUser(uid, {type: 'message:updated', message: msg});
    for (const mid of conv.memberIds) {
      sendToUser(mid, {type: 'conversation:updated', conversation: buildConversationDto(conv, mid)});
    }
    res.json({ok: true, scope: 'other', message: msg});
    return;
  }
  msg.deleted = true;
  msg.text = '';
  msg.attachment = undefined;
  store.deletedMessageIds = mergeIdLists(store.deletedMessageIds, [msg.id]).slice(-5000);
  scheduleSave(true);
  if (!(await persistChanges(res))) return;
  broadcastToUsers(conv.memberIds, {type: 'message:deleted', conversationId: conv.id, messageId: msg.id});
  for (const mid of conv.memberIds) {
    sendToUser(mid, {type: 'conversation:updated', conversation: buildConversationDto(conv, mid)});
  }
  res.json({ok: true, scope: 'everyone'});
});

app.delete('/api/messages/:id', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const messageId = String(req.params.id || '').trim();
  const rawScope = req.query.scope;
  const scope: 'me' | 'other' | 'everyone' = rawScope === 'me' ? 'me' : rawScope === 'other' ? 'other' : 'everyone';
  let msg = store.messages.find((m) => m.id === messageId);
  if (!msg) {
    await ensureLoadedFromSupabase(true);
    msg = store.messages.find((m) => m.id === messageId);
  }
  if (!msg) {
    store.deletedMessagesByUser = addUserTombstone(store.deletedMessagesByUser, uid, messageId);
    res.json({ok: true, scope});
    return;
  }
  const conv = await resolveConversationForMember(msg.conversationId, uid);
  if (!conv) {
    res.status(403).json({error: 'Access denied'});
    return;
  }
  if (scope === 'me') {
    msg.deletedForUserIds = Array.from(new Set([...(msg.deletedForUserIds || []), uid]));
    store.deletedMessagesByUser = addUserTombstone(store.deletedMessagesByUser, uid, msg.id);
    scheduleSave(true);
    if (!(await persistChanges(res))) return;
    res.json({ok: true, scope: 'me'});
    return;
  }
  const isGroupAdmin = conv.type === 'group' && conv.adminIds.includes(uid);
  if (msg.senderId !== uid && !isGroupAdmin) {
    res.status(403).json({error: 'Not allowed to delete this message for others'});
    return;
  }
  if (scope === 'other') {
    const otherMemberIds = conv.memberIds.filter((mid) => mid !== uid);
    msg.deletedForUserIds = Array.from(new Set([...(msg.deletedForUserIds || []), ...otherMemberIds]));
    for (const mid of otherMemberIds) {
      store.deletedMessagesByUser = addUserTombstone(store.deletedMessagesByUser, mid, msg.id);
    }
    msg.deletedForOthers = true;
  } else {
    msg.deleted = true;
    msg.text = '';
    msg.attachment = undefined;
    store.deletedMessageIds = mergeIdLists(store.deletedMessageIds, [msg.id]).slice(-5000);
  }
  scheduleSave(true);
  if (!(await persistChanges(res))) return;
  broadcastToUsers(conv.memberIds, {type: 'message:deleted', conversationId: conv.id, messageId: msg.id});
  for (const mid of conv.memberIds) {
    sendToUser(mid, {type: 'conversation:updated', conversation: buildConversationDto(conv, mid)});
  }
  res.json({ok: true, scope});
});

app.post('/api/conversations/:id/messages/bulk-delete', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const conv = await resolveConversationForMember(String(req.params.id), uid);
  if (!conv) {
    res.status(403).json({error: 'Access denied'});
    return;
  }
  const rawScope = req.body?.scope;
  const scope: 'me' | 'other' | 'everyone' = rawScope === 'everyone' ? 'everyone' : rawScope === 'other' ? 'other' : 'me';
  const rawIds = req.body?.messageIds;
  if (!Array.isArray(rawIds) || rawIds.length === 0 || rawIds.length > 200) {
    res.status(400).json({error: 'Provide between 1 and 200 message IDs'});
    return;
  }
  const uniqueIds = Array.from(
    new Set(rawIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0 && id.length <= 128)),
  );
  if (uniqueIds.length === 0) {
    res.status(400).json({error: 'No valid message IDs provided'});
    return;
  }

  const targetIdSet = new Set(uniqueIds);
  const targets = store.messages.filter((m) => m.conversationId === conv.id && targetIdSet.has(m.id));
  if (targets.length === 0) {
    res.json({ok: true, scope, deletedIds: []});
    return;
  }

  const isGroupAdmin = conv.type === 'group' && conv.adminIds.includes(uid);
  if (scope === 'other') {
    const ownTargets = targets.filter((m) => m.senderId === uid || isGroupAdmin);
    const otherTargets = targets.filter((m) => m.senderId !== uid && !isGroupAdmin);
    if (ownTargets.length === 0) {
      res.status(403).json({error: 'Not allowed to delete selected messages for the other person'});
      return;
    }
    const otherMemberIds = conv.memberIds.filter((mid) => mid !== uid);
    const deletedForOtherIds: string[] = [];
    const deletedForMeIds: string[] = [];
    for (const msg of ownTargets) {
      msg.deletedForUserIds = Array.from(new Set([...(msg.deletedForUserIds || []), ...otherMemberIds]));
      for (const mid of otherMemberIds) {
        store.deletedMessagesByUser = addUserTombstone(store.deletedMessagesByUser, mid, msg.id);
      }
      msg.deletedForOthers = true;
      deletedForOtherIds.push(msg.id);
    }
    for (const msg of otherTargets) {
      msg.deletedForUserIds = Array.from(new Set([...(msg.deletedForUserIds || []), uid]));
      store.deletedMessagesByUser = addUserTombstone(store.deletedMessagesByUser, uid, msg.id);
      deletedForMeIds.push(msg.id);
    }
    scheduleSave(true);
    if (!(await persistChanges(res))) return;
    for (const messageId of deletedForOtherIds) {
      broadcastToUsers(otherMemberIds, {type: 'message:deleted', conversationId: conv.id, messageId});
    }
    for (const msg of ownTargets) {
      sendToUser(uid, {type: 'message:updated', message: msg});
    }
    for (const mid of conv.memberIds) {
      sendToUser(mid, {type: 'conversation:updated', conversation: buildConversationDto(conv, mid)});
    }
    res.json({
      ok: true,
      scope: 'other',
      deletedIds: deletedForMeIds,
      deletedForOtherIds,
      deletedForMeIds,
    });
    return;
  }

  if (scope === 'everyone') {
    const ownTargets = targets.filter((m) => m.senderId === uid || isGroupAdmin);
    const otherTargets = targets.filter((m) => m.senderId !== uid && !isGroupAdmin);
    if (ownTargets.length === 0) {
      res.status(403).json({error: 'Not allowed to delete selected messages for everyone'});
      return;
    }
    const deletedForEveryoneIds: string[] = [];
    const deletedForMeIds: string[] = [];
    for (const msg of ownTargets) {
      if (!msg.deleted) {
        msg.deleted = true;
        msg.text = '';
        msg.attachment = undefined;
      }
      deletedForEveryoneIds.push(msg.id);
    }
    if (deletedForEveryoneIds.length > 0) {
      store.deletedMessageIds = mergeIdLists(store.deletedMessageIds, deletedForEveryoneIds).slice(-5000);
    }
    for (const msg of otherTargets) {
      msg.deletedForUserIds = Array.from(new Set([...(msg.deletedForUserIds || []), uid]));
      store.deletedMessagesByUser = addUserTombstone(store.deletedMessagesByUser, uid, msg.id);
      deletedForMeIds.push(msg.id);
    }
    scheduleSave(true);
    if (!(await persistChanges(res))) return;
    for (const messageId of deletedForEveryoneIds) {
      broadcastToUsers(conv.memberIds, {type: 'message:deleted', conversationId: conv.id, messageId});
    }
    for (const mid of conv.memberIds) {
      sendToUser(mid, {type: 'conversation:updated', conversation: buildConversationDto(conv, mid)});
    }
    res.json({
      ok: true,
      scope: 'everyone',
      deletedIds: [...deletedForEveryoneIds, ...deletedForMeIds],
      deletedForEveryoneIds,
      deletedForMeIds,
    });
    return;
  }

  const deletedIds: string[] = [];
  for (const msg of targets) {
    msg.deletedForUserIds = Array.from(new Set([...(msg.deletedForUserIds || []), uid]));
    store.deletedMessagesByUser = addUserTombstone(store.deletedMessagesByUser, uid, msg.id);
    deletedIds.push(msg.id);
  }
  scheduleSave(true);
  if (!(await persistChanges(res))) return;
  sendToUser(uid, {type: 'conversation:updated', conversation: buildConversationDto(conv, uid)});
  res.json({ok: true, scope: 'me', deletedIds});
});

app.patch('/api/conversations/:id/messages/:messageId', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const conv = await resolveConversationForMember(String(req.params.id), uid, true);
  if (!conv) {
    res.status(403).json({error: 'Access denied'});
    return;
  }
  const msg = store.messages.find((m) => m.id === String(req.params.messageId) && m.conversationId === conv.id);
  if (!msg || msg.deleted) {
    res.status(404).json({error: 'Message not found'});
    return;
  }
  if (msg.senderId !== uid) {
    res.status(403).json({error: 'Only the sender can edit this message'});
    return;
  }
  const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 4000) : '';
  if (!text) {
    res.status(400).json({error: 'Message cannot be empty'});
    return;
  }
  msg.text = text;
  msg.editedAt = Date.now();
  scheduleSave(true);
  if (!(await persistChanges(res))) return;
  broadcastToUsers(conv.memberIds, {type: 'message:updated', message: msg});
  res.json({message: msg});
});


// Secure Uploads (<= 5MB)
app.post('/api/uploads', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const {name, mimeType, base64, conversationId} = req.body || {};
  if (typeof conversationId === 'string' && conversationId.trim()) {
    const conv = await resolveConversationForMember(conversationId.trim(), uid);
    if (!conv && !req.body?.recipientId) {
      res.status(403).json({error: 'Access denied'});
      return;
    }
  }
  if (typeof name !== 'string' || typeof mimeType !== 'string' || typeof base64 !== 'string') {
    res.status(400).json({error: 'Invalid upload payload'});
    return;
  }
  const allowed = ALLOWED_UPLOAD_TYPES[mimeType];
  if (!allowed) {
    res.status(400).json({error: 'Unsupported file type'});
    return;
  }
  const buf = Buffer.from(base64, 'base64');
  if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) {
    res.status(413).json({error: 'File must be 5 MB or smaller'});
    return;
  }
  const id = crypto.randomUUID();
  const fileName = `${id}${allowed.ext}`;
  const fullPath = path.resolve(UPLOADS_DIR, fileName);
  if (!fullPath.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(400).json({error: 'Invalid path'});
    return;
  }
  fs.writeFileSync(fullPath, buf);
  const safeName = sanitizeFileName(name);
  store.uploads[id] = {name: safeName, mimeType, size: buf.length, ownerId: uid, fileName};
  scheduleSave(true);
  try {
    await flushSaveToSupabase();
  } catch (error) {
    console.error('Could not persist upload metadata:', error);
    res.status(503).json({error: 'Could not save upload. Please retry.'});
    return;
  }
  res.status(201).json({
    id,
    name: safeName,
    mimeType,
    size: buf.length,
    url: `/api/uploads/${id}`,
  });
});

app.get('/api/uploads/:id', async (req, res) => {
  const id = String(req.params.id);
  let meta = store.uploads[id];
  if (!meta) {
    await ensureLoadedFromSupabase(true);
    meta = store.uploads[id];
  }
  if (!meta) {
    res.status(404).json({error: 'File not found'});
    return;
  }
  if (meta.url && SUPABASE_URL) {
    const supabaseBase = SUPABASE_URL.replace(/\/+$/, '');
    if (meta.url.startsWith(`${supabaseBase}/storage/v1/`)) {
      res.redirect(302, meta.url);
      return;
    }
  }
  const fullPath = path.resolve(UPLOADS_DIR, meta.fileName);
  if (!fullPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(fullPath)) {
    res.status(404).json({error: 'File missing'});
    return;
  }
  const allowed = ALLOWED_UPLOAD_TYPES[meta.mimeType];
  res.setHeader('Content-Type', meta.mimeType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Disposition',
    `${allowed?.inlineSafe ? 'inline' : 'attachment'}; filename="${meta.name.replace(/["\r\n]/g, '')}"`,
  );
  res.sendFile(fullPath);
});

function toStoryDto(story: StoredStory, viewerId: string) {
  const user = store.users.find((item) => item.id === story.userId);
  if (!user) return null;
  const viewerIds = (story.viewerIds || []).filter((id) => id !== story.userId);
  return {
    id: story.id,
    clientId: story.clientId,
    userId: story.userId,
    user: sanitizeUser(user, viewerId),
    text: story.text,
    attachment: story.attachment,
    audioAttachment: story.audioAttachment,
    createdAt: story.createdAt,
    expiresAt: story.expiresAt,
    viewerCount: viewerIds.length,
    background: story.background,
    fontStyle: story.fontStyle,
    scale: story.scale,
    fit: story.fit,
    viewedByMe: viewerIds.includes(viewerId),
    viewers: story.userId === viewerId
      ? viewerIds
          .map((id) => {
            const viewer = store.users.find((item) => item.id === id);
            return viewer
              ? {userId: id, user: sanitizeUser(viewer, viewerId), viewedAt: story.viewerTimestamps?.[id] || story.createdAt}
              : null;
          })
          .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
          .sort((a, b) => b.viewedAt - a.viewedAt)
      : undefined,
  };
}

app.get('/api/stories', authMiddleware, (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const user = store.users.find((item) => item.id === uid)!;
  const cutoff = Date.now();
  const active = (store.stories || []).filter((story) => story.expiresAt > cutoff);
  if (active.length !== (store.stories || []).length) {
    store.stories = active;
    scheduleSaveToSupabase();
  }
  const stories = active
    .filter((story) => story.userId === uid || (user.contactIds.includes(story.userId) && !(user.blockedIds || []).includes(story.userId) && !(store.users.find((item) => item.id === story.userId)?.blockedIds || []).includes(uid)))
    .map((story) => toStoryDto(story, uid))
    .filter((story): story is NonNullable<typeof story> => Boolean(story))
    .sort((a, b) => a.createdAt - b.createdAt);
  res.json({stories});
});

function extractSupabaseError(raw: string, fallback: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  try {
    const parsed = JSON.parse(trimmed) as {message?: unknown; error?: unknown};
    const msg = typeof parsed.message === 'string'
      ? parsed.message
      : typeof parsed.error === 'string'
        ? parsed.error
        : '';
    if (msg.trim()) return msg.trim().replace(/\s+/g, ' ').slice(0, 200);
  } catch {
    // Plain-text error body
  }
  return trimmed.replace(/\s+/g, ' ').slice(0, 200);
}

async function ensureSupabaseBucket(baseUrl: string, bucketName: string, includeSizeLimit = true): Promise<void> {
  if (!SUPABASE_KEY) return;
  const payload: Record<string, unknown> = {
    id: bucketName,
    name: bucketName,
    public: true,
  };
  if (includeSizeLimit) {
    payload.file_size_limit = MAX_STORY_VIDEO_BYTES;
  }
  const createRes = await fetch(`${baseUrl}/storage/v1/bucket`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (createRes.ok || createRes.status === 409) return;
  const errText = await createRes.text().catch(() => '');
  if (/already exists|duplicate/i.test(errText)) return;
  if (includeSizeLimit && /file_size_limit|limit|size|exceed/i.test(errText)) {
    await ensureSupabaseBucket(baseUrl, bucketName, false).catch(() => {});
  }
}

async function requestSignedUploadUrl(baseUrl: string, encodedBucket: string, objectPath: string) {
  return fetch(`${baseUrl}/storage/v1/object/upload/sign/${encodedBucket}/${objectPath}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });
}

app.post('/api/stories/upload-url', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const {name, mimeType, size} = req.body || {};
  if (typeof name !== 'string' || !name.trim() || typeof mimeType !== 'string' || typeof size !== 'number' || !Number.isFinite(size)) {
    res.status(400).json({error: 'Invalid story video upload payload'});
    return;
  }
  const allowed = ALLOWED_UPLOAD_TYPES[mimeType];
  if (!allowed || !mimeType.startsWith('video/')) {
    res.status(400).json({error: 'Unsupported story video type'});
    return;
  }
  const byteSize = Math.floor(size);
  if (byteSize <= 0) {
    res.status(400).json({error: 'Invalid video size'});
    return;
  }
  if (byteSize > MAX_STORY_VIDEO_BYTES) {
    res.status(413).json({error: 'Story video must be 50 MB or smaller'});
    return;
  }
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    res.status(503).json({error: 'Direct video storage is not configured on the server', fallbackAvailable: true});
    return;
  }

  const id = crypto.randomUUID();
  const safeName = sanitizeFileName(name);
  const objectPath = `videos/${uid}/${id}${allowed.ext}`;
  const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
  const encodedBucket = encodeURIComponent(SUPABASE_STORAGE_BUCKET);

  try {
    await ensureSupabaseBucket(baseUrl, SUPABASE_STORAGE_BUCKET).catch(() => {});
    let signRes = await requestSignedUploadUrl(baseUrl, encodedBucket, objectPath);
    if (!signRes.ok) {
      let errText = await signRes.text().catch(() => '');
      let reason = extractSupabaseError(errText, `HTTP ${signRes.status}`);
      if (signRes.status === 404 || /bucket|not found/i.test(reason)) {
        await ensureSupabaseBucket(baseUrl, SUPABASE_STORAGE_BUCKET, false).catch(() => {});
        signRes = await requestSignedUploadUrl(baseUrl, encodedBucket, objectPath);
        if (!signRes.ok) {
          errText = await signRes.text().catch(() => '');
          reason = extractSupabaseError(errText, `HTTP ${signRes.status}`);
        }
      }
      if (!signRes.ok) {
        console.error('Supabase signed upload URL error:', signRes.status, errText);
        res.status(502).json({
          error: `Could not prepare direct video upload: ${reason}`,
          fallbackAvailable: true,
        });
        return;
      }
    }
    const signData = (await signRes.json().catch(() => ({}))) as {url?: string; token?: string};
    if (typeof signData.url !== 'string' || !signData.url) {
      res.status(502).json({error: 'Invalid signed upload URL returned by storage', fallbackAvailable: true});
      return;
    }
    const uploadUrl = signData.url.startsWith('http://') || signData.url.startsWith('https://')
      ? signData.url
      : `${baseUrl}/storage/v1${signData.url.startsWith('/') ? '' : '/'}${signData.url}`;
    const publicUrl = `${baseUrl}/storage/v1/object/public/${encodedBucket}/${objectPath}`;

    store.uploads[id] = {
      name: safeName,
      mimeType,
      size: byteSize,
      ownerId: uid,
      fileName: `${id}${allowed.ext}`,
      url: publicUrl,
      storagePath: objectPath,
    };
    scheduleSave();
    await flushSaveToSupabase();

    res.status(201).json({
      id,
      uploadUrl,
      token: signData.token,
      publicUrl,
      name: safeName,
      mimeType,
      size: byteSize,
      storagePath: objectPath,
    });
  } catch (err) {
    console.error('Could not create story upload URL:', err);
    res.status(503).json({
      error: 'Could not persist story video upload metadata. Please retry.',
      fallbackAvailable: true,
    });
  }
});

app.post(
  '/api/stories/upload-video',
  authMiddleware,
  express.raw({type: ['video/mp4', 'video/webm', 'video/quicktime'], limit: '50mb'}),
  async (req: AuthedRequest, res) => {
    const uid = req.userId!;
    const rawContentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const allowed = ALLOWED_UPLOAD_TYPES[rawContentType];
    if (!allowed || !rawContentType.startsWith('video/')) {
      res.status(400).json({error: 'Unsupported story video type'});
      return;
    }
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (buf.length === 0) {
      res.status(400).json({error: 'Video file is empty'});
      return;
    }
    if (buf.length > MAX_STORY_VIDEO_BYTES) {
      res.status(413).json({error: 'Story video must be 50 MB or smaller'});
      return;
    }
    let decodedName = `video${allowed.ext}`;
    const rawNameHeader = req.headers['x-file-name'];
    if (typeof rawNameHeader === 'string' && rawNameHeader.trim()) {
      try {
        decodedName = decodeURIComponent(rawNameHeader.trim());
      } catch {
        decodedName = rawNameHeader.trim();
      }
    }
    const id = crypto.randomUUID();
    const safeName = sanitizeFileName(decodedName);
    const fileName = `${id}${allowed.ext}`;
    const objectPath = `videos/${uid}/${fileName}`;

    if (SUPABASE_URL && SUPABASE_KEY) {
      const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
      const encodedBucket = encodeURIComponent(SUPABASE_STORAGE_BUCKET);
      try {
        await ensureSupabaseBucket(baseUrl, SUPABASE_STORAGE_BUCKET).catch(() => {});
        const uploadRes = await fetch(`${baseUrl}/storage/v1/object/${encodedBucket}/${objectPath}`, {
          method: 'POST',
          headers: {
            apikey: SUPABASE_KEY,
            Authorization: `Bearer ${SUPABASE_KEY}`,
            'Content-Type': rawContentType,
            'x-upsert': 'true',
          },
          body: new Uint8Array(buf),
        });
        if (uploadRes.ok) {
          const publicUrl = `${baseUrl}/storage/v1/object/public/${encodedBucket}/${objectPath}`;
          store.uploads[id] = {
            name: safeName,
            mimeType: rawContentType,
            size: buf.length,
            ownerId: uid,
            fileName,
            url: publicUrl,
            storagePath: objectPath,
          };
          scheduleSave();
          await flushSaveToSupabase().catch(() => {});
          res.status(201).json({id, name: safeName, mimeType: rawContentType, size: buf.length, url: publicUrl});
          return;
        }
        const errText = await uploadRes.text().catch(() => '');
        console.error('Supabase fallback video upload error:', uploadRes.status, extractSupabaseError(errText, `HTTP ${uploadRes.status}`));
      } catch (err) {
        console.error('Supabase fallback video upload exception:', err);
      }
    }

    const fullPath = path.resolve(UPLOADS_DIR, fileName);
    if (!fullPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({error: 'Invalid path'});
      return;
    }
    fs.writeFileSync(fullPath, buf);
    store.uploads[id] = {name: safeName, mimeType: rawContentType, size: buf.length, ownerId: uid, fileName};
    scheduleSave();
    await flushSaveToSupabase().catch(() => {});
    res.status(201).json({
      id,
      name: safeName,
      mimeType: rawContentType,
      size: buf.length,
      url: `/api/uploads/${id}`,
    });
  },
);

app.post('/api/stories', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const clientId = typeof req.body?.clientId === 'string' && /^[a-f0-9-]{36}$/i.test(req.body.clientId)
    ? req.body.clientId
    : undefined;
  const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 500) : '';
  const attachmentId = typeof req.body?.attachmentId === 'string' ? req.body.attachmentId : '';
  const imageDataUrl = typeof req.body?.imageDataUrl === 'string' ? req.body.imageDataUrl : '';
  const allowedBackgrounds = new Set([
    'linear-gradient(145deg,#25335e,#131b37)',
    'linear-gradient(145deg,#4f46a5,#7b48b5)',
    'linear-gradient(145deg,#1d4d5b,#1f6f78)',
    'linear-gradient(145deg,#334155,#1e293b)',
    'linear-gradient(145deg,#7c3a56,#4c2341)',
    'linear-gradient(145deg,#8a5a2b,#5c3a21)',
    'linear-gradient(135deg,#673de6,#c026d3)',
    'linear-gradient(135deg,#ec4899,#f97316)',
    'linear-gradient(135deg,#0f766e,#22c55e)',
    'linear-gradient(135deg,#1d4ed8,#06b6d4)',
    'linear-gradient(135deg,#111827,#4b5563)',
    'linear-gradient(135deg,#b45309,#facc15)',
  ]);
  const background = typeof req.body?.background === 'string' && allowedBackgrounds.has(req.body.background)
    ? req.body.background
    : undefined;
  const fontStyle = req.body?.fontStyle === 'serif' ? 'serif' : 'sans';
  const scale = typeof req.body?.scale === 'number' && Number.isFinite(req.body.scale)
    ? Math.min(2.5, Math.max(1, req.body.scale))
    : 1;
  const fit = req.body?.fit === 'cover' ? 'cover' : 'contain';
  let attachment: StoredAttachment | undefined;
  if (imageDataUrl) {
    const dataUrlMatch = imageDataUrl.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/);
    const imageBytes = dataUrlMatch ? Buffer.from(dataUrlMatch[1], 'base64') : null;
    if (!dataUrlMatch || !imageBytes || imageBytes.length > 120 * 1024 ||
        imageBytes.toString('base64') !== dataUrlMatch[1] ||
        imageBytes[0] !== 0xff || imageBytes[1] !== 0xd8 ||
        imageBytes[imageBytes.length - 2] !== 0xff || imageBytes[imageBytes.length - 1] !== 0xd9) {
      res.status(400).json({error: 'Story photo must be a JPEG image no larger than 120 KB'});
      return;
    }
    attachment = {
      id: crypto.randomUUID(),
      name: 'story.jpg',
      mimeType: 'image/jpeg',
      size: imageBytes.length,
      url: imageDataUrl,
      kind: 'image',
    };
  } else if (attachmentId) {
    if (!store.uploads[attachmentId]) {
      try {
        await ensureLoaded();
      } catch (error) {
        console.error('Could not refresh upload metadata:', error);
      }
    }
    const meta = store.uploads[attachmentId];
    if (!meta || meta.ownerId !== uid || !(meta.mimeType.startsWith('image/') || meta.mimeType.startsWith('video/'))) {
      res.status(400).json({error: 'Story photo or video is invalid'});
      return;
    }
    const maxBytes = meta.mimeType.startsWith('video/') ? MAX_STORY_VIDEO_BYTES : MAX_UPLOAD_BYTES;
    if (meta.size > maxBytes) {
      res.status(413).json({error: meta.mimeType.startsWith('video/') ? 'Story video must be 50 MB or smaller' : 'File must be 5 MB or smaller'});
      return;
    }
    const kind = meta.mimeType.startsWith('video/') ? 'video' : 'image';
    attachment = {
      id: attachmentId,
      name: meta.name,
      mimeType: meta.mimeType,
      size: meta.size,
      url: meta.url || `/api/uploads/${attachmentId}`,
      kind,
    };
  }
  const audioAttachmentId = typeof req.body?.audioAttachmentId === 'string' ? req.body.audioAttachmentId : '';
  let audioAttachment: StoredAttachment | undefined;
  if (audioAttachmentId) {
    const meta = store.uploads[audioAttachmentId];
    if (!meta || meta.ownerId !== uid || !meta.mimeType.startsWith('audio/')) {
      res.status(400).json({error: 'Story audio is invalid'});
      return;
    }
    audioAttachment = {
      id: audioAttachmentId,
      name: meta.name,
      mimeType: meta.mimeType,
      size: meta.size,
      url: `/api/uploads/${audioAttachmentId}`,
      kind: 'audio',
    };
  }
  if (!text && !attachment && !audioAttachment) {
    res.status(400).json({error: 'A story needs text, a photo, video, or audio'});
    return;
  }
  const now = Date.now();
  const story: StoredStory = {
    id: crypto.randomUUID(),
    clientId,
    userId: uid,
    text,
    attachment,
    audioAttachment,
    createdAt: now,
    expiresAt: now + 24 * 60 * 60 * 1000,
    viewerIds: [],
    viewerTimestamps: {},
    background,
    fontStyle,
    scale,
    fit,
  };
  const previousStories = store.stories || [];
  store.stories = [...previousStories.filter((item) => item.expiresAt > now), story];
  scheduleSave();
  try {
    await flushSaveToSupabase();
  } catch (error) {
    console.error('Could not persist new story:', error);
    store.stories = previousStories;
    scheduleSave();
    res.status(503).json({error: 'Could not persist story. Please retry.'});
    return;
  }
  const dto = toStoryDto(story, uid);
  if (!dto) {
    res.status(500).json({error: 'Could not load story owner'});
    return;
  }
  res.status(201).json({story: dto});
});

const deleteStoryHandler = async (req: AuthedRequest, res: Response) => {
  try {
    await ensureLoaded();
  } catch (error) {
    console.error('Could not load current stories before deletion:', error);
    res.status(503).json({error: 'Could not load current stories. Please retry.'});
    return;
  }

  const uid = req.userId!;
  const storyId = String(req.params.id);
  const existingStories = store.stories || [];
  const story = existingStories.find(
    (item) => String(item.id) === String(storyId),
  );
  if (!story) {
    res.status(404).json({error: 'Story not found'});
    return;
  }
  if (String(story.userId || story.ownerId) !== String(uid)) {
    res.status(403).json({error: 'Access denied'});
    return;
  }
  const previousDeletedStoryIds = store.deletedStoryIds || [];
  store.deletedStoryIds = mergeDeletedStoryIds(previousDeletedStoryIds, [storyId]);
  store.stories = existingStories.filter(
    (item) => String(item.id) !== String(storyId) || String(item.userId || item.ownerId) !== String(uid),
  );
  scheduleSave();
  try {
    await flushSaveToSupabase();
  } catch (error) {
    console.error('Could not persist story deletion:', error);
    store.stories = existingStories;
    store.deletedStoryIds = previousDeletedStoryIds;
    scheduleSave();
    res.status(503).json({error: 'Could not persist story deletion. Please retry.'});
    return;
  }
  res.json({ok: true});
};

app.delete('/api/stories/:id', authMiddleware, deleteStoryHandler);
app.post('/api/stories/:id/delete', authMiddleware, deleteStoryHandler);

app.post('/api/stories/:id/view', authMiddleware, (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const story = (store.stories || []).find(
    (item) => item.id === String(req.params.id) && item.expiresAt > Date.now(),
  );
  if (!story) {
    res.status(404).json({error: 'Story not found'});
    return;
  }
  const owner = store.users.find((item) => item.id === story.userId);
  const viewer = store.users.find((item) => item.id === uid);
  if (story.userId !== uid && (!owner || !viewer?.contactIds.includes(owner.id) || viewer.blockedIds?.includes(owner.id) || owner.blockedIds?.includes(uid))) {
    res.status(403).json({error: 'Access denied'});
    return;
  }
  if (!story.viewerIds.includes(uid)) {
    if (uid !== story.userId) {
      story.viewerIds.push(uid);
      story.viewerTimestamps = {...story.viewerTimestamps, [uid]: Date.now()};
      scheduleSaveToSupabase();
    }
  }
  res.json({ok: true});
});

app.post('/api/stories/reply', authMiddleware, async (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const targetId = typeof req.body?.userId === 'string' ? req.body.userId : '';
  const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 1000) : '';
  if (!text || !targetId || targetId === uid) {
    res.status(400).json({error: 'A story reply and recipient are required'});
    return;
  }
  const target = store.users.find((user) => user.id === targetId);
  const sender = store.users.find((user) => user.id === uid);
  if (!target || !sender?.contactIds.includes(targetId) || sender.blockedIds?.includes(targetId) || target.blockedIds?.includes(uid)) {
    res.status(403).json({error: 'Story owner is not a friend'});
    return;
  }
  let conv = store.conversations.find(
    (item) => item.type === 'direct' && item.memberIds.includes(uid) && item.memberIds.includes(targetId),
  );
  if (!conv) {
    const now = Date.now();
    conv = {
      id: crypto.randomUUID(),
      type: 'direct',
      name: target.displayName,
      description: '',
      avatarColor: target.avatarColor,
      memberIds: [uid, targetId],
      adminIds: [],
      createdBy: uid,
      createdAt: now,
      updatedAt: now,
    };
    store.conversations.push(conv);
  }
  const message: StoredMessage = {
    id: crypto.randomUUID(),
    conversationId: conv.id,
    senderId: uid,
    text,
    readBy: [uid],
    createdAt: Date.now(),
  };
  store.messages.push(message);
  conv.updatedAt = message.createdAt;
  scheduleSave(true);
  try {
    await flushSaveToSupabase();
  } catch (error) {
    console.error('Could not persist story reply:', error);
    res.status(503).json({error: 'Could not persist story reply. Please retry.'});
    return;
  }
  for (const memberId of conv.memberIds) {
    sendToUser(memberId, {type: 'message:created', message});
    sendToUser(memberId, {type: 'conversation:updated', conversation: buildConversationDto(conv, memberId)});
  }
  res.status(201).json({conversation: buildConversationDto(conv, uid), message});
});

function pushCallSignal(toUserId: string, event: Record<string, unknown>) {
  if (!Array.isArray(store.callSignals)) store.callSignals = [];
  const cutoff = Date.now() - 60_000;
  store.callSignals = store.callSignals.filter((s) => s.createdAt > cutoff);
  const requestedId = typeof event.clientSignalId === 'string' ? event.clientSignalId : '';
  if (requestedId && store.callSignals.some((signal) => signal.id === requestedId)) return;
  store.callSignals.push({
    id: requestedId || crypto.randomUUID(),
    toUserId,
    event,
    createdAt: Date.now(),
  });
}

app.get('/api/calls/signals', authMiddleware, (req: AuthedRequest, res) => {
  const uid = req.userId!;
  if (!Array.isArray(store.callSignals)) {
    res.json({events: []});
    return;
  }
  const cutoff = Date.now() - 60_000;
  const active = store.callSignals.filter((signal) => signal.createdAt > cutoff);
  if (active.length !== store.callSignals.length) {
    store.callSignals = active;
    scheduleSaveToSupabase();
  }
  const mine = active.filter((signal) => signal.toUserId === uid);
  const activeCallIds = new Set(store.calls.filter((call) => call.status === 'ringing' || call.status === 'active').map((call) => call.id));
  res.json({
    events: mine
      .filter((signal) => {
        const callId = typeof signal.event.callId === 'string' ? signal.event.callId : '';
        const type = String(signal.event.type || '');
        if (!callId) return true;
        const call = store.calls.find((item) => item.id === callId);
        if (call && usersBlockEachOther(call.callerId, call.calleeId)) return false;
        if (type === 'call:incoming') return activeCallIds.has(callId);
        return Boolean(call);
      })
      .map((signal) => ({...signal.event, signalId: signal.id})),
  });
});

app.post('/api/calls/signal', authMiddleware, async (req: AuthedRequest, res) => {
  const senderId = req.userId!;
  const data = (req.body || {}) as Record<string, unknown>;
  const type = String(data.type || '');

  if (type === 'call:invite') {
    const toUserId = String(data.toUserId || '');
    const conversationId = String(data.conversationId || '');
    const callType: CallType = data.callType === 'video' ? 'video' : 'audio';
    const callId = typeof data.callId === 'string' && data.callId.length > 4 ? data.callId : crypto.randomUUID();
    let conv = store.conversations.find((c) => c.id === conversationId);
    if (!conv || !conv.memberIds.includes(senderId) || !conv.memberIds.includes(toUserId)) {
      await ensureLoadedFromSupabase(true);
      conv = store.conversations.find((c) => c.id === conversationId);
    }
    if (!conv || !conv.memberIds.includes(senderId) || !conv.memberIds.includes(toUserId)) {
      res.status(403).json({error: 'Access denied'});
      return;
    }
    if (usersBlockEachOther(senderId, toUserId)) {
      res.status(403).json({error: 'This user is blocked'});
      return;
    }
    const caller = store.users.find((u) => u.id === senderId);
    if (!caller) {
      res.status(404).json({error: 'Caller not found'});
      return;
    }
    const callRecord: StoredCall = {
      id: callId,
      conversationId,
      callerId: senderId,
      calleeId: toUserId,
      type: callType,
      status: 'ringing',
      startedAt: Date.now(),
      durationSec: 0,
    };
    store.calls.push(callRecord);
    let callLogMessage: StoredMessage | null = null;
    if (isUserOnline(toUserId)) {
      pushCallSignal(toUserId, {
        type: 'call:incoming',
        callId,
        conversationId,
        callType,
        fromUser: sanitizeUser(caller, toUserId),
      });
    } else {
      callRecord.status = 'missed';
      callRecord.endedAt = Date.now();
      callLogMessage = addCallLogMessage(callRecord, 'missed', senderId);
      pushCallSignal(senderId, {type: 'call:unavailable', callId, toUserId});
    }
    scheduleSave();
    if (!(await persistChanges(res))) return;
    if (callLogMessage) broadcastCallLogMessage(callLogMessage);
    res.json({ok: true, callId});
    return;
  }

  if (
    type === 'call:accept' ||
    type === 'call:reject' ||
    type === 'call:end' ||
    type === 'call:offer' ||
    type === 'call:answer' ||
    type === 'call:ice' ||
    type === 'call:toggle_media'
  ) {
    const callId = String(data.callId || '');
    const call = store.calls.find((c) => c.id === callId);
    if (!call || (call.callerId !== senderId && call.calleeId !== senderId)) {
      res.status(404).json({error: 'Call not found'});
      return;
    }
    const peerId = call.callerId === senderId ? call.calleeId : call.callerId;
    if (usersBlockEachOther(senderId, peerId)) {
      res.status(403).json({error: 'This user is blocked'});
      return;
    }

    let callLogMessage: StoredMessage | null = null;
    if (type === 'call:accept') {
      if (call.status === 'ringing') {
        call.status = 'active';
        call.answeredAt = Date.now();
      }
    } else if (type === 'call:reject') {
      if (call.status === 'ringing' || call.status === 'active') {
        call.status = 'rejected';
        call.endedAt = Date.now();
        callLogMessage = addCallLogMessage(call, 'declined', senderId);
      }
    } else if (type === 'call:end') {
      if (call.status === 'ringing' || call.status === 'active') {
        call.endedAt = Date.now();
        if (call.answeredAt) {
          call.status = 'completed';
          call.durationSec = Math.max(0, Math.floor((call.endedAt - call.answeredAt) / 1000));
          callLogMessage = addCallLogMessage(call, 'completed', senderId);
        } else {
          call.status = call.callerId === senderId ? 'cancelled' : 'missed';
          callLogMessage = addCallLogMessage(call, 'missed', senderId);
        }
      }
    }

    pushCallSignal(peerId, {...data, fromUserId: senderId, callId});
    scheduleSave();
    if (!(await persistChanges(res))) return;
    if (callLogMessage) broadcastCallLogMessage(callLogMessage);
    res.json({ok: true});
    return;
  }

  res.json({ok: true});
});

// Calls History
app.get('/api/calls', authMiddleware, (req: AuthedRequest, res) => {
  const uid = req.userId!;
  const calls = store.calls
    .filter((c) => c.callerId === uid || c.calleeId === uid)
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, 60)
    .map((c) => {
      const peerId = c.callerId === uid ? c.calleeId : c.callerId;
      const peer = store.users.find((u) => u.id === peerId);
      return {
        ...c,
        direction: c.callerId === uid ? 'outgoing' : 'incoming',
        peer: peer ? sanitizeUser(peer, uid) : null,
      };
    });
  res.json({calls});
});

function broadcastPresence(userId: string) {
  const user = store.users.find((u) => u.id === userId);
  if (!user) return;
  const related = new Set<string>();
  for (const conv of store.conversations) {
    if (conv.memberIds.includes(userId)) {
      for (const m of conv.memberIds) {
        if (m !== userId) related.add(m);
      }
    }
  }
  for (const cid of user.contactIds) related.add(cid);
  const recipients = Array.from(related).filter((recipientId) => {
    const recipient = store.users.find((item) => item.id === recipientId);
    return recipient && !(user.blockedIds || []).includes(recipientId) && !(recipient.blockedIds || []).includes(userId);
  });
  broadcastToUsers(recipients, {
    type: 'presence:update',
    userId,
    online: user.showOnline !== false && isUserOnline(userId),
    lastSeen: user.showLastSeen === false ? 0 : user.lastSeen,
    presenceStatus: user.presenceStatus || 'available',
  });
}

// Create HTTP server & attach WebSocket server
const server = http.createServer(app);
const wss = new WebSocketServer({noServer: true});

server.on('upgrade', (req, socket, head) => {
  try {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else {
      socket.destroy();
    }
  } catch {
    socket.destroy();
  }
});

wss.on('connection', (ws) => {
  let authedUserId: string | null = null;
  const authTimeout = setTimeout(() => {
    if (!authedUserId) ws.close(4001, 'Auth timeout');
  }, 10000);

  ws.on('message', async (raw) => {
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(String(raw)) as Record<string, unknown>;
    } catch {
      return;
    }

    if (!authedUserId) {
      if (data.type === 'auth' && typeof data.token === 'string') {
        const uid = verifyToken(data.token);
        if (!uid || !store.users.some((u) => u.id === uid)) {
          ws.close(4002, 'Invalid token');
          return;
        }
        authedUserId = uid;
        clearTimeout(authTimeout);
        let set = socketsByUser.get(uid);
        if (!set) {
          set = new Set();
          socketsByUser.set(uid, set);
        }
        set.add(ws);
        userBySocket.set(ws, uid);
        ws.send(JSON.stringify({type: 'auth:ok', userId: uid}));
        broadcastPresence(uid);
      }
      return;
    }

    const senderId = authedUserId;
    const type = String(data.type || '');

    // Typing indicators
    if (type === 'typing:start' || type === 'typing:stop') {
      const convId = String(data.conversationId || '');
      const conv = store.conversations.find((c) => c.id === convId);
      if (!conv || !conv.memberIds.includes(senderId)) return;
      broadcastToUsers(conv.memberIds, {type, conversationId: convId, userId: senderId}, senderId);
      return;
    }

    // Real WebRTC Voice & Video Call Signaling
    if (type === 'call:invite') {
      const toUserId = String(data.toUserId || '');
      const conversationId = String(data.conversationId || '');
      const callType: CallType = data.callType === 'video' ? 'video' : 'audio';
      const callId = typeof data.callId === 'string' && data.callId.length > 4 ? data.callId : crypto.randomUUID();
      const conv = store.conversations.find((c) => c.id === conversationId);
      if (!conv || !conv.memberIds.includes(senderId) || !conv.memberIds.includes(toUserId)) return;
      if (usersBlockEachOther(senderId, toUserId)) return;

      const caller = store.users.find((u) => u.id === senderId);
      if (!caller) return;

      const callRecord: StoredCall = {
        id: callId,
        conversationId,
        callerId: senderId,
        calleeId: toUserId,
        type: callType,
        status: 'ringing',
        startedAt: Date.now(),
        durationSec: 0,
      };
      store.calls.push(callRecord);
      scheduleSave();

      if (isUserOnline(toUserId)) {
        sendToUser(toUserId, {
          type: 'call:incoming',
          callId,
          conversationId,
          callType,
          fromUser: sanitizeUser(caller, toUserId),
        });
        sendToUser(senderId, {type: 'call:ringing', callId, toUserId});
      } else {
        callRecord.status = 'missed';
        callRecord.endedAt = Date.now();
        const callLogMessage = addCallLogMessage(callRecord, 'missed', senderId);
        scheduleSave();
        try {
          await flushSaveToSupabase();
        } catch (err) {
          console.error('Could not persist missed call log:', err);
          return;
        }
        if (callLogMessage) broadcastCallLogMessage(callLogMessage);
        sendToUser(senderId, {type: 'call:unavailable', callId, toUserId});
      }
      return;
    }

    if (
      type === 'call:accept' ||
      type === 'call:reject' ||
      type === 'call:end' ||
      type === 'call:offer' ||
      type === 'call:answer' ||
      type === 'call:ice' ||
      type === 'call:toggle_media'
    ) {
      const callId = String(data.callId || '');
      const call = store.calls.find((c) => c.id === callId);
      if (!call || (call.callerId !== senderId && call.calleeId !== senderId)) return;
      const peerId = call.callerId === senderId ? call.calleeId : call.callerId;
      if (usersBlockEachOther(senderId, peerId)) return;

      let callLogMessage: StoredMessage | null = null;
      if (type === 'call:accept') {
        call.status = 'active';
        call.answeredAt = Date.now();
        scheduleSave();
      } else if (type === 'call:reject') {
        call.status = 'rejected';
        call.endedAt = Date.now();
        callLogMessage = addCallLogMessage(call, 'declined', senderId);
        scheduleSave();
      } else if (type === 'call:end') {
        call.endedAt = Date.now();
        if (call.answeredAt) {
          call.status = 'completed';
          call.durationSec = Math.max(0, Math.floor((call.endedAt - call.answeredAt) / 1000));
          callLogMessage = addCallLogMessage(call, 'completed', senderId);
        } else {
          call.status = call.callerId === senderId ? 'cancelled' : 'missed';
          callLogMessage = addCallLogMessage(call, 'missed', senderId);
        }
        scheduleSave();
      }

      if (callLogMessage) {
        try {
          await flushSaveToSupabase();
        } catch (err) {
          console.error('Could not persist call log:', err);
          return;
        }
        broadcastCallLogMessage(callLogMessage);
      }
      sendToUser(peerId, {...data, fromUserId: senderId, callId});
    }
  });

  ws.on('close', () => {
    clearTimeout(authTimeout);
    const uid = userBySocket.get(ws);
    if (!uid) return;
    userBySocket.delete(ws);
    const set = socketsByUser.get(uid);
    if (set) {
      set.delete(ws);
      if (set.size === 0) {
        socketsByUser.delete(uid);
        const user = store.users.find((u) => u.id === uid);
        if (user) {
          user.lastSeen = Date.now();
          scheduleSave();
        }
        broadcastPresence(uid);
      }
    }
  });
});

// Mount Vite dev middleware or serve built dist/
async function start() {
  if (!IS_PROD) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true, hmr: false, ws: false},
      appType: 'spa',
    });
    // Prevent Vite 8's /@vite/client from attempting a failing HMR WebSocket
    // connection to port 24678 in environments where HMR is disabled.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const patched = result.code
          .replace('await wsTransport.connect(handlers);', 'return;')
          .replace('await wsTransport.disconnect();', 'return;')
          .replace('wsTransport.send(data);', 'return;');
        res.setHeader('Content-Type', 'application/javascript');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch {
        next();
      }
    });
    app.use('/api', (_req, res) => {
      res.status(404).json({error: 'API endpoint not found'});
    });
    app.use(vite.middlewares);
  } else {
    app.use('/api', (_req, res) => {
      res.status(404).json({error: 'API endpoint not found'});
    });
    const distPath = path.resolve(__dirname, '..', 'dist');
    app.use(express.static(distPath));
    app.get(/^(?!\/api\/|\/ws).*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`CORBEN server listening on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
export default app;

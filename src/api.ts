import type {AuthMethod, CallLogEntry, Conversation, FriendRequest, Message, PublicUser, Story} from './types';

const TOKEN_STORAGE_KEY = 'corben_auth_token_v1';

let memoryToken: string | null =
  typeof window !== 'undefined' ? window.localStorage.getItem(TOKEN_STORAGE_KEY) : null;

let lastKnownServerVersion = 0;
let inFlightMutations = 0;
let lastMutationFinishedAt = 0;
const MUTATION_COOLDOWN_MS = 2000;
const resourceMutationQueues = new Map<string, Promise<unknown>>();

export function getLastKnownServerVersion(): number {
  return lastKnownServerVersion;
}

export function resetLastKnownServerVersion(): void {
  lastKnownServerVersion = 0;
  lastMutationFinishedAt = 0;
}

export function isStaleServerVersion(version?: number): boolean {
  return typeof version === 'number' && Number.isFinite(version) && version < lastKnownServerVersion;
}

export function getInFlightMutationsCount(): number {
  return inFlightMutations;
}

export function shouldPauseBackgroundPolling(cooldownMs = MUTATION_COOLDOWN_MS): boolean {
  if (inFlightMutations > 0) return true;
  if (lastMutationFinishedAt > 0 && Date.now() - lastMutationFinishedAt < cooldownMs) return true;
  return false;
}

function isUserMutationPath(method: string, path: string): boolean {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false;
  if (path.startsWith('/api/calls/signal')) return false;
  if (path.endsWith('/read')) return false;
  if (path.endsWith('/view')) return false;
  if (path === '/api/auth/check-identifier' || path === '/api/auth/send-otp') return false;
  return true;
}

function runSerializedMutationKeys<T>(resourceKeys: string[], task: () => Promise<T>): Promise<T> {
  const uniqueSortedKeys = Array.from(new Set(resourceKeys.filter(Boolean))).sort();
  if (uniqueSortedKeys.length === 0) {
    return task();
  }
  const predecessors = uniqueSortedKeys
    .map((key) => resourceMutationQueues.get(key))
    .filter((p): p is Promise<unknown> => Boolean(p));

  const run = Promise.allSettled(predecessors).then(() => task());
  const marker = run.then(
    () => undefined,
    () => undefined,
  );
  for (const key of uniqueSortedKeys) {
    resourceMutationQueues.set(key, marker);
    void marker.finally(() => {
      if (resourceMutationQueues.get(key) === marker) {
        resourceMutationQueues.delete(key);
      }
    });
  }
  return run;
}

export function setAuthToken(token: string | null) {
  memoryToken = token;
  if (typeof window !== 'undefined') {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
      lastKnownServerVersion = 0;
    }
  }
}

export function getAuthToken(): string | null {
  if (!memoryToken && typeof window !== 'undefined') {
    memoryToken = window.localStorage.getItem(TOKEN_STORAGE_KEY);
  }
  return memoryToken;
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    Pragma: 'no-cache',
    ...((init.headers as Record<string, string>) || {}),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const method = (init.method || 'GET').toUpperCase();
  const separator = path.includes('?') ? '&' : '?';
  const finalUrl = method === 'GET' ? `${path}${separator}_t=${Date.now()}` : path;
  const trackMutation = isUserMutationPath(method, path);

  if (trackMutation) {
    inFlightMutations += 1;
  }

  let lastError: Error | null = null;
  try {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await fetch(finalUrl, {
          ...init,
          cache: 'no-store',
          headers,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (res.status === 401 && path === '/api/auth/me') {
            setAuthToken(null);
          }
          const httpError = new Error((data as {error?: string}).error || `HTTP ${res.status}`) as Error & {status?: number};
          httpError.status = res.status;
          throw httpError;
        }
        const respVersion =
          data && typeof data === 'object' && typeof (data as {stateVersion?: unknown}).stateVersion === 'number'
            ? (data as {stateVersion: number}).stateVersion
            : undefined;
        if (respVersion !== undefined && Number.isFinite(respVersion)) {
          if (method !== 'GET' || respVersion > lastKnownServerVersion) {
            lastKnownServerVersion = Math.max(lastKnownServerVersion, respVersion);
          }
        }
        return data as T;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error('Network error');
        if (attempt < 2 && method === 'GET') {
          await new Promise((r) => setTimeout(r, 300));
          continue;
        }
        throw lastError;
      }
    }
    throw lastError || new Error('Request failed');
  } finally {
    if (trackMutation) {
      inFlightMutations = Math.max(0, inFlightMutations - 1);
      lastMutationFinishedAt = Date.now();
    }
  }
}

export const api = {
  checkIdentifier(identifier: string, authMethod: AuthMethod, phoneCode?: string) {
    return apiRequest<{exists: boolean; normalizedIdentifier: string}>('/api/auth/check-identifier', {
      method: 'POST',
      body: JSON.stringify({identifier, authMethod, phoneCode}),
    });
  },
  sendOtp(identifier: string, authMethod: AuthMethod, phoneCode?: string, language = 'ar') {
    return apiRequest<{ok: boolean; delivery: 'email' | 'sms' | 'pending_sms'}>('/api/auth/send-otp', {
      method: 'POST',
      body: JSON.stringify({identifier, authMethod, phoneCode, language}),
    });
  },
  register(payload: {
    identifier: string;
    authMethod: AuthMethod;
    phoneCode?: string;
    password: string;
    displayName: string;
    language: string;
    otp?: string;
  }) {
    return apiRequest<{token: string; user: PublicUser; contactIds: string[]}>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  login(payload: {identifier: string; authMethod: AuthMethod; phoneCode?: string; password: string}) {
    return apiRequest<{token: string; user: PublicUser; contactIds: string[]}>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  me() {
    return apiRequest<{user: PublicUser; contactIds: string[]}>('/api/auth/me');
  },
  updateProfile(patch: Partial<Pick<PublicUser, 'displayName' | 'username' | 'bio' | 'avatarColor' | 'avatarUrl' | 'language' | 'showLastSeen' | 'showOnline' | 'showPhoneNumber' | 'onlyFriendsCanMessage' | 'presenceStatus'>>) {
    return apiRequest<{user: PublicUser}>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },
  searchUsers(q: string, scope: 'known' | 'discover' = 'known', signal?: AbortSignal) {
    return apiRequest<{users: PublicUser[]}>(`/api/users/search?q=${encodeURIComponent(q)}&scope=${scope}`, {signal});
  },
  getUserProfile(userId: string) {
    return apiRequest<{user: PublicUser; blockedByMe: boolean; blockedByThem: boolean}>(`/api/user/${encodeURIComponent(userId)}/profile`);
  },
  getContacts() {
    return apiRequest<{contacts: PublicUser[]}>('/api/contacts');
  },
  addContact(contactId: string) {
    return runSerializedMutationKeys(['friends', `friend:${contactId}`], () =>
      apiRequest<{contact: PublicUser}>(`/api/contacts/${encodeURIComponent(contactId)}`, {method: 'POST'}),
    );
  },
  removeContact(contactId: string) {
    return runSerializedMutationKeys(['friends', `friend:${contactId}`], () =>
      apiRequest<{ok: boolean}>(`/api/contacts/${encodeURIComponent(contactId)}`, {method: 'DELETE'}),
    );
  },
  getBlockedUsers() {
    return apiRequest<{users: PublicUser[]}>('/api/blocked');
  },
  blockUser(userId: string) {
    return runSerializedMutationKeys(['friends', `user:${userId}`], () =>
      apiRequest<{ok: boolean}>(`/api/users/${encodeURIComponent(userId)}/block`, {method: 'POST'}),
    );
  },
  unblockUser(userId: string) {
    return runSerializedMutationKeys(['friends', `user:${userId}`], () =>
      apiRequest<{ok: boolean}>(`/api/users/${encodeURIComponent(userId)}/unblock`, {method: 'POST'}),
    );
  },
  changePassword(currentPassword: string, newPassword: string) {
    return apiRequest<{ok: boolean}>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({currentPassword, newPassword}),
    });
  },
  getConversations() {
    return apiRequest<{conversations: Conversation[]; stateVersion?: number}>('/api/conversations');
  },
  openDirect(targetUserId: string) {
    return runSerializedMutationKeys(['conv-list', `direct:${targetUserId}`], () =>
      apiRequest<{conversation: Conversation}>('/api/conversations/direct', {
        method: 'POST',
        body: JSON.stringify({targetUserId}),
      }),
    );
  },
  createGroup(name: string, description: string, memberIds: string[]) {
    return runSerializedMutationKeys(['conv-list'], () =>
      apiRequest<{conversation: Conversation}>('/api/conversations/group', {
        method: 'POST',
        body: JSON.stringify({name, description, memberIds}),
      }),
    );
  },
  updateGroup(id: string, patch: {name?: string; description?: string}) {
    return runSerializedMutationKeys([`conv:${id}`], () =>
      apiRequest<{conversation: Conversation}>(`/api/conversations/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    );
  },
  addGroupMember(id: string, memberId: string) {
    return runSerializedMutationKeys([`conv:${id}`], () =>
      apiRequest<{conversation: Conversation}>(`/api/conversations/${encodeURIComponent(id)}/members`, {
        method: 'POST',
        body: JSON.stringify({memberId}),
      }),
    );
  },
  removeGroupMember(id: string, memberId: string) {
    return runSerializedMutationKeys([`conv:${id}`], () =>
      apiRequest<{ok: boolean}>(`/api/conversations/${encodeURIComponent(id)}/members/${encodeURIComponent(memberId)}`, {
        method: 'DELETE',
      }),
    );
  },
  toggleGroupAdmin(id: string, memberId: string) {
    return runSerializedMutationKeys([`conv:${id}`], () =>
      apiRequest<{conversation: Conversation}>(`/api/conversations/${encodeURIComponent(id)}/admins/${encodeURIComponent(memberId)}`, {
        method: 'POST',
      }),
    );
  },
  getMessages(convId: string, recipientId?: string) {
    const query = recipientId ? `?recipientId=${encodeURIComponent(recipientId)}` : '';
    return apiRequest<{messages: Message[]; conversationDeleted?: boolean; stateVersion?: number}>(
      `/api/conversations/${encodeURIComponent(convId)}/messages${query}`,
    );
  },
  sendMessage(convId: string, payload: {
    text?: string;
    attachmentId?: string;
    audioDataUrl?: string;
    replyToId?: string;
    clientId?: string;
    type?: 'audio';
    durationSeconds?: number;
    recipientId?: string;
    participantIds?: string[];
  }) {
    return runSerializedMutationKeys([`conv:${convId}`], () =>
      apiRequest<{message: Message; conversation?: Conversation}>(`/api/conversations/${encodeURIComponent(convId)}/messages`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    );
  },
  markRead(convId: string) {
    return apiRequest<{ok: boolean}>(`/api/conversations/${encodeURIComponent(convId)}/read`, {method: 'POST'});
  },
  deleteMessage(convId: string, msgId: string, scope: 'me' | 'other' | 'everyone' = 'everyone') {
    return runSerializedMutationKeys([`conv:${convId}`], () =>
      apiRequest<{ok: boolean; scope?: 'me' | 'other' | 'everyone'; message?: Message}>(
        `/api/conversations/${encodeURIComponent(convId)}/messages/${encodeURIComponent(msgId)}?scope=${scope}`,
        {method: 'DELETE'},
      ),
    );
  },
  bulkDeleteMessages(convId: string, messageIds: string[], scope: 'me' | 'other' | 'everyone' = 'me') {
    return runSerializedMutationKeys([`conv:${convId}`], () =>
      apiRequest<{
        ok: boolean;
        scope: 'me' | 'other' | 'everyone';
        deletedIds: string[];
        deletedForOtherIds?: string[];
        deletedForEveryoneIds?: string[];
        deletedForMeIds?: string[];
      }>(
        `/api/conversations/${encodeURIComponent(convId)}/messages/bulk-delete`,
        {method: 'POST', body: JSON.stringify({messageIds, scope})},
      ),
    );
  },
  bulkConversationAction(
    conversationIds: string[],
    action: 'read' | 'pin' | 'unpin' | 'mute' | 'unmute' | 'delete_me' | 'delete_both',
  ) {
    const keys = ['conv-list', ...conversationIds.map((id) => `conv:${id}`)];
    return runSerializedMutationKeys(keys, () =>
      apiRequest<{
        ok: boolean;
        action: 'read' | 'pin' | 'unpin' | 'mute' | 'unmute' | 'delete_me' | 'delete_both';
        updatedIds: string[];
        skippedIds?: string[];
      }>('/api/conversations/bulk-action', {
        method: 'POST',
        body: JSON.stringify({conversationIds, action}),
      }),
    );
  },
  editMessage(convId: string, msgId: string, text: string) {
    return runSerializedMutationKeys([`conv:${convId}`], () =>
      apiRequest<{message: Message}>(
        `/api/conversations/${encodeURIComponent(convId)}/messages/${encodeURIComponent(msgId)}`,
        {method: 'PATCH', body: JSON.stringify({text})},
      ),
    );
  },
  uploadFile(name: string, mimeType: string, base64: string) {
    return apiRequest<{id: string; name: string; mimeType: string; size: number; url: string}>('/api/uploads', {
      method: 'POST',
      body: JSON.stringify({name, mimeType, base64}),
    });
  },
  getCalls() {
    return apiRequest<{calls: CallLogEntry[]}>('/api/calls');
  },
    sendCallSignal(payload: Record<string, unknown>) {
    return apiRequest<{ok: boolean; callId?: string}>('/api/calls/signal', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  pollCallSignals() {
    return apiRequest<{events: Array<Record<string, unknown> & {signalId: string}>}>('/api/calls/signals');
  },
  getStories() {
    return apiRequest<{stories: Story[]; stateVersion?: number}>('/api/stories');
  },
  createStory(payload: {clientId?: string; text?: string; attachmentId?: string; imageDataUrl?: string; audioAttachmentId?: string; background?: string; fontStyle?: 'sans' | 'serif'; scale?: number; fit?: 'contain' | 'cover'}) {
    return apiRequest<{story: Story}>('/api/stories', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  viewStory(storyId: string) {
    return apiRequest<{ok: boolean}>(`/api/stories/${encodeURIComponent(storyId)}/view`, {method: 'POST'});
  },
  deleteStory(storyId: string) {
    return apiRequest<{ok: boolean}>(`/api/stories/${encodeURIComponent(storyId)}/delete`, {method: 'POST'});
  },
  replyToStory(userId: string, text: string) {
    return apiRequest<{conversation: Conversation; message: Message}>('/api/stories/reply', {
      method: 'POST',
      body: JSON.stringify({userId, text}),
    });
  },
  createStoryUploadUrl(name: string, mimeType: string, size: number) {
    return apiRequest<{
      id: string;
      uploadUrl: string;
      publicUrl: string;
      token?: string;
      name: string;
      mimeType: string;
      size: number;
      storagePath: string;
    }>('/api/stories/upload-url', {
      method: 'POST',
      body: JSON.stringify({name, mimeType, size}),
    });
  },
  async uploadStoryVideoDirect(file: File): Promise<{id: string; url: string}> {
    const mimeType = file.type || 'video/mp4';
    const {id, uploadUrl, publicUrl} = await api.createStoryUploadUrl(file.name, mimeType, file.size);
    const putRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': mimeType,
      },
      body: file,
    });
    if (!putRes.ok) {
      throw new Error(`Video upload failed (HTTP ${putRes.status})`);
    }
    return {id, url: publicUrl};
  },
  getFriendRequests() {
    return apiRequest<{incoming: FriendRequest[]; outgoing: FriendRequest[]; pendingCount: number; stateVersion?: number}>('/api/friends/requests');
  },
  sendFriendRequest(targetUserId: string) {
    return runSerializedMutationKeys(['friends', `friend:${targetUserId}`], () =>
      apiRequest<{
        status: 'pending' | 'friends' | 'accepted';
        request?: FriendRequest;
        conversation?: Conversation;
        incomingRequests?: FriendRequest[];
        outgoingRequests?: FriendRequest[];
        friends?: PublicUser[];
      }>('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({targetUserId}),
      }),
    );
  },
  respondToFriendRequest(
    requestId: string,
    action: 'accept' | 'decline' | 'cancel',
    extra?: {fromUserId?: string; toUserId?: string},
  ) {
    const keys = ['friends'];
    if (extra?.fromUserId) keys.push(`friend:${extra.fromUserId}`);
    if (extra?.toUserId) keys.push(`friend:${extra.toUserId}`);
    return runSerializedMutationKeys(keys, () =>
      apiRequest<{
        ok: boolean;
        status: 'accepted' | 'declined' | 'cancelled';
        conversation?: Conversation;
        incomingRequests?: FriendRequest[];
        outgoingRequests?: FriendRequest[];
        friends?: PublicUser[];
      }>('/api/friends/respond', {
        method: 'POST',
        body: JSON.stringify({requestId, action, ...(extra?.fromUserId ? {fromUserId: extra.fromUserId} : {}), ...(extra?.toUserId ? {toUserId: extra.toUserId} : {})}),
      }),
    );
  },
  syncPhoneContacts(contacts: Array<{name?: string; phone: string}>) {
    return apiRequest<{syncedCount: number; matched: PublicUser[]}>('/api/contacts/sync', {
      method: 'POST',
      body: JSON.stringify({contacts}),
    });
  },

};

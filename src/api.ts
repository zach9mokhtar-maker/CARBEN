import type {AuthMethod, CallLogEntry, Conversation, Message, PublicUser} from './types';

let memoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }
  const res = await fetch(path, {...init, headers});
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as {error?: string}).error || `HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  checkIdentifier(identifier: string, authMethod: AuthMethod, phoneCode?: string) {
    return apiRequest<{exists: boolean; normalizedIdentifier: string}>('/api/auth/check-identifier', {
      method: 'POST',
      body: JSON.stringify({identifier, authMethod, phoneCode}),
    });
  },
  register(payload: {
    identifier: string;
    authMethod: AuthMethod;
    phoneCode?: string;
    password: string;
    displayName: string;
    language: string;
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
  updateProfile(patch: Partial<Pick<PublicUser, 'displayName' | 'bio' | 'avatarColor' | 'language'>>) {
    return apiRequest<{user: PublicUser}>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },
  searchUsers(q: string) {
    return apiRequest<{users: PublicUser[]}>(`/api/users/search?q=${encodeURIComponent(q)}`);
  },
  getContacts() {
    return apiRequest<{contacts: PublicUser[]}>('/api/contacts');
  },
  addContact(contactId: string) {
    return apiRequest<{contact: PublicUser}>(`/api/contacts/${encodeURIComponent(contactId)}`, {method: 'POST'});
  },
  removeContact(contactId: string) {
    return apiRequest<{ok: boolean}>(`/api/contacts/${encodeURIComponent(contactId)}`, {method: 'DELETE'});
  },
  getConversations() {
    return apiRequest<{conversations: Conversation[]}>('/api/conversations');
  },
  openDirect(targetUserId: string) {
    return apiRequest<{conversation: Conversation}>('/api/conversations/direct', {
      method: 'POST',
      body: JSON.stringify({targetUserId}),
    });
  },
  createGroup(name: string, description: string, memberIds: string[]) {
    return apiRequest<{conversation: Conversation}>('/api/conversations/group', {
      method: 'POST',
      body: JSON.stringify({name, description, memberIds}),
    });
  },
  updateGroup(id: string, patch: {name?: string; description?: string}) {
    return apiRequest<{conversation: Conversation}>(`/api/conversations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },
  addGroupMember(id: string, memberId: string) {
    return apiRequest<{conversation: Conversation}>(`/api/conversations/${encodeURIComponent(id)}/members`, {
      method: 'POST',
      body: JSON.stringify({memberId}),
    });
  },
  removeGroupMember(id: string, memberId: string) {
    return apiRequest<{ok: boolean}>(`/api/conversations/${encodeURIComponent(id)}/members/${encodeURIComponent(memberId)}`, {
      method: 'DELETE',
    });
  },
  toggleGroupAdmin(id: string, memberId: string) {
    return apiRequest<{conversation: Conversation}>(`/api/conversations/${encodeURIComponent(id)}/admins/${encodeURIComponent(memberId)}`, {
      method: 'POST',
    });
  },
  getMessages(convId: string) {
    return apiRequest<{messages: Message[]}>(`/api/conversations/${encodeURIComponent(convId)}/messages`);
  },
  sendMessage(convId: string, payload: {text?: string; attachmentId?: string; replyToId?: string}) {
    return apiRequest<{message: Message}>(`/api/conversations/${encodeURIComponent(convId)}/messages`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  markRead(convId: string) {
    return apiRequest<{ok: boolean}>(`/api/conversations/${encodeURIComponent(convId)}/read`, {method: 'POST'});
  },
  deleteMessage(convId: string, msgId: string) {
    return apiRequest<{ok: boolean}>(`/api/conversations/${encodeURIComponent(convId)}/messages/${encodeURIComponent(msgId)}`, {
      method: 'DELETE',
    });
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
};

export type AuthMethod = 'phone' | 'email';
export type ThemeMode = 'dark' | 'light';
export type ChatFilter = 'all' | 'unread' | 'direct' | 'group';
export type CallType = 'audio' | 'video';
export type CallStatus = 'ringing' | 'active' | 'completed' | 'missed' | 'rejected' | 'cancelled';
export type CallLogStatus = 'completed' | 'missed' | 'declined';
export type PresenceStatus = 'available' | 'away' | 'dnd' | 'busy';

export type FriendStatus = 'none' | 'friends' | 'incoming' | 'outgoing';

export interface PublicUser {
  id: string;
  identifier: string;
  phone?: string;
  authMethod: AuthMethod;
  displayName: string;
  username: string;
  bio: string;
  avatarColor: string;
  avatarUrl?: string;
  language: string;
  online: boolean;
  lastSeen: number;
  createdAt: number;
  isContact?: boolean;
  contactName?: string;
  isSyncedContact?: boolean;
  friendStatus?: FriendStatus;
  pendingRequestId?: string;
  showLastSeen?: boolean;
  showOnline?: boolean;
  showPhoneNumber?: boolean;
  onlyFriendsCanMessage?: boolean;
  presenceStatus?: PresenceStatus;
}

export interface FriendRequest {
  id: string;
  fromUserId: string;
  toUserId: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: number;
  respondedAt?: number;
  user: PublicUser;
}

export interface Attachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  url: string;
  kind: 'image' | 'video' | 'audio' | 'file';
}

export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  text: string;
  attachment?: Attachment;
  replyToId?: string;
  readBy: string[];
  createdAt: number;
  type?: 'audio';
  deleted?: boolean;
  deletedForOthers?: boolean;
  editedAt?: number;
  callId?: string;
  callType?: CallType;
  callStatus?: CallLogStatus;
  durationSeconds?: number;
  system?: boolean;
}

export interface Story {
  id: string;
  clientId?: string;
  userId: string;
  user: PublicUser;
  text: string;
  attachment?: Attachment;
  audioAttachment?: Attachment;
  createdAt: number;
  expiresAt: number;
  viewerCount: number;
  viewedByMe?: boolean;
  viewers?: StoryViewer[];
  background?: string;
  fontStyle?: 'sans' | 'serif';
  scale?: number;
  fit?: 'contain' | 'cover';
}

export interface StoryViewer {
  userId: string;
  user: PublicUser;
  viewedAt: number;
}

export interface Conversation {
  id: string;
  type: 'direct' | 'group';
  name: string;
  description: string;
  avatarColor: string;
  memberIds: string[];
  adminIds: string[];
  members: PublicUser[];
  peer: PublicUser | null;
  blockedByMe?: boolean;
  blockedByPeer?: boolean;
  lastMessage: {
    id: string;
    senderId: string;
    text: string;
    attachmentKind: Attachment['kind'] | null;
    attachmentName: string | null;
    createdAt: number;
  } | null;
  hiddenForUsers?: Record<string, number>;
  unreadCount: number;
  pinned?: boolean;
  muted?: boolean;
  markedUnread?: boolean;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface CallLogEntry {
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
  direction: 'incoming' | 'outgoing';
  peer: PublicUser | null;
}

export interface ActiveCallState {
  callId: string;
  conversationId: string;
  callType: CallType;
  peer: PublicUser;
  direction: 'incoming' | 'outgoing';
  phase: 'ringing' | 'connecting' | 'active' | 'ended';
  startedAt?: number;
  error?: string;
  endReason?: string;
  connectionState?: RTCPeerConnectionState;
}

export interface SharePayload {
  title: string;
  text: string;
  url?: string;
  file?: {
    url: string;
    name: string;
    mimeType: string;
  };
}

import React, {useEffect, useMemo, useState} from 'react';
import {
  Check,
  MessageSquare,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Search,
  Share2,
  Shield,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import {api} from '../api';
import {Avatar} from './Avatar';
import {PWAInstallButton} from './PWAInstallButton';
import type {TranslationKeys} from '../i18n';
import type {CallLogEntry, CallType, Conversation, PublicUser, SharePayload, Story, ThemeMode} from '../types';

const AVATAR_COLORS = ['#a79df0', '#6366f1', '#22a094', '#eb8a34', '#34c759', '#3b82f6', '#ec4899', '#64748b'];

/* -------------------- People Search / New Chat Modal -------------------- */
interface PeopleModalProps {
  open: boolean;
  t: TranslationKeys;
  onClose: () => void;
  onStartChat: (user: PublicUser) => void;
  onStartCall: (user: PublicUser, type: CallType) => void;
  onToggleContact: (user: PublicUser) => Promise<void>;
}

export const PeopleModal: React.FC<PeopleModalProps> = ({
  open,
  t,
  onClose,
  onStartChat,
  onStartCall,
  onToggleContact,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PublicUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const id = setTimeout(() => {
      api
        .searchUsers(query)
        .then((res) => {
          if (!cancelled) setResults(res.users);
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [open, query]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4" onClick={onClose}>
      <div
        className="w-full sm:max-w-md max-h-[84vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mt-3 sm:hidden" />
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10">
          <h2 className="text-lg font-bold">{t.findPeople}</h2>
          <button onClick={onClose} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3 border-b border-slate-200/70 dark:border-white/10">
          <div className="flex items-center gap-2 px-3.5 min-h-[46px] rounded-2xl bg-white dark:bg-[#141b35] border border-slate-200 dark:border-white/10">
            <Search className="w-4 h-4 opacity-50" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="flex-1 bg-transparent text-sm outline-none"
              autoFocus
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto corben-scroll p-3 space-y-2">
          {loading ? (
            <div className="py-10 text-center text-sm opacity-60">...</div>
          ) : results.length === 0 ? (
            <div className="py-10 text-center text-sm opacity-65">{t.noContactsYet}</div>
          ) : (
            results.map((u) => (
              <div
                key={u.id}
                className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-white/80 dark:bg-white/5 border border-black/5 dark:border-white/8"
              >
                <button
                  onClick={() => {
                    onStartChat(u);
                    onClose();
                  }}
                  className="flex items-center gap-3 min-w-0 flex-1 text-start"
                >
                  <Avatar name={u.displayName} color={u.avatarColor} size={44} online={u.online} />
                  <div className="min-w-0">
                    <div className="font-bold text-sm truncate">{u.displayName}</div>
                    <div className="text-xs opacity-60 truncate tabular-nums" dir="ltr">
                      {u.identifier}
                    </div>
                  </div>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    disabled={pendingIds.includes(u.id)}
                    onClick={async () => {
                      if (pendingIds.includes(u.id)) return;
                      setPendingIds((ids) => [...ids, u.id]);
                      setActionError('');
                      try {
                        await onToggleContact(u);
                        setResults((users) => users.map((item) =>
                          item.id === u.id ? {...item, isContact: !item.isContact} : item,
                        ));
                      } catch (err) {
                        setActionError(err instanceof Error ? err.message : 'Could not update friend');
                      } finally {
                        setPendingIds((ids) => ids.filter((id) => id !== u.id));
                      }
                    }}
                    className={`w-9 h-9 rounded-full flex items-center justify-center transition ${
                      u.isContact ? 'bg-[#172041] text-white dark:bg-[#e8edf6] dark:text-[#141d3c]' : 'hover:bg-black/5 dark:hover:bg-white/10'
                    }`}
                    title={u.isContact ? t.removeContact : t.addFriend}
                    aria-label={u.isContact ? t.removeContact : t.addFriend}
                  >
                    {pendingIds.includes(u.id) ? <span className="w-3 h-3 rounded-full border-2 border-current border-t-transparent animate-spin" /> : u.isContact ? <Check className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                  </button>
                  <button
                    onClick={() => {
                      onStartCall(u, 'audio');
                      onClose();
                    }}
                    className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10"
                    title={t.voiceCall}
                  >
                    <Phone className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => {
                      onStartCall(u, 'video');
                      onClose();
                    }}
                    className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10"
                    title={t.videoCall}
                  >
                    <Video className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
          {actionError && <p role="alert" className="px-3 pb-3 text-sm text-rose-500">{actionError}</p>}
        </div>
      </div>
    </div>
  );
};

/* -------------------- New Group Modal -------------------- */
interface NewGroupModalProps {
  open: boolean;
  t: TranslationKeys;
  onClose: () => void;
  onCreated: (conv: Conversation) => void;
}

export const NewGroupModal: React.FC<NewGroupModalProps> = ({open, t, onClose, onCreated}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName('');
    setDescription('');
    setSelected([]);
    api
      .searchUsers('')
      .then((res) => setUsers(res.users))
      .catch(() => setUsers([]));
  }, [open]);

  if (!open) return null;

  const toggle = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2 || saving) return;
    setSaving(true);
    try {
      const {conversation} = await api.createGroup(name.trim(), description.trim(), selected);
      onCreated(conversation);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4" onClick={onClose}>
      <form
        onSubmit={handleCreate}
        className="w-full sm:max-w-md max-h-[85vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mt-3 sm:hidden" />
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-[#7261e6]" />
            <h2 className="text-lg font-bold">{t.newGroup}</h2>
          </div>
          <button type="button" onClick={onClose} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto corben-scroll">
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

          <div className="pt-2 space-y-1.5">
            <div className="text-xs font-semibold opacity-70 px-1">{t.addMember}</div>
            {users.length === 0 ? (
              <div className="text-xs opacity-60 py-4 text-center">{t.noContactsYet}</div>
            ) : (
              users.map((u) => {
                const picked = selected.includes(u.id);
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => toggle(u.id)}
                    className={`w-full flex items-center justify-between p-2.5 rounded-2xl transition ${
                      picked ? 'bg-[#7261e6]/15 border border-[#7261e6]/40' : 'hover:bg-black/5 dark:hover:bg-white/5 border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Avatar name={u.displayName} color={u.avatarColor} size={38} />
                      <span className="text-sm font-semibold truncate">{u.displayName}</span>
                    </span>
                    {picked && <Check className="w-4 h-4 text-[#7261e6]" />}
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="p-4 border-t border-slate-200 dark:border-white/10">
          <button
            type="submit"
            disabled={name.trim().length < 2 || saving}
            className="corben-metal-btn w-full min-h-[50px] rounded-2xl font-bold text-sm"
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
  onClose: () => void;
  onUpdated: (conv: Conversation) => void;
  onLeft: (convId: string) => void;
}

export const GroupInfoModal: React.FC<GroupInfoModalProps> = ({
  conversation,
  currentUserId,
  t,
  onClose,
  onUpdated,
  onLeft,
}) => {
  const [availableUsers, setAvailableUsers] = useState<PublicUser[]>([]);
  const [adding, setAdding] = useState(false);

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
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4" onClick={onClose}>
      <div
        className="w-full sm:max-w-md max-h-[85vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10">
          <h2 className="text-lg font-bold truncate">{conversation.name}</h2>
          <button onClick={onClose} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10">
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
                      className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-start"
                    >
                      <Avatar name={u.displayName} color={u.avatarColor} size={32} />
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
                    <Avatar name={m.displayName} color={m.avatarColor} size={38} online={m.online} />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{m.displayName}</div>
                      {memberIsAdmin && <div className="text-[11px] text-[#7261e6] font-semibold">{t.admin}</div>}
                    </div>
                  </div>

                  {isAdmin && m.id !== currentUserId && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => handleToggleAdmin(m.id)}
                        className="p-2 rounded-xl hover:bg-black/10 dark:hover:bg-white/10"
                        title={memberIsAdmin ? t.removeAdmin : t.makeAdmin}
                      >
                        <Shield className={`w-4 h-4 ${memberIsAdmin ? 'text-[#7261e6]' : 'opacity-60'}`} />
                      </button>
                      <button
                        onClick={() => handleRemove(m.id)}
                        className="p-2 rounded-xl hover:bg-rose-500/15 text-rose-500"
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
}) => {
  const [contacts, setContacts] = useState<PublicUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [actionError, setActionError] = useState('');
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

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    api
      .getContacts()
      .then((res) => setContacts(res.contacts))
      .catch(() => setContacts([]))
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4" onClick={onClose}>
      <div
        className="w-full sm:max-w-md max-h-[84vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10">
          <div><h2 className="text-lg font-bold">{t.contacts}</h2><p className="text-xs opacity-60">{contacts.length} {t.friends}</p></div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => { onClose(); onOpenPeople(); }} className="min-h-10 px-3 rounded-xl bg-[#7261e6] text-white flex items-center gap-2 text-sm font-bold">
              <UserPlus className="w-4 h-4" /><span>{t.addFriend}</span>
            </button>
            <button onClick={onClose} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10" aria-label={t.close}>
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto corben-scroll p-3 space-y-2">
          {loading ? (
            <div className="py-10 text-center text-sm opacity-60">...</div>
          ) : contacts.length === 0 ? (
            <div className="py-10 flex flex-col items-center gap-3 text-center">
              <p className="text-sm opacity-70">{t.noContactsYet}</p>
            </div>
          ) : (
            [...contacts].sort((a, b) => Number(b.online) - Number(a.online) || a.displayName.localeCompare(b.displayName)).map((u) => (
              <div key={u.id} className="flex items-center justify-between p-3 rounded-2xl bg-white/80 dark:bg-white/5">
                <div className="flex items-center gap-3 min-w-0">
                  <span className={`rounded-full p-[3px] ${storyStateByUser.get(u.id)?.unseen ? 'bg-gradient-to-tr from-amber-400 via-fuchsia-500 to-violet-600' : storyStateByUser.has(u.id) ? 'bg-slate-300 dark:bg-white/25' : ''}`}>
                    <span className="block rounded-full bg-[#f7f8fc] dark:bg-[#1c2444] p-[2px]"><Avatar name={u.displayName} color={u.avatarColor} size={42} online={u.online} /></span>
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-bold truncate">{u.displayName}</div>
                    <div className="text-xs opacity-60 truncate tabular-nums" dir="ltr">
                      {u.identifier}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => {
                      onStartChat(u);
                      onClose();
                    }}
                    className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10"
                    title={t.startChat}
                    aria-label={t.startChat}
                  >
                    <MessageSquare className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => {
                      onStartCall(u, 'audio');
                      onClose();
                    }}
                    className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10"
                    title={t.voiceCall}
                    aria-label={t.voiceCall}
                  >
                    <Phone className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => {
                      onStartCall(u, 'video');
                      onClose();
                    }}
                    className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10"
                    title={t.videoCall}
                    aria-label={t.videoCall}
                  >
                    <Video className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={async () => {
                    setActionError('');
                    try {
                      await onToggleContact(u);
                      setContacts((prev) => prev.filter((friend) => friend.id !== u.id));
                    } catch (err) {
                      setActionError(err instanceof Error ? err.message : 'Could not remove friend');
                    }
                  }} title={t.removeContact} aria-label={t.removeContact} className="w-9 h-9 rounded-full flex items-center justify-center text-rose-500 hover:bg-rose-500/10">
                    <UserMinus className="w-4 h-4" />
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

/* -------------------- Call History Modal -------------------- */
interface CallHistoryModalProps {
  open: boolean;
  t: TranslationKeys;
  onClose: () => void;
  onCall: (peer: PublicUser, type: CallType) => void;
}

export const CallHistoryModal: React.FC<CallHistoryModalProps> = ({open, t, onClose, onCall}) => {
  const [calls, setCalls] = useState<CallLogEntry[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    api
      .getCalls()
      .then((res) => setCalls(res.calls))
      .catch(() => setCalls([]))
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4" onClick={onClose}>
      <div
        className="w-full sm:max-w-md max-h-[84vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10">
          <h2 className="text-lg font-bold">{t.calls}</h2>
          <button onClick={onClose} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10">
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
                  <Avatar name={c.peer?.displayName || '?'} color={c.peer?.avatarColor} size={42} />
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
                      <span>{new Date(c.startedAt).toLocaleString([], {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'})}</span>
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
                    {c.type === 'video' ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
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
  t: TranslationKeys;
  onClose: () => void;
  onToggleTheme: () => void;
  onUserUpdated: (user: PublicUser) => void;
  onShareApp: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  user,
  theme,
  t,
  onClose,
  onToggleTheme,
  onUserUpdated,
  onShareApp,
}) => {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [bio, setBio] = useState(user.bio);
  const [avatarColor, setAvatarColor] = useState(user.avatarColor);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDisplayName(user.displayName);
    setBio(user.bio);
    setAvatarColor(user.avatarColor);
  }, [open, user]);

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const {user: updated} = await api.updateProfile({displayName, bio, avatarColor});
      onUserUpdated(updated);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4" onClick={onClose}>
      <form
        onSubmit={handleSave}
        className="w-full sm:max-w-md max-h-[86vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10">
          <h2 className="text-lg font-bold">{t.settings}</h2>
          <button type="button" onClick={onClose} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto corben-scroll space-y-4">
          <div className="flex flex-col items-center gap-3">
            <Avatar name={displayName || user.displayName} color={avatarColor} size={74} />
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
            <label className="text-xs font-semibold opacity-75">{t.bio}</label>
            <input
              type="text"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-[#141b35] border border-slate-200 dark:border-white/10 text-sm outline-none"
            />
          </div>

          <div className="flex items-center justify-between py-2">
            <span className="text-sm font-semibold">{t.theme}</span>
            <button
              type="button"
              onClick={onToggleTheme}
              className="px-4 min-h-[40px] rounded-xl bg-black/8 dark:bg-white/10 text-sm font-semibold"
            >
              {theme === 'dark' ? t.darkMode : t.lightMode}
            </button>
          </div>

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
        </div>

        <div className="p-4 border-t border-slate-200 dark:border-white/10">
          <button
            type="submit"
            disabled={saving}
            className="corben-metal-btn w-full min-h-[50px] rounded-2xl font-bold text-sm"
          >
            {saving ? '...' : t.save}
          </button>
        </div>
      </form>
    </div>
  );
};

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
  if (!shared) return null;
  const combined = [shared.title, shared.text, shared.url].filter(Boolean).join('\n');

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4" onClick={onClose}>
      <div
        className="w-full sm:max-w-md max-h-[82vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10">
          <h2 className="text-base font-bold">{t.sendSharedContent}</h2>
          <button onClick={onClose} className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10">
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

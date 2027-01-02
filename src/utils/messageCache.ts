import type {Message} from '../types';

const DB_NAME = 'corben_msg_cache_v1';
const STORE_NAME = 'conversations';
const MAX_MESSAGES_PER_CONV = 100;

interface CachedEntry {
  conversationId: string;
  userId: string;
  messages: Message[];
  updatedAt: number;
}

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, {keyPath: 'conversationId'});
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function isPersistableMessage(message: Message): boolean {
  // Skip transient local blob URLs because they expire on reload.
  return !message.attachment?.url?.startsWith('blob:');
}

export async function loadCachedMessagesForUser(userId: string): Promise<Record<string, Message[]>> {
  const db = await openCacheDb();
  if (!db) return {};
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const result: Record<string, Message[]> = {};
        const rows = (req.result || []) as CachedEntry[];
        for (const row of rows) {
          if (row && row.userId === userId && Array.isArray(row.messages) && row.messages.length > 0) {
            result[row.conversationId] = row.messages;
          }
        }
        resolve(result);
      };
      req.onerror = () => resolve({});
    } catch {
      resolve({});
    } finally {
      db.close();
    }
  });
}

export async function saveCachedConversationMessages(
  userId: string,
  conversationId: string,
  messages: Message[],
): Promise<void> {
  if (!userId || !conversationId) return;
  const db = await openCacheDb();
  if (!db) return;
  try {
    const clean = messages.filter(isPersistableMessage).slice(-MAX_MESSAGES_PER_CONV);
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    if (clean.length === 0) {
      store.delete(conversationId);
    } else {
      const entry: CachedEntry = {
        conversationId,
        userId,
        messages: clean,
        updatedAt: Date.now(),
      };
      store.put(entry);
    }
    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Ignore cache write errors (private mode / quota).
  } finally {
    db.close();
  }
}

export async function clearMessageCache(): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // ignore
  } finally {
    db.close();
  }
}

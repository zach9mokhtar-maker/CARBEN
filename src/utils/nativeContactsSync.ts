import {api} from '../api';

interface CapacitorContactsPermissionState {
  contacts?: 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale' | 'limited';
}

interface CapacitorContactEntry {
  name?: {display?: string | null; given?: string | null; family?: string | null} | null;
  phones?: Array<{number?: string | null}> | null;
}

interface CapacitorContactsPlugin {
  checkPermissions?: () => Promise<CapacitorContactsPermissionState>;
  requestPermissions?: () => Promise<CapacitorContactsPermissionState>;
  getContacts?: (options: {
    projection?: {name?: boolean; phones?: boolean};
  }) => Promise<{contacts?: CapacitorContactEntry[]}>;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  Plugins?: {
    Contacts?: CapacitorContactsPlugin;
  };
}

/**
 * Automatically syncs device contacts in the background when running inside a
 * native Capacitor shell with the Contacts plugin installed and OS permission
 * granted. Silently no-ops on standard web/PWA environments.
 */
export async function syncNativeContactsInBackground(): Promise<{matchedCount: number} | null> {
  if (typeof window === 'undefined') return null;

  const capacitor = (window as unknown as {Capacitor?: CapacitorGlobal}).Capacitor;
  if (!capacitor?.isNativePlatform?.()) return null;

  const plugin = capacitor.Plugins?.Contacts;
  if (!plugin?.getContacts) return null;

  try {
    let status = plugin.checkPermissions ? (await plugin.checkPermissions()).contacts : undefined;
    if (status !== 'granted' && status !== 'limited' && plugin.requestPermissions) {
      status = (await plugin.requestPermissions()).contacts;
    }
    if (status !== 'granted' && status !== 'limited') return null;

    const result = await plugin.getContacts({
      projection: {name: true, phones: true},
    });
    const entries = result?.contacts || [];
    const seen = new Set<string>();
    const payload: Array<{name?: string; phone: string}> = [];

    for (const entry of entries) {
      const displayName = (
        entry.name?.display ||
        [entry.name?.given, entry.name?.family].filter(Boolean).join(' ')
      ).trim();

      for (const phoneObj of entry.phones || []) {
        const phone = String(phoneObj?.number || '').trim();
        if (!phone) continue;
        const normalizedKey = phone.replace(/[^\d+]/g, '');
        if (!normalizedKey || seen.has(normalizedKey)) continue;
        seen.add(normalizedKey);
        payload.push({name: displayName || undefined, phone});
        if (payload.length >= 500) break;
      }
      if (payload.length >= 500) break;
    }

    if (!payload.length) return {matchedCount: 0};

    const res = await api.syncPhoneContacts(payload);
    return {matchedCount: res.matched.length};
  } catch {
    return null;
  }
}

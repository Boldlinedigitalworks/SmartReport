/**
 * Lightweight TTL-bounded localStorage cache strictly for public, non-sensitive
 * platform branding documents (`platform/settings` and `platform/owner_profile`).
 *
 * SECURITY BOUNDARY: Never store student, staff, assessment, report-card, or
 * private school records in this cache.
 */

export interface KeyValueStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

interface CacheEnvelope<T> {
  v: 1;
  savedAt: number;
  expiresAt: number;
  data: T;
}

export const PUBLIC_CACHE_KEYS = {
  platformSettings: 'smartreport_pub_platform_settings_v1',
  ownerProfile: 'smartreport_pub_owner_profile_v1',
} as const;

export const PUBLIC_CACHE_TTL_MS = {
  platformSettings: 60 * 1000, // 1 minute so registration/maintenance toggles propagate promptly
  ownerProfile: 60 * 60 * 1000, // 60 minutes
} as const;

function getDefaultStorage(): KeyValueStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Storage access blocked (private browsing / iframe policy)
  }
  return null;
}

export function readPublicCache<T>(
  key: string,
  nowMs: number = Date.now(),
  storage: KeyValueStorage | null = getDefaultStorage(),
  options?: { preserveExpired?: boolean }
): T | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CacheEnvelope<T>>;
    if (
      parsed.v !== 1 ||
      typeof parsed.expiresAt !== 'number' ||
      typeof parsed.savedAt !== 'number' ||
      !('data' in parsed)
    ) {
      storage.removeItem(key);
      return null;
    }
    if (nowMs >= parsed.expiresAt) {
      if (!options?.preserveExpired) {
        storage.removeItem(key);
      }
      return null;
    }
    return parsed.data as T;
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore cleanup errors
    }
    return null;
  }
}

/**
 * Returns the last valid cached public branding entry even after its refresh TTL
 * has expired. Intended strictly as a fallback when Firestore is unreachable or
 * daily quota limits are exceeded.
 */
export function readStalePublicCache<T>(
  key: string,
  storage: KeyValueStorage | null = getDefaultStorage()
): T | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CacheEnvelope<T>>;
    if (
      parsed.v !== 1 ||
      typeof parsed.expiresAt !== 'number' ||
      typeof parsed.savedAt !== 'number' ||
      !('data' in parsed)
    ) {
      storage.removeItem(key);
      return null;
    }
    return parsed.data as T;
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore cleanup errors
    }
    return null;
  }
}

export function writePublicCache<T>(
  key: string,
  data: T,
  ttlMs: number,
  nowMs: number = Date.now(),
  storage: KeyValueStorage | null = getDefaultStorage()
): boolean {
  if (!storage || ttlMs <= 0) return false;
  try {
    const envelope: CacheEnvelope<T> = {
      v: 1,
      savedAt: nowMs,
      expiresAt: nowMs + ttlMs,
      data,
    };
    storage.setItem(key, JSON.stringify(envelope));
    return true;
  } catch {
    // QuotaExceededError or restricted storage — fail silently without breaking app flow
    return false;
  }
}

export function invalidatePublicCache(
  key: string,
  storage: KeyValueStorage | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore storage cleanup errors
  }
}

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  invalidatePublicCache,
  PUBLIC_CACHE_KEYS,
  readPublicCache,
  writePublicCache,
  type KeyValueStorage,
} from './safeCache';

function makeMemoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('writePublicCache and readPublicCache return data within TTL and expire after TTL', () => {
  const storage = makeMemoryStorage();
  const written = writePublicCache(
    PUBLIC_CACHE_KEYS.platformSettings,
    { appName: 'SmartReport' },
    10_000,
    1_000,
    storage
  );
  assert.equal(written, true);
  assert.deepEqual(readPublicCache(PUBLIC_CACHE_KEYS.platformSettings, 5_000, storage), {
    appName: 'SmartReport',
  });
  assert.equal(readPublicCache(PUBLIC_CACHE_KEYS.platformSettings, 11_000, storage), null);
  assert.equal(storage.getItem(PUBLIC_CACHE_KEYS.platformSettings), null);
});

test('readPublicCache rejects corrupted JSON and cleans it up', () => {
  const storage = makeMemoryStorage();
  storage.setItem(PUBLIC_CACHE_KEYS.ownerProfile, '{bad json');
  assert.equal(readPublicCache(PUBLIC_CACHE_KEYS.ownerProfile, 1_000, storage), null);
  assert.equal(storage.getItem(PUBLIC_CACHE_KEYS.ownerProfile), null);
});

test('invalidatePublicCache removes cached entry immediately', () => {
  const storage = makeMemoryStorage();
  writePublicCache(PUBLIC_CACHE_KEYS.ownerProfile, { fullName: 'Owner' }, 60_000, 1_000, storage);
  invalidatePublicCache(PUBLIC_CACHE_KEYS.ownerProfile, storage);
  assert.equal(readPublicCache(PUBLIC_CACHE_KEYS.ownerProfile, 2_000, storage), null);
});

test('writePublicCache handles storage quota errors gracefully', () => {
  const fullStorage: KeyValueStorage = {
    getItem: () => null,
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
    removeItem: () => undefined,
  };
  assert.equal(writePublicCache('k', { big: 'payload' }, 60_000, 1_000, fullStorage), false);
});

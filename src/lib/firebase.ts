import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

function createFirestoreInstance() {
  try {
    // Use memory-only Firestore caching so private student, staff, assessment,
    // and school records are never persisted to IndexedDB across sign-outs,
    // account switches, or shared school browsers/devices.
    // Force long-polling to avoid 10-second WebChannel timeouts in preview
    // iframes, proxies, and restrictive mobile/school networks.
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        localCache: memoryLocalCache(),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch (err) {
    console.warn(
      'Unable to initialize Firestore with explicit memoryLocalCache; falling back to default instance.',
      err
    );
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export const authPersistenceReady: Promise<void> = setPersistence(
  auth,
  browserLocalPersistence
).catch((err) => {
  console.warn('Unable to apply browserLocalPersistence; using default auth persistence.', err);
});

export const PLATFORM_OWNER_EMAIL = 'boldlinedigitalworks@gmail.com';
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function isQuotaExceededError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes('Quota exceeded') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('Free daily')
  );
}

export function getQuotaHelpUrl(): string {
  return `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIRESTORE_DATABASE_ID}/data?openUpgradeDialog=true`;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isTransientConnectionError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const msg = error instanceof Error ? error.message : String(error);
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    /unavailable|the client is offline|Backend didn't respond|Could not reach Cloud Firestore|network-request-failed|failed to fetch/i.test(
      msg
    )
  );
}

let connectionTested = false;
let connectionTestInFlight: Promise<{ ok: boolean; message?: string }> | null = null;

export async function testConnection(): Promise<{ ok: boolean; message?: string }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      message: 'Your device appears to be offline. Please check your internet connection.',
    };
  }
  if (connectionTested) return { ok: true };
  if (connectionTestInFlight) return connectionTestInFlight;

  const runProbe = async (): Promise<{ ok: boolean; message?: string }> => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
        connectionTested = true;
        return { ok: true };
      } catch (error) {
        if (isTransientConnectionError(error)) {
          if (attempt === 0) {
            await new Promise((resolve) => setTimeout(resolve, 1500));
            continue;
          }
          connectionTested = false;
          return {
            ok: false,
            message:
              'Unable to reach the database right now. Operating with cached data until your connection stabilizes.',
          };
        }
        // Any non-connectivity response (e.g. permission-denied) proves the backend is reachable.
        connectionTested = true;
        return { ok: true };
      }
    }
    connectionTested = false;
    return {
      ok: false,
      message: 'Unable to reach the database right now. Please check your internet connection and try again.',
    };
  };

  connectionTestInFlight = runProbe().finally(() => {
    connectionTestInFlight = null;
  });
  return connectionTestInFlight;
}

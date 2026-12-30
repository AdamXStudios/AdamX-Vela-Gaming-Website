import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

function createFirestoreClient(): Firestore {
  try {
    return initializeFirestore(
      app,
      { experimentalAutoDetectLongPolling: true },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreClient();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export const BOOTSTRAPPED_ADMIN_EMAIL = 'adamfavipad@gmail.com';
export const OWNER_EMAILS = [
  'adamfavipad@gmail.com',
  '516749@bsd48.org',
] as const;
export const STANDALONE_ADMIN_EMAILS = [
  '516749@bsd48.org',
  '504758@bsd48.org',
  '520624@bsd48.org',
  '501031@bsd48.org',
  '523161@bsd48.org',
  '500152@bsd48.org',
  '500705@bsd48.org',
] as const;

export const STANDALONE_MOD_EMAILS = [
  '500286@bsd48.org',
] as const;

export const PRE_WHITELISTED_EMAILS = [
  'nemanamil5@gmail.com',
  '501494@bsd48.org',
  '500705@bsd48.org',
  'testing@gmail.com',
  '501359@bsd48.org',
] as const;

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
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let quotaWarningLogged = false;
let firestoreQuotaDegraded = false;
const quotaListeners = new Set<(degraded: boolean) => void>();
let quotaPreflightPromise: Promise<boolean> | null = null;

export function isFirestoreQuotaDegraded(): boolean {
  return firestoreQuotaDegraded;
}

export function markFirestoreQuotaDegraded(degraded = true): void {
  if (!degraded) {
    quotaPreflightPromise = null;
  }
  if (firestoreQuotaDegraded === degraded) return;
  firestoreQuotaDegraded = degraded;
  for (const listener of quotaListeners) {
    try {
      listener(degraded);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeQuotaDegraded(
  listener: (degraded: boolean) => void
): () => void {
  quotaListeners.add(listener);
  return () => {
    quotaListeners.delete(listener);
  };
}

export function checkFirestoreQuotaPreFlight(): Promise<boolean> {
  if (firestoreQuotaDegraded) return Promise.resolve(true);
  if (quotaPreflightPromise) return quotaPreflightPromise;
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return Promise.resolve(false);
  }
  quotaPreflightPromise = fetch('/api/access-check', { cache: 'no-store' })
    .then(async (res) => {
      if (!res.ok) return false;
      const data = (await res.json()) as { quotaDegraded?: boolean };
      if (data.quotaDegraded === true) {
        markFirestoreQuotaDegraded(true);
        return true;
      }
      return false;
    })
    .catch(() => false);
  return quotaPreflightPromise;
}

export function isFirestoreQuotaError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  return (
    code === 'resource-exhausted' ||
    /quota\s*(limit\s*)?exceeded|resource[-_\s]?exhausted|free daily .* units/i.test(msg)
  );
}

export function logFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): void {
  if (isFirestoreQuotaError(error)) {
    markFirestoreQuotaDegraded(true);
    if (!quotaWarningLogged) {
      quotaWarningLogged = true;
      console.warn(
        'Firestore daily free-tier read quota reached; falling back to cached server configuration until quota resets.'
      );
    }
    return;
  }

  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
}

export const FIREBASE_QUOTA_LOCKED = false;
export const FIREBASE_LOCK_MESSAGE = 'Website is temporarily closed.';

// Scheduled reopen: 12:01 AM PT (2 hours 20 minutes from 9:40 PM PT)
export const SITE_REOPEN_AT_MS = Date.parse('2026-12-15T08:01:00.000Z');

export function isSiteTemporarilyClosed(now = Date.now()): boolean {
  return now < SITE_REOPEN_AT_MS;
}

async function testConnection() {
  if (FIREBASE_QUOTA_LOCKED || isSiteTemporarilyClosed()) return;
  const degraded = await checkFirestoreQuotaPreFlight();
  if (degraded) {
    if (!quotaWarningLogged) {
      quotaWarningLogged = true;
      console.warn(
        'Firestore daily free-tier quota is currently exhausted; operating with cached server fallback until midnight Pacific reset.'
      );
    }
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaDegraded(true);
      return;
    }
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

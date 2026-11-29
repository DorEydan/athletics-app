import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  connectFirestoreEmulator, initializeFirestore, memoryLocalCache, persistentLocalCache, persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

const env = import.meta.env;
export const USE_EMULATORS = env.VITE_USE_EMULATORS === 'true';

export const firebaseConfig = {
  apiKey: env.VITE_FB_API_KEY || 'demo-key',
  authDomain: env.VITE_FB_AUTH_DOMAIN || undefined,
  projectId: env.VITE_FB_PROJECT_ID || 'demo-athletics',
  appId: env.VITE_FB_APP_ID || undefined,
};

export const ADMIN_EMAILS: string[] = (env.VITE_ADMIN_EMAILS ?? '')
  .split(',')
  .map((s: string) => s.trim().toLowerCase())
  .filter(Boolean);

let app: FirebaseApp | undefined;
let db: Firestore | undefined;
/** true when IndexedDB persistence could not be enabled (in-app browser, private mode). */
export let persistenceDisabled = false;

export function getFbApp(): FirebaseApp {
  app ??= initializeApp(firebaseConfig);
  return app;
}

function emulatorHost(): string {
  return typeof window !== 'undefined' ? window.location.hostname : '127.0.0.1';
}

/**
 * Firestore with offline persistence for judges/admin.
 * The public board passes persistent=false (memory cache, lighter).
 * First call wins (Firestore settings cannot change after init).
 */
export function getDb(persistent = true): Firestore {
  if (db) return db;
  const a = getFbApp();
  if (persistent && typeof indexedDB !== 'undefined') {
    try {
      db = initializeFirestore(a, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
    } catch {
      persistenceDisabled = true;
    }
  } else if (persistent) {
    persistenceDisabled = true;
  }
  db ??= initializeFirestore(a, { localCache: memoryLocalCache() });
  if (USE_EMULATORS) connectFirestoreEmulator(db, emulatorHost(), 8080);
  return db;
}

export { emulatorHost };

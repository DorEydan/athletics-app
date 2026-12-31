import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  connectFirestoreEmulator, initializeFirestore, memoryLocalCache, persistentLocalCache, persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

const env = import.meta.env;
export const USE_EMULATORS = env.VITE_USE_EMULATORS === 'true';
/**
 * Demo through a public tunnel: the page's own server proxies the emulators,
 * so Firestore and Auth talk to the page origin (https, port 443) instead of :8080/:9099.
 */
export const EMULATOR_SAME_ORIGIN = USE_EMULATORS && env.VITE_EMULATOR_SAME_ORIGIN === 'true';

export const firebaseConfig = {
  apiKey: env.VITE_FB_API_KEY || 'demo-key',
  authDomain: env.VITE_FB_AUTH_DOMAIN || undefined,
  projectId: env.VITE_FB_PROJECT_ID || 'demo-athletics',
  appId: env.VITE_FB_APP_ID || undefined,
};

/** Internal sign-in addresses of the owner (primary, backup). Never shown to anyone. */
export const OWNER_LOGINS: [string, string] = [
  (env.VITE_OWNER_LOGIN || 'owner@athletics.local').toLowerCase(),
  (env.VITE_OWNER_BACKUP_LOGIN || 'owner2@athletics.local').toLowerCase(),
];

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
 * Firestore for the public board: memory cache, no sign-in. Its own app, because settings cannot change after
 * init: a phone that opened the board first would otherwise judge without offline storage.
 */
let boardDb: Firestore | undefined;
export function getBoardDb(): Firestore {
  if (boardDb) return boardDb;
  boardDb = initializeFirestore(initializeApp(firebaseConfig, 'board'), { ...sameOrigin(), localCache: memoryLocalCache() });
  if (USE_EMULATORS && !EMULATOR_SAME_ORIGIN) connectFirestoreEmulator(boardDb, emulatorHost(), 8080);
  return boardDb;
}

const sameOrigin = () => (EMULATOR_SAME_ORIGIN && typeof window !== 'undefined'
  ? { host: window.location.host, ssl: window.location.protocol === 'https:' }
  : {});

/** Firestore with offline persistence for judges and HQ. */
export function getDb(): Firestore {
  if (db) return db;
  const a = getFbApp();
  const origin = sameOrigin();
  if (typeof indexedDB !== 'undefined') {
    try {
      db = initializeFirestore(a, { ...origin, localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
    } catch {
      persistenceDisabled = true;
    }
  } else {
    persistenceDisabled = true;
  }
  db ??= initializeFirestore(a, { ...origin, localCache: memoryLocalCache() });
  if (USE_EMULATORS && !EMULATOR_SAME_ORIGIN) connectFirestoreEmulator(db, emulatorHost(), 8080);
  return db;
}

export { emulatorHost };

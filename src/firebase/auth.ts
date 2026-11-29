import {
  connectAuthEmulator, getAuth, GoogleAuthProvider, onAuthStateChanged, signInAnonymously, signInWithPopup, signOut,
  type Auth, type User,
} from 'firebase/auth';
import { useEffect, useState } from 'react';
import { ADMIN_EMAILS, emulatorHost, getFbApp, USE_EMULATORS } from './init';

let auth: Auth | undefined;

export function getFbAuth(): Auth {
  if (!auth) {
    auth = getAuth(getFbApp());
    if (USE_EMULATORS) connectAuthEmulator(auth, `http://${emulatorHost()}:9099`, { disableWarnings: true });
  }
  return auth;
}

export function isAdminUser(u: User | null | undefined): boolean {
  return !!u && !u.isAnonymous && u.emailVerified && ADMIN_EMAILS.includes((u.email ?? '').toLowerCase());
}

/** Reuses the current user; never replaces an admin's Google session with an anonymous one. */
export async function ensureAnonymous(): Promise<User> {
  const a = getFbAuth();
  await a.authStateReady();
  if (a.currentUser) return a.currentUser;
  return (await signInAnonymously(a)).user;
}

export async function signInAdmin(): Promise<User> {
  const a = getFbAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return (await signInWithPopup(a, provider)).user;
}

export async function logOut(): Promise<void> {
  await signOut(getFbAuth());
}

/** undefined = still loading */
export function useUser(): User | null | undefined {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => onAuthStateChanged(getFbAuth(), setUser), []);
  return user;
}

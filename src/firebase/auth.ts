import {
  connectAuthEmulator, getAuth, onAuthStateChanged, signInAnonymously, signInWithEmailAndPassword, signOut,
  type Auth, type User,
} from 'firebase/auth';
import { useEffect, useState } from 'react';
import { EMULATOR_SAME_ORIGIN, emulatorHost, OWNER_LOGINS, getFbApp, USE_EMULATORS } from './init';

let auth: Auth | undefined;

export function getFbAuth(): Auth {
  if (!auth) {
    auth = getAuth(getFbApp());
    if (USE_EMULATORS) connectAuthEmulator(auth, EMULATOR_SAME_ORIGIN ? window.location.origin : `http://${emulatorHost()}:9099`, { disableWarnings: true });
  }
  return auth;
}

/** UI check only: the security rules pin the owner's uid. */
export function isAdminUser(u: User | null | undefined): boolean {
  return !!u && !u.isAnonymous && OWNER_LOGINS.includes((u.email ?? '').toLowerCase());
}

/** Reuses the current user; never replaces the owner's session with an anonymous one. */
export async function ensureAnonymous(): Promise<User> {
  const a = getFbAuth();
  await a.authStateReady();
  if (a.currentUser) return a.currentUser;
  return (await signInAnonymously(a)).user;
}

/** The owner types a password only; the account's internal address is fixed. */
export async function signInOwner(password: string, backup: boolean): Promise<User> {
  return (await signInWithEmailAndPassword(getFbAuth(), OWNER_LOGINS[backup ? 1 : 0], password)).user;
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

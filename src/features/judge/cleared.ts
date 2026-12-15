/**
 * Rows a judge cleared from their own screen, to start with other children. Only this phone is affected:
 * the rows and results stay in the system, in the ranking and on every other screen.
 */
import { useCallback, useSyncExternalStore } from 'react';
import type { CompEvent } from '../../domain/types';

const KEY = 'athletics.cleared.v1';
/** "compId/eventId" -> ids of the cleared rows */
type Store = Record<string, string[]>;

const listeners = new Set<() => void>();
let memory: string | null = null; // private mode: localStorage may refuse
const raw = () => {
  try {
    return localStorage.getItem(KEY) ?? memory ?? '{}';
  } catch {
    return memory ?? '{}';
  }
};
function parse(text: string): Store {
  try {
    return (JSON.parse(text) as Store) ?? {};
  } catch {
    return {};
  }
}
function write(change: (s: Store) => Store) {
  memory = JSON.stringify(change(parse(raw())));
  try {
    localStorage.setItem(KEY, memory);
  } catch {
    // kept in memory until the page closes
  }
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  window.addEventListener('storage', l);
  return () => {
    listeners.delete(l);
    window.removeEventListener('storage', l);
  };
};

export function useCleared(compId: string) {
  const store = parse(useSyncExternalStore(subscribe, raw));
  const isCleared = (eventId: string, entryId: string) => !!store[`${compId}/${eventId}`]?.includes(entryId);
  /** Rows of the event that are cleared here and still exist. */
  const clearedIn = (e: CompEvent) => Object.keys(e.entries).filter((id) => isCleared(e.id, id));
  const clear = useCallback((rows: { eventId: string; ids: string[] }[]) => write((s) => {
    const next = { ...s };
    for (const { eventId, ids } of rows) next[`${compId}/${eventId}`] = [...new Set([...(s[`${compId}/${eventId}`] ?? []), ...ids])];
    return next;
  }), [compId]);
  /** Show again: one row, or everything cleared in these events. */
  const show = useCallback((eventIds: string[], entryId?: string) => write((s) => {
    const next = { ...s };
    for (const id of eventIds) next[`${compId}/${id}`] = entryId ? (s[`${compId}/${id}`] ?? []).filter((x) => x !== entryId) : [];
    return next;
  }), [compId]);
  return { isCleared, clearedIn, clear, show };
}

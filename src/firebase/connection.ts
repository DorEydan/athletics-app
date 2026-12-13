/**
 * Whether the live listeners really reach the server. Without this the badge said "נשמר"
 * while the phone only showed its cached copy (server down, tunnel closed, expired sign-in).
 */
export type ListenerState = 'server' | 'cache' | 'error';
export type Connection = 'ok' | 'offline' | 'error';

/** A listener may serve from the cache this long (first load, short blips) before we warn. */
export const OFFLINE_GRACE_MS = 6000;

const states = new Map<number, { state: ListenerState; since: number }>();
const listeners = new Set<() => void>();
let nextId = 1;
let timer: ReturnType<typeof setTimeout> | undefined;

const notify = () => listeners.forEach((l) => l());

export function newListenerId(): number {
  return nextId++;
}

export function reportListener(id: number, state: ListenerState): void {
  const prev = states.get(id);
  if (prev?.state === state) return;
  states.set(id, { state, since: Date.now() });
  notify();
  // re-evaluate once the grace period has passed
  if (state === 'cache') {
    clearTimeout(timer);
    timer = setTimeout(notify, OFFLINE_GRACE_MS + 50);
  }
}

export function removeListener(id: number): void {
  if (states.delete(id)) notify();
}

export function connectionState(now = Date.now()): Connection {
  let offline = false;
  for (const { state, since } of states.values()) {
    if (state === 'error') return 'error';
    if (state === 'cache' && now - since >= OFFLINE_GRACE_MS) offline = true;
  }
  return offline ? 'offline' : 'ok';
}

export function subscribeConnection(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** test helper */
export function resetConnection(): void {
  states.clear();
  clearTimeout(timer);
}

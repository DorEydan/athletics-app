/**
 * Local outbox (PLAN.md §8). Firestore silently drops queued writes that the server rejects
 * after the page was reloaded, so every edit is also recorded here until a server snapshot
 * confirms it. Unconfirmed items older than 30s after a server sync are reported as failed.
 */
import type { CompEvent } from '../domain/types';

export interface OutboxItem {
  key: string; // compId|eventId|entryId|field
  compId: string;
  eventId: string;
  entryId: string;
  field: string;
  value: unknown;
  label: string; // human description for the red banner
  ts: number;
  /** Tells two quick edits of the same field apart. */
  token?: string;
  failed?: boolean;
  /** The server said no: stays until someone has dealt with it, whatever the row holds now. */
  refused?: boolean;
}

const KEY = 'athletics.outbox.v1';
const FAIL_AFTER_MS = 30_000;
type Listener = (items: OutboxItem[]) => void;
const listeners = new Set<Listener>();

function load(): OutboxItem[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
}
function save(items: OutboxItem[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    /* storage full / disabled: outbox is best-effort */
  }
  listeners.forEach((l) => l(items));
}

export function outboxItems(): OutboxItem[] {
  return load();
}

export function subscribeOutbox(l: Listener): () => void {
  listeners.add(l);
  l(load());
  return () => listeners.delete(l);
}

/** Returns what to pass to `confirmEdits` once the server has accepted the write. */
export function recordEdit(item: Omit<OutboxItem, 'key' | 'ts' | 'token'>): string {
  const key = `${item.compId}|${item.eventId}|${item.entryId}|${item.field}`;
  // Deleting a row overrides its earlier edits, and writing to it again (put back) overrides the deletion.
  // Those can never be confirmed any more: kept, they would turn into a false "not saved".
  const sameRow = (i: OutboxItem) => i.compId === item.compId && i.eventId === item.eventId && i.entryId === item.entryId;
  // the attempts decide the result: an earlier "no result yet" of this row will never be confirmed
  const items = load().filter((i) => i.key !== key && !(item.field.startsWith('tries.') && sameRow(i) && i.field === 'result' && !i.refused) && !(sameRow(i) && (item.field === '__deleted' || i.field === '__deleted')));
  const token = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  items.push({ ...item, key, ts: Date.now(), token });
  save(items);
  return token;
}

/**
 * The server accepted these. Without this, edits of a station the judge has left would wait for its events to be
 * loaded again (`reconcileOutbox`, which is still needed after a reload). A newer edit of the same field stays.
 */
export function confirmEdits(tokens: string[]) {
  save(load().filter((i) => !i.token || !tokens.includes(i.token)));
}

function getField(ev: CompEvent, entryId: string, field: string): unknown {
  if (field === '__deleted') return ev.entries[entryId] ? 'present' : undefined;
  // dotted fields ("hj.105") point inside a map
  return field.split('.').reduce<unknown>((v, part) => (v as Record<string, unknown> | undefined)?.[part], ev.entries[entryId]);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The server refused these: say so now, with what was typed. */
export function failEdits(tokens: string[]) {
  save(load().map((i) => (i.token && tokens.includes(i.token) ? { ...i, failed: true, refused: true } : i)));
}

/** Events as the server has them, with nothing of this phone still on its way. */
const settled = new Map<string, CompEvent>();
let settledComp: string | null = null;
let recheck: ReturnType<typeof setTimeout> | undefined;

/** `clean` = from the server and with no write of this phone pending; only then a missing edit means a refused one. */
export function reconcileOutbox(compId: string, events: CompEvent[], clean: boolean) {
  // event ids repeat between competitions
  if (compId !== settledComp) settled.clear();
  settledComp = compId;
  for (const e of events) {
    if (clean) settled.set(e.id, e);
    else settled.delete(e.id);
  }
  check();
}

function check() {
  const byId = settled;
  let next30: number | null = null;
  const now = Date.now();
  let changed = false;
  const next: OutboxItem[] = [];
  for (const it of load()) {
    if (it.refused) {
      next.push(it);
      continue;
    }
    // left from a competition this phone is no longer in: nothing will confirm it
    const other = it.compId !== settledComp;
    const ev = byId.get(it.eventId);
    if (!ev && !other) {
      next.push(it);
      continue;
    }
    const expected = it.field === '__deleted' ? undefined : it.value;
    // a row that is not there confirms only its deletion, never an emptied field
    const known = ev && !other && (it.field === '__deleted' || !!ev.entries[it.entryId]);
    if (known && same(getField(ev, it.entryId, it.field), expected)) {
      changed = true;
      continue; // confirmed
    }
    if (!it.failed && now - it.ts > FAIL_AFTER_MS) {
      next.push({ ...it, failed: true });
      changed = true;
    } else {
      next.push(it);
      if (!it.failed) next30 = Math.min(next30 ?? Infinity, it.ts + FAIL_AFTER_MS - now);
    }
  }
  if (changed) save(next);
  // no further snapshot may come after a refusal: look again when the time is up
  clearTimeout(recheck);
  if (next30 !== null) recheck = setTimeout(check, Math.max(0, next30) + 100);
}

export function dismissOutbox(key: string) {
  save(load().filter((i) => i.key !== key));
}

export function retryLater(key: string) {
  save(load().map((i) => (i.key === key ? { ...i, failed: false, ts: Date.now() } : i)));
}

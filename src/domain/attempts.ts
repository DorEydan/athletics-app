import { deriveFieldResult } from './rank';
import type { Attempt, CompEvent, Entry } from './types';

/**
 * Long jump and shot: each attempt is stored in its own field, entries.<id>.tries.<index>, so two phones that
 * write different attempts of one child (typically without a network) do not overwrite each other.
 * `attempts` is the list the app works with. A stored `attempts` list (older rows) is the base under `tries`.
 */
export function withTries<T extends Entry>(e: T): T {
  if (!e.tries) return e;
  const attempts: Attempt[] = [...(e.attempts ?? [])];
  for (const [i, v] of Object.entries(e.tries)) attempts[Number(i)] = v;
  const list = Array.from(attempts, (a) => a ?? null);
  // the stored result is what one phone knew; the merged attempts decide
  return { ...e, attempts: list, result: deriveFieldResult(list, list.length).result };
}

/** Everything that decides who takes part and with what. Two equal texts = nothing was decided on old data. */
export function eventState(ev: Pick<CompEvent, 'entries' | 'status'>): string {
  const rows = Object.entries(ev.entries).map(([id, e]) => [
    id, e.bib ?? '', e.schoolId, e.review ?? '', e.review ? e.name : '', e.status, e.result, e.attempts ?? null, Object.entries(e.hj ?? {}).sort(), e.tiebreak ?? null,
  ] as const);
  // the first result opens a scheduled event by itself
  return JSON.stringify([ev.status === 'scheduled' ? 'open' : ev.status, rows.sort((a, b) => (a[0] < b[0] ? -1 : 1))]);
}

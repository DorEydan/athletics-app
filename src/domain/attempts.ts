import { deriveFieldResult } from './rank';
import type { Attempt, Entry } from './types';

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
  return { ...e, attempts: list, result: deriveFieldResult(list).result };
}

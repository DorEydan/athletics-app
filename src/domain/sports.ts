/**
 * The limit: one bib in at most two sports. The 60m heats and final are one sport; the 350m and the relay do not count.
 * No single phone knows everything, so judges are warned and HQ decides (PLAN.md 17.5).
 */
import { DISCIPLINES } from '../data/disciplines';
import type { CompEvent, Discipline } from './types';

export const MAX_SPORTS = 2;
const COUNTED: Discipline[] = ['run60', 'longJump', 'highJump', 'shotPut'];

/** bib -> the counted sports it is registered in. */
export type SportsByBib = Map<string, Discipline[]>;
/** HQ's approvals: the sports this bib may be in. One more sport than approved is asked about again. */
export type SportsExceptions = Record<string, Discipline[]>;

const inOrder = (list: Iterable<Discipline>) => COUNTED.filter((d) => new Set(list).has(d));
export const sportsText = (list: Discipline[]) => list.map((d) => DISCIPLINES[d].label).join(', ');

/** "Did not start" does not use up a sport. */
export function sportsByBib(events: Pick<CompEvent, 'discipline' | 'entries'>[]): SportsByBib {
  const seen = new Map<string, Set<Discipline>>();
  for (const ev of events) {
    if (!COUNTED.includes(ev.discipline)) continue;
    for (const e of Object.values(ev.entries)) {
      if (!e.bib || e.status === 'DNS') continue;
      const set = seen.get(e.bib) ?? new Set();
      seen.set(e.bib, set.add(ev.discipline));
    }
  }
  return new Map([...seen].sort(([a], [b]) => Number(a) - Number(b)).map(([bib, set]) => [bib, inOrder(set)]));
}

function allowed(bib: string, sports: Discipline[], exceptions: SportsExceptions | undefined): boolean {
  return sports.length <= MAX_SPORTS || sports.every((d) => exceptions?.[bib]?.includes(d));
}

/** The other sports of a bib when being in `discipline` too breaks the limit; null when it is fine. */
export function otherSportsOverLimit(bib: string | undefined, discipline: Discipline, usage: SportsByBib, exceptions?: SportsExceptions): Discipline[] | null {
  if (!bib || !COUNTED.includes(discipline)) return null;
  const others = (usage.get(bib) ?? []).filter((d) => d !== discipline);
  return allowed(bib, [...others, discipline], exceptions) ? null : others;
}

export function bibsOverLimit(usage: SportsByBib, exceptions?: SportsExceptions): { bib: string; sports: Discipline[] }[] {
  return [...usage].filter(([bib, sports]) => !allowed(bib, sports, exceptions)).map(([bib, sports]) => ({ bib, sports }));
}

/** Everything about who is registered that HQ has to settle before the results are final. */
import { isRelay } from '../data/disciplines';
import { categoryMismatch, compareBibs, normalizeBib, type RosterHit, type RosterIndex } from './roster';
import { bibsOverLimit, sportsByBib, type SportsExceptions } from './sports';
import type { CompEvent, Discipline, Entry } from './types';

export interface ReviewRow {
  event: CompEvent;
  entryId: string;
  entry: Entry;
}
export type ReviewItem =
  /** In more than two sports. */
  | { kind: 'sports'; bib: string; sports: Discipline[]; rows: ReviewRow[] }
  /** The judge marked "another child". */
  | { kind: 'swapped'; bib: string; hit?: RosterHit; rows: ReviewRow[] }
  /** The row says another name or school than the list. */
  | { kind: 'differs'; bib: string; hit: RosterHit; rows: ReviewRow[] }
  /** Listed for another grade or gender than the event's. */
  | { kind: 'category'; bib: string; hit: RosterHit; rows: ReviewRow[] }
  /** A number that is not in the list of athletes. */
  | { kind: 'unlisted'; bib: string; rows: ReviewRow[] };

/** Is the row still what HQ saw? `withMarks`: the results too, for a deletion. */
export function sameRow(now: Entry, seen: Entry, withMarks: boolean): boolean {
  const who = (e: Entry) => JSON.stringify([normalizeBib(e.bib ?? ''), e.name ?? '', e.schoolId ?? '', e.review ?? null]);
  const marks = (e: Entry) => JSON.stringify([e.result ?? null, e.status ?? 'ok', e.attempts ?? null, Object.entries(e.hj ?? {})]);
  return who(now) === who(seen) && (!withMarks || marks(now) === marks(seen));
}

export function reviewQueue(events: CompEvent[], roster: RosterIndex, exceptions?: SportsExceptions): ReviewItem[] {
  const rows: ReviewRow[] = events.filter((e) => !isRelay(e)).flatMap((event) => Object.entries(event.entries).filter(([, e]) => e.bib).map(([entryId, entry]) => ({ event, entryId, entry })));
  const usage = sportsByBib(events);
  const sports = bibsOverLimit(usage, exceptions).map(({ bib, sports: list }): ReviewItem => ({
    kind: 'sports', bib, sports: list, rows: rows.filter((r) => r.entry.bib === bib && r.entry.status !== 'DNS' && list.includes(r.event.discipline)),
  }));
  const swapped: ReviewItem[] = [];
  const differs: ReviewItem[] = [];
  const category: ReviewItem[] = [];
  const unlisted = new Map<string, ReviewRow[]>();
  for (const r of rows) {
    const bib = r.entry.bib!;
    const hit = roster.get(bib);
    if (r.entry.review === 'checked') continue;
    if (r.entry.review === 'swapped') swapped.push({ kind: 'swapped', bib, hit, rows: [r] });
    else if (hit && (hit.athlete.name !== r.entry.name || hit.schoolId !== r.entry.schoolId)) differs.push({ kind: 'differs', bib, hit, rows: [r] });
    else if (hit && categoryMismatch(hit.athlete, r.event)) category.push({ kind: 'category', bib, hit, rows: [r] });
    // without a list nothing can be missing from it
    else if (!hit && roster.size) unlisted.set(bib, [...(unlisted.get(bib) ?? []), r]);
  }
  const byBib = (a: ReviewItem, b: ReviewItem) => compareBibs(a.bib, b.bib);
  return [...sports, ...swapped.sort(byBib), ...differs.sort(byBib), ...category.sort(byBib), ...[...unlisted].map(([bib, list]): ReviewItem => ({ kind: 'unlisted', bib, rows: list })).sort(byBib)];
}

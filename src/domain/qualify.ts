import { compareBibs } from './roster';
import type { CompEvent, Entry } from './types';

export interface Qualifier {
  sourceEventId: string;
  sourceEntryId: string;
  entry: Entry;
  time: number;
}

/**
 * Top-n times across all heat documents of one category. Ties on the cutoff all advance.
 * Field `heat` inside entries is informational; heats may also be split across docs.
 */
export function selectQualifiers(heatEvents: CompEvent[], n: number): {
  qualifiers: Qualifier[];
  tieAtCutoff: boolean;
  /** Equal times on the last qualifying place, and how many of them there is room for. */
  tied: Qualifier[];
  room: number;
} {
  const all: Qualifier[] = [];
  for (const ev of heatEvents) {
    for (const [id, e] of Object.entries(ev.entries)) {
      if (e.status === 'ok' && e.result !== null) all.push({ sourceEventId: ev.id, sourceEntryId: id, entry: e, time: e.result });
    }
  }
  all.sort((a, b) => a.time - b.time || compareBibs(a.entry.bib, b.entry.bib) || a.entry.name.localeCompare(b.entry.name, 'he'));
  if (all.length <= n) return { qualifiers: all, tieAtCutoff: false, tied: [], room: 0 };
  const cutoff = all[n - 1].time;
  const qualifiers = all.filter((q, i) => i < n || q.time === cutoff);
  const tieAtCutoff = qualifiers.length > n;
  const tied = tieAtCutoff ? qualifiers.filter((q) => q.time === cutoff) : [];
  return { qualifiers, tieAtCutoff, tied, room: tied.length ? n - (qualifiers.length - tied.length) : 0 };
}

export const finalEntryId = (sourceEntryId: string) => `f_${sourceEntryId}`;

/**
 * Plan the final's entries. Generated entries are replaced (never duplicated);
 * entries added by hand are kept, and one with a qualifier's bib is that qualifier's row. Results already in the final for a still-qualifying
 * athlete are kept. `copyHeatTimes` = rank the final by heat times (final not run).
 */
export function planFinalEntries(
  final: CompEvent,
  qualifiers: Qualifier[],
  copyHeatTimes: boolean,
): {
  set: Record<string, Entry>; remove: string[]; keep: string[]; hasExistingResults: boolean;
  /** Rows with something recorded for a child who is not in the new list: the final was run with them. */
  lost: Entry[];
} {
  const set: Record<string, Entry> = {};
  const keepIds = new Set<string>();
  const lost: Entry[] = [];
  // lanes held by rows that stay in the final
  // rows HQ added to the final by hand, by bib
  const manual = new Map(Object.entries(final.entries).filter(([id, e]) => !id.startsWith(finalEntryId('')) && e.bib).map(([id, e]) => [e.bib!, id]));
  const rowOf = (q: Qualifier) => (final.entries[finalEntryId(q.sourceEntryId)] ? undefined : manual.get(q.entry.bib ?? '')) ?? finalEntryId(q.sourceEntryId);
  const staying = new Set(qualifiers.map(rowOf));
  const used = new Set(Object.entries(final.entries).filter(([id, e]) => !e.generated || staying.has(id)).map(([, e]) => e.lane));
  const freeLane = () => {
    let n = 1;
    while (used.has(n)) n += 1;
    used.add(n);
    return n;
  };
  for (const q of qualifiers) {
    const id = rowOf(q);
    keepIds.add(id);
    const existing = final.entries[id];
    if (existing && existing.bib !== q.entry.bib && (existing.result !== null || existing.status !== 'ok')) lost.push(existing);
    // someone else ran the final in this row: the final's time stays with who ran it
    const otherRunner = !copyHeatTimes && existing && (existing.review || ((existing.result !== null || existing.status !== 'ok') && existing.bib !== q.entry.bib));
    const who = otherRunner ? existing : q.entry;
    set[id] = {
      name: who.name,
      schoolId: who.schoolId,
      ...(who.bib ? { bib: who.bib } : {}),
      ...(who.review ? { review: who.review } : {}),
      // lanes follow qualifying order until HQ changes them
      lane: existing?.lane ?? freeLane(),
      result: copyHeatTimes ? q.time : (existing?.result ?? null),
      status: copyHeatTimes ? 'ok' : (existing?.status ?? 'ok'),
      // a row HQ typed stays HQ's: it is never removed by a later list
      ...(id === finalEntryId(q.sourceEntryId) ? { generated: true } : {}),
      sourceEventId: q.sourceEventId,
      sourceEntryId: q.sourceEntryId,
    };
  }
  const remove = Object.entries(final.entries)
    .filter(([id, e]) => e.generated && !keepIds.has(id))
    .map(([id]) => id);
  lost.push(...remove.map((id) => final.entries[id]).filter((e) => e.result !== null || e.status !== 'ok'));
  const hasExistingResults = Object.values(final.entries).some((e) => e.result !== null);
  const keep = Object.keys(set).filter((id) => final.entries[id]);
  return { set, remove, keep, hasExistingResults, lost };
}

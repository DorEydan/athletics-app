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
export function selectQualifiers(heatEvents: CompEvent[], n: number): { qualifiers: Qualifier[]; tieAtCutoff: boolean } {
  const all: Qualifier[] = [];
  for (const ev of heatEvents) {
    for (const [id, e] of Object.entries(ev.entries)) {
      if (e.status === 'ok' && e.result !== null) all.push({ sourceEventId: ev.id, sourceEntryId: id, entry: e, time: e.result });
    }
  }
  all.sort((a, b) => a.time - b.time || compareBibs(a.entry.bib, b.entry.bib) || a.entry.name.localeCompare(b.entry.name, 'he'));
  if (all.length <= n) return { qualifiers: all, tieAtCutoff: false };
  const cutoff = all[n - 1].time;
  const qualifiers = all.filter((q, i) => i < n || q.time === cutoff);
  return { qualifiers, tieAtCutoff: qualifiers.length > n };
}

export const finalEntryId = (sourceEntryId: string) => `f_${sourceEntryId}`;

/**
 * Plan the final's entries. Generated entries are replaced (never duplicated);
 * entries added by hand are kept. Results already in the final for a still-qualifying
 * athlete are kept. `copyHeatTimes` = rank the final by heat times (final not run).
 */
export function planFinalEntries(
  final: CompEvent,
  qualifiers: Qualifier[],
  copyHeatTimes: boolean,
): { set: Record<string, Entry>; remove: string[]; keep: string[]; hasExistingResults: boolean } {
  const set: Record<string, Entry> = {};
  const keepIds = new Set<string>();
  // lanes held by rows that stay in the final
  const staying = new Set(qualifiers.map((q) => finalEntryId(q.sourceEntryId)));
  const used = new Set(Object.entries(final.entries).filter(([id, e]) => !e.generated || staying.has(id)).map(([, e]) => e.lane));
  const freeLane = () => {
    let n = 1;
    while (used.has(n)) n += 1;
    used.add(n);
    return n;
  };
  for (const q of qualifiers) {
    const id = finalEntryId(q.sourceEntryId);
    keepIds.add(id);
    const existing = final.entries[id];
    // someone else ran the final in this row: the final's time stays with who ran it
    const otherRunner = !copyHeatTimes && existing && (existing.review || (existing.result !== null && existing.bib !== q.entry.bib));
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
      generated: true,
      sourceEventId: q.sourceEventId,
      sourceEntryId: q.sourceEntryId,
    };
  }
  const remove = Object.entries(final.entries)
    .filter(([id, e]) => e.generated && !keepIds.has(id))
    .map(([id]) => id);
  const hasExistingResults = Object.values(final.entries).some((e) => e.result !== null);
  const keep = Object.keys(set).filter((id) => final.entries[id]);
  return { set, remove, keep, hasExistingResults };
}

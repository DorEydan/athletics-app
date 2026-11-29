import { DISCIPLINES } from '../data/disciplines';
import { effectiveEntry } from './rank';
import type { CompEvent } from './types';

export interface EntryWarning {
  entryId: string | null;
  message: string;
}

/** Non-blocking warnings shown to the judge. */
export function eventWarnings(ev: CompEvent, maxPerSchool: number | null): EntryWarning[] {
  const out: EntryWarning[] = [];
  const [lo, hi] = DISCIPLINES[ev.discipline].plausible;
  const seenNames = new Map<string, string>();
  const perSchool = new Map<string, number>();

  for (const [id, e] of Object.entries(ev.entries)) {
    const { result } = effectiveEntry(e, ev);
    if (result !== null && (result < lo || result > hi)) out.push({ entryId: id, message: 'תוצאה חריגה – לבדוק' });
    if (!e.schoolId) out.push({ entryId: id, message: 'חסר בית ספר' });
    if (ev.discipline !== 'relay6x60') {
      const key = `${e.name.trim().replace(/\s+/g, ' ')}|${e.schoolId}`;
      if (e.name.trim()) {
        if (seenNames.has(key)) out.push({ entryId: id, message: 'שם כפול באותו בית ספר' });
        else seenNames.set(key, id);
      } else out.push({ entryId: id, message: 'חסר שם' });
    }
    if (e.schoolId) perSchool.set(e.schoolId, (perSchool.get(e.schoolId) ?? 0) + 1);
  }
  if (maxPerSchool !== null) {
    for (const [sid, n] of perSchool) if (n > maxPerSchool) out.push({ entryId: null, message: `יותר מ-${maxPerSchool} משתתפים מבית ספר אחד (${sid})` });
  }
  return out;
}

/** Relay: same school + same team label twice. */
export function duplicateTeams(ev: CompEvent): string[] {
  if (ev.discipline !== 'relay6x60') return [];
  const seen = new Set<string>();
  const dups: string[] = [];
  for (const [id, e] of Object.entries(ev.entries)) {
    const k = `${e.schoolId}|${e.teamLabel ?? ''}`;
    if (seen.has(k)) dups.push(id);
    seen.add(k);
  }
  return dups;
}

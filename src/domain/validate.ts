import { DISCIPLINES, HEAT_SIZE_60 } from '../data/disciplines';
import { effectiveEntry } from './rank';
import type { CompEvent } from './types';

export interface EntryWarning {
  entryId: string | null;
  message: string;
}

/** Non-blocking warnings shown to the judge. */
export function eventWarnings(ev: CompEvent): EntryWarning[] {
  const out: EntryWarning[] = [];
  const [lo, hi] = DISCIPLINES[ev.discipline].plausible;
  const relay = ev.discipline === 'relay6x60';
  const seenNames = new Set<string>();
  const seenBibs = new Set<string>();
  const perHeat = new Map<number, number>();

  for (const [id, e] of Object.entries(ev.entries)) {
    const { result } = effectiveEntry(e, ev);
    if (result !== null && (result < lo || result > hi)) out.push({ entryId: id, message: 'תוצאה חריגה – לבדוק' });
    if (!e.schoolId) out.push({ entryId: id, message: 'חסר בית ספר' });
    if (relay) {
      const runners = e.runners ?? [];
      const girls = runners.slice(0, 3).filter(Boolean).length;
      const boys = runners.slice(3, 6).filter(Boolean).length;
      if (girls + boys > 0 && (girls !== 3 || boys !== 3)) out.push({ entryId: id, message: `בנבחרת צריך 3 בנות ו-3 בנים (יש ${girls} ו-${boys})` });
      continue;
    }
    const name = e.name.trim().replace(/\s+/g, ' ');
    if (!name) out.push({ entryId: id, message: 'חסר שם' });
    else {
      const key = `${name}|${e.schoolId}`;
      if (seenNames.has(key)) out.push({ entryId: id, message: 'שם כפול באותו בית ספר' });
      seenNames.add(key);
    }
    const bib = e.bib?.trim();
    if (!bib) out.push({ entryId: id, message: 'חסר מספר חזה' });
    else {
      if (seenBibs.has(bib)) out.push({ entryId: id, message: `מספר חזה ${bib} מופיע פעמיים` });
      seenBibs.add(bib);
    }
    if (ev.discipline === 'run60' && ev.round === 'heats' && e.heat) perHeat.set(e.heat, (perHeat.get(e.heat) ?? 0) + 1);
  }
  for (const [heat, n] of perHeat) if (n > HEAT_SIZE_60) out.push({ entryId: null, message: `מקצה ${heat}: ${n} רצים (המותר ${HEAT_SIZE_60})` });
  return out;
}

/** Problems that block submitting: too many entries from one school. */
export function blockingProblems(ev: CompEvent, schoolName: Map<string, string>): string[] {
  if (!ev.maxPerSchool) return [];
  const perSchool = new Map<string, number>();
  for (const e of Object.values(ev.entries)) if (e.schoolId) perSchool.set(e.schoolId, (perSchool.get(e.schoolId) ?? 0) + 1);
  return [...perSchool]
    .filter(([, n]) => n > ev.maxPerSchool!)
    .map(([sid, n]) => `${schoolName.get(sid) ?? sid}: ${n} רשומים, מותר ${ev.maxPerSchool} מבית ספר`);
}

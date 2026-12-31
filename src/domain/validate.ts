import { DISCIPLINES, HEAT_SIZE_60 } from '../data/disciplines';
import { entryLabel } from './format';
import { hjMarksAfterOut } from './highJump';
import { effectiveEntry } from './rank';
import { categoryMismatch, type RosterIndex } from './roster';
import { sportsText } from './sports';
import type { CompEvent, Discipline } from './types';

export interface EntryWarning {
  entryId: string | null;
  message: string;
}

/** Non-blocking warnings shown to the judge. Roster checks run only when there is a roster. */
export function eventWarnings(ev: CompEvent, roster: RosterIndex = new Map(), overLimit: (bib: string | undefined) => Discipline[] | null = () => null): EntryWarning[] {
  const out: EntryWarning[] = [];
  const [lo, hi] = DISCIPLINES[ev.discipline].plausible;
  const relay = ev.discipline === 'relay6x60';
  const perHeat = new Map<number, number>();
  const seenLanes = new Set<string>();

  for (const [id, e] of Object.entries(ev.entries)) {
    const { result } = effectiveEntry(e, ev);
    if (result !== null && (result < lo || result > hi)) out.push({ entryId: id, message: 'תוצאה חריגה – לבדוק' });
    if (!e.schoolId) out.push({ entryId: id, message: 'חסר בית ספר' });
    if (e.hj && hjMarksAfterOut(e.hj)) out.push({ entryId: id, message: 'יש סימון מעל הגובה שבו הודח. הוא לא נספר, בדקו את הכרטיס' });
    if (e.lane) {
      const key = `${e.heat ?? 0}/${e.lane}`;
      if (seenLanes.has(key)) out.push({ entryId: id, message: `מסלול ${e.lane}${e.heat ? ` במקצה ${e.heat}` : ''} תפוס פעמיים` });
      seenLanes.add(key);
    }
    if (relay) {
      const filled = Array.from({ length: 6 }, (_, i) => !!(e.runners?.[i] || e.runnerBibs?.[i]));
      const girls = filled.slice(0, 3).filter(Boolean).length;
      const boys = filled.slice(3, 6).filter(Boolean).length;
      if (girls + boys > 0 && (girls !== 3 || boys !== 3)) out.push({ entryId: id, message: `בנבחרת צריך 3 בנות ו-3 בנים (יש ${girls} ו-${boys})` });
      const bibs = (e.runnerBibs ?? []).filter(Boolean);
      for (const b of new Set(bibs.filter((x, i) => bibs.indexOf(x) !== i))) out.push({ entryId: id, message: `מספר ${b} מופיע פעמיים בנבחרת` });
      (e.runnerBibs ?? []).forEach((b, i) => {
        const hit = b ? roster.get(b) : undefined;
        if (hit && e.schoolId && hit.schoolId !== e.schoolId) out.push({ entryId: id, message: `מספר ${b} (${hit.athlete.name}) רשום בבית ספר אחר` });
        if (hit?.athlete.gender && hit.athlete.gender !== (i < 3 ? 'girls' : 'boys')) out.push({ entryId: id, message: `מספר ${b} (${hit.athlete.name}) רשום כ${i < 3 ? 'בן, בשדה של בת' : 'בת, בשדה של בן'}` });
      });
      continue;
    }
    const hit = e.bib ? roster.get(e.bib) : undefined;
    if (e.review === 'swapped') out.push({ entryId: id, message: hit ? `לבדיקת המטה: ברשימה המספר של ${hit.athlete.name}` : 'לבדיקת המטה: ילד אחר עם המספר הזה' });
    else if (!e.review && hit && (hit.athlete.name !== e.name || hit.schoolId !== e.schoolId)) out.push({ entryId: id, message: `שונה מרשימת המתחרים: שם המספר של ${hit.athlete.name}` });
    else if (!e.review && e.bib && !hit && roster.size) out.push({ entryId: id, message: 'לא ברשימת המתחרים' });
    const sports = e.status === 'DNS' ? null : overLimit(e.bib);
    if (sports) out.push({ entryId: id, message: `מעל שני ענפים. רשום גם ב: ${sportsText(sports)}` });
    const other = hit && !e.review ? categoryMismatch(hit.athlete, ev) : null;
    if (other) out.push({ entryId: id, message: `ברשימה: ${other}. המקצה הוא לקטגוריה אחרת` });
    if (ev.discipline === 'run60' && ev.round === 'heats' && e.heat) perHeat.set(e.heat, (perHeat.get(e.heat) ?? 0) + 1);
  }
  for (const [heat, n] of perHeat) if (n > HEAT_SIZE_60) out.push({ entryId: null, message: `מקצה ${heat}: ${n} רצים (המותר ${HEAT_SIZE_60})` });
  return out;
}

/** Problems that block submitting: no school, a child without a bib, the same bib twice, too many entries from one school. */
export function blockingProblems(ev: CompEvent, schoolName: Map<string, string>): string[] {
  return [...schoolProblems(ev, schoolName), ...bibProblems(ev), ...schoolLimitProblems(ev, schoolName)];
}

/** Without a school the points go nowhere. */
function schoolProblems(ev: CompEvent, schoolName: Map<string, string>): string[] {
  return Object.values(ev.entries)
    // an empty map = the schools are not loaded yet
    .filter((e) => !e.schoolId || (schoolName.size > 0 && !schoolName.has(e.schoolId)))
    .map((e) => (ev.discipline === 'relay6x60' ? 'יש נבחרת בלי בית ספר. בחרו בית ספר' : `חסר בית ספר: ${entryLabel(e)}`));
}

function bibProblems(ev: CompEvent): string[] {
  if (ev.discipline === 'relay6x60') return [];
  const out: string[] = [];
  const count = new Map<string, number>();
  for (const e of Object.values(ev.entries)) {
    if (e.bib) count.set(e.bib, (count.get(e.bib) ?? 0) + 1);
    else out.push(`חסר מספר חזה: ${entryLabel(e)}`);
  }
  for (const [bib, n] of count) if (n > 1) out.push(`מספר חזה ${bib} רשום ${n === 2 ? 'פעמיים' : `${n} פעמים`} במקצה. מחקו את השורה המיותרת`);
  return out;
}

function schoolLimitProblems(ev: CompEvent, schoolName: Map<string, string>): string[] {
  if (!ev.maxPerSchool) return [];
  const perSchool = new Map<string, number>();
  for (const e of Object.values(ev.entries)) if (e.schoolId) perSchool.set(e.schoolId, (perSchool.get(e.schoolId) ?? 0) + 1);
  return [...perSchool]
    .filter(([, n]) => n > ev.maxPerSchool!)
    .map(([sid, n]) => `${schoolName.get(sid) ?? sid}: ${n} רשומים, מותר ${ev.maxPerSchool} מבית ספר`);
}

/** Rows still waiting for a result: a time/mark, or a status such as "did not start". Blocks finishing. */
export function missingResults(ev: CompEvent, schoolName: Map<string, string>): string[] {
  const missing = Object.values(ev.entries)
    .filter((e) => {
      const eff = effectiveEntry(e, ev);
      return eff.status === 'ok' && eff.result === null;
    })
    .sort((a, b) => (a.heat ?? 0) - (b.heat ?? 0) || (a.lane ?? 0) - (b.lane ?? 0));
  const label = (e: (typeof missing)[number]) =>
    ev.discipline === 'relay6x60' ? (schoolName.get(e.schoolId) ?? '?') : entryLabel(e);
  const names = (list: typeof missing) => list.slice(0, 6).map(label).join(', ') + (list.length > 6 ? ` ועוד ${list.length - 6}` : '');
  const out: string[] = [];
  if (missing.length) out.push(`חסרה תוצאה ל-${missing.length}: ${names(missing)}. רשמו תוצאה, סמנו "לא התחיל", או מחקו שורה ריקה.`);
  const half = halfTaken(ev);
  if (half.length) out.push(`חסר ניסיון ל-${half.length}: ${names(half)}. רשמו תוצאה, או "פסילה X" למי שלא ניצל את הניסיון.`);
  return out;
}

/** Long jump and shot: a result, but not every attempt was filled. */
function halfTaken(ev: CompEvent) {
  if (ev.discipline !== 'longJump' && ev.discipline !== 'shotPut') return [];
  const count = ev.attemptsCount ?? 2;
  return Object.values(ev.entries).filter((e) => {
    const eff = effectiveEntry(e, ev);
    return eff.status === 'ok' && eff.result !== null && Array.from({ length: count }, (_, i) => e.attempts?.[i] ?? null).includes(null);
  });
}

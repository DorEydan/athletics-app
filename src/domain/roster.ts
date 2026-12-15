/**
 * Bib numbers, each school's number range and the list of athletes (roster).
 * The roster is one document per school: roster/{schoolId} = { athletes: { [bib]: Athlete } }.
 * Rows in an event keep their own copy of name and school, so results never change when the roster does.
 */
import { categoryLabel } from '../data/disciplines';
import type { Athlete, CompEvent, Entry, Grade, RosterDoc, School } from './types';

export interface RosterHit {
  bib: string;
  schoolId: string;
  athlete: Athlete;
}
export type RosterIndex = Map<string, RosterHit>;

/** One form for a bib everywhere: digits only, no leading zeros ("042" = "42"). null = not a bib number. */
export function normalizeBib(text: string): string | null {
  const s = text.replace(/[\s#‎‏]/g, '').replace(/^0+(?=\d)/, '');
  return /^[1-9]\d{0,4}$/.test(s) ? s : null;
}

export const compareBibs = (a: string | undefined, b: string | undefined) => Number(a || Infinity) - Number(b || Infinity) || 0;

export function rosterIndex(rosters: RosterDoc[]): RosterIndex {
  const index: RosterIndex = new Map();
  for (const r of rosters) for (const [bib, athlete] of Object.entries(r.athletes)) if (!index.has(bib)) index.set(bib, { bib, schoolId: r.id, athlete });
  return index;
}

export const hasRange = (s: School): s is School & { bibFrom: number; bibTo: number } => !!s.bibFrom && !!s.bibTo;

export function schoolByRange(bib: string, schools: School[]): School | undefined {
  const n = Number(bib);
  return schools.find((s) => hasRange(s) && n >= s.bibFrom && n <= s.bibTo);
}

/** What a typed bib means: a listed child, only a school (from the number range), or nothing. */
export type BibMatch = { kind: 'listed'; hit: RosterHit } | { kind: 'range'; schoolId: string } | { kind: 'unknown' };

export function matchBib(bib: string, roster: RosterIndex, schools: School[]): BibMatch {
  const hit = roster.get(bib);
  // a list left behind by a deleted school does not count
  if (hit && schools.some((s) => s.id === hit.schoolId)) return { kind: 'listed', hit };
  const school = schoolByRange(bib, schools);
  return school ? { kind: 'range', schoolId: school.id } : { kind: 'unknown' };
}

/** "בנות ה'" when the child's grade or gender does not fit the event; null when it fits or is not known. */
export function categoryMismatch(a: Athlete, ev: Pick<CompEvent, 'grade' | 'gender'>): string | null {
  const wrongGrade = ev.grade !== null && a.grade !== undefined && a.grade !== ev.grade;
  const wrongGender = ev.gender !== 'mixed' && a.gender !== undefined && a.gender !== ev.gender;
  return wrongGrade || wrongGender ? athleteCategory(a) : null;
}

export function athleteCategory(a: Athlete): string {
  if (a.grade && a.gender) return categoryLabel({ grade: a.grade, gender: a.gender });
  if (a.gender) return a.gender === 'boys' ? 'בן' : 'בת';
  return a.grade ? `כיתה ${{ 4: "ד'", 5: "ה'", 6: "ו'" }[a.grade]}` : '';
}

/** Name search for a child whose number fell off. Those who fit the event come first. */
export function searchRoster(text: string, roster: RosterIndex, ev?: Pick<CompEvent, 'grade' | 'gender'>, limit = 8): RosterHit[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return [...roster.values()]
    .filter((h) => words.every((w) => h.athlete.name.includes(w)))
    .sort((a, b) => Number(!!ev && !!categoryMismatch(a.athlete, ev)) - Number(!!ev && !!categoryMismatch(b.athlete, ev)) || compareBibs(a.bib, b.bib))
    .slice(0, limit);
}

/** Why a range cannot be saved, or null. Both ends are included. */
export function rangeProblem(schoolId: string, from: number, to: number, schools: School[]): string | null {
  if (![from, to].every((n) => Number.isInteger(n) && n > 0 && n <= 99999)) return 'טווח מספרים: צריך שני מספרים שלמים מ-1 ומעלה';
  if (from > to) return `הטווח ${from}–${to} הפוך: המספר הראשון צריך להיות הקטן`;
  const other = schools.find((s) => s.id !== schoolId && hasRange(s) && from <= s.bibTo && to >= s.bibFrom);
  return other ? `הטווח ${from}–${to} חופף לטווח של ${other.name} (${other.bibFrom}–${other.bibTo})` : null;
}

/** First number in the school's range that no child has. */
export function nextFreeBib(school: School | undefined, roster: RosterIndex): string {
  if (!school || !hasRange(school)) return '';
  for (let n = school.bibFrom; n <= school.bibTo; n++) if (!roster.has(String(n))) return String(n);
  return '';
}

/** Where a bib already appears: its rows in the events, relay teams included. */
export function eventsOfBib(bib: string, events: CompEvent[]): { event: CompEvent; entryId: string; entry: Entry }[] {
  return events.flatMap((event) =>
    Object.entries(event.entries)
      .filter(([, e]) => e.bib === bib || e.runnerBibs?.includes(bib))
      .map(([entryId, entry]) => ({ event, entryId, entry })),
  );
}

// ---------- pasted list of one school ----------

export function parseGrade(text: string): Grade | undefined {
  const s = text.replace(/כיתה|שכבה|["'׳״\s]/g, '');
  const m = /^([דהו456])/.exec(s);
  return m ? ({ ד: 4, ה: 5, ו: 6, 4: 4, 5: 5, 6: 6 } as Record<string, Grade>)[m[1]] : undefined;
}

export function parseGender(text: string): 'boys' | 'girls' | undefined {
  const s = text.replace(/["'׳״\s]/g, '');
  if (/^(בנות|בת|נקבה|נ)$/.test(s)) return 'girls';
  return /^(בנים|בן|זכר|ז)$/.test(s) ? 'boys' : undefined;
}

export interface RosterPaste {
  rows: { bib: string; athlete: Athlete; change: 'new' | 'changed' | 'same' }[];
  /** Rows that will not be saved. */
  errors: string[];
  /** Rows that are saved, with something missing. */
  notes: string[];
}

/**
 * Columns: bib, name, grade, gender. Adds and updates; children that are not in the text stay.
 * `busy` = numbers that already have rows in events: renaming those is done one by one, by hand.
 */
export function parseRoster(text: string, school: School, schools: School[], roster: RosterIndex, busy: Set<string>): RosterPaste {
  const out: RosterPaste = { rows: [], errors: [], notes: [] };
  const seen = new Set<string>();
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const cells = line.split(line.includes('\t') ? '\t' : ',').map((c) => c.trim());
    if (cells.some((c) => c === 'שם' || c.includes('חזה'))) return;
    const fail = (m: string) => out.errors.push(`שורה ${i + 1}: ${m}`);
    const [bibText = '', rawName = '', gradeText = '', genderText = ''] = cells;
    const bib = normalizeBib(bibText);
    const name = rawName.replace(/\s+/g, ' ');
    if (!bib) return fail(`מספר חזה לא תקין "${bibText}"`);
    if (!name) return fail(`חסר שם למספר ${bib}`);
    if (seen.has(bib)) return fail(`מספר ${bib} מופיע פעמיים ברשימה שהודבקה`);
    seen.add(bib);
    const old = roster.get(bib);
    if (old && old.schoolId !== school.id) return fail(`מספר ${bib} כבר שייך ל${schools.find((s) => s.id === old.schoolId)?.name ?? 'בית ספר אחר'}`);
    if (hasRange(school) && (Number(bib) < school.bibFrom || Number(bib) > school.bibTo)) return fail(`מספר ${bib} מחוץ לטווח של ${school.name} (${school.bibFrom}–${school.bibTo})`);
    const grade = parseGrade(gradeText);
    const gender = parseGender(genderText);
    const athlete: Athlete = { name, ...(grade ? { grade } : {}), ...(gender ? { gender } : {}) };
    const change = !old ? 'new' : old.athlete.name === name && old.athlete.grade === grade && old.athlete.gender === gender ? 'same' : 'changed';
    if (old && old.athlete.name !== name && busy.has(bib)) return fail(`מספר ${bib} כבר רשום במקצה בשם ${old.athlete.name}. תקנו אותו ידנית בטבלה`);
    if (!grade || !gender) out.notes.push(`${bib} ${name}: ${!grade && !gender ? 'חסרים כיתה ומין' : !grade ? 'חסרה כיתה' : 'חסר מין'}`);
    out.rows.push({ bib, athlete, change });
  });
  return out;
}

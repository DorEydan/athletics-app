import type { ParseResult } from './types';

/*
 * All parsing uses string/integer math. Never parseFloat(x) * 100
 * (1.14 * 100 === 113.99999999999999).
 */

const ok = (value: number): ParseResult => ({ ok: true, value });
const err = (error: string): ParseResult => ({ ok: false, error });

function clean(s: string): string {
  return s.trim().replace(/\s+/g, '').replace(/,/g, '.');
}

/** "9.8" -> 980, "9" -> 900, "9.85" -> 985 (scale = 2 decimal digits). null if invalid. */
export function decimalToHundredths(s: string): number | null {
  const m = /^(\d+)(?:\.(\d{0,2}))?$/.exec(s);
  if (!m) return null;
  const whole = parseInt(m[1], 10);
  const frac = (m[2] ?? '').padEnd(2, '0');
  return whole * 100 + parseInt(frac || '0', 10);
}

/**
 * Free-text time: "9.85", "9,85", "65.3", "1:05.32", "1.05.32".
 * Returns hundredths of a second.
 */
export function parseTimeText(input: string): ParseResult {
  const s = clean(input);
  if (!s) return err('חסר זמן');
  // minutes form: m:ss.hh or m.ss.hh
  const mm = /^(\d{1,2})[:.](\d{2})(?:\.(\d{1,2}))?$/.exec(s);
  const colonLike = s.includes(':') || (s.match(/\./g) ?? []).length === 2;
  if (colonLike) {
    if (!mm) return err('פורמט זמן לא תקין (לדוגמה 1:05.32)');
    const min = parseInt(mm[1], 10);
    const sec = parseInt(mm[2], 10);
    if (sec >= 60) return err('שניות חייבות להיות פחות מ-60');
    const frac = parseInt((mm[3] ?? '').padEnd(2, '0') || '0', 10);
    const total = min * 6000 + sec * 100 + frac;
    if (total === 0) return err('זמן חייב להיות גדול מאפס');
    return ok(total);
  }
  const v = decimalToHundredths(s);
  if (v === null) return err('פורמט זמן לא תקין (לדוגמה 9.85)');
  if (v === 0) return err('זמן חייב להיות גדול מאפס');
  return ok(v);
}

/**
 * 60m stopwatch time. Like parseTimeText, but 3–4 digits without a dot are read as the stopwatch
 * shows them: "985" -> 9.85, "1012" -> 10.12 (no 60m run takes 985 seconds).
 */
export function parseSprintTime(input: string): ParseResult {
  const s = clean(input);
  if (/^\d{3,4}$/.test(s)) return parseInt(s, 10) ? ok(parseInt(s, 10)) : err('זמן חייב להיות גדול מאפס');
  return parseTimeText(input);
}

/** Two-field time input (minutes | seconds), for 350m and relay. */
export function parseTimeParts(minInput: string, secInput: string): ParseResult {
  const minS = clean(minInput);
  const secS = clean(secInput);
  if (!secS && !minS) return err('חסר זמן');
  let min = 0;
  if (minS) {
    if (!/^\d{1,2}$/.test(minS)) return err('דקות: מספר שלם');
    min = parseInt(minS, 10);
  }
  // stopwatch digits without a dot: "5840" -> 58.40, "615" -> 6.15
  const sec = secS ? (/^\d{3,4}$/.test(secS) ? parseInt(secS, 10) : decimalToHundredths(secS)) : 0;
  if (sec === null) return err('שניות: לדוגמה 05.32');
  if (min > 0 && sec >= 6000) return err('שניות חייבות להיות פחות מ-60');
  const total = min * 6000 + sec;
  if (total === 0) return err('זמן חייב להיות גדול מאפס');
  return ok(total);
}

/** Split hundredths into the two-field representation. */
export function splitTime(h: number): { min: string; sec: string } {
  const min = Math.floor(h / 6000);
  const rest = h - min * 6000;
  const s = Math.floor(rest / 100);
  const hh = rest % 100;
  return { min: min ? String(min) : '', sec: `${min ? String(s).padStart(2, '0') : s}.${String(hh).padStart(2, '0')}` };
}

/**
 * Distance (long jump, shot put). Returns cm.
 * "3.45"/"3,45" -> 345 · integer <= 20 = meters · integer >= 100 = cm · 21..99 ambiguous.
 */
export function parseDistance(input: string): ParseResult {
  const s = clean(input);
  if (!s) return err('חסר מרחק');
  if (/^\d+$/.test(s)) {
    const n = parseInt(s, 10);
    if (n === 0) return err('מרחק חייב להיות גדול מאפס');
    if (n <= 20) return ok(n * 100);
    if (n >= 100 && n <= 2500) return ok(n);
    return err('לא ברור: הקלד במטרים, לדוגמה 3.45');
  }
  // a reading in mm (3.456) is rounded down to the whole cm, as the rules measure
  const v = decimalToHundredths(s.replace(/^(\d+\.\d{2})\d+$/, '$1'));
  if (v === null) return err('פורמט מרחק לא תקין (לדוגמה 3.45)');
  if (v === 0) return err('מרחק חייב להיות גדול מאפס');
  return ok(v);
}

/**
 * Height (high jump). Returns cm.
 * decimal = meters · integer 1..2 = meters · integer 50..250 = cm · otherwise error.
 */
export function parseHeight(input: string): ParseResult {
  const s = clean(input);
  if (!s) return err('חסר גובה');
  if (/^\d+$/.test(s)) {
    const n = parseInt(s, 10);
    if (n === 1 || n === 2) return ok(n * 100);
    if (n >= 50 && n <= 250) return ok(n);
    return err('לא ברור: הקלד במטרים, לדוגמה 1.05');
  }
  const v = decimalToHundredths(s);
  if (v === null) return err('פורמט גובה לא תקין (לדוגמה 1.05)');
  if (v < 30 || v > 300) return err('גובה לא סביר');
  return ok(v);
}

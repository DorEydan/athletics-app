import type { CompEvent, Discipline, Gender, Grade, Measure, Station } from '../domain/types';

export const DISCIPLINES: Record<Discipline, { label: string; measure: Measure; plausible: [number, number] }> = {
  // plausible ranges: time in hundredths, distance/height in cm
  run60: { label: "60 מ'", measure: 'time', plausible: [600, 2000] },
  run350: { label: "350 מ'", measure: 'time', plausible: [4500, 15000] },
  longJump: { label: 'קפיצה למרחק', measure: 'distance', plausible: [100, 600] },
  highJump: { label: 'קפיצה לגובה', measure: 'height', plausible: [60, 180] },
  shotPut: { label: 'הדיפה', measure: 'distance', plausible: [100, 1500] },
  relay6x60: { label: 'שליחים \u20666×60\u2069' /* isolated, or Hebrew text shows it as 60×6 */, measure: 'time', plausible: [4000, 12000] },
};

export const STATIONS: Record<Station, string> = {
  run60: "ריצת 60 מ'",
  run350: "ריצת 350 מ'",
  relay: 'שליחים',
  longJump: 'קפיצה למרחק',
  highJump: 'קפיצה לגובה',
  shot: 'הדיפה',
};

export const STATION_ORDER: Station[] = ['run60', 'run350', 'relay', 'longJump', 'highJump', 'shot'];

/** Running stations: rows have heats/lanes, results are times. */
export const TRACK_STATIONS: Station[] = ['run60', 'run350', 'relay'];
/** Stations whose runners keep to a lane, so a timer can follow one lane. */
export const LANE_STATIONS: Station[] = ['run60', 'relay'];

export const GRADE_LABEL: Record<Grade, string> = { 4: "ד'", 5: "ה'", 6: "ו'" };
export const GENDER_LABEL: Record<Gender, string> = { boys: 'בנים', girls: 'בנות', mixed: 'מעורב' };

export function isRelay(e: Pick<CompEvent, 'discipline'>): boolean {
  return e.discipline === 'relay6x60';
}

export function isFieldWithAttempts(e: Pick<CompEvent, 'discipline'>): boolean {
  return e.discipline === 'longJump' || e.discipline === 'shotPut';
}

/** Two-field (min|sec) time input. */
export function usesMinutes(e: Pick<CompEvent, 'discipline'>): boolean {
  return e.discipline === 'run350' || e.discipline === 'relay6x60';
}

export const HEAT_SIZE_60 = 4;
/** From the 60m heats to the final. */
export const QUALIFIERS_60 = 4;
/** Places 1-5 in every scored event. Provisional numbers (organizer, 15.12.2026). */
export const DEFAULT_POINTS = [50, 40, 30, 20, 10];

/** City rules: 1 kg shot, 2 kg for grade 6 boys. */
export function shotWeightKg(e: Pick<CompEvent, 'discipline' | 'grade' | 'gender'>): number | null {
  if (e.discipline !== 'shotPut') return null;
  return e.grade === 6 && e.gender === 'boys' ? 2 : 1;
}

export function categoryLabel(e: Pick<CompEvent, 'grade' | 'gender'>): string {
  if (e.grade === null) return GENDER_LABEL[e.gender];
  return `${GENDER_LABEL[e.gender]} ${GRADE_LABEL[e.grade]}`;
}

export function eventTitle(e: Pick<CompEvent, 'discipline' | 'round' | 'grade' | 'gender'>): string {
  const round = e.round === 'heats' ? ' מוקדמות' : e.round === 'final' ? ' גמר' : '';
  const d = DISCIPLINES[e.discipline].label + round;
  return e.grade === null ? d : `${d} · ${categoryLabel(e)}`;
}

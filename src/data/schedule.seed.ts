import type { CompEvent, Discipline, Gender, Grade, Round, Station } from '../domain/types';
import { HJ_STEP_CM } from '../domain/highJump';
import { DISCIPLINES } from './disciplines';

/**
 * Source: "לוח זמנים לאליפות אתלטיקה קלה" (the organizer's Word file).
 * 31 scored events + 6 non-scored 60m heats = 37 event documents.
 */

type Row = [Discipline, Round, Grade | null, Gender, string, Station, number?];

const ROWS: Row[] = [
  // 60m heats (track)
  ['run60', 'heats', 6, 'boys', '08:30', 'track'],
  ['run60', 'heats', 6, 'girls', '08:30', 'track'],
  ['run60', 'heats', 5, 'girls', '09:00', 'track'],
  ['run60', 'heats', 5, 'boys', '09:00', 'track'],
  ['run60', 'heats', 4, 'girls', '09:30', 'track'],
  ['run60', 'heats', 4, 'boys', '09:30', 'track'],
  // 60m finals 10:30
  ['run60', 'final', 4, 'boys', '10:30', 'track'],
  ['run60', 'final', 4, 'girls', '10:30', 'track'],
  ['run60', 'final', 5, 'boys', '10:30', 'track'],
  ['run60', 'final', 5, 'girls', '10:30', 'track'],
  ['run60', 'final', 6, 'boys', '10:30', 'track'],
  ['run60', 'final', 6, 'girls', '10:30', 'track'],
  // 350m
  ['run350', 'single', 4, 'girls', '10:45', 'track'],
  ['run350', 'single', 4, 'boys', '11:00', 'track'],
  ['run350', 'single', 6, 'girls', '11:15', 'track'],
  ['run350', 'single', 5, 'girls', '11:30', 'track'],
  ['run350', 'single', 5, 'boys', '11:45', 'track'],
  ['run350', 'single', 6, 'boys', '12:00', 'track'],
  // relay
  ['relay6x60', 'single', null, 'mixed', '12:15', 'track'],
  // long jump
  ['longJump', 'single', 4, 'boys', '08:30', 'longJump'],
  ['longJump', 'single', 4, 'girls', '09:00', 'longJump'],
  ['longJump', 'single', 5, 'girls', '09:30', 'longJump'],
  ['longJump', 'single', 5, 'boys', '10:00', 'longJump'],
  ['longJump', 'single', 6, 'girls', '10:45', 'longJump'],
  ['longJump', 'single', 6, 'boys', '11:15', 'longJump'],
  // high jump A / B (start height in cm)
  ['highJump', 'single', 4, 'girls', '08:30', 'highJumpA', 95],
  ['highJump', 'single', 4, 'boys', '09:00', 'highJumpA', 100],
  ['highJump', 'single', 5, 'boys', '09:30', 'highJumpA', 105],
  ['highJump', 'single', 5, 'girls', '08:30', 'highJumpB', 100],
  ['highJump', 'single', 6, 'boys', '09:00', 'highJumpB', 105],
  ['highJump', 'single', 6, 'girls', '10:00', 'highJumpB', 100],
  // shot put A / B
  ['shotPut', 'single', 5, 'boys', '08:30', 'shotA'],
  ['shotPut', 'single', 6, 'boys', '09:30', 'shotA'],
  ['shotPut', 'single', 4, 'girls', '10:00', 'shotA'],
  ['shotPut', 'single', 6, 'girls', '09:00', 'shotB'],
  ['shotPut', 'single', 4, 'boys', '09:30', 'shotB'],
  ['shotPut', 'single', 5, 'girls', '10:00', 'shotB'],
];

export function eventId(d: Discipline, round: Round, grade: Grade | null, gender: Gender): string {
  if (grade === null) return d;
  return round === 'single' ? `${d}-${grade}-${gender}` : `${d}-${round}-${grade}-${gender}`;
}

export function buildSeedEvents(): CompEvent[] {
  return ROWS.map(([discipline, round, grade, gender, scheduledAt, station, startHeightCm], i) => {
    const id = eventId(discipline, round, grade, gender);
    const ev: CompEvent = {
      id,
      discipline,
      grade,
      gender,
      round,
      scored: round !== 'heats',
      measure: DISCIPLINES[discipline].measure,
      scheduledAt,
      station,
      status: 'scheduled',
      entries: {},
      order: i,
    };
    if (round === 'heats') ev.qualifiesTo = eventId(discipline, 'final', grade, gender);
    if (startHeightCm) ev.startHeightCm = startHeightCm;
    if (discipline === 'highJump') ev.heightStepCm = HJ_STEP_CM;
    if (discipline === 'longJump' || discipline === 'shotPut') ev.attemptsCount = 2;
    // city rules: per school, one runner in each 350m category and one relay team
    if (discipline === 'run350') ev.maxPerSchool = 1;
    if (discipline === 'relay6x60') ev.maxPerSchool = 1;
    return ev;
  });
}

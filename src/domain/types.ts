export type Discipline = 'run60' | 'run350' | 'longJump' | 'highJump' | 'shotPut' | 'relay6x60';
export type Measure = 'time' | 'distance' | 'height';
export type Gender = 'boys' | 'girls' | 'mixed';
export type Grade = 4 | 5 | 6;
export type Round = 'heats' | 'final' | 'single';
export type Station = 'track' | 'longJump' | 'highJumpA' | 'highJumpB' | 'shotA' | 'shotB';
export type EventStatus = 'scheduled' | 'open' | 'submitted' | 'locked';
export type EntryStatus = 'ok' | 'DNS' | 'DNF' | 'DQ' | 'NM';
export type PublicNames = 'none' | 'initial' | 'full';

/** A field-event attempt: cm, 'X' = foul, null = not yet taken. */
export type Attempt = number | 'X' | null;

export interface Entry {
  name: string;
  schoolId: string;
  teamLabel?: string;
  bib?: string;
  heat?: number;
  lane?: number;
  attempts?: Attempt[];
  /** time: hundredths of a second; distance/height: cm. */
  result: number | null;
  status: EntryStatus;
  /** Manual tie order: 1 goes first. */
  tiebreak?: number;
  /** Created automatically by "generate final". */
  generated?: boolean;
  /** For generated final entries: where they came from. */
  sourceEventId?: string;
  sourceEntryId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface CompEvent {
  id: string;
  discipline: Discipline;
  grade: Grade | null;
  gender: Gender;
  round: Round;
  scored: boolean;
  qualifiesTo?: string;
  measure: Measure;
  scheduledAt: string;
  station: Station;
  startHeightCm?: number;
  attemptsCount?: number;
  status: EventStatus;
  entries: Record<string, Entry>;
  order: number;
}

export interface School {
  id: string;
  name: string;
  shortName?: string;
  order: number;
}

export interface Scoring {
  /** points[0] for 1st place, points[1] for 2nd, ... */
  points: number[];
  relayMultiplier: number;
}

export interface Competition {
  id: string;
  name: string;
  date: string;
  venue: string;
  status: 'setup' | 'live' | 'finished';
  scoring: Scoring;
  run60Qualifiers: number;
  maxPerSchoolPerEvent: number | null;
  publicNames: PublicNames;
  publicLive: boolean;
}

export type ParseResult = { ok: true; value: number } | { ok: false; error: string };

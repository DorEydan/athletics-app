import type { HjCard } from './highJump';

export type Discipline = 'run60' | 'run350' | 'longJump' | 'highJump' | 'shotPut' | 'relay6x60';
export type Measure = 'time' | 'distance' | 'height';
export type Gender = 'boys' | 'girls' | 'mixed';
export type Grade = 4 | 5 | 6;
export type Round = 'heats' | 'final' | 'single';
export type Station = 'run60' | 'run350' | 'relay' | 'longJump' | 'highJump' | 'shot';
export type EventStatus = 'scheduled' | 'open' | 'submitted' | 'locked';
export type EntryStatus = 'ok' | 'DNS' | 'DNF' | 'DQ' | 'NM';
export type PublicNames = 'none' | 'initial' | 'full';

/** A field-event attempt: cm, 'X' = foul, null = not yet taken. */
export type Attempt = number | 'X' | null;

export interface Entry {
  name: string;
  schoolId: string;
  bib?: string;
  /** "swapped": the judge says another child wears this number. "checked": HQ looked and keeps the row as it is. */
  review?: 'swapped' | 'checked';
  /** Relay only: 6 runner names, indexes 0–2 girls, 3–5 boys. `name` holds them joined. */
  runners?: string[];
  /** Relay only: the runners' bibs, same order as `runners`. */
  runnerBibs?: string[];
  /** High jump only: mark per height in cm. */
  hj?: HjCard;
  heat?: number;
  lane?: number;
  attempts?: Attempt[];
  /** How attempts are stored: one field each. Read through `attempts` (domain/attempts.ts). */
  tries?: Record<string, Attempt>;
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
  heightStepCm?: number;
  attemptsCount?: number;
  /** Max entries per school; more than this blocks submitting. */
  maxPerSchool?: number;
  status: EventStatus;
  entries: Record<string, Entry>;
  submittedAt?: { toMillis(): number } | null;
  order: number;
}

export interface School {
  id: string;
  name: string;
  shortName?: string;
  order: number;
  /** The school's bib numbers, both ends included. */
  bibFrom?: number;
  bibTo?: number;
}

export interface Athlete {
  name: string;
  grade?: Grade;
  gender?: 'boys' | 'girls';
}

/** roster/{schoolId} */
export interface RosterDoc {
  id: string;
  /** Keyed by bib. */
  athletes: Record<string, Athlete>;
  /** Only in roster/_usage: bib -> counted sports, written by HQ for the judges. */
  sports?: Record<string, Discipline[]>;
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
  publicNames: PublicNames;
  publicLive: boolean;
  /** Bibs that HQ allows in more than two sports, with the sports it approved. */
  sportsExceptions?: Record<string, Discipline[]>;
  /** "Morale cup", picked by hand at the ceremony. */
  moraleSchoolId?: string;
}

export type ParseResult = { ok: true; value: number } | { ok: false; error: string };

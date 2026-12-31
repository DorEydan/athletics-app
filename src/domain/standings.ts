import { eventTitle, isRelay } from '../data/disciplines';
import { displayName, formatResult } from './format';
import { rankEvent, type EventRanking } from './rank';
import type { CompEvent, Competition, EntryStatus, PublicNames, School, Scoring } from './types';

export const UNKNOWN_SCHOOL = '__unknown__';

export interface SchoolStanding {
  schoolId: string;
  name: string;
  points: number;
  gold: number;
  silver: number;
  bronze: number;
  rank: number;
}

/** Finished by the judge. Before that nothing is a result yet. */
export const isClosed = (ev: Pick<CompEvent, 'status'>) => ev.status === 'submitted' || ev.status === 'locked';

export function isCounted(ev: Pick<CompEvent, 'scored' | 'status'>): boolean {
  return ev.scored && isClosed(ev);
}

export function computeStandings(events: CompEvent[], schools: School[], scoring: Scoring): { standings: SchoolStanding[]; warnings: string[] } {
  const byId = new Map<string, SchoolStanding>();
  for (const s of schools) byId.set(s.id, { schoolId: s.id, name: s.name, points: 0, gold: 0, silver: 0, bronze: 0, rank: 0 });
  const warnings: string[] = [];

  for (const ev of events) {
    if (!isCounted(ev)) continue;
    const { rows, blockingTie } = rankEvent(ev, scoring);
    if (blockingTie) warnings.push(`שוויון לא מוכרע: ${eventTitle(ev)}`);
    for (const r of rows) {
      if (r.place === null || r.unresolvedTie) continue;
      if (r.points === 0 && r.place > 3) continue;
      let s = byId.get(r.entry.schoolId);
      if (!s) {
        warnings.push(`בית ספר לא ידוע ב${eventTitle(ev)}: ${r.entry.name || r.entryId}`);
        s = byId.get(UNKNOWN_SCHOOL);
        if (!s) {
          s = { schoolId: UNKNOWN_SCHOOL, name: 'בית ספר לא ידוע', points: 0, gold: 0, silver: 0, bronze: 0, rank: 0 };
          byId.set(UNKNOWN_SCHOOL, s);
        }
      }
      s.points += r.points;
      if (r.place === 1) s.gold += 1;
      else if (r.place === 2) s.silver += 1;
      else if (r.place === 3) s.bronze += 1;
    }
  }

  const list = [...byId.values()].sort(
    (a, b) => b.points - a.points || b.gold - a.gold || b.silver - a.silver || b.bronze - a.bronze || a.name.localeCompare(b.name, 'he'),
  );
  list.forEach((s, i) => {
    const prev = list[i - 1];
    const same = prev && prev.points === s.points && prev.gold === s.gold && prev.silver === s.silver && prev.bronze === s.bronze;
    s.rank = same ? prev.rank : i + 1;
  });
  return { standings: list, warnings };
}

// ---------- public payload (the single doc viewers read) ----------

export interface PublicRow {
  place: number | null;
  bib: string;
  name: string;
  schoolId: string;
  school: string;
  result: string;
  status: EntryStatus;
  points: number;
  /** High jump: official shared place. Missing in boards published before this field existed. */
  shared?: boolean;
}

export interface PublicEvent {
  eventId: string;
  title: string;
  discipline: CompEvent['discipline'];
  grade: CompEvent['grade'];
  gender: CompEvent['gender'];
  round: CompEvent['round'];
  scored: boolean;
  scheduledAt: string;
  /** HQ checked and locked it. Missing in boards published before this field existed. */
  official?: boolean;
  /** When the judge finished it (ms), for "latest results". */
  closedAt?: number;
  rows: PublicRow[];
}

export interface PublicPayload {
  hidden: boolean;
  compName: string;
  schools: SchoolStanding[];
  events: PublicEvent[];
  scoredEventsDone: number;
  scoredEventsTotal: number;
  /** Morale cup winner's school name, '' until picked. */
  morale: string;
}

export function buildPublicPayload(comp: Pick<Competition, 'name' | 'scoring' | 'publicNames' | 'publicLive' | 'moraleSchoolId'>, events: CompEvent[], schools: School[]): PublicPayload {
  const scoredTotal = events.filter((e) => e.scored).length;
  if (!comp.publicLive) {
    return { hidden: true, compName: comp.name, schools: [], events: [], scoredEventsDone: 0, scoredEventsTotal: scoredTotal, morale: '' };
  }
  const { standings } = computeStandings(events, schools, comp.scoring);
  const schoolName = new Map(schools.map((s) => [s.id, s.name]));
  const sorted = [...events].sort((a, b) => a.order - b.order);
  const pubEvents: PublicEvent[] = [];
  for (const ev of sorted) {
    if (ev.status !== 'submitted' && ev.status !== 'locked') continue;
    pubEvents.push(publicEvent(ev, rankEvent(ev, comp.scoring), schoolName, comp.publicNames));
  }
  return {
    hidden: false,
    compName: comp.name,
    schools: standings,
    events: pubEvents,
    scoredEventsDone: events.filter(isCounted).length,
    scoredEventsTotal: scoredTotal,
    morale: (comp.moraleSchoolId && schoolName.get(comp.moraleSchoolId)) || '',
  };
}

function publicEvent(ev: CompEvent, ranking: EventRanking, schoolName: Map<string, string>, mode: PublicNames): PublicEvent {
  return {
    eventId: ev.id,
    title: eventTitle(ev),
    discipline: ev.discipline,
    grade: ev.grade,
    gender: ev.gender,
    round: ev.round,
    scored: ev.scored,
    scheduledAt: ev.scheduledAt,
    official: ev.status === 'locked',
    ...(ev.submittedAt?.toMillis ? { closedAt: ev.submittedAt.toMillis() } : {}),
    rows: ranking.rows.map((r) => {
      const school = schoolName.get(r.entry.schoolId) ?? 'בית ספר לא ידוע';
      return {
        place: r.unresolvedTie ? null : r.place,
        bib: mode === 'none' ? '' : (r.entry.bib ?? ''),
        name: displayName(r.entry, mode, school, isRelay(ev)),
        schoolId: r.entry.schoolId,
        school,
        result: formatResult(ev.measure, r.result),
        status: r.status,
        points: r.points,
        ...(r.shared ? { shared: true } : {}),
      };
    }),
  };
}

import type { Attempt, CompEvent, Entry, EntryStatus, Scoring } from './types';

export interface RankedRow {
  entryId: string;
  entry: Entry;
  /** Effective result (field events: best attempt). */
  result: number | null;
  status: EntryStatus;
  /** null = not ranked (no result / DNS / DQ ...). */
  place: number | null;
  points: number;
  /** Tied on result with others and not resolved by tiebreak, inside the scoring places. */
  unresolvedTie: boolean;
}

export interface EventRanking {
  rows: RankedRow[];
  /** Any unresolved tie that affects places 1..points.length. Blocks submit. */
  blockingTie: boolean;
}

/** Best numeric attempt, and whether all planned attempts are fouls. */
export function deriveFieldResult(attempts: Attempt[] | undefined, attemptsCount = 3): { result: number | null; allFouls: boolean } {
  if (!attempts || attempts.length === 0) return { result: null, allFouls: false };
  const nums = attempts.filter((a): a is number => typeof a === 'number');
  const result = nums.length ? Math.max(...nums) : null;
  const taken = attempts.slice(0, attemptsCount);
  const allFouls = !nums.length && taken.length >= attemptsCount && taken.every((a) => a === 'X');
  return { result, allFouls };
}

/** Result + status after applying field-event attempt rules. */
export function effectiveEntry(entry: Entry, ev: Pick<CompEvent, 'discipline' | 'attemptsCount'>): { result: number | null; status: EntryStatus } {
  if ((ev.discipline === 'longJump' || ev.discipline === 'shotPut') && entry.attempts && entry.attempts.length) {
    const { result, allFouls } = deriveFieldResult(entry.attempts, ev.attemptsCount ?? 3);
    if (entry.status !== 'ok') return { result, status: entry.status };
    if (allFouls) return { result: null, status: 'NM' };
    return { result, status: 'ok' };
  }
  return { result: entry.result, status: entry.status };
}

function better(measure: CompEvent['measure'], a: number, b: number): number {
  return measure === 'time' ? a - b : b - a;
}

export function rankEvent(ev: Pick<CompEvent, 'entries' | 'measure' | 'scored' | 'discipline' | 'attemptsCount'>, scoring: Scoring): EventRanking {
  const all = Object.entries(ev.entries).map(([entryId, entry]) => {
    const { result, status } = effectiveEntry(entry, ev);
    return { entryId, entry, result, status };
  });
  const rankable = all.filter((r) => r.status === 'ok' && r.result !== null);
  const rest = all.filter((r) => !(r.status === 'ok' && r.result !== null));

  rankable.sort((a, b) => better(ev.measure, a.result!, b.result!) || a.entry.name.localeCompare(b.entry.name, 'he'));

  // group by equal result
  const groups: (typeof rankable)[] = [];
  for (const r of rankable) {
    const last = groups[groups.length - 1];
    if (last && last[0].result === r.result) last.push(r);
    else groups.push([r]);
  }

  const multiplier = ev.discipline === 'relay6x60' ? scoring.relayMultiplier : 1;
  const nScoring = ev.scored ? scoring.points.length : 0;
  const rows: RankedRow[] = [];
  let place = 1;
  let blockingTie = false;

  for (const g of groups) {
    if (g.length === 1) {
      rows.push({ ...g[0], place, points: place <= nScoring ? scoring.points[place - 1] * multiplier : 0, unresolvedTie: false });
      place += 1;
      continue;
    }
    const tbs = g.map((r) => r.entry.tiebreak);
    const resolved = tbs.every((t) => typeof t === 'number') && new Set(tbs).size === g.length;
    if (resolved) {
      const ordered = [...g].sort((a, b) => a.entry.tiebreak! - b.entry.tiebreak!);
      for (const r of ordered) {
        rows.push({ ...r, place, points: place <= nScoring ? scoring.points[place - 1] * multiplier : 0, unresolvedTie: false });
        place += 1;
      }
    } else {
      const affectsScoring = place <= nScoring;
      if (affectsScoring) blockingTie = true;
      for (const r of g) rows.push({ ...r, place, points: 0, unresolvedTie: affectsScoring });
      place += g.length;
    }
  }

  for (const r of rest) rows.push({ ...r, place: null, points: 0, unresolvedTie: false });
  return { rows, blockingTie };
}

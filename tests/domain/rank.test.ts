import { describe, expect, it } from 'vitest';
import { deriveFieldResult, rankEvent } from '../../src/domain/rank';
import { computeStandings, buildPublicPayload } from '../../src/domain/standings';
import { selectQualifiers, planFinalEntries, finalEntryId } from '../../src/domain/qualify';
import { eventWarnings, blockingProblems, missingResults } from '../../src/domain/validate';
import { DEFAULT_POINTS } from '../../src/data/disciplines';
import { buildSeedEvents } from '../../src/data/schedule.seed';
import type { CompEvent, Entry, School, Scoring } from '../../src/domain/types';

const scoring: Scoring = { points: [3, 2, 1], relayMultiplier: 1 };
const e = (name: string, schoolId: string, result: number | null, extra: Partial<Entry> = {}): Entry => ({ name, schoolId, result, status: 'ok', ...extra });

function ev(partial: Partial<CompEvent> & { entries: Record<string, Entry> }): CompEvent {
  return {
    id: 'x', discipline: 'run60', grade: 4, gender: 'boys', round: 'final', scored: true, measure: 'time',
    scheduledAt: '10:30', station: 'run60', status: 'submitted', order: 0, ...partial,
  };
}

describe('rankEvent', () => {
  it('ranks times ascending and awards 3/2/1', () => {
    const r = rankEvent(ev({ entries: { a: e('A', 's1', 990), b: e('B', 's2', 950), c: e('C', 's1', 1000), d: e('D', 's3', 1010) } }), scoring);
    expect(r.rows.map((x) => [x.entryId, x.place, x.points])).toEqual([['b', 1, 3], ['a', 2, 2], ['c', 3, 1], ['d', 4, 0]]);
    expect(r.blockingTie).toBe(false);
  });

  it('ranks distance descending', () => {
    const r = rankEvent(ev({ discipline: 'highJump', measure: 'height', entries: { a: e('A', 's1', 100), b: e('B', 's2', 110) } }), scoring);
    expect(r.rows[0].entryId).toBe('b');
  });

  it('puts DNS/DQ/no result last without place', () => {
    const r = rankEvent(ev({ entries: { a: e('A', 's1', null), b: e('B', 's2', 950), c: e('C', 's1', 900, { status: 'DQ' }) } }), scoring);
    expect(r.rows.map((x) => [x.entryId, x.place])).toEqual([['b', 1], ['a', null], ['c', null]]);
  });

  it('unresolved tie in scoring places blocks and gives no points', () => {
    const r = rankEvent(ev({ entries: { a: e('A', 's1', 950), b: e('B', 's2', 950), c: e('C', 's3', 990) } }), scoring);
    expect(r.blockingTie).toBe(true);
    expect(r.rows.filter((x) => x.unresolvedTie).map((x) => x.points)).toEqual([0, 0]);
    expect(r.rows.find((x) => x.entryId === 'c')!.place).toBe(3);
  });

  it('tie outside scoring places does not block', () => {
    const r = rankEvent(ev({ entries: { a: e('A', 's1', 900), b: e('B', 's2', 910), c: e('C', 's3', 920), d: e('D', 's1', 950), f: e('F', 's2', 950) } }), scoring);
    expect(r.blockingTie).toBe(false);
  });

  it('places 1-5 score, and a tie on place 5 needs a decision', () => {
    const times = (last: number) => Object.fromEntries([900, 910, 920, 930, 940, last].map((t, i) => [`r${i}`, e(`R${i}`, 's1', t)]));
    const five = { points: DEFAULT_POINTS, relayMultiplier: 1 };
    expect(rankEvent(ev({ entries: times(950) }), five).rows.map((x) => x.points)).toEqual([50, 40, 30, 20, 10, 0]);
    expect(rankEvent(ev({ entries: times(950) }), five).blockingTie).toBe(false);
    expect(rankEvent(ev({ entries: times(940) }), five).blockingTie).toBe(true);
  });

  it('tie resolved by tiebreak', () => {
    const r = rankEvent(ev({ entries: { a: e('A', 's1', 950, { tiebreak: 2 }), b: e('B', 's2', 950, { tiebreak: 1 }) } }), scoring);
    expect(r.blockingTie).toBe(false);
    expect(r.rows.map((x) => [x.entryId, x.place, x.points])).toEqual([['b', 1, 3], ['a', 2, 2]]);
  });

  it('partial tiebreak in a 3-way tie stays unresolved', () => {
    const r = rankEvent(ev({ entries: { a: e('A', 's1', 950, { tiebreak: 1 }), b: e('B', 's2', 950), c: e('C', 's3', 950) } }), scoring);
    expect(r.blockingTie).toBe(true);
  });

  it('same school can take 1st and 2nd', () => {
    const r = rankEvent(ev({ entries: { a: e('A', 's1', 900), b: e('B', 's1', 910), c: e('C', 's2', 920) } }), scoring);
    expect(r.rows.map((x) => x.points)).toEqual([3, 2, 1]);
  });

  it('heats are not scored', () => {
    const r = rankEvent(ev({ scored: false, round: 'heats', entries: { a: e('A', 's1', 900) } }), scoring);
    expect(r.rows[0].points).toBe(0);
    expect(r.rows[0].place).toBe(1);
  });

  it('relay multiplier', () => {
    const r = rankEvent(
      ev({ discipline: 'relay6x60', grade: null, gender: 'mixed', entries: {
        a: e('', 's1', 6000), b: e('', 's1', 6100), c: e('', 's2', 6050),
      } }),
      { points: [3, 2, 1], relayMultiplier: 2 },
    );
    expect(r.rows.map((x) => [x.entryId, x.points])).toEqual([['a', 6], ['c', 4], ['b', 2]]);
  });

  it('empty event', () => {
    expect(rankEvent(ev({ entries: {} }), scoring)).toEqual({ rows: [], blockingTie: false });
  });
});

describe('field attempts', () => {
  it('best attempt and fouls', () => {
    expect(deriveFieldResult([300, 'X', 320])).toEqual({ result: 320, allFouls: false });
    expect(deriveFieldResult(['X', 'X', 'X'])).toEqual({ result: null, allFouls: true });
    expect(deriveFieldResult(['X', null, null])).toEqual({ result: null, allFouls: false });
    expect(deriveFieldResult([])).toEqual({ result: null, allFouls: false });
  });

  it('ranks long jump by best attempt, all fouls = NM', () => {
    const r = rankEvent(ev({ discipline: 'longJump', measure: 'distance', attemptsCount: 3, entries: {
      a: e('A', 's1', null, { attempts: [300, 'X', 310] }),
      b: e('B', 's2', null, { attempts: [320, null, null] }),
      c: e('C', 's3', null, { attempts: ['X', 'X', 'X'] }),
    } }), scoring);
    expect(r.rows.map((x) => [x.entryId, x.place, x.result, x.status])).toEqual([['b', 1, 320, 'ok'], ['a', 2, 310, 'ok'], ['c', null, null, 'NM']]);
  });
});

describe('standings', () => {
  const schools: School[] = [{ id: 's1', name: 'אורנים', order: 0 }, { id: 's2', name: 'הרצל', order: 1 }, { id: 's3', name: 'גולן', order: 2 }];

  it('sums only submitted/locked scored events, sorts by points then medals', () => {
    const events = [
      ev({ id: 'e1', entries: { a: e('A', 's1', 900), b: e('B', 's2', 910), c: e('C', 's3', 920) } }),
      ev({ id: 'e2', status: 'locked', entries: { a: e('A', 's2', 900), b: e('B', 's1', 910), c: e('C', 's3', 920) } }),
      ev({ id: 'e3', status: 'open', entries: { a: e('A', 's3', 900) } }),
      ev({ id: 'e4', scored: false, round: 'heats', entries: { a: e('A', 's3', 900) } }),
    ];
    const { standings } = computeStandings(events, schools, scoring);
    expect(standings.map((s) => [s.schoolId, s.points, s.gold, s.rank])).toEqual([['s1', 5, 1, 1], ['s2', 5, 1, 1], ['s3', 2, 0, 3]]);
  });

  it('unknown school is reported, not crashing', () => {
    const { standings, warnings } = computeStandings([ev({ entries: { a: e('A', 'gone', 900) } })], schools, scoring);
    expect(standings[0].schoolId).toBe('__unknown__');
    expect(warnings.length).toBe(1);
  });

  it('full schedule with no ties totals 31 x 6 = 186 points', () => {
    const events = buildSeedEvents().map((x) => ({
      ...x, status: 'submitted' as const,
      entries: { a: e('A', 's1', 500), b: e('B', 's2', 600), c: e('C', 's3', 700) },
    }));
    expect(events.filter((x) => x.scored).length).toBe(31);
    expect(events.length).toBe(37);
    const { standings } = computeStandings(events, schools, scoring);
    expect(standings.reduce((s, x) => s + x.points, 0)).toBe(186);
  });

  it('public payload hidden when publicLive=false carries no data', () => {
    const p = buildPublicPayload({ name: 'X', scoring, publicNames: 'full', publicLive: false }, [ev({ entries: { a: e('A', 's1', 900) } })], schools);
    expect(p.hidden).toBe(true);
    expect(p.schools).toEqual([]);
    expect(p.events).toEqual([]);
  });

  it('public payload includes full results of submitted events', () => {
    const p = buildPublicPayload({ name: 'X', scoring, publicNames: 'initial', publicLive: true },
      [ev({ entries: { a: e('דנה כהן', 's1', 985) } }), ev({ id: 'o', status: 'open', entries: {} })], schools);
    expect(p.events.length).toBe(1);
    expect(p.events[0].rows[0]).toMatchObject({ place: 1, name: 'דנה כ.', school: 'אורנים', result: '9.85', points: 3 });
    expect(p.scoredEventsDone).toBe(1);
    expect(p.scoredEventsTotal).toBe(2);
  });
});

describe('60m qualification', () => {
  const heats = (entries: Record<string, Entry>, id = 'h') => ev({ id, round: 'heats', scored: false, entries });

  it('top n across heats', () => {
    const { qualifiers, tieAtCutoff } = selectQualifiers(
      [heats({ a: e('A', 's1', 900), b: e('B', 's2', 950) }, 'h1'), heats({ c: e('C', 's3', 920), d: e('D', 's1', 990, { status: 'DQ' }) }, 'h2')],
      2,
    );
    expect(qualifiers.map((q) => q.sourceEntryId)).toEqual(['a', 'c']);
    expect(tieAtCutoff).toBe(false);
  });

  it('ties on cutoff all advance', () => {
    const { qualifiers, tieAtCutoff } = selectQualifiers([heats({ a: e('A', 's1', 900), b: e('B', 's2', 950), c: e('C', 's3', 950) })], 2);
    expect(qualifiers.length).toBe(3);
    expect(tieAtCutoff).toBe(true);
  });

  it('regenerating the final replaces generated entries and keeps manual ones', () => {
    const final = ev({ id: 'f', status: 'scheduled', entries: {
      [finalEntryId('old')]: e('Old', 's1', null, { generated: true }),
      [finalEntryId('a')]: e('A', 's1', 880, { generated: true }),
      manual: e('Manual', 's2', null),
    } });
    const { qualifiers } = selectQualifiers([heats({ a: e('A', 's1', 900), b: e('B', 's2', 950) })], 2);
    const plan = planFinalEntries(final, qualifiers, false);
    expect(Object.keys(plan.set).sort()).toEqual([finalEntryId('a'), finalEntryId('b')].sort());
    expect(plan.set[finalEntryId('a')].result).toBe(880); // kept existing final result
    expect(plan.remove).toEqual([finalEntryId('old')]);
    expect(plan.hasExistingResults).toBe(true);
  });

  it('copy heat times into final', () => {
    const final = ev({ id: 'f', status: 'scheduled', entries: {} });
    const { qualifiers } = selectQualifiers([heats({ a: e('A', 's1', 900) })], 6);
    expect(planFinalEntries(final, qualifiers, true).set[finalEntryId('a')].result).toBe(900);
  });
});

describe('warnings', () => {
  it('flags implausible result and missing school; a missing or double bib blocks', () => {
    const race = ev({ entries: { a: e('A', 's1', 100, { bib: '1' }), b: e('', 's1', 950, { bib: '1' }), c: e('C', '', 950) } });
    expect(eventWarnings(race).map((x) => x.message).sort()).toEqual(['חסר בית ספר', 'תוצאה חריגה – לבדוק']);
    expect(blockingProblems(race, new Map())).toEqual([expect.stringContaining('חסר בית ספר: C'), expect.stringContaining('חסר מספר חזה: C'), expect.stringContaining('מספר חזה 1 רשום פעמיים')]);
  });
  it('more than 4 runners in a 60m heat', () => {
    const entries = Object.fromEntries([1, 2, 3, 4, 5].map((i) => [`r${i}`, e(`R${i}`, 's1', null, { bib: String(i), heat: 1 })]));
    expect(eventWarnings(ev({ round: 'heats', entries })).some((x) => x.message.includes('מקצה 1'))).toBe(true);
  });
  it('relay composition', () => {
    const w = eventWarnings(ev({ discipline: 'relay6x60', entries: { a: e('x', 's1', 6000, { runners: ['a', 'b', '', 'c', 'd', 'e'] }) } }));
    expect(w.some((x) => x.message.includes('3 בנות'))).toBe(true);
  });
  it('school limit blocks', () => {
    const names = new Map([['s1', 'אלמוג']]);
    const three = { a: e('A', 's1', 7000, { bib: '1' }), b: e('B', 's1', 7100, { bib: '2' }), c: e('C', 's1', 7200, { bib: '3' }) };
    expect(blockingProblems(ev({ discipline: 'run350', maxPerSchool: 2, entries: three }), names)).toHaveLength(1);
    const two = { a: three.a, b: three.b };
    expect(blockingProblems(ev({ discipline: 'run350', maxPerSchool: 2, entries: two }), names)).toHaveLength(0);
    expect(blockingProblems(ev({ discipline: 'relay6x60', maxPerSchool: 1, entries: two }), names)).toHaveLength(1);
  });
});

describe('missing results and lanes', () => {
  const names = new Map([['s1', 'אילנות']]);
  it('blocks finishing while a runner has no time or status', () => {
    const entries = { a: e('A', 's1', 950, { bib: '1' }), b: e('B', 's1', null, { bib: '2' }) };
    expect(missingResults(ev({ entries }), names)[0]).toContain('#2 B');
    expect(missingResults(ev({ entries: { ...entries, b: e('B', 's1', null, { bib: '2', status: 'DNS' }) } }), names)).toHaveLength(0);
  });
  it('warns about two runners in the same heat and lane', () => {
    const entries = { a: e('A', 's1', 950, { bib: '1', heat: 1, lane: 2 }), b: e('B', 's1', 960, { bib: '2', heat: 1, lane: 2 }) };
    expect(eventWarnings(ev({ entries })).some((w) => w.message.includes('מסלול 2'))).toBe(true);
  });
});

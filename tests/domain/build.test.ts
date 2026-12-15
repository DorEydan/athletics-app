import { describe, expect, it } from 'vitest';
import { describeAudit } from '../../src/domain/auditLog';
import { hjPress, hjSummary, hjUndo } from '../../src/domain/highJump';
import { planFinalEntries, selectQualifiers } from '../../src/domain/qualify';
import { rankEvent } from '../../src/domain/rank';
import { parseStartList } from '../../src/domain/startList';
import { buildSeedEvents } from '../../src/data/schedule.seed';
import { DEFAULT_POINTS, shotWeightKg } from '../../src/data/disciplines';
import type { HjCard } from '../../src/domain/highJump';
import type { CompEvent, Entry, School } from '../../src/domain/types';

const scoring = { points: [3, 2, 1], relayMultiplier: 1 };
const jumper = (name: string, hj: HjCard, extra: Partial<Entry> = {}): Entry => ({ name, schoolId: 's1', result: null, status: 'ok', hj, ...extra });
const hjEvent = (entries: Record<string, Entry>): CompEvent => ({
  id: 'highJump-4-boys', discipline: 'highJump', grade: 4, gender: 'boys', round: 'single', scored: true, measure: 'height',
  scheduledAt: '09:00', station: 'highJump', status: 'open', order: 0, entries,
});
const places = (ev: CompEvent) => Object.fromEntries(rankEvent(ev, scoring).rows.map((r) => [r.entryId, r.place]));

describe('high jump', () => {
  it('buttons walk through two attempts', () => {
    expect(hjPress(undefined, 'X')).toBe('X');
    expect(hjPress('X', 'O')).toBe('XO');
    expect(hjPress('X', 'X')).toBe('XX');
    expect(hjPress('X', '-')).toBe('X-');
    expect(hjPress('O', 'X')).toBeNull();
    expect(hjUndo('XO')).toBe('X');
    expect(hjUndo('X')).toBeUndefined();
  });
  it('fails above the best height do not count', () => {
    expect(hjSummary({ '95': 'XO', '100': 'O', '105': 'XX' })).toEqual({ best: 100, totalFails: 1, eliminated: true });
  });
  it('same height: fewer misses overall wins, wherever they were', () => {
    const p = places(hjEvent({
      a: jumper('A', { '95': 'O', '100': 'O', '105': 'XO' }),
      b: jumper('B', { '95': 'XO', '100': 'XO', '105': 'O' }),
      c: jumper('C', { '95': 'O', '100': 'O', '105': 'O' }),
    }));
    expect([p.c, p.a, p.b]).toEqual([1, 2, 3]);
  });
  it('trying one more height and failing does not cost a place', () => {
    expect(places(hjEvent({ a: jumper('A', { '100': 'O', '105': 'XX' }), b: jumper('B', { '100': 'O' }) }))).toEqual({ a: 1, b: 1 });
  });
  it('still equal = shared place: full points for both, next place skipped, nothing to decide', () => {
    const tied: HjCard = { '100': 'O', '105': 'XO' };
    const r = rankEvent(hjEvent({
      a: jumper('A', { '110': 'O' }),
      b: jumper('B', tied, { tiebreak: 2 }), // an old manual order is ignored
      c: jumper('C', tied, { tiebreak: 1 }),
      d: jumper('D', { '105': 'XO', '100': 'XO' }),
      e: jumper('E', { '100': 'O' }),
      f: jumper('F', { '95': 'O' }),
    }), { points: DEFAULT_POINTS, relayMultiplier: 1 });
    expect(r.rows.map((x) => [x.place, x.points, x.shared])).toEqual([[1, 50, false], [2, 40, true], [2, 40, true], [4, 20, false], [5, 10, false], [6, 0, false]]);
    expect(r.blockingTie).toBe(false);
    expect(r.rows.some((x) => x.unresolvedTie)).toBe(false);
  });
  it('nothing cleared = NM; passing a low height is fine', () => {
    const r = rankEvent(hjEvent({ a: jumper('A', { '95': 'XX' }), b: jumper('B', { '95': '-', '100': 'O' }) }), scoring);
    expect(r.rows.map((x) => [x.entryId, x.status, x.place, x.result])).toEqual([['b', 'ok', 1, 100], ['a', 'NM', null, null]]);
  });
});

describe('city rules in the schedule', () => {
  const events = buildSeedEvents();
  it('2 attempts, school limits, height step, shot weight', () => {
    expect(events.filter((e) => e.discipline === 'longJump' || e.discipline === 'shotPut').every((e) => e.attemptsCount === 2)).toBe(true);
    expect(events.filter((e) => e.discipline === 'run350').every((e) => e.maxPerSchool === 1)).toBe(true);
    expect(events.filter((e) => e.discipline !== 'relay6x60' && e.discipline !== 'run350').every((e) => e.maxPerSchool === undefined)).toBe(true);
    expect(events.find((e) => e.id === 'relay6x60')!.maxPerSchool).toBe(1);
    expect(events.filter((e) => e.discipline === 'highJump').every((e) => e.heightStepCm === 5)).toBe(true);
    expect(shotWeightKg({ discipline: 'shotPut', grade: 6, gender: 'boys' })).toBe(2);
    expect(shotWeightKg({ discipline: 'shotPut', grade: 6, gender: 'girls' })).toBe(1);
  });
});

describe('final of 60m', () => {
  it('4 advance, keep their bibs and get lanes 1-4', () => {
    const events = buildSeedEvents();
    const heats = events.find((e) => e.id === 'run60-heats-4-boys')!;
    const final = events.find((e) => e.id === 'run60-final-4-boys')!;
    heats.entries = Object.fromEntries([950, 910, 990, 930, 970].map((t, i) => [`h${i}`, { name: `R${i}`, bib: `${10 + i}`, schoolId: 's1', result: t, status: 'ok' as const }]));
    const { qualifiers } = selectQualifiers([heats], 4);
    const plan = planFinalEntries(final, qualifiers, false);
    expect(Object.values(plan.set).map((x) => [x.bib, x.lane])).toEqual([['11', 1], ['13', 2], ['10', 3], ['14', 4]]);
  });
});

describe('regenerating a final', () => {
  it('keeps lanes of those who stay and gives a newcomer a free one', () => {
    const events = buildSeedEvents();
    const heats = events.find((e) => e.id === 'run60-heats-4-boys')!;
    const final = events.find((e) => e.id === 'run60-final-4-boys')!;
    const run = (t: number): Entry => ({ name: `R${t}`, schoolId: 's1', result: t, status: 'ok' });
    heats.entries = { a: run(900), b: run(910) };
    final.entries = { f_b: { ...run(0), result: 905, lane: 1, generated: true }, f_z: { ...run(0), lane: 2, generated: true } };
    const plan = planFinalEntries(final, selectQualifiers([heats], 4).qualifiers, false);
    expect([plan.set.f_a.lane, plan.set.f_b.lane, plan.keep, plan.remove]).toEqual([2, 1, ['f_b'], ['f_z']]);
  });
});

describe('start lists', () => {
  const schools: School[] = [{ id: 's1', name: 'אלמוג', order: 0 }, { id: 's2', name: 'חב"ד', order: 1 }];
  it('parses Excel tabs with a header, matches schools without quotes', () => {
    const r = parseStartList('מספר חזה\tשם\tבית ספר\tמקצה\tמסלול\n12\tדנה לוי\tאלמוג\t1\t2\n13\tנועה כהן\tחבד\t1\t3', schools, false, []);
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual([
      { bib: '12', name: 'דנה לוי', schoolId: 's1', heat: 1, lane: 2, result: null, status: 'ok' },
      { bib: '13', name: 'נועה כהן', schoolId: 's2', heat: 1, lane: 3, result: null, status: 'ok' },
    ]);
  });
  it('reports unknown school, duplicate bib and bad lane', () => {
    const r = parseStartList('1,א,לא קיים\n2,ב,אלמוג,1,x\n3,ג,אלמוג', schools, false, [{ name: 'x', bib: '3', schoolId: 's1', result: null, status: 'ok' }]);
    expect(r.rows).toEqual([]);
    expect(r.errors).toHaveLength(3);
  });
  it('rejects a taken lane and a lane that does not exist', () => {
    const r = parseStartList('1,א,אלמוג,1,2\n2,ב,אלמוג,1,2\n3,ג,אלמוג,1,9\n4,ד,אלמוג,2,2', schools, false, []);
    expect(r.rows.map((x) => x.bib)).toEqual(['1', '4']);
    expect(r.errors).toHaveLength(2);
  });
  it('relay: school and lane, one per school', () => {
    const r = parseStartList('אלמוג,1\nאלמוג,2', schools, true, []);
    expect(r.rows).toEqual([{ name: '', schoolId: 's1', lane: 1, result: null, status: 'ok' }]);
    expect(r.errors).toHaveLength(1);
  });
});

describe('audit lines', () => {
  const events = buildSeedEvents();
  const ev = events.find((e) => e.id === 'run60-final-4-boys')!;
  ev.entries = { x: { name: 'דנה', bib: '7', schoolId: 's1', result: 985, status: 'ok' } };
  it('shows who, which child and before -> after', () => {
    const line = describeAudit({ action: 'update', eventId: ev.id, entryId: 'x', before: { result: null }, after: { result: 985 }, by: 'u', byName: 'יוסי' }, events, []);
    expect(line).toMatchObject({ who: 'יוסי', bib: '7', athlete: 'דנה', change: 'תוצאה: ריק ← 9.85' });
  });
  it('high jump cell and admin actions', () => {
    expect(describeAudit({ action: 'update', after: { 'hj.105': 'XO' }, by: 'u', byName: 'x' }, events, []).change).toBe('גובה 1.05: XO');
    expect(describeAudit({ action: 'admin:code', by: 'u', byName: 'מנהל' }, events, []).change).toBe('החליף את הקוד לשטח');
  });
});

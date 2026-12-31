/** Problems found in the QA of 31.12.2026. */
import { describe, expect, it } from 'vitest';
import { eventState, withTries } from '../../src/domain/attempts';
import { describeAudit } from '../../src/domain/auditLog';
import { hjSummary } from '../../src/domain/highJump';
import { parseSprintTime } from '../../src/domain/parse';
import { finalEntryId, planFinalEntries, selectQualifiers } from '../../src/domain/qualify';
import { reviewQueue } from '../../src/domain/review';
import { rankEvent } from '../../src/domain/rank';
import { buildPublicPayload } from '../../src/domain/standings';
import { blockingProblems, eventWarnings, missingResults } from '../../src/domain/validate';
import { formRows } from '../../src/features/admin/FormsPage';
import type { CompEvent, Entry } from '../../src/domain/types';

const ev = (over: Partial<CompEvent>): CompEvent => ({ id: 'x', discipline: 'run60', grade: 4, gender: 'boys', round: 'single', scored: true, measure: 'time', scheduledAt: '09:00', station: 'run60', status: 'open', entries: {}, order: 0, ...over });
const e = (bib: string, result: number | null, over: Partial<Entry> = {}): Entry => ({ name: `ילד ${bib}`, bib, schoolId: 's1', result, status: 'ok', ...over });
const names = new Map([['s1', 'אופיר']]);

describe('60 m final', () => {
  const heats = (entries: Record<string, Entry>) => ev({ id: 'h', round: 'heats', scored: false, qualifiesTo: 'f', entries });
  const final = (entries: Record<string, Entry> = {}) => ev({ id: 'f', round: 'final', entries });

  it('a tie on the last place says who is tied and how much room there is', () => {
    const r = selectQualifiers([heats({ a: e('1', 800), b: e('2', 810), c: e('3', 850), d: e('4', 850), f: e('5', 850) })], 4);
    expect([r.tieAtCutoff, r.tied.map((q) => q.entry.bib), r.room]).toEqual([true, ['3', '4', '5'], 2]);
    expect(selectQualifiers([heats({ a: e('1', 800) })], 4)).toMatchObject({ tied: [], room: 0 });
  });
  it('a row HQ typed for a qualifier is that qualifier, now and after another run', () => {
    const { qualifiers } = selectQualifiers([heats({ a: e('1', 800), b: e('2', 810) })], 4);
    const hand = final({ hand: e('2', null, { lane: 1 }) });
    const plan = planFinalEntries(hand, qualifiers, false);
    expect(Object.keys(plan.set).sort()).toEqual([finalEntryId('a'), 'hand'].sort());
    expect(plan.set[finalEntryId('a')].lane).toBe(2);
    const again = planFinalEntries({ ...hand, entries: plan.set }, qualifiers, false);
    expect(Object.keys(again.set).sort()).toEqual([finalEntryId('a'), 'hand'].sort());
    expect(again.remove).toEqual([]);
  });
  it('names the final results that would be lost', () => {
    const { qualifiers } = selectQualifiers([heats({ a: e('1', 800) })], 4);
    const old = { [finalEntryId('gone')]: e('9', 900, { generated: true }), [finalEntryId('idle')]: e('8', null, { generated: true }) };
    const plan = planFinalEntries(final(old), qualifiers, false);
    expect(plan.remove).toHaveLength(2);
    expect(plan.lost.map((x) => x.bib)).toEqual(['9']);
  });
});

describe('the final and another child', () => {
  it('a mark of the child who was in the row before is reported, not kept in silence', () => {
    const heats = ev({ id: 'h', round: 'heats', entries: { a: e('201', 800) } });
    const final = ev({ id: 'f', round: 'final', entries: { [finalEntryId('a')]: e('101', null, { status: 'DNS', generated: true }) } });
    expect(planFinalEntries(final, selectQualifiers([heats], 4).qualifiers, false).lost.map((x) => x.bib)).toEqual(['101']);
  });
});

describe('what a decision was made from', () => {
  const base = ev({ entries: { a: e('1', 900), b: e('2', null) } });
  const other = (id: string, over: Partial<Entry>) => ({ ...base, entries: { ...base.entries, [id]: { ...base.entries[id], ...over } } });
  it('sees a result, a status, another number, a new or a missing row, a closed event', () => {
    for (const x of [other('b', { result: 950 }), other('b', { status: 'DNS' }), other('a', { bib: '3' }), other('a', { tiebreak: 1 }), { ...base, entries: {} }, { ...base, status: 'locked' as const }]) {
      expect(eventState(x)).not.toBe(eventState(base));
    }
  });
  it('does not mind the order of the rows or who wrote last', () => {
    expect(eventState({ ...base, status: 'scheduled', entries: { b: { ...base.entries.b, updatedBy: 'x' }, a: base.entries.a } })).toBe(eventState(base));
  });
});

it('an attempt beyond the number HQ set does not win; a third attempt counts when there are three', () => {
  const jump = (attemptsCount: number) => ev({ discipline: 'longJump', measure: 'distance', attemptsCount, entries: { a: e('1', 490, { attempts: [320, 490] }), b: e('2', 440, { attempts: [440, null] }) } });
  const first = (x: CompEvent) => rankEvent(x, { points: [50], relayMultiplier: 1 }).rows[0].entry.bib;
  expect([first(jump(1)), first(jump(2))]).toEqual(['2', '1']);
  expect(withTries(e('1', null, { tries: { 0: 300, 1: 310, 2: 350 } })).result).toBe(350);
});

describe('finishing an event', () => {
  it('needs every attempt', () => {
    const jump = (attempts: Entry['attempts'], over = {}) => ev({ discipline: 'longJump', measure: 'distance', attemptsCount: 2, entries: { a: e('1', 321, { attempts, ...over }) } });
    expect(missingResults(jump([321, null]), names)[0]).toContain('חסר ניסיון');
    expect(missingResults(jump([321]), names)).toHaveLength(1);
    expect(missingResults(jump([321, 'X']), names)).toEqual([]);
    expect(missingResults(jump([321, null], { status: 'DQ' }), names)).toEqual([]);
  });
  it('needs a school that exists', () => {
    const relay = ev({ discipline: 'relay6x60', entries: { a: { name: '', schoolId: '', result: 7000, status: 'ok' } } });
    expect(blockingProblems(relay, names)[0]).toContain('בלי בית ספר');
    expect(blockingProblems(ev({ entries: { a: e('1', 900, { schoolId: 'gone' }) } }), names)).toHaveLength(1);
    expect(blockingProblems(ev({ entries: { a: e('1', 900) } }), names)).toEqual([]);
  });
  it('000 is not a time', () => {
    expect(parseSprintTime('000').ok).toBe(false);
    expect(parseSprintTime('985')).toEqual({ ok: true, value: 985 });
  });
});

it('high jump: a mark above the height where the child went out does not count, and is pointed at', () => {
  expect(hjSummary({ 95: 'XX', 100: 'O' })).toEqual({ best: null, totalFails: 0, eliminated: true });
  const card = ev({ discipline: 'highJump', measure: 'height', entries: { a: e('1', null, { hj: { 90: 'O', 95: 'XX', 100: 'O' } }) } });
  expect(eventWarnings(card).some((w) => w.message.includes('הודח'))).toBe(true);
});

it('a child from another grade waits for HQ, until HQ says to keep the row', () => {
  const roster = new Map([['1', { bib: '1', schoolId: 's1', athlete: { name: 'ילד 1', grade: 5 as const, gender: 'boys' as const } }]]);
  expect(reviewQueue([ev({ entries: { a: e('1', 900) } })], roster).map((i) => i.kind)).toEqual(['category']);
  expect(reviewQueue([ev({ entries: { a: e('1', 900, { review: 'checked' }) } })], roster)).toEqual([]);
});

it('the log shows a deleted result, and the number the row had then', () => {
  const event = ev({ id: 'r', entries: { a: e('201', null) } });
  const gone = describeAudit({ action: 'delete', eventId: 'r', entryId: 'a', row: { bib: '101', name: 'דנה' }, before: { ...e('101', 5840) }, after: null, by: 'u', byName: 'שופט' }, [event], []);
  expect([gone.bib, gone.athlete]).toEqual(['101', 'דנה']);
  expect(gone.change).toContain('58.40');
});

it('the board says what HQ has locked', () => {
  const comp = { name: 'c', scoring: { points: [50], relayMultiplier: 1 }, publicNames: 'full' as const, publicLive: true };
  const events = [ev({ id: 'a', status: 'submitted', submittedAt: { toMillis: () => 5 } }), ev({ id: 'b', status: 'locked' }), ev({ id: 'c' })];
  expect(buildPublicPayload(comp, events, []).events.map((x) => [x.eventId, x.official, x.closedAt])).toEqual([['a', false, 5], ['b', true, undefined]]);
});

describe('paper forms', () => {
  it('60 m heats: a row for every lane, nobody left out', () => {
    const rows = formRows(ev({ round: 'heats', entries: { a: e('1', null, { heat: 1, lane: 2 }), b: e('2', null, { heat: 1, lane: 2 }), c: e('3', null, { heat: 5 }), d: e('4', null) } }), 15);
    expect(rows.filter((r) => r.heat === 1).map((r) => [r.lane, r.entry?.bib])).toEqual([[1, undefined], [2, '1'], [2, '2'], [3, undefined], [4, undefined]]);
    expect(rows.filter((r) => r.entry).map((r) => r.entry!.bib)).toEqual(['1', '2', '3', '4']);
  });
  it('other events: spare rows also when everyone is registered', () => {
    const entries = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, e(String(i + 1), null)]));
    expect(formRows(ev({ discipline: 'longJump', entries }), 15)).toHaveLength(23);
    expect(formRows(ev({ discipline: 'longJump' }), 15)).toHaveLength(15);
  });
});

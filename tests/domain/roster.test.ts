import { describe, expect, it } from 'vitest';
import { categoryMismatch, eventsOfBib, matchBib, nextFreeBib, normalizeBib, parseGender, parseGrade, parseRoster, rangeProblem, rosterIndex, searchRoster } from '../../src/domain/roster';
import { planFinalEntries, selectQualifiers } from '../../src/domain/qualify';
import { parseStartList } from '../../src/domain/startList';
import { eventWarnings } from '../../src/domain/validate';
import type { CompEvent, Entry, School } from '../../src/domain/types';

const schools: School[] = [
  { id: 's1', name: 'אופיר', order: 0, bibFrom: 100, bibTo: 199 },
  { id: 's2', name: 'גלים', order: 1, bibFrom: 200, bibTo: 299 },
  { id: 's3', name: 'צאלים', order: 2 },
];
const roster = rosterIndex([
  { id: 's1', athletes: { 100: { name: 'יוסי כהן', grade: 5, gender: 'boys' }, 101: { name: 'דנה לוי', grade: 4, gender: 'girls' } } },
  { id: 's2', athletes: { 214: { name: 'תומר כהן', grade: 4, gender: 'boys' } } },
  { id: 'gone', athletes: { 900: { name: 'ישן' } } },
]);
const row = (bib: string, name: string, schoolId: string, extra: Partial<Entry> = {}): Entry => ({ bib, name, schoolId, result: null, status: 'ok', ...extra });
const event = (entries: Record<string, Entry>, extra: Partial<CompEvent> = {}): CompEvent => ({
  id: 'x', discipline: 'longJump', grade: 5, gender: 'boys', round: 'single', scored: true, measure: 'distance', scheduledAt: '09:00', station: 'longJump', status: 'open', order: 0, entries, ...extra,
});

describe('bib numbers', () => {
  it('one form for the same number', () => {
    expect(['042', ' 42 ', '#42', '4 2'].map(normalizeBib)).toEqual(['42', '42', '42', '42']);
    expect(['', '0', 'a1', '12a', '-5', '1.5', '123456'].map(normalizeBib)).toEqual(Array(7).fill(null));
  });
  it('listed child, then the school by range, then unknown', () => {
    expect(matchBib('214', roster, schools)).toMatchObject({ kind: 'listed', hit: { schoolId: 's2', athlete: { name: 'תומר כהן' } } });
    expect(matchBib('199', roster, schools)).toEqual({ kind: 'range', schoolId: 's1' });
    expect(matchBib('300', roster, schools)).toEqual({ kind: 'unknown' });
    expect(matchBib('900', roster, schools)).toEqual({ kind: 'unknown' }); // its school was deleted
  });
  it('category check, only on what is known', () => {
    const a = roster.get('101')!.athlete;
    expect(categoryMismatch(a, { grade: 5, gender: 'boys' })).toBe("בנות ד'");
    expect(categoryMismatch(a, { grade: 4, gender: 'girls' })).toBeNull();
    expect(categoryMismatch(a, { grade: null, gender: 'mixed' })).toBeNull();
    expect(categoryMismatch({ name: 'x' }, { grade: 4, gender: 'girls' })).toBeNull();
  });
  it('name search puts children of the event first', () => {
    expect(searchRoster('כהן', roster, { grade: 4, gender: 'boys' }).map((h) => h.bib)).toEqual(['214', '100']);
    expect(searchRoster('כהן יוסי', roster).map((h) => h.bib)).toEqual(['100']);
  });
  it('ranges: order, overlap, next free number', () => {
    expect(rangeProblem('s3', 300, 399, schools)).toBeNull();
    expect(rangeProblem('s3', 199, 250, schools)).toContain('אופיר');
    expect(rangeProblem('s1', 150, 120, schools)).toContain('הפוך');
    expect(rangeProblem('s1', 100, 180, schools)).toBeNull(); // its own old range is not an overlap
    expect(nextFreeBib(schools[0], roster)).toBe('102');
    expect(nextFreeBib(schools[2], roster)).toBe('');
  });
});

describe('pasted roster', () => {
  it('reads grades and genders the way schools write them', () => {
    expect(["ד'", "ד'2", 'כיתה ה', 'ו׳', '4', 'ז'].map(parseGrade)).toEqual([4, 4, 5, 6, 4, undefined]);
    expect(['בן', 'בנות', 'זכר', 'נ', 'x'].map(parseGender)).toEqual(['boys', 'girls', 'boys', 'girls', undefined]);
  });
  it('new, changed, same, and what is refused', () => {
    const r = parseRoster("מספר חזה\tשם\tכיתה\tמין\n0100\tיוסי כהן\tה'\tבן\n101\tדנה לוי\tה'\tבת\n102\tנועה\t\tבת\n214\tמישהו\tד\tבן\n350\tרחוק\tד\tבן\n102\tשוב\tד\tבת\n103\t\tד\tבת", schools[0], schools, roster, new Set());
    expect(r.rows.map((x) => [x.bib, x.change])).toEqual([['100', 'same'], ['101', 'changed'], ['102', 'new']]);
    expect(r.errors).toHaveLength(4);
    expect(r.notes).toEqual(['102 נועה: חסרה כיתה']);
  });
  it('a number that is already in an event is not renamed by a paste', () => {
    expect(parseRoster('100,אחר,ה,בן', schools[0], schools, roster, new Set(['100'])).errors).toHaveLength(1);
    expect(parseRoster('100,יוסי כהן,ו,בן', schools[0], schools, roster, new Set(['100'])).rows[0].change).toBe('changed');
  });
});

describe('roster in events', () => {
  it('start list of bibs only', () => {
    const r = parseStartList('214\t1\t2\n150\t1\t3\n300\n100', schools, false, [row('100', '', 's1')], roster);
    expect(r.rows).toEqual([
      { bib: '214', name: 'תומר כהן', schoolId: 's2', heat: 1, lane: 2, result: null, status: 'ok' },
      { bib: '150', name: '', schoolId: 's1', heat: 1, lane: 3, result: null, status: 'ok' },
    ]);
    expect(r.errors).toHaveLength(2);
  });
  it('start list: a conflict with the roster is refused, a full row may wait for its bib', () => {
    const r = parseStartList('214,,אופיר,1,2\n214,מישהו אחר,גלים,1,2\n214,תומר,גלים,1,2\n,דנה,אופיר,1,3\n,,אופיר,1,4', schools, false, [], roster);
    expect(r.rows.map((x) => [x.bib, x.name, x.lane])).toEqual([['214', 'תומר כהן', 2], [undefined, 'דנה', 3]]);
    expect(r.errors).toHaveLength(3);
  });
  it('regenerating a final keeps the child who actually ran it', () => {
    const heats = event({ a: row('100', 'דנה', 's1', { result: 900 }) }, { discipline: 'run60', round: 'heats' });
    const final = event({ f_a: row('100', 'נועה', 's1', { result: 880, review: 'swapped', generated: true }) }, { discipline: 'run60', round: 'final' });
    const { qualifiers } = selectQualifiers([heats], 4);
    expect(planFinalEntries(final, qualifiers, false).set.f_a).toMatchObject({ name: 'נועה', result: 880, review: 'swapped' });
    const copied = planFinalEntries(final, qualifiers, true).set.f_a;
    expect([copied.name, copied.result, copied.review]).toEqual(['דנה', 900, undefined]);
  });
  it('warns about a child who is not listed, differs, was swapped or is in the wrong category', () => {
    const w = eventWarnings(event({
      ok: row('100', 'יוסי כהן', 's1'), new: row('150', 'א', 's1'), diff: row('214', 'אחר', 's2'), swap: row('101', 'ב', 's1', { review: 'swapped' }),
    }), roster);
    const of = (id: string) => w.filter((x) => x.entryId === id).map((x) => x.message).join('|');
    expect(of('ok')).toBe('');
    expect(of('new')).toContain('לא ברשימת');
    expect(of('diff')).toContain('תומר כהן');
    expect(of('swap')).toBe('לבדיקת המטה: ברשימה המספר של דנה לוי');
  });
  it('relay: same bib twice, another school, girl in a boy field', () => {
    const relay = event({ t: { ...row('', '', 's1', { runnerBibs: ['101', '101', '', '214', '101', ''] }), bib: undefined } }, { discipline: 'relay6x60', grade: null, gender: 'mixed' });
    const text = eventWarnings(relay, roster).map((x) => x.message).join('|');
    expect(text).toContain('101 מופיע פעמיים');
    expect(text).toContain('214 (תומר כהן) רשום בבית ספר אחר');
    expect(text).toContain('101 (דנה לוי) רשום כבת, בשדה של בן');
    expect(eventsOfBib('214', [relay]).map((x) => x.entryId)).toEqual(['t']);
  });
});

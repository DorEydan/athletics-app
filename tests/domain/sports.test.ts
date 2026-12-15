import { describe, expect, it } from 'vitest';
import { reviewQueue, sameRow } from '../../src/domain/review';
import { rosterIndex } from '../../src/domain/roster';
import { bibsOverLimit, otherSportsOverLimit, sportsByBib } from '../../src/domain/sports';
import { eventWarnings } from '../../src/domain/validate';
import type { CompEvent, Discipline, Entry } from '../../src/domain/types';

const row = (bib: string, extra: Partial<Entry> = {}): Entry => ({ bib, name: 'דנה', schoolId: 's1', result: null, status: 'ok', ...extra });
const ev = (discipline: Discipline, entries: Entry[], extra: Partial<CompEvent> = {}): CompEvent => ({
  id: `${discipline}-${extra.round ?? 'single'}`, discipline, grade: 4, gender: 'girls', round: 'single', scored: true, measure: 'time', scheduledAt: '09:00', station: 'run60', status: 'open', order: 0,
  entries: Object.fromEntries(entries.map((e, i) => [`${discipline}${i}`, e])), ...extra,
});

describe('two sports per bib', () => {
  it('heats and final are one sport; 350m, relay and "did not start" do not count', () => {
    const usage = sportsByBib([
      ev('run60', [row('7')], { round: 'heats' }), ev('run60', [row('7')], { round: 'final' }), ev('run350', [row('7')]),
      ev('relay6x60', [{ ...row('7'), runnerBibs: ['7'] }]), ev('shotPut', [row('7', { status: 'DNS' })]), ev('longJump', [row('7')]),
    ]);
    expect(usage.get('7')).toEqual(['run60', 'longJump']);
    expect(bibsOverLimit(usage)).toEqual([]);
  });
  it('a third sport is over; the sport itself is not counted twice', () => {
    const usage = sportsByBib([ev('run60', [row('7')]), ev('longJump', [row('7')])]);
    expect(otherSportsOverLimit('7', 'highJump', usage)).toEqual(['run60', 'longJump']);
    expect(otherSportsOverLimit('7', 'longJump', usage)).toBeNull();
    expect(otherSportsOverLimit('7', 'run350', usage)).toBeNull();
    expect(otherSportsOverLimit('8', 'highJump', usage)).toBeNull();
  });
  it('an approval covers the approved sports only', () => {
    const three = sportsByBib([ev('run60', [row('7')]), ev('longJump', [row('7')]), ev('highJump', [row('7')])]);
    const ok = { 7: ['run60', 'longJump', 'highJump'] as Discipline[] };
    expect(bibsOverLimit(three)).toEqual([{ bib: '7', sports: ['run60', 'longJump', 'highJump'] }]);
    expect(bibsOverLimit(three, ok)).toEqual([]);
    expect(otherSportsOverLimit('7', 'shotPut', three, ok)).toEqual(['run60', 'longJump', 'highJump']);
  });
  it('warns on the row', () => {
    const w = eventWarnings(ev('highJump', [row('7')]), new Map(), () => ['run60', 'longJump']);
    expect(w.map((x) => x.message)).toEqual(["מעל שני ענפים. רשום גם ב: 60 מ', קפיצה למרחק"]);
  });
});

describe('review queue', () => {
  const roster = rosterIndex([{ id: 's1', athletes: { 7: { name: 'דנה' }, 8: { name: 'נועה' } } }]);
  it('one item per problem, and what HQ checked stays out', () => {
    const q = reviewQueue([
      ev('run60', [row('7'), row('8'), row('9')]), ev('longJump', [row('7'), row('9'), row('8', { review: 'swapped' })]), ev('highJump', [row('7'), row('8', { review: 'checked' })]),
    ], roster);
    expect(q.map((i) => [i.kind, i.bib, i.rows.length])).toEqual([['sports', '7', 3], ['sports', '8', 3], ['swapped', '8', 1], ['differs', '8', 1], ['unlisted', '9', 2]]);
  });
  it('a row that changed since HQ looked is not the same row', () => {
    const seen = row('7', { hj: { '100': 'O', '95': 'XO' } });
    expect(sameRow(row('007', { hj: { '95': 'XO', '100': 'O' } }), seen, true)).toBe(true);
    expect(sameRow({ ...seen, bib: '8' }, seen, false)).toBe(false);
    expect(sameRow({ ...seen, schoolId: 's2' }, seen, false)).toBe(false);
    expect(sameRow({ ...seen, result: 345 }, seen, false)).toBe(true);
    expect(sameRow({ ...seen, result: 345 }, seen, true)).toBe(false);
  });
  it('without a list nobody is missing from it', () => {
    expect(reviewQueue([ev('run60', [row('9')])], new Map())).toEqual([]);
  });
});

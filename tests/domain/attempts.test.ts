import { describe, expect, it } from 'vitest';
import { withTries } from '../../src/domain/attempts';
import type { Entry } from '../../src/domain/types';

const row = (x: Partial<Entry>): Entry => ({ name: 'א', schoolId: 's', result: null, status: 'ok', ...x });

describe('attempts from two phones', () => {
  it('keeps both attempts and takes the best, whatever result was stored last', () => {
    expect(withTries(row({ tries: { 0: 295, 1: 305 }, result: 295 }))).toMatchObject({ attempts: [295, 305], result: 305 });
  });
  it('puts new attempts over an older stored list', () => {
    expect(withTries(row({ attempts: [300, null], tries: { 1: 'X' }, result: 300 }))).toMatchObject({ attempts: [300, 'X'], result: 300 });
    expect(withTries(row({ attempts: [300, 310], tries: { 1: null }, result: 300 }))).toMatchObject({ attempts: [300, null], result: 300 });
  });
  it('fills a skipped first attempt and leaves other rows alone', () => {
    expect(withTries(row({ tries: { 1: 280 } })).attempts).toEqual([null, 280]);
    const old = row({ attempts: [300], result: 300 });
    expect(withTries(old)).toBe(old);
  });
});

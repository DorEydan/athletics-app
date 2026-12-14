import { describe, expect, it } from 'vitest';
import { parseDistance, parseHeight, parseSprintTime, parseTimeParts, parseTimeText, splitTime } from '../../src/domain/parse';
import { formatMeters, formatTime, initialName, displayName } from '../../src/domain/format';

const v = (r: { ok: boolean; value?: number }) => (r.ok ? r.value : 'ERR');

describe('parseTimeText', () => {
  it.each([
    ['9.8', 980], ['9.85', 985], ['9,85', 985], ['09.85', 985], ['9', 900], [' 9.85 ', 985],
    ['65.3', 6530], ['1:05.3', 6530], ['1:05.32', 6532], ['1.05.32', 6532], ['1:05', 6500], ['1.14', 114],
  ])('%s -> %s', (s, want) => expect(v(parseTimeText(s))).toBe(want));

  it.each(['', '1:5.3', '1:65.0', '9.855', 'abc', '0', '1::05'])('rejects %s', (s) => expect(parseTimeText(s).ok).toBe(false));
});

describe('parseTimeParts', () => {
  it.each([
    ['1', '05.32', 6532], ['1', '5.32', 6532], ['', '65.32', 6532], ['', '9.85', 985], ['2', '', 12000], ['1', '05,3', 6530],
  ])('%s | %s -> %s', (m, s, want) => expect(v(parseTimeParts(m, s))).toBe(want));

  it.each([['1', '65'], ['', ''], ['x', '5'], ['0', '0']])('rejects %s | %s', (m, s) => expect(parseTimeParts(m, s).ok).toBe(false));

  it('splitTime round-trips', () => {
    expect(splitTime(6532)).toEqual({ min: '1', sec: '05.32' });
    expect(splitTime(985)).toEqual({ min: '', sec: '9.85' });
  });
});

describe('parseDistance', () => {
  it.each([['3.45', 345], ['3,45', 345], ['12', 1200], ['345', 345], ['3.4', 340], ['1.14', 114], ['3.456', 345], ['4,809', 480]])('%s -> %s', (s, want) =>
    expect(v(parseDistance(s))).toBe(want));
  it.each(['', '25', '99', '0', '3.4.5', 'a'])('rejects %s', (s) => expect(parseDistance(s).ok).toBe(false));
});

describe('parseHeight', () => {
  it.each([['1.05', 105], ['1,05', 105], ['1', 100], ['105', 105], ['95', 95], ['0.95', 95]])('%s -> %s', (s, want) =>
    expect(v(parseHeight(s))).toBe(want));
  it.each(['', '3', '10', '49', '300', '0.2'])('rejects %s', (s) => expect(parseHeight(s).ok).toBe(false));
});

describe('format', () => {
  it('formats times', () => {
    expect(formatTime(985)).toBe('9.85');
    expect(formatTime(980)).toBe('9.80');
    expect(formatTime(6532)).toBe('1:05.32');
    expect(formatTime(12000)).toBe('2:00.00');
  });
  it('formats meters', () => {
    expect(formatMeters(345)).toBe('3.45');
    expect(formatMeters(95)).toBe('0.95');
    expect(formatMeters(1205)).toBe('12.05');
  });
  it('initial names', () => {
    expect(initialName('דנה כהן')).toBe('דנה כ.');
    expect(initialName('דנה בת שבע לוי')).toBe('דנה ל.');
    expect(initialName('דנה')).toBe('דנה');
  });
  it('display names by mode; relay shows the school', () => {
    expect(displayName({ name: 'דנה כהן' }, 'full', 'אורנים', false)).toBe('דנה כהן');
    expect(displayName({ name: 'דנה כהן' }, 'initial', 'אורנים', false)).toBe('דנה כ.');
    expect(displayName({ name: 'דנה כהן' }, 'none', 'אורנים', false)).toBe('');
    expect(displayName({ name: '' }, 'full', 'אורנים', true)).toBe('אורנים');
  });
});

describe('zero times', () => {
  it('rejects 0:00.00 in the minutes form', () => {
    expect(parseTimeText('0:00.00').ok).toBe(false);
    expect(parseTimeText('0:00').ok).toBe(false);
  });
});

describe('parseSprintTime', () => {
  it('reads stopwatch digits without a dot', () => {
    expect(parseSprintTime('985')).toEqual({ ok: true, value: 985 });
    expect(parseSprintTime('1012')).toEqual({ ok: true, value: 1012 });
    expect(parseSprintTime('9.85')).toEqual({ ok: true, value: 985 });
    expect(parseSprintTime('10')).toEqual({ ok: true, value: 1000 });
  });
});

describe('parseTimeParts stopwatch digits', () => {
  it('reads 3–4 digits in the seconds box as seconds and hundredths', () => {
    expect(parseTimeParts('', '5840')).toEqual({ ok: true, value: 5840 });
    expect(parseTimeParts('1', '0250')).toEqual({ ok: true, value: 6250 });
    expect(parseTimeParts('', '58.4')).toEqual({ ok: true, value: 5840 });
  });
});

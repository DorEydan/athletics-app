/** What the "saved / not saved" sign is based on. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CompEvent, Entry } from '../../src/domain/types';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
const { failEdits, outboxItems, reconcileOutbox, recordEdit } = await import('../../src/firebase/outbox');

const ev = (entries: Record<string, Partial<Entry>>) => ({ id: 'e1', entries }) as unknown as CompEvent;
const edit = (field: string, value: unknown, compId = 'c1') => recordEdit({ compId, eventId: 'e1', entryId: 'r1', field, value, label: '' });
beforeEach(() => { vi.useFakeTimers(); store.clear(); reconcileOutbox('none', [], true); });
afterEach(() => vi.useRealTimers());

it('confirmed by the server: gone', () => {
  edit('result', 985);
  reconcileOutbox('c1', [ev({ r1: { result: 985 } })], true);
  expect(outboxItems()).toEqual([]);
});
it('not there and no further snapshot: reported when the time is up, but never while something is on its way', () => {
  edit('result', 985);
  reconcileOutbox('c1', [ev({ r1: { result: null } })], false);
  vi.advanceTimersByTime(60_000);
  expect(outboxItems()[0].failed).toBeFalsy();
  edit('result', 990);
  reconcileOutbox('c1', [ev({ r1: { result: null } })], true);
  vi.advanceTimersByTime(20_000);
  expect(outboxItems()[0].failed).toBeFalsy();
  vi.advanceTimersByTime(11_000);
  expect(outboxItems()[0].failed).toBe(true);
});
it('a refused edit stays, also when the row now holds the same value for someone else', () => {
  failEdits([edit('result', 985)]);
  reconcileOutbox('c1', [ev({ r1: { result: 985 } })], true);
  expect(outboxItems()).toMatchObject([{ failed: true, refused: true }]);
});
it('a missing row does not confirm an emptied field', () => {
  edit('result', null);
  reconcileOutbox('c1', [ev({})], true);
  vi.advanceTimersByTime(31_000);
  expect(outboxItems()[0].failed).toBe(true);
});
it('an attempt takes over the "no result yet" of its row', () => {
  edit('result', null);
  edit('tries.0', 345);
  expect(outboxItems().map((i) => i.field)).toEqual(['tries.0']);
});
it('the same row in another competition is another edit', () => {
  edit('result', 1);
  edit('result', 2, 'c2');
  expect(outboxItems()).toHaveLength(2);
});

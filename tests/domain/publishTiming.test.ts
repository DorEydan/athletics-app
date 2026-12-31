import { describe, expect, it } from 'vitest';
import { BOARD_GAP_MS, publishWait } from '../../src/domain/publishTiming';

describe('publishWait', () => {
  it('waits for a quiet moment, but not forever', () => {
    expect(publishWait(0, 0)).toBe(10_000);
    expect(publishWait(25_000, 0)).toBe(5_000);
    expect(publishWait(40_000, 0)).toBe(0);
  });
  it('keeps the gap between two board writes', () => {
    expect(publishWait(50_000, 50_000, 40_000, BOARD_GAP_MS)).toBe(110_000);
    expect(publishWait(500_000, 500_000, 40_000, BOARD_GAP_MS)).toBe(10_000);
    expect(publishWait(500_000, 500_000, null, BOARD_GAP_MS)).toBe(10_000);
  });
});

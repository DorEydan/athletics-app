/**
 * High jump, 2 attempts per height. One cell per height, stored at entries.<id>.hj.<cm>
 * so two heights never overwrite each other.
 *   O = cleared first try · XO = cleared second try · X = one miss, one try left
 *   XX = out · X- = one miss then passed · - = passed
 */
export type HjCell = 'O' | 'XO' | 'X' | 'XX' | 'X-' | '-';
export type HjKey = 'O' | 'X' | '-';
export type HjCard = Record<string, HjCell>;

export const HJ_STEP_CM = 5;

export interface HjSummary {
  /** Highest cleared height (cm), null = nothing cleared. */
  best: number | null;
  /** Misses up to and including the best height (misses above it do not count). Decides ties: fewer is better. */
  totalFails: number;
  eliminated: boolean;
}

const misses = (c: HjCell) => c.split('X').length - 1;
const cleared = (c: HjCell) => c === 'O' || c === 'XO';

export function hjSummary(card: HjCard): HjSummary {
  const cells = Object.entries(card).map(([h, c]) => [Number(h), c] as const);
  // a corrected card may still hold marks above the height where the child is out: they do not count
  const outAt = Math.min(...cells.filter(([, c]) => c === 'XX').map(([h]) => h));
  const heights = cells.filter(([h, c]) => cleared(c) && h < outAt).map(([h]) => h);
  const best = heights.length ? Math.max(...heights) : null;
  return {
    best,
    totalFails: best === null ? 0 : cells.filter(([h]) => h <= best).reduce((n, [, c]) => n + misses(c), 0),
    eliminated: cells.some(([, c]) => c === 'XX'),
  };
}

/** Cell after pressing a button; null = that button is not allowed on this cell. */
export function hjPress(cell: HjCell | undefined, key: HjKey): HjCell | null {
  if (!cell) return key;
  if (cell !== 'X') return null;
  return key === 'O' ? 'XO' : key === 'X' ? 'XX' : 'X-';
}

/** Remove the last mark. undefined = the cell is empty again. */
export function hjUndo(cell: HjCell): HjCell | undefined {
  return cell.length === 2 ? 'X' : undefined;
}

/** Marks left above the height where the child is out, after a correction. */
export function hjMarksAfterOut(card: HjCard): boolean {
  const outAt = Math.min(...Object.entries(card).filter(([, c]) => c === 'XX').map(([h]) => Number(h)));
  return Object.keys(card).some((h) => Number(h) > outAt);
}

/** Out of the competition below this height. */
export function hjOutBefore(card: HjCard, height: number): boolean {
  return Object.entries(card).some(([h, c]) => c === 'XX' && Number(h) < height);
}

export function hjHistory(card: HjCard): string {
  return Object.keys(card)
    .map(Number)
    .sort((a, b) => a - b)
    .map((h) => `${(h / 100).toFixed(2)} ${card[String(h)]}`)
    .join(' · ');
}

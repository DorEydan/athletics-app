/** Wait for a quiet moment before writing. */
export const DEBOUNCE_MS = 10_000;
/** During a busy stretch, write at least this often. */
export const MAX_WAIT_MS = 30_000;
/** Every write of the public board is one read for each open phone, and the free daily quota is shared with the judges. */
export const BOARD_GAP_MS = 120_000;

/** ms until the next automatic write. `lastWrite`/`gap`: keep at least `gap` between two writes. */
export function publishWait(now: number, pendingSince: number, lastWrite: number | null = null, gap = 0): number {
  const quiet = Math.min(DEBOUNCE_MS, pendingSince + MAX_WAIT_MS - now);
  const spaced = lastWrite === null ? 0 : lastWrite + gap - now;
  return Math.max(0, quiet, spaced);
}

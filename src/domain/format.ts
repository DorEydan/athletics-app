import type { Entry, EntryStatus, Measure, PublicNames } from './types';

export function formatTime(h: number): string {
  const min = Math.floor(h / 6000);
  const rest = h - min * 6000;
  const s = Math.floor(rest / 100);
  const hh = String(rest % 100).padStart(2, '0');
  return min ? `${min}:${String(s).padStart(2, '0')}.${hh}` : `${s}.${hh}`;
}

export function formatMeters(cm: number): string {
  return `${Math.floor(cm / 100)}.${String(cm % 100).padStart(2, '0')}`;
}

export function formatResult(measure: Measure, v: number | null | undefined): string {
  if (v === null || v === undefined) return '';
  return measure === 'time' ? formatTime(v) : `${formatMeters(v)} מ'`;
}

export const STATUS_LABEL: Record<EntryStatus, string> = {
  ok: 'תקין',
  DNS: 'לא התחיל',
  DNF: 'לא סיים',
  DQ: 'נפסל',
  NM: 'ללא תוצאה',
};

/** "#214 יוסי כהן": the bib comes first, the name may be missing. */
export function entryLabel(e: Pick<Entry, 'bib' | 'name'>): string {
  return [e.bib && `#${e.bib}`, e.name.trim()].filter(Boolean).join(' ') || 'שורה ריקה';
}

/** "דנה כהן" -> "דנה כ." */
export function initialName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

/** Relay rows are shown by school; runner names only in full-names mode. */
export function displayName(entry: Pick<Entry, 'name'>, mode: PublicNames, schoolName: string, isRelay: boolean): string {
  if (isRelay) return mode === 'full' && entry.name.trim() ? `${schoolName} (${entry.name.trim()})` : schoolName;
  if (mode === 'none') return '';
  return mode === 'full' ? entry.name.trim() : initialName(entry.name);
}

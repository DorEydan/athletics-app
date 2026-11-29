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

/** "דנה כהן" -> "דנה כ." */
export function initialName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

export function teamName(schoolName: string, teamLabel?: string): string {
  return teamLabel ? `${schoolName} – קבוצה ${teamLabel}` : schoolName;
}

/** Name shown publicly, by privacy mode. Relay teams fall back to school + team. */
export function displayName(entry: Pick<Entry, 'name' | 'teamLabel'>, mode: PublicNames, schoolName: string, isRelay: boolean): string {
  if (isRelay) {
    const team = teamName(schoolName, entry.teamLabel);
    if (mode === 'full' && entry.name.trim()) return `${team} (${entry.name.trim()})`;
    return team;
  }
  if (mode === 'none') return '';
  return mode === 'full' ? entry.name.trim() : initialName(entry.name);
}

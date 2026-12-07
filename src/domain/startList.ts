/** Start lists pasted from Excel by HQ: bib, name, school, heat, lane (relay: school, lane). */
import type { Entry, School } from './types';

export const MAX_LANE = 8;

export interface StartListResult {
  rows: Entry[];
  errors: string[];
}

const norm = (s: string) => s.replace(/["'׳״]/g, '').replace(/\s+/g, ' ').trim();

function positiveInt(s: string): number | undefined | null {
  if (!s) return undefined;
  return /^\d{1,3}$/.test(s) && Number(s) > 0 ? Number(s) : null;
}

export function parseStartList(text: string, schools: School[], relay: boolean, existing: Entry[]): StartListResult {
  const byName = new Map<string, string>();
  for (const s of schools) {
    byName.set(norm(s.name), s.id);
    if (s.shortName) byName.set(norm(s.shortName), s.id);
  }
  const takenBibs = new Set(existing.map((e) => e.bib).filter(Boolean));
  const takenSchools = new Set(existing.map((e) => e.schoolId));
  const takenLanes = new Set(existing.filter((e) => e.lane).map((e) => `${e.heat ?? 0}/${e.lane}`));
  const rows: Entry[] = [];
  const errors: string[] = [];

  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    // Excel pastes tabs; typed lists use commas
    const cells = line.split(line.includes('\t') ? '\t' : ',').map((c) => c.trim());
    if (i === 0 && cells.some((c) => c === 'בית ספר' || c.includes('חזה'))) return;
    const fail = (msg: string) => errors.push(`שורה ${i + 1}: ${msg}`);
    const [bib = '', name = '', school = '', heatText = '', laneText = ''] = relay ? ['', '', cells[0], '', cells[1]] : cells;
    const schoolId = byName.get(norm(school));
    if (!schoolId) return fail(`בית ספר לא מוכר "${school}"`);
    const heat = positiveInt(heatText);
    const lane = positiveInt(laneText);
    if (heat === null || lane === null) return fail('מקצה ומסלול צריכים להיות מספרים');
    if (lane && lane > MAX_LANE) return fail(`מסלול ${lane}: יש מסלולים 1–${MAX_LANE}`);
    if (lane && takenLanes.has(`${heat ?? 0}/${lane}`)) return fail(`מסלול ${lane} במקצה הזה כבר תפוס`);
    if (!relay) {
      if (!name) return fail('חסר שם');
      if (bib && takenBibs.has(bib)) return fail(`מספר חזה ${bib} כבר רשום במקצה`);
      if (bib) takenBibs.add(bib);
    } else {
      if (takenSchools.has(schoolId)) return fail(`"${school}" כבר רשום`);
      takenSchools.add(schoolId);
    }
    if (lane) takenLanes.add(`${heat ?? 0}/${lane}`);
    rows.push({
      name, schoolId, result: null, status: 'ok',
      ...(bib ? { bib } : {}),
      ...(heat ? { heat } : {}),
      ...(lane ? { lane } : {}),
    });
  });
  return { rows, errors };
}

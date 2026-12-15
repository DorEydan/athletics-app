/**
 * Start lists pasted from Excel by HQ. Short form: bib, heat, lane (name and school come from the roster).
 * Full form: bib, name, school, heat, lane. Relay: school, lane.
 */
import { matchBib, normalizeBib, type RosterIndex } from './roster';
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

export function parseStartList(text: string, schools: School[], relay: boolean, existing: Entry[], roster: RosterIndex = new Map()): StartListResult {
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
    const short = !relay && cells.length <= 3 && cells.slice(1).every((c) => /^\d*$/.test(c));
    const [bibText = '', listName = '', school = '', heatText = '', laneText = ''] = relay ? ['', '', cells[0], '', cells[1]] : short ? [cells[0], '', '', cells[1], cells[2]] : cells;
    const bib = normalizeBib(bibText);
    // a full row may wait for its number: the event cannot be finished without it
    if (!relay && !bib && (bibText || short || !listName)) return fail(bibText ? `מספר חזה לא תקין "${bibText}"` : 'חסר מספר חזה');
    const match = bib ? matchBib(bib, roster, schools) : null;
    const listed = match?.kind === 'listed' ? match.hit : undefined;
    const schoolId = school ? byName.get(norm(school)) : (listed?.schoolId ?? (match?.kind === 'range' ? match.schoolId : undefined));
    if (!schoolId) return fail(school ? `בית ספר לא מוכר "${school}"` : relay ? 'חסר בית ספר' : `מספר ${bib} לא ברשימת המתחרים ולא בטווח של בית ספר`);
    if (listed && schoolId !== listed.schoolId) return fail(`מספר ${bib} שייך ברשימת המתחרים ל${listed.athlete.name} מבית ספר אחר`);
    if (listed && listName && !listName.split(/\s+/).some((w) => listed.athlete.name.split(' ').includes(w))) return fail(`מספר ${bib} שייך ברשימת המתחרים ל${listed.athlete.name}, לא ל${listName}`);
    const name = listed?.athlete.name ?? listName;
    const heat = positiveInt(heatText);
    const lane = positiveInt(laneText);
    if (heat === null || lane === null) return fail('מקצה ומסלול צריכים להיות מספרים');
    if (lane && lane > MAX_LANE) return fail(`מסלול ${lane}: יש מסלולים 1–${MAX_LANE}`);
    if (lane && takenLanes.has(`${heat ?? 0}/${lane}`)) return fail(`מסלול ${lane} במקצה הזה כבר תפוס`);
    if (bib) {
      if (takenBibs.has(bib)) return fail(`מספר חזה ${bib} כבר רשום במקצה`);
      takenBibs.add(bib);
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

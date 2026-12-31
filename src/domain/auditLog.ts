/** Turns audit records into readable Hebrew lines ("who changed what"). */
import { eventTitle } from '../data/disciplines';
import { formatResult, STATUS_LABEL } from './format';
import { hjHistory } from './highJump';
import type { CompEvent, Entry, School } from './types';

export interface AuditRecord {
  action: string;
  eventId?: string;
  entryId?: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  by: string;
  byName: string;
  /** Who the row was at the time: it may carry another number today. */
  row?: { bib?: string; name?: string };
  at?: { toMillis(): number } | null;
}

export interface AuditLine {
  at: number;
  who: string;
  event: string;
  bib: string;
  athlete: string;
  change: string;
}

const FIELD: Record<string, string> = {
  name: 'שם', schoolId: 'בית ספר', bib: 'מספר חזה', result: 'תוצאה', status: 'סטטוס', attempts: 'ניסיונות',
  heat: 'מקצה', lane: 'מסלול', tiebreak: 'הכרעת שוויון', runners: 'רצים', scheduledAt: 'שעה', station: 'תחנה',
  startHeightCm: 'גובה התחלה', heightStepCm: 'קפיצת גובה', attemptsCount: 'מספר ניסיונות', maxPerSchool: 'מקסימום לבית ספר',
  scored: 'מנוקד', date: 'תאריך', venue: 'מקום', scoring: 'ניקוד', run60Qualifiers: 'עולים לגמר', publicNames: 'שמות בלוח',
  publicLive: 'לוח ציבורי', moraleSchoolId: 'גביע המורל', shortName: 'שם קצר', blocked: 'חסימה', count: 'כמות', removed: 'הוסרו', submit: 'הסתיים', bibs: 'מספרים',
  review: 'לבדיקת המטה', runnerBibs: 'מספרי הרצים', bibFrom: 'מספרי חזה מ-', bibTo: 'מספרי חזה עד', grade: 'כיתה', gender: 'מין', rows: 'שורות שעודכנו', sports: 'ענפים',
};

const ACTION: Record<string, string> = {
  delete: 'מחק שורה',
  'status:open': 'פתח להזנה',
  'status:submitted': 'סיים מקצה',
  'status:locked': 'נעל מקצה',
  generateFinal: 'יצר רשימת גמר',
  startList: 'טען רשימת זינוק',
  'admin:competition': 'שינה הגדרות',
  'admin:create': 'יצר תחרות',
  'admin:activate': 'הפך תחרות לפעילה',
  'admin:restore': 'שחזר מגיבוי',
  'admin:event': 'שינה הגדרות מקצה',
  'admin:school': 'עדכן בית ספר',
  'admin:schools': 'הוסיף בתי ספר',
  'admin:schoolDelete': 'מחק בית ספר',
  'admin:stationReset': 'איפס את המקצה (איפוס תחנה)',
  'admin:stationRestore': 'החזיר את המקצה אחרי איפוס',
  'admin:sportsException': 'אישר יותר משני ענפים',
  'admin:ranges': 'חילק טווחי מספרים',
  'admin:athlete': 'עדכן מתחרה',
  'admin:athletes': 'טען רשימת מתחרים',
  'admin:athleteDelete': 'מחק מתחרה מהרשימה',
  'admin:code': 'החליף את הקוד לשטח',
  'admin:judge': 'חסם/שחרר שופט',
};

export function value(field: string, v: unknown, ev: Pick<CompEvent, 'measure'> | undefined, schools: Map<string, string>): string {
  if (v === null || v === undefined || v === '') return 'ריק';
  if (field === 'result' && typeof v === 'number') return formatResult(ev?.measure ?? 'time', v);
  if (field.startsWith('tries.')) return v === 'X' ? 'X' : formatResult('distance', Number(v));
  if (field === 'schoolId' || field === 'moraleSchoolId') return schools.get(String(v)) ?? String(v);
  if (field === 'status') return STATUS_LABEL[v as keyof typeof STATUS_LABEL] ?? String(v);
  if (field === 'attempts' && Array.isArray(v)) return v.map((a) => (a === null ? '-' : a === 'X' ? 'X' : (Number(a) / 100).toFixed(2))).join(' | ');
  if (field === 'review') return v === 'checked' ? 'נבדק, נשאר כמו שהוא' : 'ילד אחר עם המספר';
  if (field === 'gender') return v === 'girls' ? 'בת' : 'בן';
  if (Array.isArray(v)) return v.filter(Boolean).join(', ') || 'ריק';
  if (typeof v === 'boolean') return v ? 'כן' : 'לא';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

export function fieldLabel(field: string): string {
  if (field.startsWith('tries.')) return `ניסיון ${Number(field.slice(6)) + 1}`;
  if (field.startsWith('hj.')) return `גובה ${(Number(field.slice(3)) / 100).toFixed(2)}`;
  return FIELD[field] ?? field;
}

export function describeAudit(a: AuditRecord, events: CompEvent[], schools: School[]): AuditLine {
  const ev = events.find((e) => e.id === a.eventId);
  const names = new Map(schools.map((s) => [s.id, s.name]));
  const entry: Partial<Entry> | undefined = (a.entryId ? ev?.entries[a.entryId] : undefined) ?? (a.before as Partial<Entry> | null) ?? (a.after as Partial<Entry> | null) ?? undefined;
  const athlete = a.entryId ? a.row?.name || entry?.name || names.get(entry?.schoolId ?? '') || '' : '';

  const bib = a.row?.bib ?? entry?.bib ?? '';
  let change = ACTION[a.action] ?? '';
  const after = a.after ?? {};
  if (a.action !== 'delete') {
    const parts = Object.keys(after)
      // result of attempt events repeats the attempts column
      .filter((k) => !(k === 'result' && 'attempts' in after))
      .map((k) => {
        const next = value(k, after[k], ev, names);
        return a.before && k in a.before ? `${fieldLabel(k)}: ${value(k, a.before[k], ev, names)} ← ${next}` : `${fieldLabel(k)}: ${next}`;
      });
    change = [change, parts.join(', ')].filter(Boolean).join(' · ');
  } else if (a.before) {
    // what is needed to put the row back by hand
    const gone = a.before as Partial<Entry>;
    const parts = (['attempts', 'result', 'status', 'heat', 'lane'] as const)
      .filter((k) => gone[k] !== undefined && gone[k] !== null && !(k === 'status' && gone[k] === 'ok') && !(k === 'result' && gone.attempts))
      .map((k) => `${fieldLabel(k)}: ${value(k, gone[k], ev, names)}`);
    if (gone.hj && Object.keys(gone.hj).length) parts.unshift(`קפיצות: ${hjHistory(gone.hj)}`);
    change = [change, parts.join(', ')].filter(Boolean).join(' · ');
  }
  return {
    at: a.at?.toMillis() ?? 0,
    who: a.byName,
    event: ev ? eventTitle(ev) : '',
    bib: a.entryId ? bib : '',
    athlete,
    change: change || a.action,
  };
}

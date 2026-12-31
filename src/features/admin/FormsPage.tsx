/** Paper forms, one page per event: the backup when phones or the network fail. Known names are filled in, results stay blank. */
import { useState } from 'react';
import { DISCIPLINES, eventTitle, HEAT_SIZE_60, isFieldWithAttempts, isRelay, shotWeightKg, STATION_ORDER, STATIONS, usesMinutes } from '../../data/disciplines';
import { formatMeters } from '../../domain/format';
import { HJ_STEP_CM } from '../../domain/highJump';
import { compareBibs } from '../../domain/roster';
import type { CompEvent, Entry, Station } from '../../domain/types';
import { Page } from '../../components/ui';
import { useAdminCtx } from './AdminLayout';

const HEIGHTS_ON_FORM = 8;
/** Empty columns, for heights between or above. */
const SPARE_HEIGHTS = 2;
/** Empty rows for children who turn up on the day. */
const SPARE_ROWS = 3;

interface Row { heat?: number; lane?: number; entry?: Entry }

const blank = (n: number): Row[] => Array.from({ length: Math.max(0, n) }, () => ({}));
const byPlace = (a: Entry, b: Entry) => (a.heat ?? 0) - (b.heat ?? 0) || (a.lane ?? 0) - (b.lane ?? 0) || compareBibs(a.bib, b.bib);

/** Heats of the 60 m: every lane has a row, also an empty one. Other events: who is registered, then spare rows. */
export function formRows(event: CompEvent, schoolCount: number): Row[] {
  const entries = Object.values(event.entries).sort(byPlace);
  if (event.discipline === 'run60' && event.round === 'heats') {
    // rows without a heat go last; a lane used twice keeps both children
    const heats = Math.max(4, ...entries.map((e) => (e.heat ?? 0) + (e.heat ? 1 : 0)));
    const placed = Array.from({ length: heats }, (_, i) => i + 1).flatMap((heat) => {
      const inHeat = entries.filter((e) => e.heat === heat);
      const lanes = Math.max(HEAT_SIZE_60, ...inHeat.map((e) => e.lane ?? 0));
      // no lane yet: into the free rows, with the lane left for the pen
      const noLane = inHeat.filter((e) => !e.lane);
      const rows = Array.from({ length: lanes }, (_, i) => i + 1).flatMap((lane): Row[] => {
        const here = inHeat.filter((e) => e.lane === lane);
        if (here.length) return here.map((entry) => ({ heat, lane, entry }));
        const entry = noLane.shift();
        return [entry ? { heat, entry } : { heat, lane }];
      });
      return [...rows, ...noLane.map((entry) => ({ heat, entry }))];
    });
    return [...placed, ...entries.filter((e) => !e.heat).map((entry) => ({ lane: entry.lane, entry }))];
  }
  const least = event.round === 'final' ? HEAT_SIZE_60 + 2 : Math.max(schoolCount, 12);
  const rows = entries.map((entry): Row => ({ lane: entry.lane, entry }));
  return [...rows, ...blank(Math.max(event.round === 'final' ? 0 : SPARE_ROWS, least - rows.length))];
}

export default function FormsPage() {
  const { comp, events, schools } = useAdminCtx();
  const [station, setStation] = useState<Station | ''>('');
  if (!comp) return <Page title="טפסים">אין תחרות פעילה</Page>;
  const list = events
    .filter((e) => !station || e.station === station)
    .sort((a, b) => STATION_ORDER.indexOf(a.station) - STATION_ORDER.indexOf(b.station) || a.scheduledAt.localeCompare(b.scheduledAt) || a.order - b.order);
  const schoolName = new Map(schools.map((s) => [s.id, s.name]));
  return (
    <Page title="טפסי נייר לגיבוי">
      <div className="no-print mb-6 space-y-3">
        <p className="max-w-prose">עמוד לכל מקצה, למקרה שהטלפונים או הרשת נתקעים. מי שכבר רשום מופיע בטופס, ויש שורות ריקות לאחרים. כדאי להדפיס אחרי שרשימות הזינוק נטענו.</p>
        <div className="flex flex-wrap items-end gap-3">
          <label>
            <span className="mb-1 block text-sm text-slate-600">תחנה</span>
            <select className="field w-56" value={station} onChange={(e) => setStation(e.target.value as Station | '')}>
              <option value="">כל התחנות</option>
              {STATION_ORDER.map((s) => <option key={s} value={s}>{STATIONS[s]}</option>)}
            </select>
          </label>
          <button type="button" className="btn-primary" disabled={!list.length} onClick={() => window.print()}>הדפסת {list.length} טפסים</button>
        </div>
      </div>
      {list.map((e) => <Form key={e.id} compName={comp.name} event={e} rows={formRows(e, schools.length)} schoolName={schoolName} />)}
    </Page>
  );
}

const cell = 'border border-slate-500 px-1.5';

function Form({ compName, event, rows, schoolName }: { compName: string; event: CompEvent; rows: Row[]; schoolName: Map<string, string> }) {
  const relay = isRelay(event);
  const attempts = isFieldWithAttempts(event) ? (event.attemptsCount ?? 2) : 0;
  const high = event.discipline === 'highJump';
  const time = DISCIPLINES[event.discipline].measure === 'time';
  const lanes = event.discipline === 'run60' || relay;
  const step = event.heightStepCm || HJ_STEP_CM;
  const heights = high ? Array.from({ length: HEIGHTS_ON_FORM }, (_, i) => (event.startHeightCm ?? 100) + i * step) : [];
  const weight = shotWeightKg(event);
  const heats = event.round === 'heats';
  return (
    <section className={`paper-form mb-10 ${high ? 'paper-form-wide' : ''}`}>
      <div className="mb-2 flex items-end justify-between gap-4 border-b-2 border-slate-900 pb-1">
        <h2 className="text-2xl font-bold">{eventTitle(event)}</h2>
        <span className="text-left">{compName}<br />{event.scheduledAt}, {STATIONS[event.station]}{weight && `, כדור ${weight} ק"ג`}</span>
      </div>
      <p className="mb-2 text-sm">
        {time && `זמן: ${usesMinutes(event) ? 'דקות:שניות.מאיות, לדוגמה 1:05.32' : 'שניות.מאיות, לדוגמה 9.85'}. לא התחיל, לא סיים או נפסל: כתבו במילים במקום הזמן.`}
        {attempts > 0 && 'מרחק במטרים, מעוגל כלפי מטה לס"מ שלם, לדוגמה 3.45. ניסיון פסול: X.'}
        {high && 'בכל גובה: O עבר, X נכשל, – ויתר. שני כישלונות באותו גובה: הודח.'}
      </p>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="bg-slate-100 text-right">
            {heats && <th className={`${cell} w-12`}>מקצה</th>}
            {lanes && <th className={`${cell} w-14`}>מסלול</th>}
            {!relay && <th className={`${cell} w-16`}>חזה</th>}
            {!relay && <th className={cell}>שם</th>}
            <th className={cell}>בית ספר</th>
            {relay && <th className={cell}>מספרי החזה של הרצים</th>}
            {Array.from({ length: attempts }, (_, i) => <th key={i} className={`${cell} w-20`}>ניסיון {i + 1}</th>)}
            {heights.map((h) => <th key={h} className={`${cell} w-11 text-center`}>{formatMeters(h)}</th>)}
            {high && Array.from({ length: SPARE_HEIGHTS }, (_, i) => <th key={i} className={`${cell} w-11`} />)}
            <th className={`${cell} ${time ? 'w-32' : 'w-20'}`}>{time ? 'זמן' : 'הטוב ביותר'}</th>
            {!heats && <th className={`${cell} w-14`}>מקום</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={`h-[8.5mm] break-inside-avoid ${heats && i > 0 && r.heat !== rows[i - 1].heat ? 'border-t-[3px] border-t-slate-900' : ''}`}>
              {heats && <td className={`${cell} text-center`}>{r.heat ?? ''}</td>}
              {lanes && <td className={`${cell} text-center`}>{r.lane ?? ''}</td>}
              {!relay && <td className={`${cell} text-base font-bold tabular-nums`}>{r.entry?.bib}</td>}
              {!relay && <td className={cell}>{r.entry?.name}</td>}
              <td className={cell}>{r.entry && schoolName.get(r.entry.schoolId)}</td>
              {relay && <td className={`${cell} tabular-nums`}>{r.entry?.runnerBibs?.filter(Boolean).join(', ')}</td>}
              {Array.from({ length: attempts + (high ? heights.length + SPARE_HEIGHTS : 0) + (heats ? 1 : 2) }, (_, k) => <td key={k} className={cell} />)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-4 flex gap-8"><span className="flex-1 border-b border-slate-500 pt-4">שם השופט:</span><span className="flex-1 border-b border-slate-500 pt-4">חתימה:</span></p>
    </section>
  );
}

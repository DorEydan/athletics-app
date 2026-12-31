import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import QRCode from 'qrcode';
import { categoryLabel, DEFAULT_POINTS, eventTitle, isRelay, STATION_ORDER, STATIONS } from '../../data/disciplines';
import { entryLabel, formatResult } from '../../domain/format';
import { describeAudit } from '../../domain/auditLog';
import { parseStartList } from '../../domain/startList';
import { categoryMismatch, hasRange, rangeProblem, type RosterIndex } from '../../domain/roster';
import { rankEvent } from '../../domain/rank';
import { otherSportsOverLimit, sportsText } from '../../domain/sports';
import { computeStandings, isClosed } from '../../domain/standings';
import { blockingProblems, missingResults } from '../../domain/validate';
import type { CompEvent, Discipline, PublicNames, School } from '../../domain/types';
import { addEntries, newFieldCode, type Actor } from '../../firebase/db';
import { AuditTable } from './LogPage';
import { downloadBlob } from '../../components/excel';
import { ErrorBox, Loading, Medal, Page, WarnBox } from '../../components/ui';
import { EventEntry } from '../judge/EventEntry';
import { useAdminCtx } from './AdminLayout';
import {
  activateCompetition, assignRanges, backupCompetition, createCompetition, deleteCompetitionData, deleteSchool, listAudit, listCompetitions,
  listJudges, readSecrets, restoreCompetition, setFieldCode, saveSchools, setJudgeBlocked, updateCompetition, updateEventMeta,
  updateSchool,
} from './adminOps';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const changed = (next: string, before: unknown) => next !== String(before ?? '');

function todayInIsrael(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
}
function nowHHMM(): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
}

function NoComp() {
  return (
    <Page title="אין תחרות פעילה">
      <p className="mb-3">צור תחרות חדשה מלוח הזמנים כדי להתחיל.</p>
      <Link to="/admin/manage" className="btn-primary">
        ניהול תחרויות
      </Link>
    </Page>
  );
}

// ---------------- Dashboard ----------------

export function Dashboard() {
  const { comp, events, schools, publisher, review } = useAdminCtx();
  const [now, setNow] = useState(nowHHMM());
  useEffect(() => {
    const t = window.setInterval(() => setNow(nowHHMM()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  const { standings, warnings } = useMemo(() => (comp ? computeStandings(events, schools, comp.scoring) : { standings: [], warnings: [] }), [comp, events, schools]);
  if (!comp) return <NoComp />;

  const times = [...new Set(events.map((e) => e.scheduledAt))].sort();
  const isToday = comp.status === 'live' && todayInIsrael() === comp.date;
  const overdue = isToday ? events.filter((e) => e.scheduledAt < now && (e.status === 'scheduled' || e.status === 'open')) : [];
  const ties = events.filter((e) => rankEvent(e, comp.scoring).blockingTie);
  // two phones without a network can each add the same child after the other has finished the event
  const names = new Map(schools.map((s) => [s.id, s.name]));
  const broken = events.filter((e) => e.status === 'submitted' || e.status === 'locked').flatMap((e) => [...blockingProblems(e, names), ...missingResults(e, names)].map((text) => ({ e, text })));
  const done = events.filter((e) => e.scored && (e.status === 'submitted' || e.status === 'locked')).length;
  const scoredTotal = events.filter((e) => e.scored).length;

  return (
    <Page
      title={`מטה · ${done}/${scoredTotal} מקצים הסתיימו`}
      actions={
        <button className="btn-secondary" disabled={!publisher.ready} onClick={() => void publisher.publishNow()}>
          📣 פרסם עכשיו
        </button>
      }
    >
      <div className="mb-3 text-sm text-slate-600">
        {publisher.live ? '🟢 פרסום חי פעיל' : '⚪ פרסום חי כבוי במחשב הזה'}
        {publisher.lastPublished && ` · פורסם לאחרונה ${publisher.lastPublished.toLocaleTimeString('he-IL')}`}
        {!comp.publicLive && ' · הלוח הציבורי מוסתר עד הטקס'}
        {comp.status !== 'live' && (
          <>
            {' · '}
            <button className="underline" onClick={() => void updateCompetition(comp.id, { status: 'live' })}>
              סמן תחרות כפעילה (התראות איחור)
            </button>
          </>
        )}
      </div>
      {publisher.error && <ErrorBox>שגיאת פרסום: {publisher.error}</ErrorBox>}
      {ties.map((e) => (
        <WarnBox key={e.id}>
          ⚖️ שוויון לא מוכרע: <Link className="underline" to={`/admin/event/${e.id}`}>{eventTitle(e)}</Link>
        </WarnBox>
      ))}
      {broken.map(({ e, text }) => (
        <WarnBox key={`${e.id}-${text}`}>
          ⚠️ <Link className="underline" to={`/admin/event/${e.id}`}>{eventTitle(e)}</Link> כבר הסתיים, אבל: {text}
        </WarnBox>
      ))}
      {review.length > 0 && (
        <WarnBox>
          🔎 {[
            ['sports', 'ביותר משני ענפים'], ['swapped', 'סומנו "זה ילד אחר"'], ['differs', 'שונים מהרשימה'], ['category', 'בקטגוריה אחרת'], ['unlisted', 'מספרים לא ברשימה'],
          ].map(([kind, text]) => [review.filter((i) => i.kind === kind).length, text] as const).filter(([n]) => n > 0).map(([n, text]) => `${n} ${text}`).join(', ')}.{' '}
          <Link className="font-semibold underline" to="/admin/review">לבדיקה</Link>
        </WarnBox>
      )}
      {warnings.filter((w) => !w.startsWith('שוויון')).map((w, i) => (
        <WarnBox key={i}>{w}</WarnBox>
      ))}
      {overdue.length > 0 && (
        <WarnBox>
          ⏰ עבר הזמן ועדיין לא הוגש:{' '}
          {overdue.map((e, i) => (
            <span key={e.id}>
              {i > 0 && ' · '}
              <Link className="underline" to={`/admin/event/${e.id}`}>{eventTitle(e)} ({e.scheduledAt})</Link>
            </span>
          ))}
        </WarnBox>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[56rem] border-collapse text-sm">
            <thead>
              <tr>
                <th className="w-16 border p-1">שעה</th>
                {STATION_ORDER.map((s) => (
                  <th key={s} className="border p-1">{STATIONS[s]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {times.map((t) => (
                <tr key={t}>
                  <td className="border p-1 text-center font-bold">{t}</td>
                  {STATION_ORDER.map((s) => (
                    <td key={s} className="border p-1 align-top">
                      <div className="space-y-1">
                        {events.filter((e) => e.scheduledAt === t && e.station === s).map((e) => <EventCard key={e.id} e={e} />)}
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card h-fit">
          <h2 className="mb-2 text-lg font-bold">דירוג בתי ספר</h2>
          <ol className="space-y-1">
            {standings.map((s) => (
              <li key={s.schoolId} className="flex gap-2">
                <span className="w-6 font-bold">{s.rank}</span>
                <span className="flex-1">{s.name}</span>
                <span className="font-bold">{s.points}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Page>
  );
}

function EventCard({ e }: { e: CompEvent }) {
  const n = Object.keys(e.entries).length;
  const cls = {
    scheduled: 'border-slate-200 bg-white',
    open: 'border-amber-400 bg-amber-50',
    submitted: 'border-green-500 bg-green-50',
    locked: 'border-slate-700 bg-slate-100',
  }[e.status];
  return (
    <Link to={`/admin/event/${e.id}`} className={`block rounded border-2 p-1 leading-tight ${cls}`}>
      <div className="font-semibold">{eventTitle(e)}</div>
      <div className="flex justify-between text-xs text-slate-600">
        <span>{n} רשומים</span>
        <span>{e.status === 'locked' ? '🔒' : e.status === 'submitted' ? '✔' : ''}</span>
      </div>
    </Link>
  );
}

// ---------------- Event admin ----------------

export function EventAdminPage() {
  const { id } = useParams();
  const { comp, events, schools, roster, usage, actor } = useAdminCtx();
  const event = events.find((e) => e.id === id);
  const [auditState, setAudit] = useState<{ eventId: string; lines: Awaited<ReturnType<typeof listAudit>> } | null>(null);
  const audit = auditState && auditState.eventId === id ? auditState.lines : null;
  if (!comp) return <NoComp />;
  if (!event) return <Loading />;
  return (
    <Page title={eventTitle(event)} back="/admin">
      <StartList key={event.id} compId={comp.id} event={event} schools={schools} roster={roster} sportsOver={(bib) => otherSportsOverLimit(bib, event.discipline, usage, comp.sportsExceptions)} actor={actor} />
      <EventEntry key={`entry-${event.id}`} comp={comp} event={event} allEvents={events} schools={schools} roster={roster} usage={usage} actor={actor} isAdmin />
      <div className="card mt-6">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-lg font-bold">היסטוריית שינויים</h3>
          <button className="btn-ghost" onClick={() => listAudit(comp.id, event.id).then((lines) => setAudit({ eventId: event.id, lines }))}>
            {audit ? 'רענן' : 'הצג'}
          </button>
        </div>
        {audit && (audit.length ? <AuditTable showEvent={false} lines={audit.map((a) => describeAudit(a, events, schools))} /> : <p>אין שינויים</p>)}
      </div>
    </Page>
  );
}

/** HQ pastes the planned participants from Excel before the race. */
function StartList({ compId, event, schools, roster, sportsOver, actor }: { sportsOver: (bib: string | undefined) => Discipline[] | null; compId: string; event: CompEvent; schools: School[]; roster: RosterIndex; actor: Actor }) {
  const [text, setText] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const relay = isRelay(event);
  const parsed = useMemo(() => parseStartList(text, schools, relay, Object.values(event.entries), roster), [text, schools, relay, event.entries, roster]);

  const add = () => {
    addEntries(compId, event.id, parsed.rows, actor)
      .then(() => {
        setMessage(`נוספו ${parsed.rows.length} שורות`);
        // keep rows with errors in the box, so they can be fixed and added again
        setText(parsed.errors.length ? text.split(/\r?\n/).filter((_, i) => parsed.errors.some((er) => er.startsWith(`שורה ${i + 1}:`))).join('\n') : '');
      })
      .catch((e) => setMessage(errText(e)));
  };

  return (
    <details className="card mb-4">
      <summary className="cursor-pointer text-lg font-bold">📋 טעינת רשימת זינוק מ-Excel</summary>
      <p className="my-2 text-sm text-slate-600">
        {relay ? 'עמודות: בית ספר, מסלול.' : 'מספיקה עמודה של מספרי חזה, ואחריה מקצה ומסלול אם צריך. השם ובית הספר מגיעים מרשימת המתחרים. אפשר גם רשימה מלאה: מספר חזה, שם, בית ספר, מקצה, מסלול.'} מעתיקים מ-Excel ומדביקים כאן.
      </p>
      <textarea className="field min-h-32" aria-label="רשימת זינוק" value={text} onChange={(e) => { setText(e.target.value); setMessage(null); }} />
      {parsed.errors.map((e) => <div key={e} className="text-sm font-semibold text-red-700">{e}</div>)}
      {parsed.rows.map((r) => [r, r.bib && roster.get(r.bib) ? categoryMismatch(roster.get(r.bib)!.athlete, event) : null] as const).filter(([, c]) => c).map(([r, c]) => (
        <div key={`c-${r.bib}`} className="text-sm font-semibold text-amber-800">⚠️ {entryLabel(r)}: ברשימה {c}, והמקצה הוא {categoryLabel(event)}.</div>
      ))}
      {parsed.rows.map((r) => [r, sportsOver(r.bib)] as const).filter(([, s]) => s).map(([r, s]) => (
        <div key={r.bib} className="text-sm font-semibold text-amber-800">⚠️ {entryLabel(r)}: מעל שני ענפים. רשום גם ב: {sportsText(s!)}. השורה תתווסף, ותופיע במסך "לבדיקה".</div>
      ))}
      <button className="btn-primary mt-2" disabled={!parsed.rows.length} onClick={add}>
        הוסף {parsed.rows.length || ''} שורות
      </button>
      {parsed.errors.length > 0 && parsed.rows.length > 0 && <span className="text-sm text-amber-800"> שורות עם שגיאה לא יתווספו.</span>}
      {message && <div className="mt-1 font-semibold text-green-800">{message}</div>}
    </details>
  );
}

// ---------------- Setup ----------------

/** Points for places 1-5. A place left at 0 at the end of the list is not a scoring place, so a tie there needs no decision. */
function PointsFields({ points, onSave, onError }: { points: number[]; onSave: (points: number[]) => void; onError: (text: string) => void }) {
  // What was typed here wins over the stored value: typing fast, the next field is left before the last save comes back.
  const [typed, setTyped] = useState<Record<number, string>>({});
  const values = DEFAULT_POINTS.map((_, i) => typed[i] ?? String(points[i] ?? 0));
  const save = () => {
    const next = values.map((v) => (v.trim() ? Number(v) : NaN));
    if (next.every((n, i) => n === (points[i] ?? 0))) return;
    const bad = next.findIndex((n) => !Number.isInteger(n) || n < 0);
    if (bad >= 0) return onError(`ניקוד למקום ${bad + 1}: צריך מספר שלם, 0 או יותר. לא נשמר.`);
    const high = next.findIndex((n, i) => i > 0 && n > next[i - 1]);
    if (high >= 0) return onError(`ניקוד למקום ${high + 1} גבוה מהניקוד למקום ${high}. לא נשמר.`);
    while (next.length && next[next.length - 1] === 0) next.pop();
    if (!next.length) return onError('צריך נקודות לפחות למקום הראשון. לא נשמר.');
    onSave(next);
  };
  return (
    <fieldset className="sm:col-span-2">
      <legend className="mb-1">נקודות לבית הספר לפי מקום</legend>
      <div className="grid grid-cols-5 gap-2">
        {DEFAULT_POINTS.map((_, i) => (
          <label key={i} className="text-center text-sm text-slate-600">
            מקום {i + 1}
            <input className="field px-1 text-center" inputMode="numeric" value={values[i]} onChange={(e) => setTyped((t) => ({ ...t, [i]: e.target.value }))} onBlur={save} />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function SetupPage() {
  const { comp, events, schools, roster } = useAdminCtx();
  const [paste, setPaste] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (!comp) return <NoComp />;
  const run = (p: Promise<unknown>, ok = 'נשמר') => p.then(() => setMsg(ok)).catch((e) => setError(errText(e)));

  /** Children already listed under the school keep their numbers: say how many fall outside the new range. */
  const confirmRange = (s: School, from: number | undefined, to: number | undefined) => {
    if (!from || !to) return true;
    const out = [...roster.values()].filter((h) => h.schoolId === s.id && (Number(h.bib) < from || Number(h.bib) > to)).length;
    return !out || window.confirm(`${out} מתחרים של ${s.name} נמצאים מחוץ לטווח ${from}–${to}. הם יישארו עם המספרים שלהם. לשמור את הטווח?`);
  };

  return (
    <Page title="הגדרות תחרות">
      {error && <ErrorBox>{error}</ErrorBox>}
      {msg && <div className="mb-3 text-green-800">✔ {msg}</div>}

      <section className="card mb-4 grid gap-3 sm:grid-cols-2">
        <h2 className="text-xl font-bold sm:col-span-2">פרטים וניקוד</h2>
        <label>
          שם התחרות
          <input className="field" defaultValue={comp.name} onBlur={(e) => changed(e.target.value, comp.name) && run(updateCompetition(comp.id, { name: e.target.value }))} />
        </label>
        <label>
          תאריך
          <input type="date" className="field" defaultValue={comp.date} onBlur={(e) => changed(e.target.value, comp.date) && run(updateCompetition(comp.id, { date: e.target.value }))} />
        </label>
        <label>
          מקום
          <input className="field" defaultValue={comp.venue} onBlur={(e) => changed(e.target.value, comp.venue) && run(updateCompetition(comp.id, { venue: e.target.value }))} />
        </label>
        <PointsFields points={comp.scoring.points} onSave={(points) => { setError(null); run(updateCompetition(comp.id, { scoring: { ...comp.scoring, points } })); }} onError={(text) => { setMsg(null); setError(text); }} />
        <label>
          מכפיל שליחים
          <input type="number" min={1} className="field" defaultValue={comp.scoring.relayMultiplier} onBlur={(e) => changed(e.target.value, comp.scoring.relayMultiplier) && run(updateCompetition(comp.id, { scoring: { ...comp.scoring, relayMultiplier: Number(e.target.value) || 1 } }))} />
        </label>
        <label>
          עולים לגמר 60 מ'
          <input type="number" min={1} className="field" defaultValue={comp.run60Qualifiers} onBlur={(e) => changed(e.target.value, comp.run60Qualifiers) && run(updateCompetition(comp.id, { run60Qualifiers: Math.min(8, Math.max(1, Math.floor(Number(e.target.value)) || 4)) }))} />
        </label>
        <label>
          שמות בלוח הציבורי
          <select className="field" value={comp.publicNames} onChange={(e) => run(updateCompetition(comp.id, { publicNames: e.target.value as PublicNames }))}>
            <option value="full">שם מלא</option>
            <option value="initial">שם פרטי ואות ראשונה</option>
            <option value="none">בלי שמות (רק בית ספר)</option>
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-6 w-6" checked={comp.publicLive} onChange={(e) => run(updateCompetition(comp.id, { publicLive: e.target.checked }))} />
          הלוח הציבורי מציג תוצאות (כבוי = "יפורסם בטקס")
        </label>
      </section>

      <section className="card mb-4">
        <h2 className="mb-2 text-xl font-bold">בתי ספר ({schools.length})</h2>
        <p className="mb-3 text-slate-700">
          לכל בית ספר: שם, שם קצר, וטווח מספרי החזה שלו (מ-, עד).
          {schools.length > 0 && !schools.some(hasRange) && (
            <button className="btn-secondary mr-2 min-h-10 text-base" onClick={() => run(assignRanges(comp.id, schools), 'המספרים חולקו. אפשר לשנות כל טווח')}>
              חלק 100 מספרים לכל בית ספר
            </button>
          )}
        </p>
        <ul className="mb-3 space-y-2">
          {schools.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2">
              <input className="field flex-1" aria-label="שם בית הספר" defaultValue={s.name} onBlur={(e) => e.target.value.trim() && e.target.value !== s.name && run(updateSchool(comp.id, s.id, { name: e.target.value.trim() }))} />
              <input className="field w-32" placeholder="שם קצר" aria-label={`${s.name}: שם קצר`} defaultValue={s.shortName ?? ''} onBlur={(e) => changed(e.target.value.trim(), s.shortName) && run(updateSchool(comp.id, s.id, { shortName: e.target.value.trim() }))} />
              <RangeFields school={s} schools={schools} onSave={(bibFrom, bibTo) => { setError(null); if (confirmRange(s, bibFrom, bibTo)) run(updateSchool(comp.id, s.id, { bibFrom, bibTo })); }} onError={(text) => { setMsg(null); setError(text); }} />
              <button className="btn-ghost text-red-700" onClick={() => window.confirm(`למחוק את ${s.name}? גם רשימת המתחרים שלו תימחק.`) && run(deleteSchool(comp.id, s.id, events), 'נמחק')}>
                🗑
              </button>
            </li>
          ))}
        </ul>
        <label className="block">
          הוספה: שם בית ספר בכל שורה (אפשר להדביק רשימה)
          <textarea className="field min-h-28" value={paste} onChange={(e) => setPaste(e.target.value)} />
        </label>
        <button className="btn-primary mt-2" disabled={!paste.trim()} onClick={() => run(saveSchools(comp.id, paste.split(/\n|,/), schools).then(() => setPaste('')), 'בתי הספר נוספו')}>
          הוסף
        </button>
      </section>

      <section className="card">
        <h2 className="mb-2 text-xl font-bold">מקצים ({events.length})</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead>
              <tr className="text-right">
                <th>מקצה</th><th>שעה</th><th>תחנה</th><th>גובה התחלה / קפיצה (ס"מ), או ניסיונות</th><th>מקס' מבית ספר</th><th>מנוקד</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id} className="border-t">
                  <td className="py-1">{eventTitle(e)}</td>
                  <td><input className="field min-h-9 w-24 py-1" defaultValue={e.scheduledAt} onBlur={(x) => /^\d{2}:\d{2}$/.test(x.target.value) && changed(x.target.value, e.scheduledAt) && run(updateEventMeta(comp.id, e.id, { scheduledAt: x.target.value }))} /></td>
                  <td>
                    <select className="field min-h-9 py-1" value={e.station} onChange={(x) => run(updateEventMeta(comp.id, e.id, { station: x.target.value as CompEvent['station'] }))}>
                      {STATION_ORDER.map((s) => <option key={s} value={s}>{STATIONS[s]}</option>)}
                    </select>
                  </td>
                  <td>
                    {e.measure === 'height' && (
                      <span className="flex gap-1">
                        <input className="field min-h-9 w-20 py-1" type="number" aria-label="גובה התחלה" defaultValue={e.startHeightCm} onBlur={(x) => changed(x.target.value, e.startHeightCm) && run(updateEventMeta(comp.id, e.id, { startHeightCm: Number(x.target.value) || undefined }))} />
                        <input className="field min-h-9 w-16 py-1" type="number" min={1} aria-label="קפיצת גובה" defaultValue={e.heightStepCm ?? 5} onBlur={(x) => changed(x.target.value, e.heightStepCm ?? 5) && run(updateEventMeta(comp.id, e.id, { heightStepCm: Number(x.target.value) || 5 }))} />
                      </span>
                    )}
                    {e.attemptsCount !== undefined && <input className="field min-h-9 w-20 py-1" type="number" min={1} max={6} defaultValue={e.attemptsCount} onBlur={(x) => changed(x.target.value, e.attemptsCount) && run(updateEventMeta(comp.id, e.id, { attemptsCount: Number(x.target.value) || 2 }))} />}
                  </td>
                  <td>
                    <input className="field min-h-9 w-16 py-1" type="number" min={1} aria-label="מקסימום מבית ספר" defaultValue={e.maxPerSchool ?? ''} onBlur={(x) => changed(x.target.value, e.maxPerSchool) && run(updateEventMeta(comp.id, e.id, { maxPerSchool: Number(x.target.value) || undefined }))} />
                  </td>
                  <td className="text-center">
                    <input type="checkbox" className="h-5 w-5" checked={e.scored} onChange={(x) => run(updateEventMeta(comp.id, e.id, { scored: x.target.checked }))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </Page>
  );
}

/** A school's bib range. Saved when both ends are filled and fit, or both are empty. */
function RangeFields({ school, schools, onSave, onError }: { school: School; schools: School[]; onSave: (from: number | undefined, to: number | undefined) => void; onError: (text: string) => void }) {
  const [typed, setTyped] = useState<{ from?: string; to?: string }>({});
  const from = typed.from ?? String(school.bibFrom ?? '');
  const to = typed.to ?? String(school.bibTo ?? '');
  const save = () => {
    const a = from.trim() ? Number(from) : undefined;
    const b = to.trim() ? Number(to) : undefined;
    if ((a === undefined) !== (b === undefined) || (a === school.bibFrom && b === school.bibTo)) return;
    const problem = a !== undefined && b !== undefined ? rangeProblem(school.id, a, b, schools) : null;
    if (problem) return onError(`${school.name}: ${problem}. לא נשמר.`);
    // the draft stays: the second field may be left before the first save comes back
    onSave(a, b);
  };
  return (
    <span className="flex items-center gap-1">
      <input className="field w-20 px-1 text-center" inputMode="numeric" aria-label={`${school.name}: ממספר חזה`} placeholder="מ-" value={from} onChange={(e) => setTyped((t) => ({ ...t, from: e.target.value }))} onBlur={save} />
      <input className="field w-20 px-1 text-center" inputMode="numeric" aria-label={`${school.name}: עד מספר חזה`} placeholder="עד" value={to} onChange={(e) => setTyped((t) => ({ ...t, to: e.target.value }))} onBlur={save} />
    </span>
  );
}

// ---------------- Judges ----------------

export function JudgesPage() {
  const { compId } = useAdminCtx();
  const [code, setCode] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [qr, setQr] = useState<string | null>(null);
  const [judges, setJudges] = useState<Awaited<ReturnType<typeof listJudges>>>([]);
  const [error, setError] = useState<string | null>(null);
  // the QR opens the sign-in page only; the code is typed by hand
  const url = `${window.location.origin}/join`;

  const load = async () => {
    if (!compId) return;
    try {
      const s = await readSecrets();
      const current = s?.compId === compId ? s.judgeCode : null;
      setCode(current);
      setDraft(current ?? newFieldCode());
      setJudges(await listJudges(compId));
    } catch (e) {
      setError(errText(e));
    }
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compId]);
  useEffect(() => {
    QRCode.toDataURL(url, { width: 512, margin: 2, errorCorrectionLevel: 'M' }).then(setQr);
  }, [url]);

  if (!compId) return <NoComp />;
  const saveCode = () => {
    setError(null);
    if (code && !window.confirm('להחליף קוד? כל השופטים ינותקו ויצטרכו להקליד את הקוד החדש.')) return;
    setFieldCode(compId, draft).then(load).catch((e) => setError(errText(e)));
  };

  return (
    <Page title="שופטים">
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="card mb-4 text-center">
        <h2 className="text-xl font-bold">סרקו במצלמה, והקלידו את הקוד שקיבלתם מהמטה</h2>
        {qr && <img src={qr} alt="QR לדף הכניסה" className="mx-auto my-3 w-72 max-w-full" />}
        <div className="break-all text-sm text-slate-600" dir="ltr">{url}</div>
        <div className="no-print mt-3">
          <button className="btn-secondary" onClick={() => window.print()}>🖨 הדפס (בלי הקוד)</button>
        </div>
      </div>
      <div className="card no-print mb-4">
        <h2 className="mb-2 text-xl font-bold">
          הקוד לשטח: <span className="font-mono" dir="ltr">{code ?? 'לא נקבע'}</span>
        </h2>
        <div className="flex flex-wrap gap-2">
          <input className="field w-48" dir="ltr" value={draft} onChange={(e) => setDraft(e.target.value)} autoCapitalize="none" aria-label="קוד חדש" />
          <button className="btn-danger" disabled={!draft.trim() || draft.trim().toLowerCase() === code} onClick={saveCode}>
            {code ? 'החלף קוד' : 'קבע קוד'}
          </button>
        </div>
        <p className="mt-2 text-sm text-slate-600">מי שיודע את הקוד יכול להזין ולעדכן תוצאות בלבד. לא משנה אם מקלידים באותיות גדולות או קטנות.</p>
      </div>
      <div className="card no-print">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-xl font-bold">הצטרפו ({judges.length})</h2>
          <button className="btn-ghost" onClick={() => void load()}>רענן</button>
        </div>
        <ul className="space-y-1">
          {judges.map((j) => (
            <li key={j.uid} className="flex items-center gap-2">
              <span className="flex-1">
                {j.name} {j.code !== code && <span className="text-sm text-slate-500">(קוד ישן – מנותק)</span>}
              </span>
              <button className="btn-ghost text-sm" onClick={() => setJudgeBlocked(compId, j.uid, j.name, !j.blocked).then(load).catch((e) => setError(errText(e)))}>
                {j.blocked ? 'בטל חסימה' : 'חסום'}
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-sm text-slate-600">חסימה עוצרת אדם אחד. כדי לנתק בוודאות את כולם – החליפו קוד.</p>
      </div>
    </Page>
  );
}

// ---------------- Ceremony ----------------

export function CeremonyPage() {
  const { comp, events, schools, publisher } = useAdminCtx();
  if (!comp) return <NoComp />;
  const schoolName = new Map(schools.map((s) => [s.id, s.name]));
  const { standings } = computeStandings(events, schools, comp.scoring);
  const scored = events.filter((e) => e.scored);
  const top3 = standings.filter((s) => s.rank <= 3).sort((a, b) => b.rank - a.rank);
  return (
    <Page title={`טקס סיום · ${comp.name}`} actions={<span className="flex flex-wrap justify-end gap-2"><button className="btn-secondary" disabled={!publisher.ready} onClick={() => void publisher.publishNow()}>📣 פרסם עכשיו</button><button className="btn-secondary" onClick={() => window.print()}>🖨 הדפס</button></span>}>
      {publisher.error && <ErrorBox>שגיאת פרסום: {publisher.error}</ErrorBox>}
      {publisher.lastPublished && <p role="status" className="no-print mb-3 text-green-800">✔ הלוח פורסם ב-{publisher.lastPublished.toLocaleTimeString('he-IL')}</p>}
      <div className="grid gap-3 sm:grid-cols-2 print:grid-cols-2">
        {scored.map((e) => {
          const r = rankEvent(e, comp.scoring);
          // before the judge has finished there is no winner to announce
          const pod = !isClosed(e) ? [] : r.rows.filter((x) => x.place !== null && x.place <= 3 && !x.unresolvedTie);
          return (
            <div key={e.id} className="card break-inside-avoid">
              <div className="flex items-center justify-between">
                <h3 className="font-bold">{eventTitle(e)}</h3>
                {!isClosed(e) ? <span className="text-sm text-red-700">טרם הוגש</span> : e.status !== 'locked' && <span className="text-sm text-amber-900">עוד לא נעול</span>}
              </div>
              <ol>
                {pod.map((x) => (
                  <li key={x.entryId} className="flex gap-2">
                    <Medal place={x.place} />
                    <span className="flex-1">
                      {!isRelay(e) && x.entry.bib && <b className="tabular-nums">{x.entry.bib} </b>}
                      {isRelay(e) ? (schoolName.get(x.entry.schoolId) ?? '?') : [x.entry.name, schoolName.get(x.entry.schoolId) ?? '?'].filter(Boolean).join(' · ')}
                      {x.shared && <span className="text-slate-600"> (מקום משותף)</span>}
                    </span>
                    <span className="tabular-nums">{formatResult(e.measure, x.result)}</span>
                  </li>
                ))}
              </ol>
            </div>
          );
        })}
      </div>
      <div className="card mt-6">
        <h2 className="mb-2 text-xl font-bold">🎉 גביע המורל</h2>
        <select className="field no-print" value={comp.moraleSchoolId ?? ''} onChange={(x) => void updateCompetition(comp.id, { moraleSchoolId: x.target.value })} aria-label="הזוכה בגביע המורל">
          <option value="">טרם נבחר</option>
          {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        {comp.moraleSchoolId && <div className="mt-2 text-2xl font-bold">{schoolName.get(comp.moraleSchoolId)}</div>}
      </div>
      <div className="card print-break mt-6">
        <h2 className="mb-3 text-2xl font-bold">דירוג בתי הספר (להקראה מהמקום השלישי לראשון)</h2>
        <ol className="space-y-2 text-2xl">
          {top3.map((s) => (
            <li key={s.schoolId} className="flex gap-3">
              <Medal place={s.rank} />
              <span className="flex-1 font-bold">{s.name}</span>
              <span>{s.points} נק'</span>
            </li>
          ))}
        </ol>
        <h3 className="mb-1 mt-4 font-bold">טבלה מלאה</h3>
        <table className="w-full text-right">
          <thead><tr><th>מקום</th><th>בית ספר</th><th>נקודות</th><th>🥇</th><th>🥈</th><th>🥉</th></tr></thead>
          <tbody>
            {standings.map((s) => (
              <tr key={s.schoolId} className="border-t"><td>{s.rank}</td><td>{s.name}</td><td>{s.points}</td><td>{s.gold}</td><td>{s.silver}</td><td>{s.bronze}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </Page>
  );
}

// ---------------- Manage competitions ----------------

export function ManagePage() {
  const { compId, comp } = useAdminCtx();
  const [list, setList] = useState<{ id: string; name: string; date: string }[]>([]);
  const [name, setName] = useState('אליפות אתלטיקה קלה');
  const [date, setDate] = useState('2027-02-25');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reload = () => listCompetitions().then(setList).catch((e) => setError(errText(e)));
  useEffect(() => void reload(), []);
  const run = async (p: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await p();
      await reload();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page title="ניהול תחרויות">
      {error && <ErrorBox>{error}</ErrorBox>}
      <section className="card mb-4 space-y-3">
        <h2 className="text-xl font-bold">תחרות חדשה מלוח הזמנים (37 מקצים)</h2>
        <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="שם" aria-label="שם התחרות" />
        <input className="field" type="date" aria-label="תאריך" value={date} onChange={(e) => setDate(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={busy || !name.trim()} onClick={() => run(() => createCompetition(name.trim(), date, true))}>
            צור והפוך לפעילה
          </button>
          <button className="btn-secondary" disabled={busy} onClick={() => run(() => createCompetition(`ניסיון – ${name.trim()}`, date, true))}>
            צור תחרות ניסיון (לאימון שופטים)
          </button>
        </div>
      </section>

      <section className="card mb-4">
        <h2 className="mb-2 text-xl font-bold">תחרויות קיימות</h2>
        <ul className="space-y-2">
          {list.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 border-b pb-2">
              <span className="flex-1">
                {c.name} · {c.date} {c.id === compId && <b className="text-green-700">(פעילה)</b>}
              </span>
              {c.id !== compId && (
                <button className="btn-secondary min-h-9 text-sm" disabled={busy} onClick={() => window.confirm('להפוך לפעילה? השופטים של התחרות הנוכחית ינותקו.') && run(() => activateCompetition(c.id))}>
                  הפוך לפעילה
                </button>
              )}
              <button
                className="btn-danger min-h-9 text-sm"
                disabled={busy}
                onClick={() => {
                  const typed = window.prompt(`מחיקה לצמיתות של כל נתוני "${c.name}" (כולל היסטוריה). מומלץ לייצא קודם.\nהקלד את שם התחרות לאישור:`);
                  if (typed === c.name) void run(() => deleteCompetitionData(c.id));
                  else if (typed !== null) setError('השם לא תואם – לא נמחק');
                }}
              >
                מחק
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="card space-y-2">
        <h2 className="text-xl font-bold">גיבוי ושחזור</h2>
        <div className="flex flex-wrap gap-2">
          <button
            className="btn-secondary"
            disabled={!compId || busy}
            onClick={() => run(async () => {
              const data = await backupCompetition(compId!);
              downloadBlob(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), `גיבוי-${comp?.name ?? compId}-${new Date().toISOString().slice(0, 16).replace(':', '')}.json`);
            })}
          >
            ⬇ גיבוי JSON של התחרות הפעילה
          </button>
          <label className="btn-ghost cursor-pointer">
            ⬆ שחזור מקובץ גיבוי
            <input
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = ''; // the same file can be chosen again after an error
                if (!f) return;
                void run(async () => {
                  const json = JSON.parse(await f.text());
                  const id = await restoreCompetition(json, true);
                  window.alert(`שוחזר כתחרות חדשה (${id}). אפשר להפוך אותה לפעילה מהרשימה.`);
                });
              }}
            />
          </label>
        </div>
      </section>
    </Page>
  );
}


import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import QRCode from 'qrcode';
import { eventTitle, STATION_ORDER, STATIONS } from '../../data/disciplines';
import { formatResult, STATUS_LABEL, teamName } from '../../domain/format';
import { rankEvent } from '../../domain/rank';
import { computeStandings } from '../../domain/standings';
import type { CompEvent, PublicNames } from '../../domain/types';
import { ErrorBox, Loading, Medal, Page, WarnBox } from '../../components/ui';
import { EventEntry } from '../judge/EventEntry';
import { useAdminCtx } from './AdminLayout';
import {
  activateCompetition, backupCompetition, createCompetition, deleteCompetitionData, deleteSchool, listAudit, listCompetitions,
  listJudges, readSecrets, restoreCompetition, rotateJudgeCode, saveSchools, setJudgeBlocked, updateCompetition, updateEventMeta,
  updateSchool,
} from './adminOps';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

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
  const { comp, events, schools, publisher } = useAdminCtx();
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
  const { comp, events, schools, actor } = useAdminCtx();
  const event = events.find((e) => e.id === id);
  const [audit, setAudit] = useState<Awaited<ReturnType<typeof listAudit>> | null>(null);
  if (!comp) return <NoComp />;
  if (!event) return <Loading />;
  return (
    <Page title={eventTitle(event)} back="/admin">
      <EventEntry comp={comp} event={event} allEvents={events} schools={schools} actor={actor} isAdmin />
      <div className="card mt-6">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold">היסטוריית שינויים</h3>
          <button className="btn-ghost" onClick={() => listAudit(comp.id, event.id).then(setAudit)}>
            {audit ? 'רענן' : 'הצג'}
          </button>
        </div>
        {audit && (
          <ul className="mt-2 max-h-96 space-y-1 overflow-y-auto text-sm">
            {audit.map((a) => (
              <li key={a.id} className="border-b py-1">
                <b>{a.at?.toDate().toLocaleTimeString('he-IL') ?? '…'}</b> · {a.byName} · {a.action} {a.entryId && `· ${event.entries[a.entryId]?.name ?? a.entryId}`}
                <div className="font-mono text-xs text-slate-600" dir="ltr">
                  {JSON.stringify(a.before)} → {JSON.stringify(a.after)}
                </div>
              </li>
            ))}
            {!audit.length && <li>אין שינויים</li>}
          </ul>
        )}
      </div>
    </Page>
  );
}

// ---------------- Setup ----------------

export function SetupPage() {
  const { comp, events, schools } = useAdminCtx();
  const [paste, setPaste] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (!comp) return <NoComp />;
  const run = (p: Promise<unknown>, ok = 'נשמר') => p.then(() => setMsg(ok)).catch((e) => setError(errText(e)));

  return (
    <Page title="הגדרות תחרות">
      {error && <ErrorBox>{error}</ErrorBox>}
      {msg && <div className="mb-3 text-green-800">✔ {msg}</div>}

      <section className="card mb-4 grid gap-3 sm:grid-cols-2">
        <h2 className="text-xl font-bold sm:col-span-2">פרטים וניקוד</h2>
        <label>
          שם התחרות
          <input className="field" defaultValue={comp.name} onBlur={(e) => run(updateCompetition(comp.id, { name: e.target.value }))} />
        </label>
        <label>
          תאריך
          <input type="date" className="field" defaultValue={comp.date} onBlur={(e) => run(updateCompetition(comp.id, { date: e.target.value }))} />
        </label>
        <label>
          מקום
          <input className="field" defaultValue={comp.venue} onBlur={(e) => run(updateCompetition(comp.id, { venue: e.target.value }))} />
        </label>
        <label>
          נקודות למקומות 1,2,3 (מופרד בפסיקים)
          <input
            className="field"
            dir="ltr"
            defaultValue={comp.scoring.points.join(',')}
            onBlur={(e) => {
              const pts = e.target.value.split(/[,\s]+/).filter(Boolean).map(Number);
              if (!pts.length || pts.some((n) => !Number.isFinite(n) || n < 0)) return setError('ניקוד לא תקין');
              run(updateCompetition(comp.id, { scoring: { ...comp.scoring, points: pts } }));
            }}
          />
        </label>
        <label>
          מכפיל שליחים
          <input type="number" min={1} className="field" defaultValue={comp.scoring.relayMultiplier} onBlur={(e) => run(updateCompetition(comp.id, { scoring: { ...comp.scoring, relayMultiplier: Number(e.target.value) || 1 } }))} />
        </label>
        <label>
          עולים לגמר 60 מ'
          <input type="number" min={1} className="field" defaultValue={comp.run60Qualifiers} onBlur={(e) => run(updateCompetition(comp.id, { run60Qualifiers: Number(e.target.value) || 6 }))} />
        </label>
        <label>
          מקסימום משתתפים מבית ספר במקצה (ריק = ללא)
          <input type="number" min={1} className="field" defaultValue={comp.maxPerSchoolPerEvent ?? ''} onBlur={(e) => run(updateCompetition(comp.id, { maxPerSchoolPerEvent: e.target.value ? Number(e.target.value) : null }))} />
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
        <ul className="mb-3 space-y-2">
          {schools.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2">
              <input className="field flex-1" defaultValue={s.name} onBlur={(e) => e.target.value.trim() && e.target.value !== s.name && run(updateSchool(comp.id, s.id, { name: e.target.value.trim() }))} />
              <input className="field w-32" placeholder="שם קצר" defaultValue={s.shortName ?? ''} onBlur={(e) => run(updateSchool(comp.id, s.id, { shortName: e.target.value.trim() }))} />
              <button className="btn-ghost text-red-700" onClick={() => window.confirm(`למחוק את ${s.name}?`) && run(deleteSchool(comp.id, s.id, events), 'נמחק')}>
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
                <th>מקצה</th><th>שעה</th><th>תחנה</th><th>גובה התחלה/ניסיונות</th><th>מנוקד</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id} className="border-t">
                  <td className="py-1">{eventTitle(e)}</td>
                  <td><input className="field min-h-9 w-24 py-1" defaultValue={e.scheduledAt} onBlur={(x) => /^\d{2}:\d{2}$/.test(x.target.value) && run(updateEventMeta(comp.id, e.id, { scheduledAt: x.target.value }))} /></td>
                  <td>
                    <select className="field min-h-9 py-1" value={e.station} onChange={(x) => run(updateEventMeta(comp.id, e.id, { station: x.target.value as CompEvent['station'] }))}>
                      {STATION_ORDER.map((s) => <option key={s} value={s}>{STATIONS[s]}</option>)}
                    </select>
                  </td>
                  <td>
                    {e.measure === 'height' && <input className="field min-h-9 w-24 py-1" type="number" defaultValue={e.startHeightCm} onBlur={(x) => run(updateEventMeta(comp.id, e.id, { startHeightCm: Number(x.target.value) || undefined }))} />}
                    {e.attemptsCount !== undefined && <input className="field min-h-9 w-20 py-1" type="number" min={1} max={6} defaultValue={e.attemptsCount} onBlur={(x) => run(updateEventMeta(comp.id, e.id, { attemptsCount: Number(x.target.value) || 3 }))} />}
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

// ---------------- Judges ----------------

export function JudgesPage() {
  const { compId } = useAdminCtx();
  const [code, setCode] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [judges, setJudges] = useState<Awaited<ReturnType<typeof listJudges>>>([]);
  const [error, setError] = useState<string | null>(null);
  const url = code ? `${window.location.origin}/join#code=${code}` : '';

  const load = async () => {
    if (!compId) return;
    try {
      const s = await readSecrets();
      setCode(s?.compId === compId ? s.judgeCode : null);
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
    if (url) QRCode.toDataURL(url, { width: 512, margin: 2, errorCorrectionLevel: 'M' }).then(setQr);
  }, [url]);

  if (!compId) return <NoComp />;
  return (
    <Page title="משגיחים">
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="card mb-4 text-center">
        <h2 className="text-xl font-bold">סרקו במצלמה של הטלפון</h2>
        {qr && <img src={qr} alt="QR כניסת משגיח" className="mx-auto my-3 w-72 max-w-full" />}
        <div className="font-mono text-3xl tracking-widest" dir="ltr">{code ?? '—'}</div>
        <div className="mt-1 break-all text-sm text-slate-600" dir="ltr">{url}</div>
        <div className="no-print mt-3 flex flex-wrap justify-center gap-2">
          <button className="btn-secondary" onClick={() => window.print()}>🖨 הדפס</button>
          <button
            className="btn-danger"
            onClick={() => window.confirm('להחליף קוד? כל המשגיחים המחוברים ינותקו ויצטרכו לסרוק מחדש.') && rotateJudgeCode(compId).then(load).catch((e) => setError(errText(e)))}
          >
            🔄 החלף קוד
          </button>
        </div>
      </div>
      <div className="card no-print">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-xl font-bold">משגיחים שהצטרפו ({judges.length})</h2>
          <button className="btn-ghost" onClick={() => void load()}>רענן</button>
        </div>
        <ul className="space-y-1">
          {judges.map((j) => (
            <li key={j.uid} className="flex items-center gap-2">
              <span className="flex-1">
                {j.name} {j.code !== code && <span className="text-sm text-slate-500">(קוד ישן – מנותק)</span>}
              </span>
              <button className="btn-ghost text-sm" onClick={() => setJudgeBlocked(j.uid, !j.blocked).then(load).catch((e) => setError(errText(e)))}>
                {j.blocked ? 'בטל חסימה' : 'חסום'}
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-sm text-slate-600">חסימה עוצרת משגיח אחד. כדי לנתק בוודאות את כולם – החלף קוד.</p>
      </div>
    </Page>
  );
}

// ---------------- Ceremony ----------------

export function CeremonyPage() {
  const { comp, events, schools } = useAdminCtx();
  if (!comp) return <NoComp />;
  const schoolName = new Map(schools.map((s) => [s.id, s.name]));
  const { standings } = computeStandings(events, schools, comp.scoring);
  const scored = events.filter((e) => e.scored);
  const top3 = standings.filter((s) => s.rank <= 3).sort((a, b) => b.rank - a.rank);
  return (
    <Page title={`טקס סיום · ${comp.name}`} actions={<button className="btn-secondary no-print" onClick={() => window.print()}>🖨 הדפס</button>}>
      <div className="grid gap-3 sm:grid-cols-2 print:grid-cols-2">
        {scored.map((e) => {
          const r = rankEvent(e, comp.scoring);
          const pod = r.rows.filter((x) => x.place !== null && x.place <= 3 && !x.unresolvedTie);
          return (
            <div key={e.id} className="card break-inside-avoid">
              <div className="flex items-center justify-between">
                <h3 className="font-bold">{eventTitle(e)}</h3>
                {e.status !== 'submitted' && e.status !== 'locked' && <span className="text-sm text-red-700">טרם הוגש</span>}
              </div>
              <ol>
                {pod.map((x) => (
                  <li key={x.entryId} className="flex gap-2">
                    <Medal place={x.place} />
                    <span className="flex-1">
                      {e.discipline === 'relay6x60' ? teamName(schoolName.get(x.entry.schoolId) ?? '?', x.entry.teamLabel) : `${x.entry.name} · ${schoolName.get(x.entry.schoolId) ?? '?'}`}
                    </span>
                    <span dir="ltr">{formatResult(e.measure, x.result)}</span>
                  </li>
                ))}
              </ol>
            </div>
          );
        })}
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
  const [date, setDate] = useState('');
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
        <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="שם" />
        <input className="field" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={busy || !name.trim()} onClick={() => run(() => createCompetition(name.trim(), date, true))}>
            צור והפוך לפעילה
          </button>
          <button className="btn-secondary" disabled={busy} onClick={() => run(() => createCompetition(`ניסיון – ${name.trim()}`, date, true))}>
            צור תחרות ניסיון (לאימון משגיחים)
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
                <button className="btn-secondary min-h-9 text-sm" disabled={busy} onClick={() => window.confirm('להפוך לפעילה? הקוד יוחלף והמשגיחים ינותקו.') && run(() => activateCompetition(c.id))}>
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

export function downloadBlob(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export { STATUS_LABEL };

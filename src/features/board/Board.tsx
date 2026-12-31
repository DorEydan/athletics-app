/**
 * Public board. Must stay light: no auth, no admin code (PLAN.md §2.3).
 * Reads only meta/active and publicStandings/{compId}.
 */
import { doc, onSnapshot } from 'firebase/firestore';
import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useSearchParams } from 'react-router';
import { newWorkbook } from '../../components/excel';
import { getBoardDb } from '../../firebase/init';
import type { PublicEvent, PublicPayload } from '../../domain/standings';
import type { Discipline, Gender, Grade } from '../../domain/types';
import { categoryLabel, DISCIPLINES, GENDER_LABEL, GRADE_LABEL } from '../../data/disciplines';
import { STATUS_LABEL } from '../../domain/format';

const HIDDEN_GRACE_MS = 30_000;

/** false once the page has been in the background for a while (phone locked, another tab). */
function useOnScreen(): boolean {
  const [on, setOn] = useState(true);
  useEffect(() => {
    let timer: number | undefined;
    const check = () => {
      window.clearTimeout(timer);
      if (document.visibilityState === 'visible') setOn(true);
      else timer = window.setTimeout(() => setOn(false), HIDDEN_GRACE_MS);
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return on;
}

/** `listen` = false keeps what is shown and stops reading: each update costs a read per open phone. */
interface BoardState { data: PublicPayload | null; loading: boolean; error: string | null; updated: Date | null; stale: boolean }
const WAITING: BoardState = { data: null, loading: true, error: null, updated: null, stale: false };

function useBoard(listen: boolean): BoardState {
  const [compId, setCompId] = useState<string | null>(null);
  const [state, setState] = useState<BoardState>(WAITING);
  const shown = useRef<string | null>(null);
  useEffect(() => (listen ? onSnapshot(doc(getBoardDb(), 'meta/active'), { includeMetadataChanges: true }, (s) => {
    if (!s.exists() && s.metadata.fromCache) return; // no network yet: not the same as "nothing published"
    const id = (s.data()?.compId as string) ?? null;
    // another competition: never show the previous one's results under it
    if (shown.current !== id || !id) setState({ ...WAITING, loading: !!id });
    shown.current = id;
    setCompId(id);
  }, (e) => setState({ ...WAITING, loading: false, error: e.message })) : undefined), [listen]);
  useEffect(() => {
    if (!compId || !listen) return;
    return onSnapshot(doc(getBoardDb(), `publicStandings/${compId}`), { includeMetadataChanges: true }, (s) => {
      if (!s.exists() && s.metadata.fromCache) return;
      setState({ data: (s.data() as PublicPayload) ?? null, loading: false, error: null, updated: s.data()?.updatedAt?.toDate?.() ?? null, stale: s.metadata.fromCache });
    }, (e) => setState({ ...WAITING, loading: false, error: e.message }));
  }, [compId, listen]);
  return state;
}

const medal = (p: number | null) => (p === 1 ? '🥇' : p === 2 ? '🥈' : p === 3 ? '🥉' : p ?? '–');
/** Medal on screen, plain number on paper (the medals look alike in black and white). */
function Place({ p }: { p: number | null }) {
  return <><span className="print:hidden">{medal(p)}</span><span className="hidden print:inline">{p ?? '–'}</span></>;
}
type Tab = 'schools' | 'events' | 'filter';

function Medals({ s, className = 'gap-3 text-sm text-slate-600' }: { s: { gold: number; silver: number; bronze: number }; className?: string }) {
  return (
    <span className={`inline-flex ${className}`}>
      <span>🥇 {s.gold}</span>
      <span>🥈 {s.silver}</span>
      <span>🥉 {s.bronze}</span>
    </span>
  );
}

/** Results are official once HQ has checked and locked the event. */
function pendingText(data: PublicPayload): string {
  const known = data.events.filter((e) => e.official !== undefined);
  const open = known.filter((e) => !e.official).length;
  if (!known.length) return '';
  if (open) return open === 1 ? 'מקצה אחד עוד לא רשמי. הדירוג יכול להשתנות.' : `${open} מקצים עוד לא רשמיים. הדירוג יכול להשתנות.`;
  return data.scoredEventsDone === data.scoredEventsTotal ? 'כל התוצאות רשמיות.' : 'כל התוצאות שמוצגות רשמיות.';
}

function Official({ e }: { e: PublicEvent }) {
  if (e.official === undefined) return null;
  return e.official
    ? <span className="shrink-0 text-sm font-semibold text-green-800">✔ רשמי</span>
    : <span className="shrink-0 rounded-full border border-amber-500 bg-amber-50 px-2 text-sm font-semibold text-amber-950">לא רשמי</span>;
}

export default function Board() {
  const [sp, setSp] = useSearchParams();
  const tv = sp.get('tv') === '1';
  const onScreen = useOnScreen();
  // the projector keeps updating even when another window covers it
  const { data, loading, error, updated, stale } = useBoard(tv || onScreen);
  const tab = (sp.get('tab') as Tab) ?? 'schools';
  const setTab = (t: Tab) => setSp((p) => { p.set('tab', t); return p; }, { replace: true });

  if (loading) return <div className="p-10 text-center text-2xl">טוען…</div>;
  if (error) return <div className="p-10 text-center text-xl text-red-700">שגיאה בטעינה. נסו לרענן.</div>;
  if (!data) return <div className="p-10 text-center text-2xl">התוצאות יופיעו כאן בקרוב</div>;
  if (data.hidden) return <div className="p-10 text-center text-3xl font-bold">🏆 התוצאות יפורסמו בטקס הסיום</div>;
  if (tv) return <TvMode data={data} updated={updated} />;

  return (
    <div className="mx-auto max-w-4xl px-3 pb-16 pt-3">
      <h1 className="text-2xl font-bold"><span className="print:hidden">🏆 </span>{data.compName}</h1>
      <p className="text-slate-600">
        {data.scoredEventsDone} מתוך {data.scoredEventsTotal} מקצים הסתיימו{updated && `, עודכן ב-${updated.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}`}
      </p>
      <p className="mb-3 text-slate-600">{pendingText(data)}</p>
      {stale && <p role="status" className="no-print mb-3 rounded-lg bg-amber-50 px-3 py-2 text-amber-950">אין חיבור לאינטרנט. אלה התוצאות האחרונות שהתקבלו.</p>}
      {data.morale && <p className="card mb-3 text-lg font-bold">🎉 גביע המורל: {data.morale}</p>}
      <div className="no-print mb-4 flex gap-2" role="tablist">
        {([['schools', 'לפי בית ספר'], ['events', 'לפי מקצה'], ['filter', 'חיפוש וסינון']] as [Tab, string][]).map(([t, l]) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`flex-1 rounded-lg border-2 px-2 py-2 font-bold ${tab === t ? 'border-brand bg-brand text-white' : 'border-slate-300'}`}>
            {l}
          </button>
        ))}
      </div>
      {tab === 'schools' && <SchoolsTab data={data} />}
      {tab === 'events' && <EventsTab data={data} />}
      {tab === 'filter' && <FilterTab data={data} />}
    </div>
  );
}

/** Paper only: what is on the page and when it was printed, as results keep changing during the day. */
function PrintHead({ title }: { title: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const update = () => flushSync(() => setNow(new Date()));
    window.addEventListener('beforeprint', update);
    return () => window.removeEventListener('beforeprint', update);
  }, []);
  return (
    <p className="mb-3 hidden text-lg print:block">
      <b>{title}</b> · הודפס ב-{now.toLocaleString('he-IL', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
    </p>
  );
}

/** Print and Excel for what the tab shows. `ranking`: also add the school ranking sheet (it covers all events, so not for a filtered list). */
function ShareBar({ data, events, ranking, suffix = '' }: { data: PublicPayload; events: PublicEvent[]; ranking: boolean; suffix?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const exportExcel = async () => {
    setBusy(true);
    setError(false);
    try {
      const wb = await newWorkbook();
      if (ranking) {
        const ws = wb.sheet('דירוג בתי ספר', [
          { header: 'מקום', key: 'rank', width: 8 }, { header: 'בית ספר', key: 'name', width: 30 }, { header: 'נקודות', key: 'points', width: 10 },
          { header: 'זהב', key: 'gold', width: 8 }, { header: 'כסף', key: 'silver', width: 8 }, { header: 'ארד', key: 'bronze', width: 8 },
        ]);
        data.schools.forEach((s) => ws.addRow(s));
      }
      const ws = wb.sheet('תוצאות', [
        { header: 'מקצה', key: 'event', width: 34 }, { header: 'כיתה/מין', key: 'cat', width: 12 }, { header: 'מקום', key: 'place', width: 8 },
        { header: 'חזה', key: 'bib', width: 8 }, { header: 'שם', key: 'name', width: 26 }, { header: 'בית ספר', key: 'school', width: 26 },
        { header: 'תוצאה', key: 'result', width: 12 }, { header: 'סטטוס', key: 'status', width: 12 }, { header: 'נקודות', key: 'points', width: 8 },
      ]);
      for (const e of events) {
        for (const r of e.rows) {
          ws.addRow({ event: e.title, cat: categoryLabel(e), place: r.place ?? '', bib: Number(r.bib) || r.bib, name: r.name, school: r.school, result: r.result, status: r.shared ? 'מקום משותף' : STATUS_LABEL[r.status], points: r.points });
        }
      }
      ws.autoFilter = { from: 'A1', to: 'I1' };
      await wb.download(`תוצאות-${data.compName}${suffix && `-${suffix}`}.xlsx`.replace(/[\\/:*?"<>|]/g, ' '));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="no-print mb-3 flex flex-wrap items-center gap-2">
      <button className="btn min-h-11 flex-1 border-2 border-slate-300 text-base text-slate-700 active:bg-slate-100 sm:flex-none" onClick={() => window.print()}>הדפסה</button>
      <button className="btn min-h-11 flex-1 border-2 border-slate-300 text-base text-slate-700 active:bg-slate-100 sm:flex-none" disabled={busy || (!events.length && !ranking)} onClick={exportExcel}>{busy ? 'מכין…' : 'הורדה לאקסל'}</button>
      {error && <span role="alert" className="text-red-700">ההורדה נכשלה. בדקו חיבור לאינטרנט ונסו שוב.</span>}
    </div>
  );
}

function SchoolsTab({ data }: { data: PublicPayload }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
    <ShareBar data={data} events={data.events} ranking />
    <PrintHead title="דירוג בתי ספר" />
    <table className="mb-4 hidden w-full text-center print:table">
      <thead>
        <tr className="border-b-2 border-slate-500">
          {['מקום', 'בית ספר', 'זהב', 'כסף', 'ארד', 'נקודות'].map((h) => <th key={h} className={`p-1.5 ${h === 'בית ספר' ? 'text-right' : ''}`}>{h}</th>)}
        </tr>
      </thead>
      <tbody>
        {data.schools.map((s) => (
          <tr key={s.schoolId} className="break-inside-avoid border-b border-slate-300">
            <td className="p-1.5 font-bold">{s.rank}</td>
            <td className="p-1.5 text-right font-bold">{s.name}</td>
            <td>{s.gold}</td>
            <td>{s.silver}</td>
            <td>{s.bronze}</td>
            <td className="font-bold">{s.points}</td>
          </tr>
        ))}
      </tbody>
    </table>
    {/* on paper: the table above, plus the school that is open on the screen */}
    <ol className="space-y-2">
      {data.schools.map((s) => (
        <li key={s.schoolId} className={`card ${open === s.schoolId ? '' : 'print:hidden'}`}>
          <button className="flex w-full items-center gap-3 text-right" aria-expanded={open === s.schoolId} onClick={() => setOpen(open === s.schoolId ? null : s.schoolId)}>
            <span className="w-10 text-2xl font-bold">{s.rank <= 3 ? medal(s.rank) : s.rank}</span>
            <span className="flex-1 text-xl font-bold">{s.name}</span>
            <Medals s={s} />
            <span className="w-16 text-left text-2xl font-bold">{s.points}</span>
          </button>
          {open === s.schoolId && (
            <ul className="mt-2 space-y-1 border-t pt-2 text-base">
              {data.events.filter((e) => e.scored !== false).flatMap((e) => e.rows.filter((r) => r.schoolId === s.schoolId && r.place !== null).map((r, i) => (
                <li key={`${e.eventId}-${i}`} className="flex gap-2">
                  <span className="w-8"><Place p={r.place} /></span>
                  <span className="flex-1">{e.title}{(r.bib || r.name) && ` · ${[r.bib, r.name].filter(Boolean).join(' ')}`}{r.shared && ' (מקום משותף)'}</span>
                  <span className="tabular-nums">{r.result}</span>
                  <span className="w-16 text-left font-bold tabular-nums">{r.points > 0 && `${r.points} נק'`}</span>
                </li>
              )))}
            </ul>
          )}
        </li>
      ))}
    </ol>
    </>
  );
}

function EventCard({ e, highlight }: { e: PublicEvent; highlight?: string }) {
  const withBibs = e.rows.some((r) => r.bib);
  return (
    <div className="card break-inside-avoid">
      <div className="mb-1 flex items-start justify-between gap-2">
        <h3 className="text-lg font-bold">{e.title}{e.scored === false && <span className="whitespace-nowrap text-sm font-normal text-slate-500"> (לא מנוקד)</span>}</h3>
        <Official e={e} />
      </div>
      <table className="w-full">
        <tbody>
          {e.rows.map((r, i) => (
            <tr key={i} className={`border-t border-slate-300 ${highlight && (r.name + r.school).includes(highlight) ? 'bg-yellow-100' : ''}`}>
              <td className="w-10 py-1 text-center">{e.scored === false ? (r.place ?? '–') : <Place p={r.place} />}</td>
              {withBibs && <td className="w-14 text-lg font-bold text-brand tabular-nums print:text-black">{r.bib}</td>}
              <td>{r.name || r.school}{r.shared && <span className="text-sm text-slate-600"> (משותף)</span>}</td>
              <td className="text-sm text-slate-600">{r.name ? r.school : ''}</td>
              <td className="text-left tabular-nums whitespace-nowrap">{r.status === 'ok' ? r.result : STATUS_LABEL[r.status]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EventsTab({ data }: { data: PublicPayload }) {
  if (!data.events.length) return <p>עדיין אין מקצים שהסתיימו.</p>;
  return (
    <>
      <ShareBar data={data} events={data.events} ranking />
      <PrintHead title="תוצאות לפי מקצה" />
      <div className="grid items-start gap-3 sm:grid-cols-2 print:grid-cols-2">{data.events.map((e) => <EventCard key={e.eventId} e={e} />)}</div>
    </>
  );
}

function FilterTab({ data }: { data: PublicPayload }) {
  const [disc, setDisc] = useState<Discipline | ''>('');
  const [grade, setGrade] = useState<Grade | ''>('');
  const [gender, setGender] = useState<Gender | ''>('');
  const [school, setSchool] = useState('');
  const [q, setQ] = useState('');
  const list = useMemo(() => data.events
    .filter((e) => (!disc || e.discipline === disc) && (!grade || e.grade === grade) && (!gender || e.gender === gender))
    .map((e) => ({ ...e, rows: e.rows.filter((r) => (!school || r.schoolId === school) && (!q || (r.name + ' ' + r.school).includes(q.trim()) || r.bib === q.trim())) }))
    .filter((e) => e.rows.length), [data.events, disc, grade, gender, school, q]);
  // what was filtered, for the printed page and the file name
  const label = [disc && DISCIPLINES[disc].label, grade && GRADE_LABEL[grade], gender && GENDER_LABEL[gender], data.schools.find((s) => s.schoolId === school)?.name, q.trim()].filter(Boolean).join(' · ');
  return (
    <div>
      <div className="no-print mb-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        <select className="field" aria-label="תחום" value={disc} onChange={(e) => setDisc(e.target.value as Discipline | '')}>
          <option value="">כל התחומים</option>
          {(Object.keys(DISCIPLINES) as Discipline[]).map((d) => <option key={d} value={d}>{DISCIPLINES[d].label}</option>)}
        </select>
        <select className="field" aria-label="כיתה" value={grade} onChange={(e) => setGrade(e.target.value ? (Number(e.target.value) as Grade) : '')}>
          <option value="">כל הכיתות</option>
          {([4, 5, 6] as Grade[]).map((g) => <option key={g} value={g}>{GRADE_LABEL[g]}</option>)}
        </select>
        <select className="field" aria-label="בנים או בנות" value={gender} onChange={(e) => setGender(e.target.value as Gender | '')}>
          <option value="">בנים ובנות</option>
          {(['boys', 'girls'] as Gender[]).map((g) => <option key={g} value={g}>{GENDER_LABEL[g]}</option>)}
        </select>
        <select className="field" aria-label="בית ספר" value={school} onChange={(e) => setSchool(e.target.value)}>
          <option value="">כל בתי הספר</option>
          {data.schools.map((s) => <option key={s.schoolId} value={s.schoolId}>{s.name}</option>)}
        </select>
        <input className="field col-span-2 sm:col-span-1" placeholder="שם או מספר חזה" aria-label="חיפוש לפי שם או מספר חזה" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {list.length > 0 && <ShareBar data={data} events={list} ranking={false} suffix={label.replaceAll(' · ', '-')} />}
      <PrintHead title={label || 'כל התוצאות'} />
      {list.length ? <div className="grid items-start gap-3 sm:grid-cols-2 print:grid-cols-2">{list.map((e) => <EventCard key={e.eventId} e={e} highlight={q.trim()} />)}</div> : <p>אין תוצאות לסינון הזה.</p>}
    </div>
  );
}

/** Shared places can make a long podium: what does not fit the card is counted, not cut. */
const TV_ROWS = 5;

function TvMode({ data, updated }: { data: PublicPayload; updated: Date | null }) {
  const [page, setPage] = useState(0);
  const recent = [...data.events.filter((e) => e.scored !== false)].reverse().sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0)).slice(0, 4);
  // 15 schools do not fit one readable column
  const half = Math.ceil(data.schools.length / 2);
  const columns = data.schools.length > 8 ? [data.schools.slice(0, half), data.schools.slice(half)] : [data.schools];
  useEffect(() => {
    const t = window.setInterval(() => setPage((p) => (p + 1) % 2), 15_000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-brand p-[2vw] text-white">
      <div className="mb-[2vh] flex items-end justify-between gap-[2vw]">
        <h1 className="truncate text-[min(3vw,5.5vh)] font-bold">🏆 {data.compName}</h1>
        <p className="shrink-0 text-[min(1.8vw,3.6vh)] font-bold">{page === 0 || !recent.length ? 'דירוג בתי הספר' : 'תוצאות אחרונות'}</p>
      </div>
      {data.morale && <p className="mb-4 text-3xl font-bold">🎉 גביע המורל: {data.morale}</p>}
      {page === 0 || !recent.length ? (
        <div className={`grid min-h-0 flex-1 gap-x-[1.5vw] ${columns.length > 1 ? 'grid-cols-2' : ''}`}>
          {columns.map((list, c) => (
            <ol key={c} start={c * half + 1} className="grid min-h-0 gap-[1vh] text-[min(1.9vw,4vh)]" style={{ gridTemplateRows: `repeat(${columns.length > 1 ? half : list.length}, minmax(0, 1fr))` }}>
              {list.map((s) => (
                <li key={s.schoolId} className="flex min-h-0 items-center gap-[1vw] rounded-xl bg-white/10 px-[1.2vw]">
                  <span className="w-[3vw] shrink-0 font-bold tabular-nums">{s.rank <= 3 ? medal(s.rank) : s.rank}</span>
                  <span className="min-w-0 flex-1 truncate font-bold">{s.name}</span>
                  <Medals s={s} className="gap-[0.8vw] text-[min(1.4vw,3vh)] text-white tabular-nums" />
                  <span className="w-[4.5vw] shrink-0 text-left font-bold tabular-nums">{s.points}</span>
                </li>
              ))}
            </ol>
          ))}
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-2 gap-[1.5vw] text-[min(2.1vw,4.8vh)]">
          {recent.map((e) => (
            <div key={e.eventId} className="min-h-0 overflow-hidden rounded-xl bg-white/10 p-[1.2vw]">
              <h2 className="mb-[1.5vh] flex justify-between gap-3 font-bold"><span>{e.title}</span>{e.official === false && <span className="shrink-0 rounded-full bg-amber-300 px-[0.8vw] text-[0.8em] text-slate-900">לא רשמי</span>}</h2>
              {e.rows.filter((r) => r.place !== null && r.place <= 3).slice(0, TV_ROWS).map((r, i) => (
                <div key={i} className="flex gap-[0.8vw] whitespace-nowrap">
                  <span>{medal(r.place)}</span>
                  <span className="min-w-0 flex-1 truncate"><b>{r.name || r.bib || r.school}</b>{(r.name || r.bib) && ` ${r.school}`}</span>
                  <span className="shrink-0 font-bold tabular-nums">{r.result}</span>
                </div>
              ))}
              {e.rows.filter((r) => r.place !== null && r.place <= 3).length > TV_ROWS && <div>ועוד {e.rows.filter((r) => r.place !== null && r.place <= 3).length - TV_ROWS} במקומות 1–3</div>}
            </div>
          ))}
        </div>
      )}
      <p className="mt-[2vh] text-[min(1.4vw,3vh)] opacity-90">{data.scoredEventsDone} מתוך {data.scoredEventsTotal} מקצים הסתיימו. {pendingText(data)}{updated && ` עודכן ב-${updated.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}.`}</p>
    </div>
  );
}

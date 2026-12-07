/**
 * Public board. Must stay light: no auth, no admin code (PLAN.md §2.3).
 * Reads only meta/active and publicStandings/{compId}.
 */
import { doc, onSnapshot } from 'firebase/firestore';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { getDb } from '../../firebase/init';
import type { PublicEvent, PublicPayload } from '../../domain/standings';
import type { Discipline, Gender, Grade } from '../../domain/types';
import { DISCIPLINES, GENDER_LABEL, GRADE_LABEL } from '../../data/disciplines';
import { STATUS_LABEL } from '../../domain/format';

function useBoard(): { data: PublicPayload | null; loading: boolean; error: string | null } {
  const [compId, setCompId] = useState<string | null>(null);
  const [state, setState] = useState<{ data: PublicPayload | null; loading: boolean; error: string | null }>({ data: null, loading: true, error: null });
  useEffect(() => onSnapshot(doc(getDb(false), 'meta/active'), (s) => {
    const id = (s.data()?.compId as string) ?? null;
    setCompId(id);
    if (!id) setState({ data: null, loading: false, error: null });
  }, (e) => setState({ data: null, loading: false, error: e.message })), []);
  useEffect(() => {
    if (!compId) return;
    return onSnapshot(doc(getDb(false), `publicStandings/${compId}`), (s) => setState({ data: (s.data() as PublicPayload) ?? null, loading: false, error: null }), (e) => setState({ data: null, loading: false, error: e.message }));
  }, [compId]);
  return state;
}

const medal = (p: number | null) => (p === 1 ? '🥇' : p === 2 ? '🥈' : p === 3 ? '🥉' : p ?? '–');
type Tab = 'schools' | 'events' | 'filter';

function Medals({ s }: { s: { gold: number; silver: number; bronze: number } }) {
  return (
    <span className="inline-flex gap-3 text-sm text-slate-600">
      <span>🥇 {s.gold}</span>
      <span>🥈 {s.silver}</span>
      <span>🥉 {s.bronze}</span>
    </span>
  );
}

export default function Board() {
  const { data, loading, error } = useBoard();
  const [sp, setSp] = useSearchParams();
  const tv = sp.get('tv') === '1';
  const tab = (sp.get('tab') as Tab) ?? 'schools';
  const setTab = (t: Tab) => setSp((p) => { p.set('tab', t); return p; }, { replace: true });

  if (loading) return <div className="p-10 text-center text-2xl">טוען…</div>;
  if (error) return <div className="p-10 text-center text-xl text-red-700">שגיאה בטעינה. נסו לרענן.</div>;
  if (!data) return <div className="p-10 text-center text-2xl">התוצאות יופיעו כאן בקרוב</div>;
  if (data.hidden) return <div className="p-10 text-center text-3xl font-bold">🏆 התוצאות יפורסמו בטקס הסיום</div>;
  if (tv) return <TvMode data={data} />;

  return (
    <div className="mx-auto max-w-4xl px-3 pb-16 pt-3">
      <h1 className="text-2xl font-bold">🏆 {data.compName}</h1>
      <p className="mb-3 text-slate-600">
        {data.scoredEventsDone} מתוך {data.scoredEventsTotal} מקצים הסתיימו
      </p>
      {data.morale && <p className="card mb-3 text-lg font-bold">🎉 גביע המורל: {data.morale}</p>}
      <div className="mb-4 flex gap-2" role="tablist">
        {([['schools', 'לפי בית ספר'], ['events', 'לפי מקצה'], ['filter', 'חיפוש וסינון']] as [Tab, string][]).map(([t, l]) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`flex-1 rounded-lg border-2 px-2 py-2 font-bold ${tab === t ? 'border-brand bg-brand text-white' : 'border-slate-300'}`}>
            {l}
          </button>
        ))}
      </div>
      {tab === 'schools' && <SchoolsTab data={data} />}
      {tab === 'events' && <EventsTab events={data.events} />}
      {tab === 'filter' && <FilterTab data={data} />}
    </div>
  );
}

function SchoolsTab({ data }: { data: PublicPayload }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ol className="space-y-2">
      {data.schools.map((s) => (
        <li key={s.schoolId} className="card">
          <button className="flex w-full items-center gap-3 text-right" onClick={() => setOpen(open === s.schoolId ? null : s.schoolId)}>
            <span className="w-10 text-2xl font-bold">{s.rank <= 3 ? medal(s.rank) : s.rank}</span>
            <span className="flex-1 text-xl font-bold">{s.name}</span>
            <Medals s={s} />
            <span className="w-16 text-left text-2xl font-bold">{s.points}</span>
          </button>
          {open === s.schoolId && (
            <ul className="mt-2 space-y-1 border-t pt-2 text-base">
              {data.events.filter((e) => e.scored !== false).flatMap((e) => e.rows.filter((r) => r.schoolId === s.schoolId && r.place !== null).map((r, i) => (
                <li key={`${e.eventId}-${i}`} className="flex gap-2">
                  <span className="w-8">{medal(r.place)}</span>
                  <span className="flex-1">{e.title}{r.name && ` · ${r.name}`}</span>
                  <span dir="ltr">{r.result}</span>
                </li>
              )))}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}

function EventCard({ e, highlight }: { e: PublicEvent; highlight?: string }) {
  return (
    <div className="card">
      <h3 className="mb-1 text-lg font-bold">{e.title}{e.scored === false && <span className="text-sm font-normal text-slate-500"> (לא מנוקד)</span>}</h3>
      <table className="w-full">
        <tbody>
          {e.rows.map((r, i) => (
            <tr key={i} className={`border-t ${highlight && (r.name + r.school).includes(highlight) ? 'bg-yellow-100' : ''}`}>
              <td className="w-10 py-1 text-center">{e.scored === false ? (r.place ?? '–') : medal(r.place)}</td>
              <td>{r.bib && <span className="text-sm text-slate-500">#{r.bib} </span>}{r.name || r.school}</td>
              <td className="text-sm text-slate-600">{r.name ? r.school : ''}</td>
              <td dir="ltr" className="text-left font-mono">{r.status === 'ok' ? r.result : STATUS_LABEL[r.status]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EventsTab({ events }: { events: PublicEvent[] }) {
  if (!events.length) return <p>עדיין אין מקצים שהסתיימו.</p>;
  return <div className="grid gap-3 sm:grid-cols-2">{events.map((e) => <EventCard key={e.eventId} e={e} />)}</div>;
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
  return (
    <div>
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        <select className="field" value={disc} onChange={(e) => setDisc(e.target.value as Discipline | '')}>
          <option value="">כל התחומים</option>
          {(Object.keys(DISCIPLINES) as Discipline[]).map((d) => <option key={d} value={d}>{DISCIPLINES[d].label}</option>)}
        </select>
        <select className="field" value={grade} onChange={(e) => setGrade(e.target.value ? (Number(e.target.value) as Grade) : '')}>
          <option value="">כל הכיתות</option>
          {([4, 5, 6] as Grade[]).map((g) => <option key={g} value={g}>{GRADE_LABEL[g]}</option>)}
        </select>
        <select className="field" value={gender} onChange={(e) => setGender(e.target.value as Gender | '')}>
          <option value="">בנים ובנות</option>
          {(['boys', 'girls'] as Gender[]).map((g) => <option key={g} value={g}>{GENDER_LABEL[g]}</option>)}
        </select>
        <select className="field" value={school} onChange={(e) => setSchool(e.target.value)}>
          <option value="">כל בתי הספר</option>
          {data.schools.map((s) => <option key={s.schoolId} value={s.schoolId}>{s.name}</option>)}
        </select>
        <input className="field col-span-2 sm:col-span-1" placeholder="שם או מספר חזה" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {list.length ? <div className="grid gap-3 sm:grid-cols-2">{list.map((e) => <EventCard key={e.eventId} e={e} highlight={q.trim()} />)}</div> : <p>אין תוצאות לסינון הזה.</p>}
    </div>
  );
}

function TvMode({ data }: { data: PublicPayload }) {
  const [page, setPage] = useState(0);
  const recent = data.events.filter((e) => e.scored !== false).reverse().slice(0, 4);
  useEffect(() => {
    const t = window.setInterval(() => setPage((p) => (p + 1) % 2), 15_000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className="min-h-dvh bg-brand p-8 text-white">
      <h1 className="mb-6 text-5xl font-bold">🏆 {data.compName}</h1>
      {data.morale && <p className="mb-4 text-3xl font-bold">🎉 גביע המורל: {data.morale}</p>}
      {page === 0 || !recent.length ? (
        <ol className="space-y-3 text-4xl">
          {data.schools.slice(0, 10).map((s) => (
            <li key={s.schoolId} className="flex items-center gap-6 rounded-xl bg-white/10 px-6 py-3">
              <span className="w-16">{s.rank <= 3 ? medal(s.rank) : s.rank}</span>
              <span className="flex-1 font-bold">{s.name}</span>
              <span className="text-3xl opacity-80"><Medals s={s} /></span>
              <span className="w-24 text-left font-bold">{s.points}</span>
            </li>
          ))}
        </ol>
      ) : (
        <div className="grid grid-cols-2 gap-6 text-3xl">
          {recent.map((e) => (
            <div key={e.eventId} className="rounded-xl bg-white/10 p-5">
              <h2 className="mb-3 font-bold">{e.title}</h2>
              {e.rows.filter((r) => r.place !== null && r.place <= 3).map((r, i) => (
                <div key={i} className="flex gap-3">
                  <span>{medal(r.place)}</span>
                  <span className="flex-1">{r.name || r.school}</span>
                  <span className="opacity-80">{r.name ? r.school : ''}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      <p className="mt-6 text-2xl opacity-80">{data.scoredEventsDone} / {data.scoredEventsTotal} מקצים הסתיימו</p>
    </div>
  );
}

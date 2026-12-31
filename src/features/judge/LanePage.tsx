/**
 * "My lane": a timer with a stopwatch picks a lane and types one runner's time at a time.
 * Several phones write the same event in parallel; each write touches only its runner's result.
 */
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { eventTitle, usesMinutes } from '../../data/disciplines';
import { entryLabel, formatResult, STATUS_LABEL } from '../../domain/format';
import { parseSprintTime, parseTimeParts } from '../../domain/parse';
import type { CompEvent, Entry, Station } from '../../domain/types';
import { rowOwner, setEventStatus, useEvents, writeEntry } from '../../firebase/db';
import { ErrorBox, Loading, Page } from '../../components/ui';
import { NotOnPhone, useJudgeCtx } from './JudgePages';

const KEY = 'athletics.myLane';

interface Run {
  key: string;
  event: CompEvent;
  entryId: string;
  entry: Entry;
}

function runsOfLane(events: CompEvent[], lane: number): Run[] {
  return [...events]
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt) || a.order - b.order)
    .flatMap((event) =>
      Object.entries(event.entries)
        .filter(([, e]) => e.lane === lane)
        .sort(([, a], [, b]) => (a.heat ?? 0) - (b.heat ?? 0))
        .map(([entryId, entry]) => ({ key: `${event.id}/${entryId}`, event, entryId, entry })),
    );
}

const isOpen = (r: Run) => r.entry.result === null && r.entry.status === 'ok' && r.event.status !== 'locked' && r.event.status !== 'submitted';

export function LanePage() {
  const { comp, schools, actor } = useJudgeCtx();
  const [sp] = useSearchParams();
  const station: Station = sp.get('s') === 'relay' ? 'relay' : 'run60';
  const events = useEvents(comp.id, station);
  const [lane, setLane] = useState(() => Number(localStorage.getItem(KEY)) || 0);
  const [picked, setPicked] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const runs = useMemo(() => runsOfLane(events.data, lane), [events.data, lane]);

  const chooseLane = (n: number) => {
    localStorage.setItem(KEY, String(n));
    setLane(n);
    setPicked(null);
    setSaved(null);
  };

  // `picked` holds the runner on screen so that other phones' updates never swap it under the timer
  const run = runs.find((r) => r.key === picked) ?? runs.find(isOpen) ?? runs[runs.length - 1];
  const index = run ? runs.indexOf(run) : -1;
  const show = (key: string) => {
    setPicked(key);
    setSaved(null);
  };

  return (
    <Page title="המסלול שלי" back={`/judge?s=${station}`}>
      <div className="mb-3 grid grid-cols-8 gap-1">
        {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
          <button key={n} className={`rounded-lg border-2 py-2 text-xl font-bold ${lane === n ? 'border-brand bg-brand text-white' : 'border-slate-300'}`} onClick={() => chooseLane(n)}>
            {n}
          </button>
        ))}
      </div>
      {events.error && <ErrorBox>אין גישה. ייתכן שהקוד הוחלף.</ErrorBox>}
      {events.loading ? (
        <Loading />
      ) : !events.data.length && events.fromCache ? (
        <NotOnPhone />
      ) : !lane ? (
        <p>בחרו את מספר המסלול שאתם מודדים.</p>
      ) : !run ? (
        <p>עדיין אין רצים רשומים במסלול {lane}. רשימות הזינוק מוזנות מהמטה, או מתוך המקצה עצמו.</p>
      ) : (
        <>
          <select className="field mb-3" value={run.key} onChange={(e) => show(e.target.value)}>
            {runs.map((r) => (
              <option key={r.key} value={r.key}>
                {`${r.entry.result !== null ? '✔ ' : ''}${eventTitle(r.event)}${r.entry.heat ? ` · מקצה ${r.entry.heat}` : ''}`}
              </option>
            ))}
          </select>
          {saveError && <ErrorBox>{saveError}</ErrorBox>}
          {saved && !saveError && <div className="mb-3 rounded-lg border-2 border-green-600 bg-green-50 p-2 font-semibold text-green-900">✔ נרשם: {saved}</div>}
          <TimeCard
            // another child on this row: a time typed for the previous one must not stay
            key={`${run.key}/${rowOwner(run.entry)}`}
            focus={!!saved}
            run={run}
            school={schools.find((s) => s.id === run.entry.schoolId)?.name ?? '?'}
            onFocus={() => picked !== run.key && setPicked(run.key)}
            onSave={(result, status) => {
              const { event, entryId, entry } = run;
              const who = entry.bib ? entryLabel(entry) : (schools.find((s) => s.id === entry.schoolId)?.name ?? entryLabel(entry));
              if (event.status === 'scheduled') setEventStatus(comp.id, event.id, 'open', actor).catch(() => {});
              writeEntry(comp.id, event.id, entryId, status ? { status, result: null } : { result, status: 'ok' }, actor, {
                before: entry, label: `${who} – ${eventTitle(event)}`, clearTiebreak: !!entry.tiebreak,
              }).catch(() => setSaveError(`לא נשמר: ${who}. בדקו את החיבור או פנו למטה.`));
              setSaveError(null);
              setSaved(`${who} – ${status ? STATUS_LABEL[status] : formatResult('time', result)}`);
              setPicked(runs.slice(index + 1).find(isOpen)?.key ?? run.key);
            }}
          />
          <div className="mt-3 flex justify-between gap-2">
            <button className="btn-ghost" disabled={index <= 0} onClick={() => show(runs[index - 1].key)}>→ הקודם</button>
            <button className="btn-ghost" disabled={index >= runs.length - 1} onClick={() => show(runs[index + 1].key)}>הבא ←</button>
          </div>
        </>
      )}
    </Page>
  );
}

function TimeCard({ run, school, onSave, onFocus, focus }: {
  run: Run; school: string; focus: boolean; onSave: (result: number | null, status?: 'DNS' | 'DNF' | 'DQ') => void; onFocus: () => void;
}) {
  const minutes = usesMinutes(run.event);
  const [min, setMin] = useState('');
  const [sec, setSec] = useState('');
  const [error, setError] = useState<string | null>(null);
  const locked = run.event.status === 'locked' || run.event.status === 'submitted';

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = minutes ? parseTimeParts(min, sec) : parseSprintTime(sec);
    if (!r.ok) return setError(r.error);
    if (run.entry.result !== null && !window.confirm(`כבר רשום ${formatResult('time', run.entry.result)}. להחליף ל-${formatResult('time', r.value)}?`)) return;
    setError(null);
    onSave(r.value);
  };

  return (
    <form className="card space-y-3 text-center" onSubmit={submit} onFocus={onFocus}>
      <div className="text-slate-600">{eventTitle(run.event)}{run.entry.heat ? ` · מקצה ${run.entry.heat}` : ''}</div>
      {run.entry.bib && <div className="text-6xl font-bold leading-none text-brand tabular-nums">{run.entry.bib}</div>}
      <div className="text-2xl font-bold">{run.entry.name || school}</div>
      {run.entry.name && <div className="text-lg">{school}</div>}
      {run.entry.result !== null && <div className="font-semibold text-green-800">רשום: {formatResult('time', run.entry.result)}</div>}
      {run.entry.status !== 'ok' && <div className="font-semibold text-amber-800">{STATUS_LABEL[run.entry.status]}</div>}
      <div className="flex items-center justify-center gap-1" dir="ltr">
        {minutes && (
          <>
            <input className="field w-20 text-center text-3xl" inputMode="numeric" placeholder="1" aria-label="דקות" autoFocus={focus} value={min} onChange={(e) => setMin(e.target.value)} disabled={locked} />
            <span className="text-3xl font-bold">:</span>
          </>
        )}
        <input className="field w-40 text-center text-3xl" inputMode="decimal" placeholder={minutes ? '05.32' : '9.85'} aria-label="שניות" autoFocus={focus && !minutes} enterKeyHint="done" value={sec} onChange={(e) => setSec(e.target.value)} disabled={locked} />
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      {locked && <ErrorBox>{run.event.status === 'locked' ? 'המקצה נעול. לתיקון יש לפנות למנהל.' : 'המקצה הסתיים. לתיקון פותחים אותו מחדש במסך של המקצה.'}</ErrorBox>}
      <button className="btn-primary min-h-16 w-full text-xl" disabled={locked || !sec.trim()}>שמור והבא</button>
      <div className="flex gap-2">
        {(['DNS', 'DNF', 'DQ'] as const).map((s) => (
          <button key={s} type="button" className="btn-ghost flex-1 text-sm" disabled={locked} onClick={() => window.confirm(`לסמן "${STATUS_LABEL[s]}"?`) && onSave(null, s)}>
            {STATUS_LABEL[s]}
          </button>
        ))}
      </div>
    </form>
  );
}

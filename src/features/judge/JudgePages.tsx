import { Link, Navigate, Outlet, useOutletContext, useParams, useSearchParams } from 'react-router';
import { useMemo } from 'react';
import { eventTitle, STATION_ORDER, STATIONS } from '../../data/disciplines';
import type { CompEvent, Competition, School, Station } from '../../domain/types';
import { useUser } from '../../firebase/auth';
import { paths, useCompetition, useDocData, useEvents, useSchools, type Actor } from '../../firebase/db';
import { ErrorBox, Loading, Page, StatusChip } from '../../components/ui';
import { InAppBrowserBanner, OutboxBanner, SyncBadge } from '../../components/SyncStatus';
import { EventEntry } from './EventEntry';

interface JudgeDoc {
  name: string;
  compId: string;
  blocked: boolean;
}

export interface JudgeCtx {
  comp: Competition;
  events: CompEvent[];
  schools: School[];
  actor: Actor;
}

export function useJudgeCtx() {
  return useOutletContext<JudgeCtx>();
}

/** Requires a joined judge; loads competition data once for all judge pages. */
export function JudgeLayout() {
  const user = useUser();
  const judge = useDocData<JudgeDoc>(user ? paths.judge(user.uid) : null, (_id, d) => d as JudgeDoc);
  const compId = judge.data?.compId ?? null;
  const comp = useCompetition(compId);
  const events = useEvents(compId);
  const schools = useSchools(compId);

  if (user === undefined || (user && judge.loading)) return <Loading />;
  if (!user || !judge.data) return <Navigate to="/join" replace />;
  if (judge.data.blocked) return <Page title="הגישה נחסמה"><ErrorBox>המנהל חסם את הגישה. פנה למטה.</ErrorBox></Page>;
  if (comp.error || events.error) {
    return (
      <Page title="אין גישה">
        <ErrorBox>
          ייתכן שהקוד הוחלף. סרוק שוב את ה-QR או <Link className="underline" to="/join">הצטרף מחדש</Link>.
        </ErrorBox>
      </Page>
    );
  }
  if (comp.loading || !comp.data) return <Loading />;

  const ctx: JudgeCtx = { comp: comp.data, events: events.data, schools: schools.data, actor: { uid: user.uid, name: judge.data.name } };
  return (
    <>
      <div className="no-print sticky top-0 z-10 flex items-center justify-between gap-2 border-b-2 border-slate-200 bg-white px-3 py-2">
        <Link to="/judge" className="font-bold text-brand">
          🏃 {judge.data.name}
        </Link>
        <SyncBadge />
      </div>
      <div className="mx-auto max-w-3xl px-3">
        <InAppBrowserBanner />
        <OutboxBanner />
      </div>
      <Outlet context={ctx} />
    </>
  );
}

export function StationPicker() {
  const { events } = useJudgeCtx();
  const [sp] = useSearchParams();
  const station = (sp.get('s') as Station | null) ?? null;
  if (station) return <StationEvents station={station} events={events} />;
  return (
    <Page title="בחר תחנה">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {STATION_ORDER.map((s) => {
          const evs = events.filter((e) => e.station === s);
          const done = evs.filter((e) => e.status === 'submitted' || e.status === 'locked').length;
          return (
            <Link key={s} to={`/judge?s=${s}`} className="card flex items-center justify-between text-xl font-bold active:bg-brand-soft">
              <span>{STATIONS[s]}</span>
              <span className="text-base font-normal text-slate-600">
                {done}/{evs.length}
              </span>
            </Link>
          );
        })}
      </div>
    </Page>
  );
}

function StationEvents({ station, events }: { station: Station; events: CompEvent[] }) {
  const list = useMemo(() => events.filter((e) => e.station === station).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt) || a.order - b.order), [events, station]);
  const next = list.find((e) => e.status === 'scheduled' || e.status === 'open');
  return (
    <Page title={STATIONS[station]} back="/judge">
      <ul className="space-y-2">
        {list.map((e) => (
          <li key={e.id}>
            <Link to={`/judge/event/${e.id}`} className={`card flex items-center gap-3 active:bg-brand-soft ${next?.id === e.id ? 'border-brand ring-2 ring-brand' : ''}`}>
              <span className="w-14 text-lg font-bold">{e.scheduledAt}</span>
              <span className="flex-1 text-lg">{eventTitle(e)}</span>
              <span className="text-sm text-slate-500">{Object.keys(e.entries).length}</span>
              <StatusChip status={e.status} />
            </Link>
          </li>
        ))}
      </ul>
    </Page>
  );
}

export function JudgeEventPage() {
  const { id } = useParams();
  const { comp, events, schools, actor } = useJudgeCtx();
  const event = events.find((e) => e.id === id);
  if (!event) return <Loading />;
  return (
    <Page title={eventTitle(event)} back={`/judge?s=${event.station}`}>
      <EventEntry comp={comp} event={event} allEvents={events} schools={schools} actor={actor} isAdmin={false} />
    </Page>
  );
}

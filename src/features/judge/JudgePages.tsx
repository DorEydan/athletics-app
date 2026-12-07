import { Link, Navigate, Outlet, useOutletContext, useParams, useSearchParams } from 'react-router';
import { useMemo } from 'react';
import { eventTitle, STATION_ORDER, STATIONS } from '../../data/disciplines';
import type { Competition, School, Station } from '../../domain/types';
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
  const schools = useSchools(compId);

  if (user === undefined || (user && judge.loading)) return <Loading />;
  if (!user || !judge.data) return <Navigate to="/join" replace />;
  if (judge.data.blocked) return <Page title="הגישה נחסמה"><ErrorBox>המנהל חסם את הגישה. פנה למטה.</ErrorBox></Page>;
  if (comp.error) {
    return (
      <Page title="אין גישה">
        <ErrorBox>
          ייתכן שהקוד הוחלף. <Link className="underline" to="/join">הצטרפו מחדש</Link> עם הקוד החדש.
        </ErrorBox>
      </Page>
    );
  }
  if (comp.loading || !comp.data) return <Loading />;

  const ctx: JudgeCtx = { comp: comp.data, schools: schools.data, actor: { uid: user.uid, name: judge.data.name } };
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

/** Station list is static, so choosing a station reads nothing. */
export function StationPicker() {
  const [sp] = useSearchParams();
  const station = (sp.get('s') as Station | null) ?? null;
  if (station && STATION_ORDER.includes(station)) return <StationEvents station={station} />;
  return (
    <Page title="בחר תחנה">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {STATION_ORDER.map((s) => (
          <Link key={s} to={`/judge?s=${s}`} className="card text-xl font-bold active:bg-brand-soft">
            {STATIONS[s]}
          </Link>
        ))}
      </div>
    </Page>
  );
}

function StationEvents({ station }: { station: Station }) {
  const { comp } = useJudgeCtx();
  const events = useEvents(comp.id, station);
  const list = useMemo(() => [...events.data].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt) || a.order - b.order), [events.data]);
  const next = list.find((e) => e.status === 'scheduled' || e.status === 'open');
  return (
    <Page title={STATIONS[station]} back="/judge">
      {events.error && <NoAccess />}
      {station === 'track' && (
        <Link to="/judge/lane" className="btn-primary mb-3 min-h-14 w-full text-xl">
          ⏱ המסלול שלי (מדידת זמן לרץ אחד)
        </Link>
      )}
      {events.loading && <Loading />}
      <ul className="space-y-2">
        {list.map((e) => (
          <li key={e.id}>
            <Link to={`/judge/event/${e.id}?s=${station}`} className={`card flex items-center gap-3 active:bg-brand-soft ${next?.id === e.id ? 'border-brand ring-2 ring-brand' : ''}`}>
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

function NoAccess() {
  return (
    <ErrorBox>
      אין גישה לנתונים. ייתכן שהקוד הוחלף. <Link className="underline" to="/join">הצטרפו מחדש</Link>.
    </ErrorBox>
  );
}

export function JudgeEventPage() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const { comp, schools, actor } = useJudgeCtx();
  // the station keeps the heats and their final loaded together
  const events = useEvents(comp.id, sp.get('s') as Station | null);
  const event = events.data.find((e) => e.id === id);
  if (events.error) return <Page title="אין גישה"><NoAccess /></Page>;
  if (!event) return <Loading />;
  return (
    <Page title={eventTitle(event)} back={`/judge?s=${event.station}`}>
      <EventEntry key={event.id} comp={comp} event={event} allEvents={events.data} schools={schools} actor={actor} isAdmin={false} />
    </Page>
  );
}

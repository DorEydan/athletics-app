import { Link, Navigate, Outlet, useOutletContext, useParams, useSearchParams } from 'react-router';
import { useEffect, useMemo, useState } from 'react';
import { eventTitle, LANE_STATIONS, STATION_ORDER, STATIONS } from '../../data/disciplines';
import { rosterIndex, type RosterIndex } from '../../domain/roster';
import type { SportsByBib } from '../../domain/sports';
import type { Competition, School, Station } from '../../domain/types';
import { useUser } from '../../firebase/auth';
import { paths, preloadEvents, USAGE_ID, useCompetition, useDocData, useEvents, useRosters, useSchools, type Actor } from '../../firebase/db';
import { ErrorBox, Loading, Page, StatusChip, WarnBox } from '../../components/ui';
import { InAppBrowserBanner, OutboxBanner, SyncBadge } from '../../components/SyncStatus';
import { useCleared } from './cleared';
import { EventEntry } from './EventEntry';

interface JudgeDoc {
  name: string;
  compId: string;
  blocked: boolean;
}

export interface JudgeCtx {
  comp: Competition;
  schools: School[];
  roster: RosterIndex;
  /** From HQ: the counted sports of every bib. A judge's phone holds only its own station. */
  usage: SportsByBib;
  /** Still waiting for the first answer about the roster. */
  rosterLoading: boolean;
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
  const rosters = useRosters(compId);
  const roster = useMemo(() => rosterIndex(rosters.data), [rosters.data]);
  const usage = useMemo<SportsByBib>(() => new Map(Object.entries(rosters.data.find((r) => r.id === USAGE_ID)?.sports ?? {})), [rosters.data]);

  if (user === undefined || (user && judge.loading)) return <Loading />;
  if (!user || !judge.data) return <Navigate to="/join" replace />;
  if (judge.data.blocked) return <Page title="הגישה נחסמה"><OutboxBanner waiting /><ErrorBox>המנהל חסם את הגישה. פנה למטה.</ErrorBox></Page>;
  if (comp.error) {
    return (
      <Page title="אין גישה">
        <OutboxBanner waiting />
        <ErrorBox>
          ייתכן שהקוד הוחלף. <Link className="underline" to="/join">הצטרפו מחדש</Link> עם הקוד החדש.
        </ErrorBox>
      </Page>
    );
  }
  if (comp.loading || !comp.data) return <Loading />;

  const ctx: JudgeCtx = { comp: comp.data, schools: schools.data, roster, usage, rosterLoading: rosters.loading || (rosters.fromCache && !rosters.data.some((r) => r.id !== USAGE_ID)), actor: { uid: user.uid, name: judge.data.name } };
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

/** Set once all its events were read on this phone since the page was opened. */
let preloaded: { compId: string; at: number } | null = null;
/** Finals and start lists are made during the day: read again when the judge comes back to the list after this long. */
const PRELOAD_AGAIN_MS = 30 * 60_000;
const isPreloaded = (compId: string) => preloaded?.compId === compId && Date.now() - preloaded.at < PRELOAD_AGAIN_MS;

function usePreload(compId: string): 'loading' | 'ready' | 'failed' {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>(isPreloaded(compId) ? 'ready' : 'loading');
  useEffect(() => {
    if (isPreloaded(compId)) return setState('ready');
    let current = true;
    const load = () => {
      setState('loading');
      preloadEvents(compId).then(() => {
        preloaded = { compId, at: Date.now() };
        if (current) setState('ready');
      }, () => current && setState('failed'));
    };
    load();
    window.addEventListener('online', load);
    return () => {
      current = false;
      window.removeEventListener('online', load);
    };
  }, [compId]);
  return state;
}

/** An empty answer from the cache is not an empty station. */
export function NotOnPhone() {
  return <WarnBox>התחנה הזאת עוד לא נטענה בטלפון, ואין עכשיו קליטה. התקרבו למקום עם קליטה וחכו שהרשימה תופיע. עד אז רשמו על טופס הנייר.</WarnBox>;
}

/** Station list is static, so choosing a station reads nothing. */
export function StationPicker() {
  const [sp] = useSearchParams();
  const station = (sp.get('s') as Station | null) ?? null;
  if (station && STATION_ORDER.includes(station)) return <StationEvents station={station} />;
  return (
    <Page title="בחר תחנה">
      <RosterStatus />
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

/** Before walking to the station: is the whole list of athletes on this phone? */
function RosterStatus() {
  const { comp, schools, roster, rosterLoading } = useJudgeCtx();
  const events = usePreload(comp.id);
  if (events === 'failed') return <p role="status" className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-amber-950">אין קליטה. תחנות שכבר נפתחו בטלפון הזה ימשיכו לעבוד.</p>;
  if (rosterLoading || events === 'loading') return <p role="status" className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-amber-950">טוען את המקצים ואת רשימת המתחרים. חכו במקום עם קליטה עד שהם ייטענו.</p>;
  const withList = new Set([...roster.values()].map((h) => h.schoolId)).size;
  if (!roster.size) return <p className="mb-3 rounded-lg bg-slate-100 px-3 py-2">✔ המקצים בטלפון. אין עדיין רשימת מתחרים. אפשר לעבוד, ולהקליד שם ובית ספר ביד.</p>;
  return <p role="status" className="mb-3 rounded-lg bg-green-50 px-3 py-2 text-green-900">✔ המקצים ורשימת המתחרים בטלפון: {roster.size} ילדים, {withList} מתוך {schools.length} בתי ספר.</p>;
}

function StationEvents({ station }: { station: Station }) {
  const { comp } = useJudgeCtx();
  const events = useEvents(comp.id, station);
  const list = useMemo(() => [...events.data].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt) || a.order - b.order), [events.data]);
  const { clearedIn, clear, show } = useCleared(comp.id);
  const onPage = list.map((e) => ({ eventId: e.id, ids: Object.keys(e.entries) })).filter((x) => x.ids.length);
  const hiddenCount = list.reduce((n, e) => n + clearedIn(e).length, 0);
  const visible = onPage.reduce((n, x) => n + x.ids.length, 0) - hiddenCount;
  const next = list.find((e) => e.status === 'scheduled' || e.status === 'open');
  return (
    <Page title={STATIONS[station]} back="/judge">
      {events.error && <NoAccess />}
      {LANE_STATIONS.includes(station) && (
        <Link to={`/judge/lane?s=${station}`} className="btn-primary mb-3 min-h-14 w-full text-xl">
          ⏱ המסלול שלי (מודדים מסלול אחד)
        </Link>
      )}
      {events.loading && <Loading />}
      {!events.loading && !list.length && (events.fromCache ? <NotOnPhone /> : !events.error && <p>אין מקצים בתחנה הזאת.</p>)}
      <ul className="space-y-2">
        {list.map((e) => (
          <li key={e.id}>
            <Link to={`/judge/event/${e.id}?s=${station}`} className={`card flex items-center gap-3 active:bg-brand-soft ${next?.id === e.id ? 'border-brand ring-2 ring-brand' : ''}`}>
              <span className="w-14 text-lg font-bold">{e.scheduledAt}</span>
              <span className="flex-1 text-lg">{eventTitle(e)}</span>
              <span className="text-sm text-slate-500">{Object.keys(e.entries).length - clearedIn(e).length}</span>
              <StatusChip status={e.status} />
            </Link>
          </li>
        ))}
      </ul>
      {hiddenCount > 0 && (
        <div role="status" className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-100 px-3 py-2">
          <span><b>{hiddenCount} רשומים</b> לא מוצגים בטלפון הזה. הכול שמור במערכת.</span>
          <button type="button" className="btn-secondary min-h-11 text-base" onClick={() => show(list.map((e) => e.id))}>הצג שוב</button>
        </div>
      )}
      {visible > 0 && (
        <div className="mt-8 border-t border-slate-300 pt-4">
          <button type="button" className="btn min-h-12 w-full border-2 border-slate-300 text-base text-slate-800 active:bg-slate-100" onClick={() => clear(onPage)}>
            נקה את כל התחנה
          </button>
          <p className="mt-1 text-center text-slate-600">מנקה את הרשומים מהעמודים של כל המקצים כאן, רק בטלפון הזה. התוצאות נשארות שמורות במערכת, ואפשר להציג אותן שוב.</p>
        </div>
      )}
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
  const { comp, schools, roster, usage, actor } = useJudgeCtx();
  // the station keeps the heats and their final loaded together
  const events = useEvents(comp.id, sp.get('s') as Station | null);
  const event = events.data.find((e) => e.id === id);
  if (events.error) return <Page title="אין גישה"><NoAccess /></Page>;
  if (events.loading) return <Loading />;
  if (!event) {
    return (
      <Page title="המקצה לא נמצא" back="/judge">
        {events.fromCache ? <NotOnPhone /> : <WarnBox>המקצה הזה לא נמצא בתחנה. ייתכן שהוא הועבר לתחנה אחרת. <Link className="underline" to="/judge">לבחירת תחנה</Link></WarnBox>}
      </Page>
    );
  }
  return (
    <Page title={eventTitle(event)} back={`/judge?s=${event.station}`}>
      <EventEntry key={event.id} comp={comp} event={event} allEvents={events.data} schools={schools} roster={roster} usage={usage} actor={actor} isAdmin={false} />
    </Page>
  );
}

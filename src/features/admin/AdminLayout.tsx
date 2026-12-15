import { NavLink, Outlet, useOutletContext } from 'react-router';
import type { User } from 'firebase/auth';
import { reviewQueue, type ReviewItem } from '../../domain/review';
import { rosterIndex, type RosterIndex } from '../../domain/roster';
import { sportsByBib, type SportsByBib } from '../../domain/sports';
import type { CompEvent, Competition, School } from '../../domain/types';
import { isAdminUser, logOut, signInOwner, useUser } from '../../firebase/auth';
import { USE_EMULATORS } from '../../firebase/init';
import { useActiveCompId, useCompetition, useEvents, useRosters, useSchools, type Actor } from '../../firebase/db';
import { ErrorBox, Loading, Page } from '../../components/ui';
import { OutboxBanner, SyncBadge } from '../../components/SyncStatus';
import { usePublisher, type PublisherState } from './Publisher';
import { useMemo, useState } from 'react';

export interface AdminCtx {
  compId: string | null;
  comp: Competition | null;
  events: CompEvent[];
  schools: School[];
  roster: RosterIndex;
  /** Counted sports of every bib, from all events. */
  usage: SportsByBib;
  review: ReviewItem[];
  actor: Actor;
  publisher: PublisherState;
  user: User;
}

export function useAdminCtx() {
  return useOutletContext<AdminCtx>();
}

const NAV: [string, string][] = [
  ['/admin', 'מטה'],
  ['/admin/setup', 'הגדרות'],
  ['/admin/athletes', 'מתחרים'],
  ['/admin/review', 'לבדיקה'],
  ['/admin/judges', 'שופטים'],
  ['/admin/log', 'יומן'],
  ['/admin/ceremony', 'טקס'],
  ['/admin/export', 'ייצוא'],
  ['/admin/manage', 'תחרויות'],
];

export default function AdminLayout() {
  const user = useUser();
  if (user === undefined) return <Loading />;
  if (!isAdminUser(user)) return <AdminSignIn user={user} />;
  return <AdminShell user={user!} />;
}

function AdminShell({ user }: { user: User }) {
  const active = useActiveCompId();
  const compId = active.data;
  const comp = useCompetition(compId);
  const events = useEvents(compId);
  const schools = useSchools(compId);
  const rosters = useRosters(compId);
  const roster = useMemo(() => rosterIndex(rosters.data), [rosters.data]);
  const usage = useMemo(() => sportsByBib(events.data), [events.data]);
  const review = useMemo(() => reviewQueue(events.data, roster, comp.data?.sportsExceptions), [events.data, roster, comp.data?.sportsExceptions]);
  const publisher = usePublisher(compId, comp, events, schools, usage);

  if (active.loading) return <Loading />;
  const ctx: AdminCtx = {
    compId, comp: comp.data, events: events.data, schools: schools.data, roster, usage, review,
    actor: { uid: user.uid, name: 'מנהל' }, publisher, user,
  };

  return (
    <>
      <div className="no-print sticky top-0 z-10 border-b-2 border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-3 py-2">
          <span className="font-bold text-brand">🏆 {comp.data?.name ?? 'אין תחרות פעילה'}</span>
          <nav className="flex flex-1 flex-wrap gap-1">
            {NAV.map(([to, label]) => (
              <NavLink key={to} to={to} end className={({ isActive }) => `rounded-lg px-3 py-1 font-semibold ${isActive ? 'bg-brand text-white' : 'text-slate-700'}`}>
                {label}{to === '/admin/review' && review.length > 0 && ` (${review.length})`}
              </NavLink>
            ))}
          </nav>
          <label className={`flex items-center gap-2 rounded-full border-2 px-3 py-1 text-sm font-bold ${publisher.live ? 'border-green-600 bg-green-50 text-green-900' : 'border-slate-300'}`}>
            <input type="checkbox" checked={publisher.live} onChange={(e) => publisher.setLive(e.target.checked)} />
            פרסום חי מהמחשב הזה
          </label>
          <SyncBadge />
          <button className="btn-ghost min-h-9 text-sm" onClick={() => void logOut()}>
            יציאה
          </button>
        </div>
      </div>
      <div className="mx-auto max-w-6xl px-3">
        <OutboxBanner />
        {(comp.error || events.error) && <ErrorBox>שגיאת הרשאה: {comp.error || events.error}. ודאו שמזהה החשבון ({user.uid}) מופיע ב-firestore.rules (scripts/set-owners.mjs).</ErrorBox>}
      </div>
      <Outlet context={ctx} />
    </>
  );
}

function AdminSignIn({ user }: { user: User | null }) {
  const [password, setPassword] = useState('');
  const [backup, setBackup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await signInOwner(password, backup);
    } catch (err) {
      const code = (err as { code?: string }).code ?? '';
      setError(
        code === 'auth/too-many-requests' ? 'יותר מדי ניסיונות. המתינו כמה דקות או השתמשו בחשבון הרזרבי.'
        : code === 'auth/network-request-failed' ? 'אין רשת'
        : 'הסיסמה שגויה',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page title="כניסת מנהל" back="/">
      <form className="card space-y-4" onSubmit={signIn}>
        {user?.isAnonymous && <p>המכשיר הזה מחובר כשופט. כניסת מנהל תחליף את החיבור.</p>}
        <label className="block">
          <span className="mb-1 block">סיסמת מנהל</span>
          <input type="password" className="field" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={backup} onChange={(e) => setBackup(e.target.checked)} />
          חשבון רזרבי
        </label>
        <button className="btn-primary w-full" disabled={busy || !password}>
          {busy ? 'מתחבר…' : 'כניסה'}
        </button>
        {USE_EMULATORS && <p className="text-sm text-slate-600">מצב פיתוח (Emulator): הסיסמה נמצאת ב-scripts/emulator-owner.mjs</p>}
        {error && <ErrorBox>{error}</ErrorBox>}
      </form>
    </Page>
  );
}

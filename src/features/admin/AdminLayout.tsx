import { NavLink, Outlet, useOutletContext } from 'react-router';
import type { User } from 'firebase/auth';
import type { CompEvent, Competition, School } from '../../domain/types';
import { isAdminUser, logOut, signInAdmin, useUser } from '../../firebase/auth';
import { ADMIN_EMAILS, USE_EMULATORS } from '../../firebase/init';
import { useActiveCompId, useCompetition, useEvents, useSchools, type Actor } from '../../firebase/db';
import { ErrorBox, Loading, Page } from '../../components/ui';
import { OutboxBanner, SyncBadge } from '../../components/SyncStatus';
import { usePublisher, type PublisherState } from './Publisher';
import { useState } from 'react';
import { GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { getFbAuth } from '../../firebase/auth';

export interface AdminCtx {
  compId: string | null;
  comp: Competition | null;
  events: CompEvent[];
  schools: School[];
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
  ['/admin/judges', 'משגיחים'],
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
  const publisher = usePublisher(compId, comp, events, schools);

  if (active.loading) return <Loading />;
  const ctx: AdminCtx = {
    compId, comp: comp.data, events: events.data, schools: schools.data,
    actor: { uid: user.uid, name: user.displayName || user.email || 'מנהל' }, publisher, user,
  };

  return (
    <>
      <div className="no-print sticky top-0 z-10 border-b-2 border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-3 py-2">
          <span className="font-bold text-brand">🏆 {comp.data?.name ?? 'אין תחרות פעילה'}</span>
          <nav className="flex flex-1 flex-wrap gap-1">
            {NAV.map(([to, label]) => (
              <NavLink key={to} to={to} end className={({ isActive }) => `rounded-lg px-3 py-1 font-semibold ${isActive ? 'bg-brand text-white' : 'text-slate-700'}`}>
                {label}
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
        {(comp.error || events.error) && <ErrorBox>שגיאת הרשאה: {comp.error || events.error}. ודא שהכתובת {user.email} מופיעה ב-firestore.rules.</ErrorBox>}
      </div>
      <Outlet context={ctx} />
    </>
  );
}

function AdminSignIn({ user }: { user: User | null }) {
  const [error, setError] = useState<string | null>(null);
  const signIn = async () => {
    setError(null);
    try {
      if (USE_EMULATORS) {
        // Auth emulator: fake Google account with the first admin email
        const email = ADMIN_EMAILS[0] ?? 'admin@example.com';
        const cred = GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true }));
        await signInWithCredential(getFbAuth(), cred);
      } else await signInAdmin();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Page title="כניסת מנהל" back="/">
      <div className="card space-y-4">
        {user && !user.isAnonymous && <ErrorBox>החשבון {user.email} אינו מורשה כמנהל.</ErrorBox>}
        {user?.isAnonymous && <p>אתה מחובר כמשגיח במכשיר הזה. כניסת מנהל תחליף את החיבור.</p>}
        <button className="btn-primary w-full" onClick={signIn}>
          כניסה עם Google
        </button>
        {USE_EMULATORS && <p className="text-sm text-slate-600">מצב פיתוח (Emulator): כניסה כ-{ADMIN_EMAILS[0] ?? 'admin@example.com'}</p>}
        {error && <ErrorBox>{error}</ErrorBox>}
      </div>
    </Page>
  );
}

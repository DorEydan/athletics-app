import { lazy, Suspense } from 'react';
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router';
import { Loading } from './components/ui';
import { UpdatePrompt } from './components/UpdatePrompt';

const Board = lazy(() => import('./features/board/Board'));
const Join = lazy(() => import('./features/join/Join'));
const JudgeRoutes = lazy(() => import('./features/judge/routes'));
const AdminRoutes = lazy(() => import('./features/admin/routes'));

function Home() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
      <h1 className="mb-4 text-center text-3xl font-bold">🏃 אליפות אתלטיקה קלה</h1>
      <Link to="/board" className="btn-primary min-h-16 text-xl">
        🏆 לוח תוצאות
      </Link>
      <Link to="/judge" className="btn-secondary min-h-16 text-xl">
        📝 כניסת משגיח
      </Link>
      <Link to="/admin" className="btn-ghost">
        ניהול
      </Link>
    </div>
  );
}

/** Offline service worker only for judges/admins, not for parents on the public board (saves bandwidth). */
function SwForAppUsers() {
  const { pathname } = useLocation();
  return pathname.startsWith('/board') ? null : <UpdatePrompt />;
}

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/board" element={<Board />} />
          <Route path="/join" element={<Join />} />
          <Route path="/judge/*" element={<JudgeRoutes />} />
          <Route path="/admin/*" element={<AdminRoutes />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </Suspense>
      <SwForAppUsers />
    </BrowserRouter>
  );
}

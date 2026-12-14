import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router';
import { Loading } from './components/ui';
import { UpdatePrompt } from './components/UpdatePrompt';

const Board = lazy(() => import('./features/board/Board'));
const Join = lazy(() => import('./features/join/Join'));
const JudgeRoutes = lazy(() => import('./features/judge/routes'));
const AdminRoutes = lazy(() => import('./features/admin/routes'));

/** QR of this site's own address (whatever host it was opened from), to show others on the screen. */
function HomeQr() {
  const [qr, setQr] = useState<string | null>(null);
  const url = `${window.location.origin}/`;
  useEffect(() => {
    // loaded on demand: keeps the QR library out of the bundle every visitor downloads
    import('qrcode')
      .then((m) => m.default.toDataURL(url, { width: 400, margin: 2, errorCorrectionLevel: 'M' }))
      .then(setQr)
      .catch(() => setQr(null));
  }, [url]);
  if (!qr) return null;
  return (
    <div className="mt-6 flex flex-col items-center gap-2">
      <img src={qr} alt="QR לעמוד הבית" className="w-44 rounded-xl bg-white p-1" />
      <span className="text-sm text-slate-500">סרקו כדי לפתוח בטלפון</span>
    </div>
  );
}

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
      <HomeQr />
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

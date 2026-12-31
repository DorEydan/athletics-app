import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import { Loading, NotFound } from '../../components/ui';
import AdminLayout from './AdminLayout';
import { CeremonyPage, Dashboard, EventAdminPage, JudgesPage, ManagePage, SetupPage } from './AdminPages';

const ExportPage = lazy(() => import('./ExportPage'));
const AthletesPage = lazy(() => import('./AthletesPage'));
const ReviewPage = lazy(() => import('./ReviewPage'));
const FormsPage = lazy(() => import('./FormsPage'));
const LogPage = lazy(() => import('./LogPage'));

export default function AdminRoutes() {
  return (
    <Routes>
      <Route element={<AdminLayout />}>
        <Route index element={<Dashboard />} />
        <Route path="event/:id" element={<EventAdminPage />} />
        <Route path="setup" element={<SetupPage />} />
        <Route path="athletes" element={<Suspense fallback={<Loading />}><AthletesPage /></Suspense>} />
        <Route path="review" element={<Suspense fallback={<Loading />}><ReviewPage /></Suspense>} />
        <Route path="judges" element={<JudgesPage />} />
        <Route path="log" element={<Suspense fallback={<Loading />}><LogPage /></Suspense>} />
        <Route path="forms" element={<Suspense fallback={<Loading />}><FormsPage /></Suspense>} />
        <Route path="ceremony" element={<CeremonyPage />} />
        <Route path="export" element={<Suspense fallback={<Loading />}><ExportPage /></Suspense>} />
        <Route path="manage" element={<ManagePage />} />
        <Route path="*" element={<NotFound home="/admin" homeLabel="חזרה למטה" />} />
      </Route>
    </Routes>
  );
}

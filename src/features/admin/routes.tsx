import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import { Loading } from '../../components/ui';
import AdminLayout from './AdminLayout';
import { CeremonyPage, Dashboard, EventAdminPage, JudgesPage, ManagePage, SetupPage } from './AdminPages';

const ExportPage = lazy(() => import('./ExportPage'));

export default function AdminRoutes() {
  return (
    <Routes>
      <Route element={<AdminLayout />}>
        <Route index element={<Dashboard />} />
        <Route path="event/:id" element={<EventAdminPage />} />
        <Route path="setup" element={<SetupPage />} />
        <Route path="judges" element={<JudgesPage />} />
        <Route path="ceremony" element={<CeremonyPage />} />
        <Route path="export" element={<Suspense fallback={<Loading />}><ExportPage /></Suspense>} />
        <Route path="manage" element={<ManagePage />} />
      </Route>
    </Routes>
  );
}

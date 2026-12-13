import { Route, Routes } from 'react-router';
import { NotFound } from '../../components/ui';
import { JudgeEventPage, JudgeLayout, StationPicker } from './JudgePages';
import { LanePage } from './LanePage';

export default function JudgeRoutes() {
  return (
    <Routes>
      <Route element={<JudgeLayout />}>
        <Route index element={<StationPicker />} />
        <Route path="event/:id" element={<JudgeEventPage />} />
        <Route path="lane" element={<LanePage />} />
        <Route path="*" element={<NotFound home="/judge" homeLabel="חזרה לבחירת תחנה" />} />
      </Route>
    </Routes>
  );
}

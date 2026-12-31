import { useState } from 'react';
import { DISCIPLINES, eventTitle, isRelay, categoryLabel } from '../../data/disciplines';
import { formatResult, STATUS_LABEL } from '../../domain/format';
import { describeAudit } from '../../domain/auditLog';
import { hjHistory } from '../../domain/highJump';
import { rankEvent } from '../../domain/rank';
import { computeStandings, isClosed } from '../../domain/standings';
import type { Discipline } from '../../domain/types';
import { newWorkbook } from '../../components/excel';
import { ErrorBox, Page } from '../../components/ui';
import { useAdminCtx } from './AdminLayout';
import { listAudit } from './adminOps';
import { logTime } from './LogPage';

export default function ExportPage() {
  const { comp, events, schools } = useAdminCtx();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!comp) return <Page title="ייצוא">אין תחרות פעילה</Page>;

  const exportExcel = async () => {
    setBusy(true);
    setError(null);
    try {
      const wb = await newWorkbook();
      const { sheet } = wb;
      const schoolName = new Map(schools.map((s) => [s.id, s.name]));

      const { standings } = computeStandings(events, schools, comp.scoring);
      const st = sheet('דירוג בתי ספר', [
        { header: 'מקום', key: 'rank', width: 8 }, { header: 'בית ספר', key: 'name', width: 30 }, { header: 'נקודות', key: 'points', width: 10 },
        { header: 'זהב', key: 'gold', width: 8 }, { header: 'כסף', key: 'silver', width: 8 }, { header: 'ארד', key: 'bronze', width: 8 },
      ]);
      standings.forEach((s) => st.addRow(s));

      const cols = [
        { header: 'מקצה', key: 'event', width: 34 }, { header: 'כיתה/מין', key: 'cat', width: 12 }, { header: 'מקום', key: 'place', width: 8 },
        { header: 'חזה', key: 'bib', width: 8 }, { header: 'שם', key: 'name', width: 26 }, { header: 'בית ספר', key: 'school', width: 26 }, { header: 'תוצאה', key: 'result', width: 12 },
        { header: 'ניסיונות', key: 'attempts', width: 22 }, { header: 'סטטוס', key: 'status', width: 12 }, { header: 'נקודות', key: 'points', width: 8 },
      ];
      const pod = sheet('פודיומים', cols);
      const all = sheet('כל התוצאות', cols);
      const perDisc = new Map<Discipline, ReturnType<typeof sheet>>();
      for (const d of Object.keys(DISCIPLINES) as Discipline[]) perDisc.set(d, sheet(DISCIPLINES[d].label, cols));

      for (const e of events) {
        const r = rankEvent(e, comp.scoring);
        for (const x of r.rows) {
          const school = schoolName.get(x.entry.schoolId) ?? '?';
          const row = {
            event: eventTitle(e), cat: categoryLabel(e), place: x.unresolvedTie ? 'שוויון' : x.place ?? '',
            bib: isRelay(e) ? (x.entry.runnerBibs ?? []).filter(Boolean).join(', ') : Number(x.entry.bib) || x.entry.bib || '',
            name: e.discipline === 'relay6x60' ? `${school}${x.entry.name ? ` (${x.entry.name})` : ''}` : x.entry.name,
            school, result: formatResult(e.measure, x.result),
            attempts: x.entry.hj ? hjHistory(x.entry.hj) : x.entry.attempts?.map((a) => (a === null ? '-' : a === 'X' ? 'X' : formatResult('distance', a).replace(" מ'", ''))).join(' | ') ?? '',
            status: x.shared ? 'מקום משותף' : STATUS_LABEL[x.status], points: isClosed(e) ? x.points : 'טרם הסתיים',
          };
          all.addRow(row);
          perDisc.get(e.discipline)!.addRow(row);
          if (e.scored && isClosed(e) && !x.unresolvedTie && x.place !== null && x.place <= 3) pod.addRow(row);
        }
      }
      const log = sheet('יומן', [
        { header: 'שעה', key: 'time', width: 12 }, { header: 'מי', key: 'who', width: 22 }, { header: 'מקצה', key: 'event', width: 34 },
        { header: 'חזה', key: 'bib', width: 8 }, { header: 'ילד/ה', key: 'athlete', width: 22 }, { header: 'מה השתנה', key: 'change', width: 50 },
      ]);
      for (const record of await listAudit(comp.id)) {
        const line = describeAudit(record, events, schools);
        log.addRow({ ...line, time: logTime(line.at) });
      }

      await wb.download(`תוצאות-${comp.name}.xlsx`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page title="ייצוא">
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="card space-y-3">
        <p>קובץ Excel עם גיליונות: דירוג בתי ספר, פודיומים, כל התוצאות, גיליון לכל תחום ויומן "מי עדכן מה". נפתח גם ב-Google Sheets (העלאה ל-Drive ← פתח עם Google Sheets).</p>
        <button className="btn-primary" disabled={busy} onClick={exportExcel}>
          {busy ? 'מכין…' : '⬇ הורד Excel'}
        </button>
        <p className="text-sm text-slate-600">גיבוי מלא (JSON) ושחזור נמצאים במסך "תחרויות".</p>
      </div>
    </Page>
  );
}

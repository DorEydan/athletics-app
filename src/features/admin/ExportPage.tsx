import { useState } from 'react';
import { DISCIPLINES, eventTitle, categoryLabel } from '../../data/disciplines';
import { formatResult, STATUS_LABEL } from '../../domain/format';
import { describeAudit } from '../../domain/auditLog';
import { hjHistory } from '../../domain/highJump';
import { rankEvent } from '../../domain/rank';
import { computeStandings } from '../../domain/standings';
import type { Discipline } from '../../domain/types';
import { ErrorBox, Page } from '../../components/ui';
import { useAdminCtx } from './AdminLayout';
import { downloadBlob } from './AdminPages';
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
      const { default: ExcelJS } = await import('exceljs');
      const wb = new ExcelJS.Workbook();
      wb.creator = 'athletics-app';
      const schoolName = new Map(schools.map((s) => [s.id, s.name]));
      const sheet = (name: string, columns: { header: string; key: string; width: number }[]) => {
        // Excel sheet names: max 31 chars, no []:*?/\ and no leading/trailing apostrophe ("60 מ'")
        const safe = name.replace(/[[\]:*?/\\]/g, ' ').replace(/'/g, '׳').slice(0, 31);
        const ws = wb.addWorksheet(safe, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
        ws.columns = columns;
        ws.getRow(1).font = { bold: true };
        return ws;
      };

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
            bib: x.entry.bib ?? '',
            name: e.discipline === 'relay6x60' ? `${school}${x.entry.name ? ` (${x.entry.name})` : ''}` : x.entry.name,
            school, result: formatResult(e.measure, x.result),
            attempts: x.entry.hj ? hjHistory(x.entry.hj) : x.entry.attempts?.map((a) => (a === null ? '-' : a === 'X' ? 'X' : formatResult('distance', a).replace(" מ'", ''))).join(' | ') ?? '',
            status: STATUS_LABEL[x.status], points: x.points,
          };
          all.addRow(row);
          perDisc.get(e.discipline)!.addRow(row);
          if (e.scored && x.place !== null && x.place <= 3) pod.addRow(row);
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

      const buf = await wb.xlsx.writeBuffer();
      downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `תוצאות-${comp.name}.xlsx`);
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

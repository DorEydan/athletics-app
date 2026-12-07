/** "Who changed what" for the whole competition (owner only, enforced by the rules). */
import { useMemo, useState } from 'react';
import { describeAudit, type AuditLine, type AuditRecord } from '../../domain/auditLog';
import { ErrorBox, Page } from '../../components/ui';
import { useAdminCtx } from './AdminLayout';
import { listAudit } from './adminOps';

export const logTime = (ms: number) => (ms ? new Date(ms).toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem' }) : '…');

export function AuditTable({ lines, showEvent = true }: { lines: AuditLine[]; showEvent?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[40rem] text-right text-sm">
        <thead>
          <tr>
            <th>שעה</th><th>מי</th>{showEvent && <th>מקצה</th>}<th>חזה</th><th>ילד/ה</th><th>מה השתנה</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i} className="border-t align-top">
              <td className="py-1 whitespace-nowrap">{logTime(l.at)}</td>
              <td className="font-semibold">{l.who}</td>
              {showEvent && <td>{l.event}</td>}
              <td>{l.bib}</td>
              <td>{l.athlete}</td>
              <td>{l.change}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function LogPage() {
  const { comp, events, schools } = useAdminCtx();
  const [records, setRecords] = useState<AuditRecord[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [who, setWho] = useState('');
  const [eventId, setEventId] = useState('');
  const [bib, setBib] = useState('');

  const all = useMemo(
    () => (records ?? []).map((r) => ({ eventId: r.eventId, line: describeAudit(r, events, schools) })),
    [records, events, schools],
  );
  const people = useMemo(() => [...new Set(all.map((a) => a.line.who))].sort(), [all]);
  const lines = all
    .filter((a) => (!who || a.line.who === who) && (!eventId || a.eventId === eventId) && (!bib.trim() || a.line.bib === bib.trim()))
    .map((a) => a.line);

  if (!comp) return <Page title="יומן">אין תחרות פעילה</Page>;
  const load = () => {
    setBusy(true);
    setError(null);
    listAudit(comp.id)
      .then(setRecords)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  };

  return (
    <Page title="יומן – מי עדכן מה" actions={<button className="btn-secondary" disabled={busy} onClick={load}>{busy ? 'טוען…' : records ? 'רענן' : 'טען יומן'}</button>}>
      {error && <ErrorBox>{error}</ErrorBox>}
      {records && (
        <>
          <div className="mb-3 grid gap-2 sm:grid-cols-3">
            <select className="field" value={who} onChange={(e) => setWho(e.target.value)} aria-label="סינון לפי אדם">
              <option value="">כל האנשים</option>
              {people.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select className="field" value={eventId} onChange={(e) => setEventId(e.target.value)} aria-label="סינון לפי מקצה">
              <option value="">כל המקצים</option>
              {events.map((ev) => <option key={ev.id} value={ev.id}>{describeAudit({ action: '', eventId: ev.id, by: '', byName: '' }, events, schools).event}</option>)}
            </select>
            <input className="field" inputMode="numeric" placeholder="מספר חזה" value={bib} onChange={(e) => setBib(e.target.value)} />
          </div>
          <p className="mb-2 text-sm text-slate-600">{lines.length} רשומות, מהחדשה לישנה</p>
          <AuditTable lines={lines} />
        </>
      )}
    </Page>
  );
}

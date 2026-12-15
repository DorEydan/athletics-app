/** HQ: empty every event of one station (for example after a rehearsal), with a way back. */
import { useState } from 'react';
import { DISCIPLINES, eventTitle, STATION_ORDER, STATIONS } from '../../data/disciplines';
import type { CompEvent, Station } from '../../domain/types';
import { ErrorBox } from '../../components/ui';
import { resetEvents, undoReset, type ResetSnapshot } from './adminOps';

const closed = (e: CompEvent) => e.status === 'submitted' || e.status === 'locked';
const rows = (list: CompEvent[]) => list.reduce((n, e) => n + Object.keys(e.entries).length, 0);

export function StationReset({ compId, events }: { compId: string; events: CompEvent[] }) {
  const [station, setStation] = useState<Station | ''>('');
  const [withClosed, setWithClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<{ station: Station; snapshot: ResetSnapshot } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const filled = events.filter((e) => e.station === station && Object.keys(e.entries).length > 0);
  const closedOnes = filled.filter(closed);
  const targets = withClosed ? filled : filled.filter((e) => !closed(e));
  const unit = station === 'relay' ? 'נבחרות' : 'רשומים';

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      await work();
    } catch (e) {
      setError(navigator.onLine ? `לא בוצע: ${e instanceof Error ? e.message : String(e)}` : 'לא בוצע. איפוס תחנה צריך חיבור לאינטרנט.');
    } finally {
      setBusy(false);
    }
  };
  const reset = () => {
    if (!station) return;
    const finished = targets.filter(closed);
    const text = `לאפס את תחנת ${STATIONS[station]}?\n\nיוסרו ${rows(targets)} ${unit} מ-${targets.length} מקצים, עם כל התוצאות שלהם:\n${targets.map((e) => `• ${eventTitle(e)}`).join('\n')}${finished.length ? `\n\n⚠️ כולל מקצים שכבר הסתיימו: ${finished.map(eventTitle).join(', ')}. ניקוד בתי הספר יתעדכן בהתאם.` : ''}`;
    if (!window.confirm(text)) return;
    void run(async () => {
      const snapshot = await resetEvents(compId, targets.map((e) => e.id));
      setLast({ station, snapshot });
      setStation('');
      setWithClosed(false);
    });
  };

  return (
    <details className="card mt-6">
      <summary className="cursor-pointer text-lg font-bold">איפוס תחנה</summary>
      {error && <ErrorBox>{error}</ErrorBox>}
      {last ? (
        <div role="status" className="my-3 rounded-lg border-2 border-amber-500 bg-amber-50 p-3 text-amber-950">
          <p className="mb-2 font-semibold">תחנת {STATIONS[last.station]} אופסה: {Object.keys(last.snapshot).length} מקצים. אפשר לבטל את האיפוס עד שעוברים למסך אחר או מרעננים.</p>
          <div className="flex justify-between gap-2">
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void run(async () => { await undoReset(compId, last.snapshot); setMsg(`תחנת ${STATIONS[last.station]} הוחזרה, עם התוצאות.`); setLast(null); })}>
            בטל את האיפוס
          </button>
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => window.confirm('לסגור? אחרי זה אי אפשר לבטל את האיפוס.') && setLast(null)}>סגור</button>
          </div>
        </div>
      ) : (
      <>
      {msg && <p role="status" className="my-3 font-semibold text-green-800">✔ {msg}</p>}
      <p className="my-2 text-slate-700">מסיר את הרשומים והתוצאות מהמקצים הפתוחים של תחנה אחת. רשימת המתחרים ובתי הספר לא נמחקים.</p>
        <label className="block sm:w-72">
          תחנה
          <select className="field" value={station} onChange={(e) => { setStation(e.target.value as Station | ''); setWithClosed(false); setError(null); setMsg(null); }}>
            <option value="">בחרו תחנה</option>
            {STATION_ORDER.map((s) => <option key={s} value={s}>{STATIONS[s]}</option>)}
          </select>
        </label>
      {station && !filled.length && <p className="mt-3 text-slate-700">אין רשומים בתחנה הזאת.</p>}
      {closedOnes.length > 0 && (
        <label className="mt-3 flex items-start gap-2">
          <input type="checkbox" className="mt-1 h-5 w-5" checked={withClosed} onChange={(e) => setWithClosed(e.target.checked)} />
          <span>לאפס גם מקצים שכבר הסתיימו או ננעלו ({closedOnes.map((e) => eventTitle(e).replace(`${DISCIPLINES[e.discipline].label} · `, '')).join(', ')})</span>
        </label>
      )}
      {station && filled.length > 0 && (
        <button type="button" className="btn-danger mt-4" disabled={busy || !targets.length} onClick={reset}>
          {busy ? 'מאפס…' : targets.length ? `אפס ${targets.length === 1 ? 'מקצה אחד' : `${targets.length} מקצים`}: ${STATIONS[station]}` : 'אין מקצים פתוחים'}
        </button>
      )}
      </>
      )}
    </details>
  );
}

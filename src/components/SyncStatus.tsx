import { useEffect, useState } from 'react';
import { dismissOutbox, subscribeOutbox, type OutboxItem } from '../firebase/outbox';
import { persistenceDisabled } from '../firebase/init';
import { DISCIPLINES } from '../data/disciplines';
import { fieldLabel, value } from '../domain/auditLog';
import type { Discipline } from '../domain/types';
import { connectionState, subscribeConnection, type Connection } from '../firebase/connection';

function useConnection(): Connection {
  const [c, setC] = useState<Connection>(() => connectionState());
  useEffect(() => subscribeConnection(() => setC(connectionState())), []);
  return c;
}

function useOnline() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

export function useOutbox(): OutboxItem[] {
  const [items, setItems] = useState<OutboxItem[]>([]);
  useEffect(() => subscribeOutbox(setItems), []);
  return items;
}

/** Always-visible sync indicator (PLAN.md §7). */
export function SyncBadge() {
  const items = useOutbox();
  const online = useOnline();
  const conn = useConnection();
  const failed = items.filter((i) => i.failed).length;
  const pending = items.length - failed;
  let cls = 'bg-green-100 text-green-900 border-green-500';
  let text = '🟢 נשמר';
  if (failed) {
    cls = 'bg-red-100 text-red-900 border-red-600';
    text = `🔴 לא נשמר (${failed}) – פנה למנהל`;
  } else if (conn === 'error') {
    cls = 'bg-red-100 text-red-900 border-red-600';
    text = '🔴 אין גישה לשרת – רענן את הדף או היכנס מחדש';
  } else if (!online || conn === 'offline') {
    cls = 'bg-amber-100 text-amber-950 border-amber-500';
    text = `🟠 אין חיבור לשרת – נשמר במכשיר${pending ? ` (${pending} ממתינים)` : ''}`;
  } else if (pending) {
    cls = 'bg-amber-100 text-amber-950 border-amber-500';
    text = `🟠 שולח… (${pending})`;
  }
  return <span className={`inline-block rounded-full border-2 px-3 py-1 text-sm font-bold ${cls}`}>{text}</span>;
}

/** "תוצאה: 58.40": what was typed, readable, so it can be written again. */
function editText(i: OutboxItem): string {
  if (i.field === '__deleted') return 'מחיקת השורה';
  if (i.field === 'schoolId') return 'בית ספר';
  const discipline = i.eventId.split('-')[0] as Discipline;
  const text = Array.isArray(i.value) || i.value === null || typeof i.value !== 'object' ? value(i.field, i.value, DISCIPLINES[discipline] ?? { measure: 'time' }, new Map()) : JSON.stringify(i.value);
  return `${fieldLabel(i.field)}: ${text}`;
}

/** Red banner for edits the server rejected (PLAN.md §8). */
export function OutboxBanner({ waiting = false }: { /** Also what is still on its way: on screens where access was lost. */ waiting?: boolean }) {
  const items = useOutbox().filter((i) => i.failed || waiting);
  if (!items.length) return null;
  return (
    <div className="my-3 rounded-lg border-2 border-red-600 bg-red-50 p-3 text-red-900">
      <p className="font-bold">השרת לא קיבל את השינויים האלה. ייתכן שהמקצה הסתיים או ננעל, שהמספר בשורה הוחלף, או שהשורה נמחקה. בדקו את המקצה, ורשמו שוב מה שחסר או העבירו למטה:</p>
      <ul className="mt-2 space-y-2">
        {items.map((i) => (
          <li key={i.key} className="flex flex-wrap items-center gap-2">
            <span className="flex-1">
              {i.label || 'שורה'}, <b>{editText(i)}</b>
            </span>
            <button className="btn-ghost min-h-9 text-base underline" onClick={() => dismissOutbox(i.key)}>
              טופל, הסר
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Warn when running in an in-app browser / without persistence. */
export function InAppBrowserBanner() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const inApp = /FBAN|FBAV|Instagram|WhatsApp|Line\/|; wv\)/i.test(ua);
  if (!inApp && !persistenceDisabled) return null;
  return (
    <div className="my-3 rounded-lg border-2 border-amber-500 bg-amber-50 p-3 text-amber-950">
      ⚠️ הדפדפן הזה לא שומר נתונים בלי רשת. פתח את הקישור ב-<b>Safari</b> או ב-<b>Chrome</b> (תפריט ⋮ ← "פתח בדפדפן").
    </div>
  );
}

import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { EventStatus } from '../domain/types';

export const EVENT_STATUS_LABEL: Record<EventStatus, string> = {
  scheduled: 'מתוכנן',
  open: 'בהזנה',
  submitted: 'הוגש',
  locked: 'נעול',
};

const STATUS_CLASS: Record<EventStatus, string> = {
  scheduled: 'bg-slate-100 text-slate-700 border-slate-300',
  open: 'bg-amber-100 text-amber-900 border-amber-400',
  submitted: 'bg-green-100 text-green-900 border-green-500',
  locked: 'bg-slate-800 text-white border-slate-800',
};

export function StatusChip({ status }: { status: EventStatus }) {
  return <span className={`inline-block rounded-full border px-3 py-0.5 text-sm font-semibold ${STATUS_CLASS[status]}`}>{EVENT_STATUS_LABEL[status]}</span>;
}

export function Medal({ place }: { place: number | null }) {
  if (place === 1) return <span aria-label="מקום ראשון">🥇</span>;
  if (place === 2) return <span aria-label="מקום שני">🥈</span>;
  if (place === 3) return <span aria-label="מקום שלישי">🥉</span>;
  return <span className="inline-block min-w-6 text-center text-slate-500">{place ?? '–'}</span>;
}

export function Page({ title, back, children, actions }: { title: ReactNode; back?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mx-auto max-w-5xl px-3 pb-24 pt-3">
      <header className="no-print mb-3 flex items-center gap-2">
        {back && (
          <Link to={back} className="btn-ghost px-2" aria-label="חזרה">
            →
          </Link>
        )}
        <h1 className="flex-1 text-2xl font-bold leading-tight">{title}</h1>
        {actions}
      </header>
      {children}
    </div>
  );
}

export function Loading({ text = 'טוען…' }: { text?: string }) {
  return <div className="p-8 text-center text-xl text-slate-600">{text}</div>;
}

export function ErrorBox({ children }: { children: ReactNode }) {
  return <div className="my-3 rounded-lg border-2 border-red-600 bg-red-50 p-3 text-red-900">{children}</div>;
}

export function WarnBox({ children }: { children: ReactNode }) {
  return <div className="my-3 rounded-lg border-2 border-amber-500 bg-amber-50 p-3 text-amber-950">{children}</div>;
}

export function Chip({ active, onClick, children, disabled }: { active: boolean; onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`min-h-11 rounded-full border-2 px-3 py-1 text-base font-semibold ${active ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-800'}`}
    >
      {children}
    </button>
  );
}

/** Unknown address inside a section: say so instead of a blank page. */
export function NotFound({ home, homeLabel }: { home: string; homeLabel: string }) {
  return (
    <div className="mx-auto max-w-md p-8 text-center">
      <p className="text-xl font-bold">הדף לא נמצא</p>
      <p className="mt-2 text-slate-600">ייתכן שהקישור ישן או שהוקלד לא נכון.</p>
      <Link to={home} className="btn btn-primary mt-5 inline-block">{homeLabel}</Link>
    </div>
  );
}

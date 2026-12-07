import { formatMeters } from '../../domain/format';
import { HJ_STEP_CM, hjHistory, hjOutBefore, hjPress, hjUndo, type HjCell, type HjKey } from '../../domain/highJump';
import type { CompEvent, Entry } from '../../domain/types';
import type { EntryPatch } from '../../firebase/db';

/** Default bar: the highest height anyone has a mark at, else the start height. */
export function currentBar(event: CompEvent): number {
  const marked = Object.values(event.entries).flatMap((e) => Object.keys(e.hj ?? {}).map(Number));
  return marked.length ? Math.max(...marked) : (event.startHeightCm ?? 100);
}

export function BarPicker({ event, bar, onChange }: { event: CompEvent; bar: number; onChange: (cm: number) => void }) {
  const step = event.heightStepCm || HJ_STEP_CM;
  return (
    <div className="card sticky top-12 z-[5] mb-3 flex items-center justify-between gap-2">
      <button type="button" className="btn-ghost text-xl" onClick={() => onChange(Math.max(step, bar - step))} aria-label="הורד את הרף">
        −{step}
      </button>
      <div className="text-center">
        <div className="text-sm text-slate-600">גובה הרף</div>
        <div className="text-3xl font-bold" dir="ltr">{formatMeters(bar)}</div>
      </div>
      <button type="button" className="btn-secondary text-xl" onClick={() => onChange(bar + step)} aria-label="העלה את הרף">
        +{step}
      </button>
    </div>
  );
}

const BUTTONS: [HjKey, string, string][] = [
  ['O', 'עבר O', 'border-green-600 text-green-800'],
  ['X', 'נכשל X', 'border-red-500 text-red-700'],
  ['-', 'ויתר –', 'border-slate-400 text-slate-700'],
];

/** One jumper's marks at the current bar height. Each press writes only that height's cell. */
export function HighJumpMarks({ entry, bar, onSave }: { entry: Entry; bar: number; onSave: (patch: EntryPatch) => void }) {
  const card = entry.hj ?? {};
  const cell = card[String(bar)] as HjCell | undefined;
  const out = hjOutBefore(card, bar);
  const write = (v: HjCell | undefined) => onSave({ [`hj.${bar}`]: v });
  return (
    <div className="space-y-2">
      {Object.keys(card).length > 0 && <div className="text-sm text-slate-600" dir="ltr">{hjHistory(card)}</div>}
      {out ? (
        <div className="font-semibold text-slate-500">הודח (2 כישלונות בגובה נמוך יותר)</div>
      ) : (
        <div className="flex items-center gap-2">
          <span className="w-12 text-center text-2xl font-bold" dir="ltr">{cell ?? ''}</span>
          {BUTTONS.map(([key, label, cls]) => {
            const next = hjPress(cell, key);
            return (
              <button key={key} type="button" disabled={!next} className={`flex-1 rounded-lg border-2 py-3 font-bold disabled:opacity-30 ${cls}`} onClick={() => next && write(next)}>
                {label}
              </button>
            );
          })}
          <button type="button" className="btn-ghost px-3" disabled={!cell} onClick={() => cell && write(hjUndo(cell))} aria-label="בטל סימון אחרון">
            ↶
          </button>
        </div>
      )}
      {cell === 'XX' && <div className="font-semibold text-red-700">הודח</div>}
    </div>
  );
}

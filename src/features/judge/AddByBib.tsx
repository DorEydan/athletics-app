/**
 * Register a child by bib: type the number, see who it is, confirm. A slip of one digit is usually another
 * child of the same school, so nothing is added before the judge has seen the name.
 */
import { useRef, useState } from 'react';
import { athleteCategory, categoryMismatch, matchBib, normalizeBib, searchRoster, type RosterIndex } from '../../domain/roster';
import { categoryLabel, HEAT_SIZE_60 } from '../../data/disciplines';
import { sportsText } from '../../domain/sports';
import type { CompEvent, Discipline, Entry, School } from '../../domain/types';

type NewRow = Pick<Entry, 'bib' | 'name' | 'schoolId' | 'review' | 'heat' | 'lane'>;

/** 60m: the first heat with room, and the first free lane in it. */
export function nextHeatLane(event: CompEvent): { heat?: number; lane?: number } {
  if (event.discipline !== 'run60') return {};
  const rows = Object.values(event.entries);
  const freeLane = (h: number | undefined) => {
    const used = new Set(rows.filter((e) => e.heat === h).map((e) => e.lane));
    let n = 1;
    while (used.has(n)) n += 1;
    return n;
  };
  if (event.round !== 'heats') return { lane: freeLane(undefined) };
  const size = (h: number) => rows.filter((e) => e.heat === h).length;
  let h = Math.max(1, ...rows.map((e) => e.heat ?? 1));
  if (size(h) >= HEAT_SIZE_60) h += 1;
  return { heat: h, lane: freeLane(h) };
}

export function AddByBib({ event, schools, roster, sportsOver, isHidden, onShow, onAdd }: {
  event: CompEvent; schools: School[]; roster: RosterIndex;
  /** The bib's other sports, when this one would be too many. */
  sportsOver: (bib: string | undefined) => Discipline[] | null;
  /** Cleared from this judge's screen, but still registered. */
  isHidden: (entryId: string) => boolean; onShow: (entryId: string) => void;
  /** Returns how to take the row back. */
  onAdd: (row: NewRow) => () => void;
}) {
  const [text, setText] = useState('');
  const [byName, setByName] = useState(false);
  const [otherChild, setOther] = useState(false);
  const [name, setName] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [added, setAdded] = useState<{ text: string; undo: () => void } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);

  const bib = byName ? null : normalizeBib(text);
  const match = bib ? matchBib(bib, roster, schools) : null;
  const hit = match?.kind === 'listed' ? match.hit : undefined;
  const other = otherChild && !!hit;
  const takenRow = bib ? Object.entries(event.entries).find(([, e]) => e.bib === bib) : undefined;
  const taken = takenRow?.[1];
  const mismatch = hit && !other ? categoryMismatch(hit.athlete, event) : null;
  const sports = bib && !taken ? sportsOver(bib) : null;
  const caution = !!mismatch || !!sports;
  const school = schools.find((s) => s.id === (hit ? hit.schoolId : match?.kind === 'range' ? match.schoolId : schoolId));
  const typedName = !hit || other;
  const ready = !!bib && !taken && !!school && (!other || !!name.trim());
  const place = nextHeatLane(event);

  const reset = () => {
    setText('');
    setOther(false);
    setName('');
    setSchoolId('');
  };
  const add = () => {
    if (!ready) return;
    const finalName = typedName ? name.trim().replace(/\s+/g, ' ') : hit!.athlete.name;
    const undo = onAdd({ bib, name: finalName, schoolId: school!.id, ...(other ? { review: 'swapped' as const } : {}), ...place });
    setAdded({ text: `${bib}${finalName ? ` ${finalName}` : ''}${place.heat ? `, מקצה ${place.heat} מסלול ${place.lane}` : ''}`, undo });
    reset();
    input.current?.focus();
  };

  return (
    <form
      className={`mb-4 rounded-xl border-2 p-3 ${caution || (match?.kind === 'unknown' && !taken) ? 'border-amber-600 bg-amber-100' : 'border-brand bg-brand-soft'}`}
      onSubmit={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return;
        e.preventDefault();
        // first Enter only moves to the button, so the name is seen before the second one adds
        if (ready) confirm.current?.focus();
      }}
    >
      <div className="flex items-end gap-2">
        <label className="flex-1 font-bold">
          {byName ? 'שם המתחרה' : 'מספר חזה'}
          <input
            ref={input}
            className={`field mt-1 ${byName ? '' : 'min-h-16! text-3xl! font-bold tabular-nums'}`}
            inputMode={byName ? 'text' : 'numeric'}
            autoComplete="off"
            enterKeyHint="next"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setOther(false);
              setName('');
              setSchoolId('');
              setAdded(null);
            }}
          />
        </label>
      </div>

      {byName && text.trim() && (
        <ul className="mt-2 space-y-1">
          {searchRoster(text, roster, event).map((h) => (
            <li key={h.bib}>
              <button type="button" className="flex min-h-12 w-full items-center gap-3 rounded-lg bg-white px-3 text-right" onClick={() => { setByName(false); setText(h.bib); }}>
                <b className="text-xl text-brand tabular-nums">{h.bib}</b>
                <span className="flex-1 font-semibold">{h.athlete.name}</span>
                <span className="text-sm text-slate-700">{schools.find((s) => s.id === h.schoolId)?.name} {athleteCategory(h.athlete)}</span>
              </button>
            </li>
          ))}
          {!searchRoster(text, roster, event).length && <li className="text-slate-700">אין ברשימה מתחרה בשם הזה.</li>}
        </ul>
      )}

      {!byName && text.trim() && !bib && <p className="mt-2 font-semibold text-red-700">מספר חזה הוא מספר בלבד, עד 5 ספרות.</p>}
      {taken && !isHidden(takenRow![0]) && <p className="mt-2 font-semibold text-red-700">מספר {bib} כבר רשום במקצה הזה{taken.name ? `: ${taken.name}` : ''}.</p>}
      {takenRow && isHidden(takenRow[0]) && (
        <div className="mt-2">
          <p className="font-semibold">מספר {bib}{taken?.name ? ` (${taken.name})` : ''} כבר רשום, ולא מוצג כרגע בעמוד.</p>
          <button type="button" className="btn-secondary mt-2 w-full" onClick={() => { onShow(takenRow[0]); reset(); }}>הצג בעמוד</button>
        </div>
      )}
      {bib && !taken && (
        <div className="mt-3 space-y-3" aria-live="polite">
          {hit && !other ? (
            <div>
              <div className="text-2xl font-bold">{hit.athlete.name}</div>
              <div className="text-lg">{school?.name}{athleteCategory(hit.athlete) && ', '}{athleteCategory(hit.athlete) && <span className={mismatch ? 'font-bold text-amber-900' : ''}>{athleteCategory(hit.athlete)}</span>}</div>
              {mismatch && <p className="mt-1 font-semibold text-amber-900">⚠️ ברשימה: {mismatch}. המקצה הזה: {categoryLabel(event)}. בדקו את המספר.</p>}
              <button type="button" className="mt-1 min-h-11 px-1 underline" onClick={() => setOther(true)}>זה ילד אחר</button>
            </div>
          ) : (
            <>
              <p className="font-semibold">
                {other ? `ברשימה המספר של ${hit!.athlete.name}. כתבו את השם של הילד שמולכם, והמטה יבדוק.`
                  : match?.kind === 'range' ? `המספר של ${school?.name}, אבל הילד לא ברשימה. אפשר להוסיף שם.`
                  : `מספר ${bib} לא מוכר. בדקו שהוקלד נכון. אם כן, בחרו בית ספר.`}
              </p>
              <label className="block text-sm">
                {other ? 'שם' : 'שם (לא חובה)'}
                <input className="field" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
              </label>
              {match?.kind === 'unknown' && (
                <select className="field" value={schoolId} onChange={(e) => setSchoolId(e.target.value)} aria-label="בית ספר">
                  <option value="">בחרו בית ספר</option>
                  {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              )}
            </>
          )}
          {sports && <p className="font-semibold text-amber-900">⚠️ מספר {bib} כבר רשום ב: {sportsText(sports)}. מותר שני ענפים לילד. אם מוסיפים, המטה יחליט.</p>}
          <button ref={confirm} type="button" className={`${caution ? 'btn-secondary' : 'btn-primary'} min-h-14 w-full text-xl`} disabled={!ready} onClick={add}>
            {caution ? `הוסף בכל זאת: ${bib} ${typedName ? name.trim() : hit!.athlete.name}` : `✔ הוסף: ${bib} ${typedName ? name.trim() : hit!.athlete.name}`}
          </button>
          {caution && <button type="button" className="btn-ghost w-full" onClick={() => { reset(); input.current?.focus(); }}>לא להוסיף, לנקות את המספר</button>}
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3">
        <span role="status" className="font-semibold text-green-800">{added && `✔ נוסף: ${added.text}`}</span>
        {added && <button type="button" className="min-h-11 whitespace-nowrap px-2 text-base font-semibold text-red-700 underline" onClick={() => { added.undo(); setAdded(null); }}>בטל הוספה</button>}
        {roster.size > 0 && (
          <button type="button" className="min-h-11 whitespace-nowrap text-base underline" onClick={() => { setByName(!byName); reset(); setAdded(null); window.setTimeout(() => input.current?.focus()); }}>
            {byName ? 'חזרה למספר חזה' : 'אין מספר? חיפוש לפי שם'}
          </button>
        )}
      </div>
    </form>
  );
}

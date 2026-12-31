/** HQ's list of registrations to settle: over two sports, another child, differs from the list, not in the list. */
import { useState } from 'react';
import { Link } from 'react-router';
import { eventTitle, GRADE_LABEL } from '../../data/disciplines';
import { entryLabel, formatResult } from '../../domain/format';
import { effectiveEntry } from '../../domain/rank';
import type { ReviewItem, ReviewRow } from '../../domain/review';
import { athleteCategory, schoolByRange } from '../../domain/roster';
import type { Athlete, Grade } from '../../domain/types';
import { ErrorBox, Page } from '../../components/ui';
import { useAdminCtx } from './AdminLayout';
import { approveSports, saveAthlete, settleRow } from './adminOps';

const GROUPS: { kind: ReviewItem['kind']; title: string; help: string }[] = [
  { kind: 'sports', title: 'יותר משני ענפים', help: "350 מ' ושליחים לא נספרים, וגם לא \"לא התחיל\". מאשרים חריגה, או מסירים מאחד המקצים." },
  { kind: 'swapped', title: 'השופט סימן "זה ילד אחר"', help: 'של מי התוצאה? "להשאיר" לא משנה את רשימת המתחרים. ילד חדש מוסיפים במסך המתחרים על מספר פנוי.' },
  { kind: 'differs', title: 'שונה מרשימת המתחרים', help: 'השם או בית הספר במקצה לא זהים לרשימה.' },
  { kind: 'category', title: 'ילד מקטגוריה אחרת', help: 'לפי רשימת המתחרים, הכיתה או המין לא מתאימים למקצה.' },
  { kind: 'unlisted', title: 'מספר שלא ברשימת המתחרים', help: 'מוסיפים לרשימה. השם יתמלא גם בשורות שאין בהן שם.' },
];

export default function ReviewPage() {
  const { comp, review, schools } = useAdminCtx();
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (!comp) return <Page title="לבדיקה">אין תחרות פעילה</Page>;
  const schoolName = (id: string) => schools.find((s) => s.id === id)?.name ?? 'בלי בית ספר';
  const run = (p: Promise<unknown>, ok: string) => {
    setError(null);
    setMsg(null);
    p.then(() => setMsg(ok)).catch((e) => setError(`לא נשמר: ${e instanceof Error ? e.message : String(e)}`));
  };
  const write = (r: ReviewRow, patch: NonNullable<Parameters<typeof settleRow>[4]>, ok: string) => run(settleRow(comp.id, r.event.id, r.entryId, r.entry, patch), ok);
  const resultOf = (r: ReviewRow) => formatResult(r.event.measure, effectiveEntry(r.entry, r.event).result);
  const remove = (r: ReviewRow) => {
    const result = resultOf(r);
    const closed = r.event.status === 'submitted' || r.event.status === 'locked';
    if (!window.confirm(`להסיר את ${entryLabel(r.entry)} מ${eventTitle(r.event)}?${result ? `\nהתוצאה ${result} תימחק.` : ''}${closed ? '\nהמקצה כבר הסתיים. הדירוג והנקודות יתעדכנו.' : ''}`)) return;
    run(settleRow(comp.id, r.event.id, r.entryId, r.entry, null), `${entryLabel(r.entry)} הוסר מ${eventTitle(r.event)}`);
  };
  const takeFromRoster = (i: ReviewItem & { hit: NonNullable<Extract<ReviewItem, { kind: 'swapped' }>['hit']> }) => {
    const r = i.rows[0];
    if (i.hit.schoolId !== r.entry.schoolId && !window.confirm(`בית הספר בשורה ישתנה מ${schoolName(r.entry.schoolId)} ל${schoolName(i.hit.schoolId)}, והנקודות יעברו איתו. להמשיך?`)) return;
    write(r, { name: i.hit.athlete.name, schoolId: i.hit.schoolId, review: undefined }, `${i.bib}: עודכן ל${i.hit.athlete.name}`);
  };

  const rowLine = (r: ReviewRow, withName: boolean, action?: React.ReactNode) => (
    <li key={`${r.event.id}-${r.entryId}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1">
      <Link className="font-semibold underline" to={`/admin/event/${r.event.id}`}>{eventTitle(r.event)}</Link>
      {withName && <span>{r.entry.name || 'בלי שם'}, {schoolName(r.entry.schoolId)}</span>}
      {resultOf(r) ? <b className="tabular-nums">{resultOf(r)}</b> : <span className="text-slate-600">עוד אין תוצאה</span>}
      {action}
    </li>
  );

  return (
    <Page title={review.length ? `לבדיקה (${review.length})` : 'לבדיקה'}>
      {error && <ErrorBox>{error}</ErrorBox>}
      {msg && <p role="status" className="mb-3 font-semibold text-green-800">✔ {msg}</p>}
      {!review.length && <p className="text-lg">אין מה לבדוק. כל הרשומים מתאימים לרשימת המתחרים ולמגבלת שני הענפים.</p>}
      {GROUPS.map((g) => {
        const items = review.filter((i) => i.kind === g.kind);
        if (!items.length) return null;
        return (
          <section key={g.kind} className="mb-8">
            <h2 className="text-xl font-bold">{g.title} ({items.length})</h2>
            <p className="mb-2 text-slate-700">{g.help}</p>
            <ul className="divide-y divide-slate-300 border-y border-slate-300">
              {items.map((i) => (
                <li key={`${i.kind}-${i.bib}-${i.rows[0]?.entryId}`} className="flex gap-4 py-3">
                  <b className="w-16 shrink-0 text-2xl text-brand tabular-nums">{i.bib}</b>
                  <div className="min-w-0 flex-1">
                    {i.kind === 'sports' && (
                      <>
                        <p className="font-semibold">{i.rows[0]?.entry.name || 'בלי שם'}, {schoolName(i.rows[0]?.entry.schoolId ?? '')}</p>
                        <ul>{i.rows.map((r) => rowLine(r, new Set(i.rows.map((x) => x.entry.name)).size > 1, <button type="button" className="mr-auto min-h-11 rounded-lg border-2 border-red-300 px-3 text-red-700 active:bg-red-50" onClick={() => remove(r)}>הסר מהמקצה</button>))}</ul>
                        <button type="button" className="btn-secondary mt-1 min-h-11 text-base" onClick={() => run(approveSports(comp.id, i.bib, i.sports), `${i.bib}: אושר ב-${i.sports.length} ענפים`)}>אשר חריגה ({i.sports.length} ענפים)</button>
                      </>
                    )}
                    {(i.kind === 'swapped' || i.kind === 'differs') && (
                      <>
                        <div className="flex flex-wrap items-baseline gap-x-2">במקצה: <ul>{i.rows.map((r) => rowLine(r, true))}</ul></div>
                        {i.hit && <p>ברשימה: {i.hit.athlete.name}, {[schoolName(i.hit.schoolId), athleteCategory(i.hit.athlete)].filter(Boolean).join(', ')}</p>}
                        <div className="mt-1 flex flex-wrap gap-2">
                          {i.hit && <button type="button" className="btn-secondary min-h-11 text-base" onClick={() => takeFromRoster({ ...i, hit: i.hit! })}>התוצאה של {i.hit.athlete.name}</button>}
                          <button type="button" className="btn-secondary min-h-11 text-base" onClick={() => write(i.rows[0], { review: 'checked' }, `${i.bib}: נשאר ${i.rows[0].entry.name || 'כמו שהוא'}`)}>התוצאה של {i.rows[0].entry.name || 'ילד בלי שם'}, להשאיר</button>
                        </div>
                      </>
                    )}
                    {i.kind === 'category' && (
                      <>
                        <ul>{i.rows.map((r) => rowLine(r, true))}</ul>
                        <p>ברשימה: {athleteCategory(i.hit.athlete)}</p>
                        <div className="mt-1 flex flex-wrap gap-2">
                          <button type="button" className="min-h-11 rounded-lg border-2 border-red-300 px-3 text-red-700 active:bg-red-50" onClick={() => remove(i.rows[0])}>הסר מהמקצה</button>
                          <button type="button" className="btn-secondary min-h-11 text-base" onClick={() => write(i.rows[0], { review: 'checked' }, `${i.bib}: נשאר במקצה`)}>להשאיר במקצה</button>
                        </div>
                      </>
                    )}
                    {i.kind === 'unlisted' && <UnlistedItem item={i} rowLine={rowLine} onSave={(schoolId, a, before) => run(saveAthlete(comp.id, schoolId, i.bib, a, { name: before }, i.rows, schools), `${i.bib} ${a.name} נוסף לרשימה`)} />}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </Page>
  );
}

function UnlistedItem({ item, rowLine, onSave }: {
  item: Extract<ReviewItem, { kind: 'unlisted' }>; rowLine: (r: ReviewRow, withName: boolean) => React.ReactNode;
  onSave: (schoolId: string, a: Athlete, nameInRows: string) => void;
}) {
  const { schools } = useAdminCtx();
  const nameInRows = item.rows.find((r) => r.entry.name)?.entry.name ?? '';
  const owner = schoolByRange(item.bib, schools);
  const rowSchool = item.rows.find((r) => r.entry.schoolId)?.entry.schoolId;
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(nameInRows);
  const [schoolId, setSchoolId] = useState(rowSchool ?? owner?.id ?? '');
  // the event says the grade and gender, as long as its rows agree
  const one = <T,>(values: T[]) => (new Set(values).size === 1 ? values[0] : undefined);
  const [grade, setGrade] = useState(String(one(item.rows.map((r) => r.event.grade)) ?? ''));
  const [gender, setGender] = useState<string>(one(item.rows.map((r) => r.event.gender)) ?? '');
  return (
    <>
      <ul>{item.rows.map((r) => rowLine(r, true))}</ul>
      {owner && owner.id !== schoolId && <p className="font-semibold text-amber-800">⚠️ המספר הזה בטווח של {owner.name}. אם הוקלד מספר לא נכון, <Link className="underline" to={`/admin/event/${item.rows[0].event.id}`}>תקנו אותו במקצה</Link>.</p>}
      {!open && <button type="button" className="btn-secondary mt-1 min-h-11 text-base" onClick={() => setOpen(true)}>המספר נכון, להוסיף לרשימה…</button>}
      {open && <form
        className="mt-1 flex flex-wrap items-end gap-2 rounded-lg bg-brand-soft p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim() || !schoolId) return;
          onSave(schoolId, { name: name.trim().replace(/\s+/g, ' '), ...(grade ? { grade: Number(grade) as Grade } : {}), ...(gender === 'boys' || gender === 'girls' ? { gender } : {}) }, nameInRows);
        }}
      >
        <label className="min-w-40 flex-1 text-sm">שם<input className="field" autoFocus value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="w-44 text-sm">בית ספר
          <select className="field" value={schoolId} onChange={(e) => setSchoolId(e.target.value)}>
            <option value="">בחרו</option>
            {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="w-20 text-sm">כיתה
          <select className="field px-1" value={grade} onChange={(e) => setGrade(e.target.value)}><option value="" />{([4, 5, 6] as Grade[]).map((g) => <option key={g} value={g}>{GRADE_LABEL[g]}</option>)}</select>
        </label>
        <label className="w-20 text-sm">מין
          <select className="field px-1" value={gender} onChange={(e) => setGender(e.target.value)}><option value="" /><option value="boys">בן</option><option value="girls">בת</option></select>
        </label>
        <button className="btn-primary text-base" disabled={!name.trim() || !schoolId}>שמור ברשימה</button>
        <button type="button" className="btn-ghost text-base" onClick={() => setOpen(false)}>ביטול</button>
      </form>}
    </>
  );
}

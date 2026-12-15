/** HQ's list of athletes: bib -> name, school, grade, gender. Judges type the bib and get the rest from here. */
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { eventTitle, GRADE_LABEL } from '../../data/disciplines';
import { athleteCategory, compareBibs, eventsOfBib, hasRange, nextFreeBib, normalizeBib, parseRoster, schoolByRange, type RosterHit } from '../../domain/roster';
import type { Athlete, CompEvent, Grade, School } from '../../domain/types';
import { ErrorBox, Page } from '../../components/ui';
import { useAdminCtx } from './AdminLayout';
import { deleteAthlete, saveAthlete, saveAthletes } from './adminOps';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const GRADES: Grade[] = [4, 5, 6];

export default function AthletesPage() {
  const { comp, events, schools, roster } = useAdminCtx();
  const [schoolId, setSchoolId] = useState('');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const perSchool = useMemo(() => {
    const n = new Map<string, number>();
    for (const h of roster.values()) n.set(h.schoolId, (n.get(h.schoolId) ?? 0) + 1);
    return n;
  }, [roster]);
  const text = q.trim();
  const shown = useMemo(() => {
    const bib = normalizeBib(text);
    return [...roster.values()]
      .filter((h) => (text ? (bib ? h.bib.startsWith(bib) : h.athlete.name.includes(text)) : h.schoolId === schoolId))
      .sort((a, b) => compareBibs(a.bib, b.bib));
  }, [roster, text, schoolId]);

  if (!comp) return <Page title="מתחרים">אין תחרות פעילה</Page>;
  const school = schools.find((s) => s.id === schoolId);
  const run = (p: Promise<unknown>, ok: string) => {
    setError(null);
    setMsg(null);
    return p.then(() => setMsg(ok)).catch((e) => setError(errText(e)));
  };

  const save = (hit: RosterHit, athlete: Athlete) => {
    const rows = eventsOfBib(hit.bib, events);
    if (rows.length && athlete.name !== hit.athlete.name
      && !window.confirm(`מספר ${hit.bib} כבר רשום ב: ${rows.map((r) => eventTitle(r.event)).join(', ')}.\n\nזה תיקון של השם של אותו ילד? השם יתעדכן גם שם.\n\nאם זה ילד אחר: לחצו ביטול, ותנו לו מספר פנוי. אחרת התוצאות של ${hit.athlete.name} יעברו אליו.`)) return;
    void run(saveAthlete(comp.id, hit.schoolId, hit.bib, athlete, hit.athlete, rows), `${hit.bib} ${athlete.name}: נשמר`);
    setEditing(null);
  };
  const remove = (hit: RosterHit) => {
    const rows = eventsOfBib(hit.bib, events);
    const note = rows.length ? `\n\nהמספר רשום ב: ${rows.map((r) => eventTitle(r.event)).join(', ')}. השורות והתוצאות שם יישארו.` : '';
    if (window.confirm(`למחוק מהרשימה את ${hit.bib} ${hit.athlete.name}?${note}`)) void run(deleteAthlete(comp.id, hit.schoolId, hit.bib, hit.athlete), `${hit.bib} נמחק מהרשימה`);
  };

  return (
    <Page title={`מתחרים (${roster.size})`}>
      {error && <ErrorBox>{error}</ErrorBox>}
      {msg && <div role="status" className="mb-3 font-semibold text-green-800">✔ {msg}</div>}
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <label>
          חיפוש לפי מספר חזה או שם, בכל בתי הספר
          <input className="field" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <label>
          או בית ספר
          <select className="field" value={text ? '' : schoolId} onChange={(e) => { setSchoolId(e.target.value); setQ(''); }}>
            <option value="">בחרו בית ספר</option>
            {schools.map((s) => (
              <option key={s.id} value={s.id}>
                {`${s.name}${hasRange(s) ? ` (${s.bibFrom} עד ${s.bibTo})` : ''}: ${perSchool.get(s.id) ?? 0} מתחרים`}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!schools.some(hasRange) && (
        <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-amber-950">
          עוד לא חולקו מספרי חזה לבתי הספר. <Link className="font-semibold underline" to="/admin/setup">לחלוקה בהגדרות</Link>
        </p>
      )}

      {(text || school) && (
        shown.length ? (
          <div className="mb-6 overflow-x-auto">
            <table className="w-full min-w-[40rem]">
              <thead>
                <tr className="border-b-2 border-slate-300 text-right text-sm text-slate-600">
                  <th className="p-2">חזה</th><th className="p-2">שם</th><th className="p-2">קטגוריה</th>{text && <th className="p-2">בית ספר</th>}<th className="p-2">רשום במקצים</th><th />
                </tr>
              </thead>
              <tbody>
                {shown.map((h) =>
                  editing === h.bib ? (
                    <tr key={h.bib} className="border-b border-slate-200">
                      <td colSpan={6} className="py-2"><AthleteForm bib={h.bib} initial={h.athlete} onSave={(_, a) => save(h, a)} onCancel={() => setEditing(null)} /></td>
                    </tr>
                  ) : (
                    <AthleteRow key={h.bib} hit={h} events={events} schoolName={text ? (schools.find((s) => s.id === h.schoolId)?.name ?? '?') : null} onEdit={() => setEditing(h.bib)} onDelete={() => remove(h)} />
                  ),
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mb-6 text-slate-700">{text ? 'אין מתחרה כזה ברשימה.' : `אין עדיין מתחרים ב${school?.name}. הוסיפו אחד אחד או הדביקו רשימה.`}</p>
        )
      )}

      {!text && school && (
        <>
          <section className="card mb-4">
            <h2 className="mb-2 text-xl font-bold">הוספת מתחרה ל{school.name}</h2>
            <AthleteForm
              key={`${school.id}-${nextFreeBib(school, roster)}`}
              bib={nextFreeBib(school, roster)}
              onSave={(bib, a) => {
                const taken = roster.get(bib);
                if (taken) return setError(`מספר ${bib} כבר שייך ל${taken.athlete.name}`);
                const owner = schoolByRange(bib, schools);
                if (owner && owner.id !== school.id) return setError(`מספר ${bib} בטווח של ${owner.name}`);
                const rows = eventsOfBib(bib, events);
                if (rows.length && !window.confirm(`מספר ${bib} כבר רשום ב: ${rows.map((r) => `${eventTitle(r.event)} (${r.entry.name || 'בלי שם'})`).join(', ')}. להוסיף לרשימה את ${a.name}? השורות שם לא ישתנו.`)) return;
                void run(saveAthlete(comp.id, school.id, bib, a, null, []), `נוסף: ${bib} ${a.name}`);
              }}
            />
          </section>
          <PasteRoster key={`paste-${school.id}`} school={school} onDone={setMsg} />
        </>
      )}
    </Page>
  );
}

function AthleteRow({ hit, events, schoolName, onEdit, onDelete }: { hit: RosterHit; events: CompEvent[]; schoolName: string | null; onEdit: () => void; onDelete: () => void }) {
  const rows = eventsOfBib(hit.bib, events);
  return (
    <tr className="border-b border-slate-200">
      <td className="p-2 text-xl font-bold text-brand tabular-nums">{hit.bib}</td>
      <td className="p-2 font-semibold">{hit.athlete.name}</td>
      <td className="p-2">{athleteCategory(hit.athlete) || <span className="text-amber-800">חסר</span>}</td>
      {schoolName !== null && <td className="p-2">{schoolName}</td>}
      <td className="p-2 text-sm">
        {!rows.length && <span className="text-slate-500">עוד לא</span>}
        {rows.map((r, i) => (
          <span key={`${r.event.id}-${r.entryId}`}>{i > 0 && ', '}<Link className="underline" to={`/admin/event/${r.event.id}`}>{eventTitle(r.event)}</Link></span>
        ))}
      </td>
      <td className="whitespace-nowrap p-2 text-left">
        <button className="btn-ghost min-h-10 px-3 text-base" onClick={onEdit}>ערוך</button>
        <button className="btn-ghost min-h-10 px-3 text-base text-red-700" onClick={onDelete}>מחק</button>
      </td>
    </tr>
  );
}

function AthleteForm({ bib, initial, onSave, onCancel }: { bib: string; initial?: Athlete; onSave: (bib: string, a: Athlete) => void; onCancel?: () => void }) {
  const [number, setNumber] = useState(bib);
  const [name, setName] = useState(initial?.name ?? '');
  const [grade, setGrade] = useState(String(initial?.grade ?? ''));
  const [gender, setGender] = useState(initial?.gender ?? '');
  const clean = normalizeBib(number);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clean || !name.trim()) return;
    onSave(clean, { name: name.trim().replace(/\s+/g, ' '), ...(grade ? { grade: Number(grade) as Grade } : {}), ...(gender ? { gender: gender as 'boys' | 'girls' } : {}) });
  };
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={submit}>
      <label className="w-24 text-sm text-slate-600">חזה<input className="field" inputMode="numeric" value={number} disabled={!!initial} onChange={(e) => setNumber(e.target.value)} /></label>
      <label className="min-w-44 flex-1 text-sm text-slate-600">שם פרטי ומשפחה<input className="field" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="w-24 text-sm text-slate-600">כיתה
        <select className="field" value={grade} onChange={(e) => setGrade(e.target.value)}>
          <option value="" />
          {GRADES.map((g) => <option key={g} value={g}>{GRADE_LABEL[g]}</option>)}
        </select>
      </label>
      <label className="w-24 text-sm text-slate-600">מין
        <select className="field" value={gender} onChange={(e) => setGender(e.target.value)}>
          <option value="" /><option value="boys">בן</option><option value="girls">בת</option>
        </select>
      </label>
      <button className="btn-primary" disabled={!clean || !name.trim()}>{initial ? 'שמור' : 'הוסף'}</button>
      {onCancel && <button type="button" className="btn-ghost" onClick={onCancel}>ביטול</button>}
    </form>
  );
}

function PasteRoster({ school, onDone }: { school: School; onDone: (msg: string) => void }) {
  const { comp, events, schools, roster } = useAdminCtx();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const busy = useMemo(() => new Set([...roster.keys()].filter((b) => eventsOfBib(b, events).length)), [roster, events]);
  const parsed = useMemo(() => parseRoster(text, school, schools, roster, busy), [text, school, schools, roster, busy]);
  const toSave = parsed.rows.filter((r) => r.change !== 'same');
  const added = toSave.filter((r) => r.change === 'new').length;
  const save = () => {
    setError(null);
    saveAthletes(comp!.id, school.id, Object.fromEntries(toSave.map((r) => [r.bib, r.athlete])))
      .then(() => {
        onDone(`${school.name}: נוספו ${added}, עודכנו ${toSave.length - added}`);
        // rows with errors stay in the box to be fixed
        const left = text.split(/\r?\n/).filter((_, i) => parsed.errors.some((er) => er.startsWith(`שורה ${i + 1}:`))).join('\n');
        setText((now) => (now === text ? left : now));
      })
      .catch((e) => setError(errText(e)));
  };
  return (
    <section className="card">
      <h2 className="text-xl font-bold">הדבקת רשימה מ-Excel</h2>
      <p className="my-2 text-slate-700">עמודות לפי הסדר: מספר חזה, שם, כיתה, מין. מי שלא מופיע ברשימה שהודבקה לא נמחק.</p>
      <textarea className="field min-h-32" value={text} onChange={(e) => setText(e.target.value)} aria-label={`רשימת המתחרים של ${school.name}`} />
      {error && <ErrorBox>{error}</ErrorBox>}
      {parsed.errors.length > 0 && <Lines title={`${parsed.errors.length} שורות לא יישמרו`} lines={parsed.errors} className="text-red-700" />}
      {parsed.notes.length > 0 && <Lines title={`${parsed.notes.length} יישמרו בלי כל הפרטים`} lines={parsed.notes} className="text-amber-800" />}
      {toSave.some((r) => r.change === 'changed') && (
        <Lines title="פרטים שישתנו" className="text-slate-700" lines={toSave.filter((r) => r.change === 'changed').map((r) => `${r.bib}: ${roster.get(r.bib)!.athlete.name} ${athleteCategory(roster.get(r.bib)!.athlete)} ← ${r.athlete.name} ${athleteCategory(r.athlete)}`)} />
      )}
      <button className="btn-primary mt-2" disabled={!toSave.length} onClick={save}>
        {toSave.length ? `שמור ${toSave.length} מתחרים` : 'שמור'}
      </button>
      {parsed.rows.length > 0 && !toSave.length && <span className="mr-3 text-slate-600">כל השורות כבר ברשימה.</span>}
    </section>
  );
}

function Lines({ title, lines, className }: { title: string; lines: string[]; className: string }) {
  return (
    <div className={`mt-2 ${className}`}>
      <b>{title}</b>
      <ul className="max-h-40 overflow-y-auto text-sm">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
    </div>
  );
}

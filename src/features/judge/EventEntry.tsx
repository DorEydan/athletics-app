import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { categoryLabel, eventTitle, TRACK_STATIONS, isFieldWithAttempts, isRelay, shotWeightKg, STATIONS, usesMinutes } from '../../data/disciplines';
import { entryLabel, formatResult, STATUS_LABEL } from '../../domain/format';
import { deriveFieldResult, rankEvent, type RankedRow } from '../../domain/rank';
import { planFinalEntries, selectQualifiers, type Qualifier } from '../../domain/qualify';
import { matchBib, normalizeBib, type RosterIndex } from '../../domain/roster';
import { otherSportsOverLimit, type SportsByBib } from '../../domain/sports';
import { blockingProblems, eventWarnings, missingResults } from '../../domain/validate';
import type { Attempt, CompEvent, Competition, Entry, EntryStatus, School } from '../../domain/types';
import { applyFinalPlan, deleteEntry, newId, reopenEvent, rowOwner, setEventStatus, submitEvent, writeEntry, writeTiebreak, type Actor, type EntryPatch } from '../../firebase/db';
import { Chip, ErrorBox, Medal, StatusChip, WarnBox } from '../../components/ui';
import { AddByBib } from './AddByBib';
import { useCleared } from './cleared';
import { BarPicker, currentBar, HighJumpMarks } from './HighJump';
import { RelayRunners } from './RelayRunners';
import { AttemptsField, TextField, Time60Field, TimeMinSecField } from './inputs';

interface Props {
  comp: Competition;
  event: CompEvent;
  allEvents: CompEvent[];
  schools: School[];
  roster: RosterIndex;
  /** Counted sports of every bib, for the two-sport limit. */
  usage: SportsByBib;
  actor: Actor;
  isAdmin: boolean;
}

function sortKey(id: string, e: Entry, localOrder: Map<string, number>): [number, number, number, number] {
  const created = (e.createdAt as { seconds?: number } | null | undefined)?.seconds ?? Number.MAX_SAFE_INTEGER;
  return [e.heat ?? 0, e.lane ?? 0, localOrder.get(id) ?? created, created];
}

export function EventEntry({ comp, event, allEvents, schools, roster, usage, actor, isAdmin }: Props) {
  const [drafts, setDrafts] = useState<string[]>([]);
  const [localOrder] = useState(() => new Map<string, number>());
  // rows already written from this screen: a late save must not re-create them with empty defaults
  const [created] = useState(() => new Map<string, string>());
  // numbers changed here a moment ago, until the write is settled: the next save may come before the screen knows
  const [renumbered] = useState(() => new Map<string, { from: string; to: string }>());
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const latest = useRef(event);
  latest.current = event;
  // a stored row is not a draft any more: deleted later, it must not come back as an empty one
  useEffect(() => setDrafts((d) => (d.some((id) => event.entries[id]) ? d.filter((id) => !event.entries[id]) : d)), [event.entries]);
  const [showTiebreak, setShowTiebreak] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const relay = isRelay(event);
  const locked = event.status === 'locked';
  // a finished event changes only after someone opens it again on purpose; the rules refuse it too
  const canEdit = isAdmin || (!locked && event.status !== 'submitted');
  const [cutoffTie, setCutoffTie] = useState<{ tied: Qualifier[]; room: number; allFit: boolean; copyHeatTimes: boolean } | null>(null);
  const ranking = useMemo(() => rankEvent(event, comp.scoring), [event, comp.scoring]);
  /** The first tie that waits for a decision. */
  const tiedGroup = useMemo(() => {
    const tied = ranking.rows.filter((r) => r.unresolvedTie);
    return tied.filter((r) => r.place === tied[0].place);
  }, [ranking]);
  const sportsOver = useCallback((bib: string | undefined) => otherSportsOverLimit(bib, event.discipline, usage, comp.sportsExceptions), [event.discipline, usage, comp.sportsExceptions]);
  const warnings = useMemo(() => eventWarnings(event, roster, sportsOver), [event, roster, sportsOver]);
  const schoolName = useMemo(() => new Map(schools.map((s) => [s.id, s.name])), [schools]);
  const tooMany = useMemo(() => blockingProblems(event, schoolName), [event, schoolName]);
  const missing = useMemo(() => missingResults(event, schoolName), [event, schoolName]);
  const blocking = useMemo(() => [...tooMany, ...missing], [tooMany, missing]);
  const highJump = event.discipline === 'highJump';
  const { clearedIn, clear, show } = useCleared(comp.id);
  const hidden = isAdmin ? [] : clearedIn(event);
  // children cleared from the page do not decide where the bar starts
  const [bar, setBar] = useState(() => currentBar({ ...event, entries: Object.fromEntries(Object.entries(event.entries).filter(([id]) => !hidden.includes(id))) }));
  const hiddenMissing = hidden.filter((id) => ranking.rows.some((r) => r.entryId === id && r.status === 'ok' && r.result === null)).length;
  const countText = (n: number) => (relay ? (n === 1 ? 'נבחרת אחת' : `${n} נבחרות`) : n === 1 ? 'מתחרה אחד' : `${n} מתחרים`);

  const rowById = useMemo(() => new Map(ranking.rows.map((r) => [r.entryId, r])), [ranking]);

  const ids = useMemo(() => {
    const existing = Object.keys(event.entries);
    const all = [...existing.filter((id) => !hidden.includes(id)), ...drafts.filter((d) => !event.entries[d])];
    return all.sort((a, b) => {
      const ka = event.entries[a] ? sortKey(a, event.entries[a], localOrder) : [Infinity, 0, localOrder.get(a) ?? 0, 0];
      const kb = event.entries[b] ? sortKey(b, event.entries[b], localOrder) : [Infinity, 0, localOrder.get(b) ?? 0, 0];
      for (let i = 0; i < 4; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
      // rows from one start list share a creation time: keep them in a fixed order (bib, then id)
      const ba = event.entries[a]?.bib ?? '', bb = event.entries[b]?.bib ?? '';
      return ba.localeCompare(bb, undefined, { numeric: true }) || a.localeCompare(b);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event.entries, drafts, localOrder, hidden.join()]);

  const fail = (e: unknown) => setError(/permission|insufficient/i.test(String(e)) ? 'הפעולה לא התקבלה. ייתכן שהמקצה הסתיים או ננעל בינתיים, או שהקוד הוחלף.' : e instanceof Error ? e.message : String(e));
  // a refused edit is listed in the red box above the page, with what was typed
  const refused = (e: unknown) => { if (!/permission|insufficient/i.test(String(e))) fail(e); };

  const save = (entryId: string, patch: EntryPatch, resultChanged: boolean) => {
    const existing = event.entries[entryId];
    const isNew = !existing && !created.has(entryId);
    const moved = renumbered.get(entryId);
    const who = !existing ? created.get(entryId) : moved?.from === rowOwner(existing) ? moved.to : rowOwner(existing);
    const next = rowOwner({ ...existing, ...patch });
    if (existing && next !== who) renumbered.set(entryId, { from: rowOwner(existing), to: next });
    let full: EntryPatch = patch;
    if (isNew) full = { name: '', schoolId: '', result: null, status: 'ok', ...patch };
    if (!existing) created.set(entryId, rowOwner(patch) || who || '');
    // a refused automatic "open" (someone already submitted) is harmless: the result is a separate write
    if (event.status === 'scheduled') setEventStatus(comp.id, event.id, 'open', actor).catch(() => {});
    const label = `${relay ? (schoolName.get(full.schoolId ?? existing?.schoolId ?? '') ?? 'נבחרת') : entryLabel({ name: full.name ?? existing?.name ?? '', bib: full.bib ?? existing?.bib })} – ${eventTitle(event)}`;
    const settled = () => { if (renumbered.get(entryId)?.to === next) renumbered.delete(entryId); };
    writeEntry(comp.id, event.id, entryId, full, actor, { before: existing ?? null, who, isNew, label, clearTiebreak: !!existing?.tiebreak && (resultChanged || next !== who) }).then(settled, (e) => { settled(); refused(e); });
  };

  /** One online step at a time. */
  const step = (run: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    const timer = window.setTimeout(() => setSlow(true), 12_000);
    run().catch(fail).finally(() => {
      window.clearTimeout(timer);
      setSlow(false);
      setBusy(false);
    });
  };

  const addRow = () => {
    const id = newId();
    localOrder.set(id, Date.now());
    setDrafts((d) => [...d, id]);
  };

  /** Only on this judge's screen: nothing is removed from the system. */
  const clearPage = (rowIds: string[]) => {
    clear([{ eventId: event.id, ids: rowIds.filter((id) => event.entries[id]) }]);
    setDrafts([]);
    // new jumpers start from the first height
    setBar(event.startHeightCm ?? 100);
    window.scrollTo({ top: 0 });
  };

  const finish = () => {
    if (ranking.blockingTie || blocking.length) return;
    const n = ranking.rows.filter((r) => r.place !== null).length;
    const podium = ranking.rows.filter((r) => r.place !== null && r.place <= 3).map((r) => `${r.place}. ${isRelay(event) ? (schoolName.get(r.entry.schoolId) ?? '?') : entryLabel(r.entry)}`).join('\n');
    const warn = warnings.length
      ? `\n\n⚠️ לבדוק לפני סיום:\n${warnings.slice(0, 5).map((w) => `• ${w.entryId && event.entries[w.entryId] ? `${entryLabel(event.entries[w.entryId])}: ` : ''}${w.message}`).join('\n')}${warnings.length > 5 ? `\n…ועוד ${warnings.length - 5}` : ''}`
      : '';
    if (window.confirm(`לסיים את המקצה?\n${n} מתחרים עם תוצאה.\n\n${podium}${warn}`)) {
      step(() => submitEvent(comp.id, event, actor));
    }
  };

  const reopen = () => step(() => reopenEvent(comp.id, event.id, actor));

  const heatsOfCategory = event.round === 'heats' ? allEvents.filter((e) => e.qualifiesTo === event.qualifiesTo) : [];
  const finalEvent = event.qualifiesTo ? allEvents.find((e) => e.id === event.qualifiesTo) : undefined;

  const heatsDone = heatsOfCategory.every((e) => e.status === 'submitted' || e.status === 'locked');

  const generateFinal = (copyHeatTimes: boolean, advancing?: Qualifier[]) => {
    if (!finalEvent) return;
    if (finalEvent.status === 'locked') return setError('הגמר נעול');
    if (finalEvent.status === 'submitted' && !isAdmin) return setError('הגמר כבר הסתיים. כדי לעדכן את הרשימה, פתחו אותו מחדש במסך של הגמר.');
    const all = selectQualifiers(heatsOfCategory, comp.run60Qualifiers);
    if (all.tieAtCutoff && !advancing) return setCutoffTie({ tied: all.tied, room: all.room, allFit: all.qualifiers.length <= 8, copyHeatTimes });
    const qualifiers = advancing ? all.qualifiers.filter((q) => !all.tied.includes(q) || advancing.some((a) => a.sourceEntryId === q.sourceEntryId)) : all.qualifiers;
    if (!qualifiers.length) return setError('אין זמנים במוקדמות');
    const plan = planFinalEntries(finalEvent, qualifiers, copyHeatTimes);
    if (plan.lost.length) return setError(`בגמר כבר רשומה תוצאה או סטטוס ל-${plan.lost.map(entryLabel).join(', ')}, שלפי המוקדמות לא עולה. הרשימה לא שונתה. אם הגמר באמת צריך להשתנות, מחקו את השורה במסך של הגמר ונסו שוב.`);
    let msg = `${qualifiers.length} עולים לגמר:\n` + qualifiers.map((q, i) => `${i + 1}. ${entryLabel(q.entry)} (${schoolName.get(q.entry.schoolId) ?? '?'}) ${formatResult('time', q.time)}`).join('\n');
    // ranking by heat times closes the final at once, so it has to pass the same checks as "finish"
    const ranked = { ...finalEvent, entries: { ...Object.fromEntries(Object.entries(finalEvent.entries).filter(([id]) => !plan.remove.includes(id))), ...plan.set } };
    const open = copyHeatTimes ? [...(rankEvent(ranked, comp.scoring).blockingTie ? ['יש שוויון שצריך להכריע'] : []), ...blockingProblems(ranked, schoolName), ...missingResults(ranked, schoolName)] : [];
    if (copyHeatTimes) msg += open.length ? `\n\nהגמר יקבל את זמני המוקדמות, אבל יישאר פתוח:\n${open.join('\n')}\nתקנו בגמר ולחצו "סיים מקצה".` : `\n\nהגמר יקבל את זמני המוקדמות ויסומן כהוגש.`;
    if (plan.hasExistingResults && !copyHeatTimes) msg += `\n\n⚠️ בגמר כבר יש תוצאות. תוצאות של מי שעדיין עולה יישמרו.`;
    if (!window.confirm(msg)) return;
    if (plan.hasExistingResults && !window.confirm('אישור שני: לעדכן את רשימת הגמר?')) return;
    step(() => applyFinalPlan(comp.id, finalEvent, heatsOfCategory, plan, actor, { copyTimes: copyHeatTimes, submit: copyHeatTimes && !open.length }));
  };

  const isTrack = TRACK_STATIONS.includes(event.station);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-slate-700">
        <span className="text-lg font-semibold">{event.scheduledAt}</span>
        <span>·</span>
        <span>{STATIONS[event.station]}</span>
        {event.startHeightCm && <span>· גובה התחלה {formatResult('height', event.startHeightCm)}</span>}
        {shotWeightKg(event) && <span className="font-bold">· כדור {shotWeightKg(event)} ק"ג</span>}
        {event.maxPerSchool && <span>· עד {event.maxPerSchool} מבית ספר</span>}
        {!event.scored && <span className="rounded bg-slate-100 px-2 text-sm">לא מנוקד</span>}
        <StatusChip status={event.status} />
      </div>

      <FieldRules discipline={event.discipline} />

      {error && (
        <ErrorBox>
          {error}{' '}
          <button className="underline" onClick={() => setError(null)}>
            סגור
          </button>
        </ErrorBox>
      )}
      {locked && !isAdmin && <WarnBox>המקצה נעול. לתיקון יש לפנות למנהל.</WarnBox>}
      {event.status === 'submitted' && !isAdmin && (
        <div className="my-3 flex flex-wrap items-center gap-2 rounded-lg border-2 border-green-600 bg-green-50 p-3">
          <span className="min-w-40 flex-1"><b>המקצה הסתיים.</b> כדי לתקן, פותחים אותו מחדש, ובסוף לוחצים שוב "סיים מקצה".</span>
          <button className="btn-secondary" disabled={busy} onClick={reopen}>פתח מחדש להזנה</button>
        </div>
      )}
      {cutoffTie && (
        <CutoffDialog
          {...cutoffTie}
          schoolName={schoolName}
          onClose={() => setCutoffTie(null)}
          onChoose={(chosen) => {
            setCutoffTie(null);
            generateFinal(cutoffTie.copyHeatTimes, chosen);
          }}
        />
      )}

      <LivePodium rows={ranking.rows.filter((r) => !hidden.includes(r.entryId))} measure={event.measure} schoolName={schoolName} relay={relay} />

      {ranking.blockingTie && (
        <WarnBox>
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex-1 font-bold">⚖️ יש שוויון בתוצאה {tiePlacesText(ranking.rows)}. אין מקום משותף – צריך להכריע.</span>
            {canEdit && (
              <button className="btn-primary" onClick={() => setShowTiebreak(true)}>
                הכרע שוויון
              </button>
            )}
          </div>
        </WarnBox>
      )}
      {showTiebreak && tiedGroup.length > 0 && (
        <TiebreakDialog
          // a result changed while the dialog is open: start over with the new tie
          key={tiedGroup.map((r) => `${r.entryId}:${r.result}`).join()}
          group={tiedGroup}
          schoolName={schoolName}
          onClose={() => setShowTiebreak(false)}
          onSave={(order) => {
            step(() => writeTiebreak(comp.id, event, order, actor));
            setShowTiebreak(false);
          }}
        />
      )}

      {tooMany.length > 0 && (
        <ErrorBox>
          ⛔ אי אפשר לסיים את המקצה:
          {tooMany.map((b) => (
            <div key={b}>{b}</div>
          ))}
        </ErrorBox>
      )}
      {highJump && <BarPicker event={event} bar={bar} onChange={setBar} />}

      {warnings.filter((w) => w.entryId === null).map((w, i) => (
        <WarnBox key={i}>{w.message}</WarnBox>
      ))}

      {hidden.length > 0 && (
        <div role="status" className={`mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 ${hiddenMissing ? 'border-2 border-amber-500 bg-amber-50' : 'bg-slate-100'}`}>
          <span>
            <b>{countText(hidden.length)}</b> לא {hidden.length === 1 ? 'מוצג' : 'מוצגים'} בעמוד הזה. הכול שמור במערכת.
            {hiddenMissing > 0 && <b className="block text-amber-900">⏳ {hiddenMissing === 1 ? 'לאחד מהם' : `ל-${hiddenMissing} מהם`} עוד אין תוצאה.</b>}
          </span>
          <button type="button" className="btn-secondary min-h-11 text-base" onClick={() => show([event.id])}>הצג שוב</button>
        </div>
      )}

      {canEdit && !relay && event.status !== 'submitted' && event.status !== 'locked' && (
        <AddByBib
          event={event}
          schools={schools}
          roster={roster}
          sportsOver={sportsOver}
          isHidden={(id) => hidden.includes(id)}
          onShow={(id) => show([event.id], id)}
          onAdd={(row) => {
            const id = newId();
            localOrder.set(id, Date.now());
            save(id, row, false);
            return () => {
              const now = latest.current.entries[id];
              if (!now) return;
              if (now.result !== null || now.status !== 'ok' || now.hj || now.tries) return setError(`ל-${entryLabel(now)} כבר נרשם משהו. כדי למחוק: "פרטים" בשורה שלו, ואז 🗑.`);
              deleteEntry(comp.id, event.id, id, now, actor).catch(refused);
            };
          }}
        />
      )}

      <div className="space-y-3">
        {ids.map((id, i) => {
          const heat = event.entries[id]?.heat;
          const prevHeat = i > 0 ? event.entries[ids[i - 1]]?.heat : undefined;
          return (
          <div key={id}>
          {isTrack && heat && heat !== prevHeat && (
            <div className="mb-1 mt-4 flex items-center justify-between">
              <h3 className="text-xl font-bold text-brand">מקצה {heat}</h3>
              {!isAdmin && (
                <button type="button" className="min-h-11 px-2 text-base underline" onClick={() => clearPage(ids.filter((x) => event.entries[x]?.heat === heat))}>
                  נקה מהעמוד
                </button>
              )}
            </div>
          )}
          <EntryRow
            id={id}
            event={event}
            entry={event.entries[id]}
            ranked={rowById.get(id)}
            schools={schools}
            roster={roster}
            isAdmin={isAdmin}
            disabled={!canEdit}
            showHeatLane={isTrack}
            bar={bar}
            warnings={warnings.filter((w) => w.entryId === id).map((w) => w.message)}
            onSave={(patch, resultChanged) => save(id, patch, resultChanged)}
            onDelete={() => {
              const e = event.entries[id];
              if (!e) return setDrafts((d) => d.filter((x) => x !== id));
              if (window.confirm(`למחוק את ${relay ? (schoolName.get(e.schoolId) ?? 'השורה') : entryLabel(e)}?`)) deleteEntry(comp.id, event.id, id, e, actor).catch(refused);
            }}
          />
          </div>
          );
        })}
      </div>

      {canEdit && relay && (
        <button className="btn-secondary mt-3 w-full" onClick={addRow}>
          ➕ נבחרת
        </button>
      )}

      {ranking.blockingTie && canEdit && event.status !== 'submitted' && event.status !== 'locked' && (
        <p className="mt-4 font-semibold text-amber-800">
          ⚖️ יש שוויון {tiePlacesText(ranking.rows)}.{' '}
          <button type="button" className="underline" onClick={() => setShowTiebreak(true)}>הכרע שוויון</button>
        </p>
      )}
      {missing.length > 0 && canEdit && event.status !== 'submitted' && event.status !== 'locked' && (
        <p className="mt-4 font-semibold text-slate-700">
          {missing.map((m) => <span key={m} className="block">⏳ {m}</span>)}
          {hiddenMissing > 0 && <button type="button" className="min-h-11 text-brand underline" onClick={() => show([event.id])}>הצג את מי שלא מופיע בעמוד</button>}
        </p>
      )}
      <div className="mt-6 flex flex-wrap gap-2">
        {canEdit && event.status !== 'submitted' && event.status !== 'locked' && (
          <button className="btn-primary flex-1" disabled={busy || ranking.blockingTie || blocking.length > 0 || Object.keys(event.entries).length === 0} onClick={finish}>
            {slow ? 'הקליטה חלשה, עוד מנסים…' : busy ? 'רגע…' : '✔ סיים מקצה'}
          </button>
        )}
        {event.status === 'submitted' && isAdmin && (
          <button className="btn-ghost" disabled={busy} onClick={reopen}>
            פתח מחדש להזנה
          </button>
        )}
        {isAdmin && event.status !== 'locked' && (
          <button className="btn-secondary" disabled={ranking.blockingTie || blocking.length > 0} onClick={() => {
            if (!Object.keys(event.entries).length && !window.confirm('אין אף רשום במקצה. לנעול אותו כמקצה שלא התקיים?')) return;
            const open = warnings.filter((w) => w.entryId);
            if (open.length && !window.confirm(`יש ${open.length} הערות על הרשומים במקצה הזה:\n${open.slice(0, 5).map((w) => `• ${entryLabel(event.entries[w.entryId!])}: ${w.message}`).join('\n')}\n\nלנעול בכל זאת?`)) return;
            setEventStatus(comp.id, event.id, 'locked', actor).catch(fail);
          }}>
            🔒 נעל
          </button>
        )}
        {isAdmin && event.status === 'locked' && (
          <button className="btn-secondary" onClick={() => setEventStatus(comp.id, event.id, 'submitted', actor).catch(fail)}>
            🔓 בטל נעילה
          </button>
        )}
      </div>

      {event.round === 'heats' && finalEvent && (
        <div className="card mt-6 space-y-2">
          <h3 className="text-lg font-bold">עלייה לגמר ({eventTitle(finalEvent)})</h3>
          <p className="text-slate-700">
            {comp.run60Qualifiers} הזמנים הטובים מכל מקצי המוקדמות של {categoryLabel(event)} עולים לגמר. אפשר ליצור מחדש אחרי תיקון – הרשימה מתעדכנת ולא מוכפלת.
          </p>
          {!heatsDone && <p className="font-semibold text-amber-800">קודם צריך לסיים את מקצה המוקדמות ("סיים מקצה").</p>}
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={busy || !heatsDone} onClick={() => generateFinal(false)}>
              צור רשימת גמר
            </button>
            {isAdmin && (
              <button className="btn-ghost" disabled={busy || !heatsDone} onClick={() => generateFinal(true)}>
                הגמר לא נערך – דרג לפי מוקדמות
              </button>
            )}
          </div>
        </div>
      )}

      {!isAdmin && ids.length > 0 && (
        <div className="mt-10 border-t border-slate-300 pt-4">
          <button type="button" className="btn min-h-12 w-full border-2 border-slate-300 text-base text-slate-800 active:bg-slate-100" onClick={() => clearPage(ids)}>
            נקה את העמוד
          </button>
          <p className="mt-1 text-center text-slate-600">מפנה מקום ל{relay ? 'נבחרות אחרות' : 'מתחרים אחרים'}. התוצאות נשארות שמורות במערכת, ואפשר להציג אותן שוב.</p>
        </div>
      )}
    </div>
  );
}

/** Judging rules for the field events: the city document plus the general rules it leaves out. */
const FIELD_RULES: Partial<Record<CompEvent['discipline'], string[]>> = {
  shotPut: [
    'ביד אחת, מהמקום. הכדור צמוד לצוואר או לסנטר ונהדף מהכתף.',
    'פסילה: זריקה במקום הדיפה (היד יורדת מתחת לכתף או נמשכת לאחור), דריכה על קו ההדיפה או מעבר לו לפני שהכדור נחת, כדור שנוחת על קווי הגזרה או מחוץ להם.',
    'מדידה: מהסימן הקרוב ביותר של הכדור אל הקצה הפנימי של קו ההדיפה. מעגלים כלפי מטה לס"מ שלם.',
  ],
  highJump: [
    'כל סגנון, בניתור מרגל אחת בלבד. 2 ניסיונות בכל גובה.',
    'שוויון בגובה: מנצח מי שיש לו פחות כישלונות בסך הכול, עד הגובה האחרון שעבר.',
    'גם מספר הכישלונות שווה: מקום משותף, ועל המקום הבא מדלגים. אין מה להכריע.',
  ],
  longJump: [
    'ניתור מרגל אחת. דריכה מעבר לקו הניתור: פסילה.',
    'מדידה: מהסימן הקרוב ביותר בחול שהשאיר הגוף אל קו הניתור. מעגלים כלפי מטה לס"מ שלם.',
  ],
};

function FieldRules({ discipline }: { discipline: CompEvent['discipline'] }) {
  const rules = FIELD_RULES[discipline];
  if (!rules) return null;
  return (
    <details className="mb-3 rounded-lg border border-slate-300 bg-white px-3 py-2">
      <summary className="cursor-pointer font-semibold">📏 כללי שיפוט ומדידה</summary>
      <ul className="mt-2 list-disc space-y-1 pr-5 text-slate-700">
        {rules.map((r) => <li key={r}>{r}</li>)}
      </ul>
    </details>
  );
}

function LivePodium({ rows, measure, schoolName, relay }: { rows: RankedRow[]; measure: CompEvent['measure']; schoolName: Map<string, string>; relay: boolean }) {
  const top = rows.filter((r) => r.place !== null && r.place <= 3);
  if (!top.length) return null;
  return (
    <div className="mb-4 rounded-xl border-2 border-brand bg-brand-soft p-3">
      <div className="mb-1 text-sm font-bold text-brand">דירוג נוכחי</div>
      <ol className="space-y-1">
        {top.map((r) => (
          <li key={r.entryId} className="flex items-center gap-2 text-lg">
            <Medal place={r.unresolvedTie ? null : r.place} />
            <span className="flex-1 font-semibold">
              {relay ? (schoolName.get(r.entry.schoolId) ?? '?') : entryLabel(r.entry)}
              {!relay && <span className="font-normal text-slate-600"> · {schoolName.get(r.entry.schoolId) ?? '?'}</span>}
              {r.unresolvedTie && <span className="text-amber-700"> (שוויון)</span>}
              {r.shared && <span className="font-normal text-slate-600"> (מקום משותף)</span>}
            </span>
            <span className="font-bold tabular-nums">
              {formatResult(measure, r.result)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function EntryRow({ id, event, entry, ranked, schools, roster, isAdmin, disabled, showHeatLane, bar, warnings, onSave, onDelete }: {
  id: string; event: CompEvent; entry: Entry | undefined; ranked: RankedRow | undefined; schools: School[]; roster: RosterIndex; isAdmin: boolean;
  disabled: boolean; showHeatLane: boolean; bar: number; warnings: string[];
  onSave: (patch: EntryPatch, resultChanged: boolean) => void; onDelete: () => void;
}) {
  const e: Entry = entry ?? { name: '', schoolId: '', result: null, status: 'ok' };
  const relay = isRelay(event);
  const highJump = event.discipline === 'highJump';
  // 350 m runners break for the inside lane after the start, so no lane is kept
  const showLane = event.discipline !== 'run350';
  const [pickSchool, setPickSchool] = useState(false);
  const school = schools.find((s) => s.id === e.schoolId);
  // rows prepared by HQ (or already filled) show one summary line; details open on demand
  const complete = !!entry && !!school && (relay || !!e.bib);
  const [editing, setEditing] = useState(!complete);
  const compact = complete && (!editing || disabled);
  const hit = e.bib ? roster.get(e.bib) : undefined;
  // the name is the roster's: nothing to type, unless the judge says it is another child
  const listed = !!hit && !e.review && hit.athlete.name === e.name && hit.schoolId === e.schoolId;
  const differs = !!hit && !listed;
  const [bibError, setBibError] = useState<string | null>(null);
  const [bibReset, setBibReset] = useState(0);
  // HQ approved the row as it was: a new name or school is looked at again
  const recheck: EntryPatch = e.review === 'checked' ? { review: undefined } : {};
  const takeFromRoster = (bib: string) => {
    const m = matchBib(bib, roster, schools);
    if (m.kind === 'listed') return onSave({ bib, name: m.hit.athlete.name, schoolId: m.hit.schoolId, review: undefined }, false);
    // the name that came with the old number does not belong to the new one
    onSave({ bib, ...(listed ? { name: '' } : {}), ...(m.kind === 'range' ? { schoolId: m.schoolId } : {}), ...(e.review ? { review: undefined } : {}) }, false);
  };
  const setBib = (text: string) => {
    const bib = normalizeBib(text);
    if (!bib) return setBibError('צריך מספר חזה');
    if (Object.entries(event.entries).some(([other, x]) => other !== id && x.bib === bib)) return setBibError(`${bib} כבר רשום`);
    setBibError(null);
    if (bib === e.bib) return;
    // this row may already hold a result: say whose it becomes before changing the number
    const next = roster.get(bib)?.athlete.name ?? 'לא ברשימה';
    if (e.bib && !window.confirm(`להחליף את המספר ${entryLabel(e)} ל-${bib} (${next})?\nהתוצאה שבשורה תהיה של ${bib}.`)) return setBibReset((n) => n + 1);
    takeFromRoster(bib);
  };
  const setResult = (v: number | null) => onSave({ result: v }, true);
  const setAttempts = (a: Attempt[], changed: number) => {
    const { result } = deriveFieldResult(a, event.attemptsCount ?? 2);
    onSave({ attempts: a, tries: { [changed]: a[changed] }, result }, true);
  };

  return (
    <fieldset id={`row-${id}`} disabled={disabled} className={`card space-y-3 ${warnings.length ? 'border-amber-400' : ''} ${!entry ? 'border-dashed' : ''}`}>
      {compact ? (
        <div className="flex items-center gap-2">
          {ranked && ranked.place !== null && <div className="text-2xl"><Medal place={ranked.unresolvedTie ? null : ranked.place} /></div>}
          {!relay && <div className="min-w-14 text-3xl font-bold text-brand tabular-nums">{e.bib}</div>}
          <div className="flex-1">
            <div className="text-xl font-bold">{relay ? school?.name : e.name || <span className="font-normal text-slate-600">בלי שם</span>}</div>
            <div className="text-slate-600">
              {!relay && school?.name}
              {showHeatLane && (e.heat || (showLane && e.lane)) && <span>{!relay && ' · '}{showLane && e.lane ? <b className="text-slate-900">מסלול {e.lane}</b> : `מקצה ${e.heat}`}</span>}
            </div>
          </div>
          {!disabled && <button type="button" className="btn-ghost min-h-10 px-3 text-base" onClick={() => setEditing(true)}>
            ✎ פרטים
          </button>}
        </div>
      ) : (
      <>
      <div className="flex items-start gap-2">
        {ranked && ranked.place !== null && <div className="pt-7 text-2xl"><Medal place={ranked.unresolvedTie ? null : ranked.place} /></div>}
        {relay ? (
          <div className="flex-1 pt-3 text-xl font-bold">{school?.name ?? 'בחרו בית ספר'}</div>
        ) : (
          <>
            {/* saved only on leaving the field: half a number is another child's number */}
            <TextField key={bibReset} className="w-28" label="מספר חזה" inputMode="numeric" delay={3_600_000} error={bibError} value={e.bib ?? ''} onCommit={setBib} />
            {listed ? (
              <div className="flex-1 pt-7">
                <div className="text-xl font-bold">{e.name}</div>
                <div className="text-slate-600">{school?.name}</div>
              </div>
            ) : (
              <TextField className="flex-1" label={e.review ? 'שם הילד שבמקצה' : 'שם (לא חובה)'} value={e.name} placeholder="שם פרטי ומשפחה" onCommit={(v) => onSave({ name: v.trim(), ...recheck }, false)} />
            )}
          </>
        )}
        <button type="button" className="btn-ghost mt-6 px-2 text-red-700" onClick={onDelete} aria-label="מחק שורה">
          🗑
        </button>
      </div>

      {!relay && hit && (
        <div className="flex flex-wrap items-center gap-2">
          {listed && (
            <button type="button" className="btn-ghost min-h-11 text-base underline" onClick={() => onSave({ review: 'swapped', name: '' }, false)}>
              זה ילד אחר
            </button>
          )}
          {differs && (
            <button type="button" className="btn-ghost min-h-11 text-base underline" onClick={() => takeFromRoster(e.bib!)}>
              זה כן {hit.athlete.name}
            </button>
          )}
          {e.review === 'swapped' && isAdmin && (
            <button type="button" className="btn-secondary min-h-11 text-base" onClick={() => onSave({ review: 'checked' }, false)}>
              נבדק, להשאיר את {e.name || 'השורה'}
            </button>
          )}
        </div>
      )}
      {!listed && <div className="flex flex-wrap items-center gap-2">
        {school && !pickSchool ? (
          <>
            <span className="rounded-full bg-brand-soft px-3 py-1 font-semibold">{school.name}</span>
            <button type="button" className="text-sm underline" onClick={() => setPickSchool(true)}>החלף בית ספר</button>
          </>
        ) : (
          <>
            <span className="w-full text-sm text-slate-600">בית ספר</span>
            {schools.map((s) => (
              <Chip key={s.id} active={e.schoolId === s.id} onClick={() => { setPickSchool(false); onSave({ schoolId: s.id, ...(relay ? {} : recheck) }, false); }}>
                {s.shortName || s.name}
              </Chip>
            ))}
          </>
        )}
        {!schools.length && <span className="text-red-700">אין בתי ספר – המנהל צריך להוסיף במסך ההגדרות</span>}
      </div>}

      {showHeatLane && (
        <div className="flex flex-wrap items-end gap-3">
          {!relay && <TextField className="w-20" label="מקצה" inputMode="numeric" value={e.heat ? String(e.heat) : ''} onCommit={(v) => onSave({ heat: v ? Number(v) || undefined : undefined }, false)} />}
          {showLane && <TextField className="w-20" label="מסלול" inputMode="numeric" value={e.lane ? String(e.lane) : ''} onCommit={(v) => onSave({ lane: v ? Number(v) || undefined : undefined }, false)} />}
          {complete && (
            <button type="button" className="btn-ghost min-h-10 text-base" onClick={() => setEditing(false)}>
              סגור פרטים
            </button>
          )}
        </div>
      )}
      {!showHeatLane && complete && (
        <button type="button" className="btn-ghost min-h-10 text-base" onClick={() => setEditing(false)}>
          סגור פרטים
        </button>
      )}
      </>
      )}

      {/* jump marks first: the status menu is rarely needed */}
      {highJump && (entry ? <HighJumpMarks entry={e} bar={bar} onSave={(patch) => onSave(patch, true)} /> : <div className="text-sm text-slate-500">מלאו מספר חזה כדי לסמן קפיצות</div>)}
      {relay && <RelayRunners entry={e} roster={roster} schools={schools} onSave={(patch) => onSave(patch, false)} />}

      {/* keyed by the child: a time typed for one must not be saved for another when HQ changes the number */}
      <div className="flex flex-wrap items-end gap-3">
        {!highJump && (
          <div key={rowOwner(entry)} className="min-w-40 flex-1">
            {isFieldWithAttempts(event) ? (
              <AttemptsField attempts={e.attempts ?? []} count={event.attemptsCount ?? 2} onCommit={setAttempts} />
            ) : usesMinutes(event) ? (
              <TimeMinSecField value={e.result} onCommit={setResult} />
            ) : (
              <Time60Field value={e.result} onCommit={setResult} />
            )}
          </div>
        )}
        <label className="block">
          <span className="mb-1 block text-sm text-slate-600">סטטוס</span>
          <select className="field w-32" value={e.status} onChange={(ev) => onSave({ status: ev.target.value as EntryStatus }, true)}>
            {(['ok', 'DNS', 'DNF', 'DQ', 'NM'] as EntryStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
      </div>


      {(isFieldWithAttempts(event) || highJump) && ranked?.result != null && (
        <div className="text-slate-700">
          תוצאה: <b>{formatResult(event.measure, ranked.result)}</b>
        </div>
      )}
      {ranked?.status === 'NM' && e.status === 'ok' && <div className="text-amber-800">ללא תוצאה (כל הניסיונות נכשלו)</div>}
      {warnings.map((w, i) => (
        <div key={i} className="text-sm font-semibold text-amber-800">
          ⚠️ {w}
        </div>
      ))}
    </fieldset>
  );
}

function TiebreakDialog({ group, schoolName, onSave, onClose }: {
  group: RankedRow[]; schoolName: Map<string, string>; onSave: (orderedIds: string[]) => void; onClose: () => void;
}) {
  const firstPlace = group[0]?.place;
  const [order, setOrder] = useState(group.map((r) => r.entryId));
  const byId = new Map(group.map((r) => [r.entryId, r]));
  const move = (i: number, d: number) => {
    const n = [...order];
    [n[i], n[i + d]] = [n[i + d], n[i]];
    setOrder(n);
  };
  return (
    <Dialog title={`הכרעת שוויון – מקום ${firstPlace}`} onClose={onClose}>
        <p className="mb-3 text-slate-700">סדר מהראשון לאחרון לפי החלטת השופט:</p>
        <ol className="space-y-2">
          {order.map((id, i) => {
            const r = byId.get(id)!;
            return (
              <li key={id} className="flex items-center gap-2 rounded-lg border-2 border-slate-200 p-2">
                <span className="w-8 text-center text-xl font-bold">{(firstPlace ?? 1) + i}</span>
                <span className="flex-1">
                  {entryLabel(r.entry)} · {schoolName.get(r.entry.schoolId) ?? '?'}
                </span>
                <button className="btn-ghost px-3" disabled={i === 0} onClick={() => move(i, -1)} aria-label="הזז למעלה">
                  ▲
                </button>
                <button className="btn-ghost px-3" disabled={i === order.length - 1} onClick={() => move(i, 1)} aria-label="הזז למטה">
                  ▼
                </button>
              </li>
            );
          })}
        </ol>
        <div className="mt-4 flex gap-2">
          <button className="btn-primary flex-1" onClick={() => onSave(order)}>
            שמור הכרעה
          </button>
          <button className="btn-ghost" onClick={onClose}>
            ביטול
          </button>
        </div>
    </Dialog>
  );
}

/** Equal times on the last qualifying place: the judge says who runs the final. */
function CutoffDialog({ tied, room, allFit, schoolName, onChoose, onClose }: {
  tied: Qualifier[]; room: number; /** 8 lanes */ allFit: boolean; schoolName: Map<string, string>; onChoose: (chosen: Qualifier[]) => void; onClose: () => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  // room for one: choosing another child replaces the choice
  const toggle = (id: string) => setPicked((p) => (room === 1 ? [id] : p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  return (
    <Dialog title="שוויון על העלייה לגמר" onClose={onClose}>
      <p className="mb-3 text-slate-700">ל-{tied.length} רצים אותו זמן ({formatResult('time', tied[0].time)}), ויש מקום ל-{room}. סמנו מי עולה.</p>
      <ul className="space-y-2">
        {tied.map((q) => (
          <li key={q.sourceEntryId}>
            <label className="flex min-h-12 items-center gap-3 rounded-lg border-2 border-slate-300 px-3 py-2">
              <input type={room === 1 ? 'radio' : 'checkbox'} name="advance" className="h-6 w-6" checked={picked.includes(q.sourceEntryId)} onChange={() => toggle(q.sourceEntryId)} />
              <span className="flex-1"><b>{entryLabel(q.entry)}</b><span className="block text-slate-600">{schoolName.get(q.entry.schoolId) ?? '?'}{q.entry.heat && `, מקצה ${q.entry.heat}`}{q.entry.lane && `, מסלול ${q.entry.lane}`}</span></span>
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn-primary flex-1" disabled={picked.length !== room} onClick={() => onChoose(tied.filter((q) => picked.includes(q.sourceEntryId)))}>
          {room === 1 ? 'אישור העלייה' : `העלה ${room} מסומנים`}
        </button>
        {allFit && <button className="btn-ghost underline" onClick={() => onChoose(tied)}>כולם עולים</button>}
        <button className="btn-ghost" onClick={onClose}>ביטול</button>
      </div>
    </Dialog>
  );
}

/** Native modal: keeps the focus inside, closes with Escape, and scrolls when the list is long. */
function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} className="mx-auto mb-0 mt-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-4 backdrop:bg-black/40 sm:mb-auto sm:rounded-2xl">
      <h3 className="mb-2 text-xl font-bold">{title}</h3>
      {children}
    </dialog>
  );
}

/** "על מקום 2 (2 מתחרים)" / "על המקומות 1 ו-3": names the places that wait for a tiebreak. */
function tiePlacesText(rows: { place: number | null; unresolvedTie: boolean }[]): string {
  const sizes = new Map<number, number>();
  for (const r of rows) if (r.unresolvedTie && r.place !== null) sizes.set(r.place, (sizes.get(r.place) ?? 0) + 1);
  const ranges = [...sizes].sort((a, b) => a[0] - b[0]).map(([p, n]) => `${p}–${p + n - 1}`);
  if (!ranges.length) return '';
  return ranges.length === 1 ? `במקומות ${ranges[0]}` : `במקומות ${ranges.slice(0, -1).join(', ')} ו-${ranges[ranges.length - 1]}`;
}

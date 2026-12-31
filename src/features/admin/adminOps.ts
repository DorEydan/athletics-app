import {
  addDoc, collection, FieldPath, runTransaction, deleteDoc, deleteField, doc, getDoc, getDocs, query, serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { DEFAULT_POINTS, QUALIFIERS_60 } from '../../data/disciplines';
import { buildSeedEvents } from '../../data/schedule.seed';
import { DEFAULT_SCHOOLS } from '../../data/schools.seed';
import type { Athlete, CompEvent, Competition, Discipline, Entry, School } from '../../domain/types';
import { getDb } from '../../firebase/init';
import { getFbAuth } from '../../firebase/auth';
import { newFieldCode, newId, normalizeCode, paths, USAGE_ID } from '../../firebase/db';
import type { AuditRecord } from '../../domain/auditLog';
import { withTries } from '../../domain/attempts';
import { sameRow } from '../../domain/review';
import { normalizeBib } from '../../domain/roster';

/** Every owner action is written to the same audit log as results. */
function logAdmin(compId: string, action: string, after: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const uid = getFbAuth().currentUser?.uid;
  if (!uid) return Promise.resolve();
  const clean = Object.fromEntries(Object.entries(after).map(([k, v]) => [k, v ?? null]));
  return addDoc(collection(getDb(), paths.audit(compId)), { ...extra, action: `admin:${action}`, after: clean, by: uid, byName: 'מנהל', at: serverTimestamp() }).then(() => undefined);
}

/** The code currently in use (kept when switching competitions). */
async function currentCode(): Promise<string> {
  return (await readSecrets())?.judgeCode || newFieldCode();
}

export const DEFAULT_COMP: Omit<Competition, 'id' | 'name' | 'date'> = {
  venue: '',
  status: 'setup',
  scoring: { points: DEFAULT_POINTS, relayMultiplier: 1 },
  run60Qualifiers: QUALIFIERS_60,
  publicNames: 'full',
  publicLive: true,
};

/** Create a competition with all 37 events from the schedule and the default schools. Becomes active with a fresh judge code. */
export async function createCompetition(name: string, date: string, makeActive: boolean): Promise<string> {
  const db = getDb();
  const compId = `${date || 'comp'}-${newId(6)}`;
  const batch = writeBatch(db);
  batch.set(doc(db, paths.comp(compId)), { ...DEFAULT_COMP, name, date, createdAt: serverTimestamp() });
  for (const ev of buildSeedEvents()) {
    const { id, ...data } = ev;
    batch.set(doc(db, paths.event(compId, id)), data);
  }
  DEFAULT_SCHOOLS.forEach((name, order) => batch.set(doc(collection(db, paths.schools(compId))), { name, order }));
  await batch.commit();
  await logAdmin(compId, 'create', { name, date });
  if (makeActive) await activateCompetition(compId);
  return compId;
}

/** Point meta/active at a competition. Judges of the previous one are disconnected. */
export async function activateCompetition(compId: string) {
  const db = getDb();
  const code = await currentCode();
  const batch = writeBatch(db);
  batch.set(doc(db, paths.active), { compId });
  batch.set(doc(db, paths.secrets), { judgeCode: code, compId });
  await batch.commit();
  await logAdmin(compId, 'activate');
}

/** Change the field code: everyone who joined with the old one is disconnected. */
export async function setFieldCode(compId: string, code: string) {
  const judgeCode = normalizeCode(code);
  if (judgeCode.length < 4) throw new Error('הקוד צריך להיות לפחות 4 תווים');
  await setDoc(doc(getDb(), paths.secrets), { judgeCode, compId });
  await logAdmin(compId, 'code');
}

export async function listCompetitions(): Promise<{ id: string; name: string; date: string }[]> {
  const s = await getDocs(collection(getDb(), 'competitions'));
  return s.docs.map((d) => ({ id: d.id, name: d.data().name, date: d.data().date })).sort((a, b) => b.date.localeCompare(a.date));
}

export async function saveSchools(compId: string, names: string[], existing: School[]) {
  const db = getDb();
  const batch = writeBatch(db);
  let order = existing.length;
  const have = new Set(existing.map((s) => s.name.trim()));
  for (const raw of names) {
    const name = raw.trim();
    if (!name || have.has(name)) continue;
    have.add(name);
    batch.set(doc(collection(db, paths.schools(compId))), { name, order: order++ });
  }
  await batch.commit();
  await logAdmin(compId, 'schools', { count: order - existing.length });
}

export async function updateSchool(compId: string, id: string, data: Partial<School>) {
  const clean = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v === undefined ? deleteField() : v]));
  await updateDoc(doc(getDb(), `${paths.schools(compId)}/${id}`), clean);
  await logAdmin(compId, 'school', data);
}

export async function deleteSchool(compId: string, id: string, events: CompEvent[]) {
  const used = events.some((e) => Object.values(e.entries).some((x) => x.schoolId === id));
  if (used) throw new Error('לבית הספר יש תוצאות – אי אפשר למחוק. אפשר לשנות את השם.');
  const batch = writeBatch(getDb());
  batch.delete(doc(getDb(), `${paths.schools(compId)}/${id}`));
  batch.delete(doc(getDb(), `${paths.roster(compId)}/${id}`));
  await batch.commit();
  await logAdmin(compId, 'schoolDelete', { schoolId: id });
}

/** Split bib numbers evenly: 100-199 for the first school, 200-299 for the second... */
export async function assignRanges(compId: string, schools: School[]) {
  const batch = writeBatch(getDb());
  schools.forEach((s, i) => batch.update(doc(getDb(), `${paths.schools(compId)}/${s.id}`), { bibFrom: (i + 1) * 100, bibTo: (i + 1) * 100 + 99 }));
  await batch.commit();
  await logAdmin(compId, 'ranges', { count: schools.length });
}

/**
 * Add or correct one child. `rows` = the rows that already carry this bib: a corrected name is copied
 * there too, only where the old name still stands or no name was written, and without touching results. Read again inside a
 * transaction: a judge may have flagged, renumbered or deleted the row in the meantime. Needs a network.
 */
export async function saveAthlete(compId: string, schoolId: string, bib: string, athlete: Athlete, before: Athlete | null, rows: { event: CompEvent; entryId: string }[], addOnly?: School[]) {
  const db = getDb();
  const changed = await runTransaction(db, async (tx) => {
    // a new child: another HQ screen may have given the number away a moment ago
    for (const s of addOnly ?? []) {
      const taken = (await tx.get(doc(db, `${paths.roster(compId)}/${s.id}`))).data()?.athletes?.[bib] as Athlete | undefined;
      if (taken) throw new Error(`מספר ${bib} כבר שייך ל${taken.name} (${s.name})`);
    }
    const rename = before ? rows.filter((r) => r.event.entries[r.entryId]?.name !== athlete.name) : [];
    const ids = [...new Set(rename.map((r) => r.event.id))];
    const fresh = new Map<string, Record<string, Entry>>();
    for (const id of ids) fresh.set(id, ((await tx.get(doc(db, paths.event(compId, id)))).data()?.entries ?? {}) as Record<string, Entry>);
    let n = 0;
    for (const id of ids) {
      const upd: Record<string, unknown> = {};
      for (const { entryId } of rename.filter((r) => r.event.id === id)) {
        const entry = fresh.get(id)![entryId];
        if (!entry) continue;
        const slot = entry.runnerBibs?.indexOf(bib) ?? -1;
        if (slot >= 0 && entry.runners && (entry.runners[slot] || before!.name) === before!.name) {
          const runners = entry.runners.map((r, i) => (i === slot ? athlete.name : r));
          upd[`entries.${entryId}.runners`] = runners;
          upd[`entries.${entryId}.name`] = runners.filter(Boolean).join(', ');
          n += 1;
        } else if (normalizeBib(entry.bib ?? '') === bib && !entry.review && (entry.name || before!.name) === before!.name && entry.schoolId === schoolId) {
          upd[`entries.${entryId}.name`] = athlete.name;
          n += 1;
        }
      }
      if (Object.keys(upd).length) tx.update(doc(db, paths.event(compId, id)), upd);
    }
    tx.set(doc(db, `${paths.roster(compId)}/${schoolId}`), { athletes: { [bib]: athlete } }, { mergeFields: [new FieldPath('athletes', bib)] });
    return n;
  });
  await logAdmin(compId, 'athlete', { bib, ...athlete, schoolId, ...(changed ? { rows: changed } : {}) }, before ? { before: { ...before } } : {});
}

/** HQ accepts a bib in these sports. Another sport on top of them is asked about again. */
export async function approveSports(compId: string, bib: string, sports: Discipline[]) {
  const db = getDb();
  const batch = writeBatch(db);
  batch.update(doc(db, paths.comp(compId)), new FieldPath('sportsExceptions', bib), sports);
  batch.set(doc(collection(db, paths.audit(compId))), { action: 'admin:sportsException', after: { bib, sports }, by: getFbAuth().currentUser?.uid ?? '', byName: 'מנהל', at: serverTimestamp() });
  await batch.commit();
}

/**
 * HQ settles one row: delete it (`patch` = null) or change who it belongs to. Refused when the row is no longer
 * what HQ saw, because a judge may have corrected it while the question was open. Needs a network.
 */
export async function settleRow(compId: string, eventId: string, entryId: string, seen: Entry, patch: Partial<Record<'name' | 'schoolId' | 'review', string | undefined>> | null) {
  const db = getDb();
  await runTransaction(db, async (tx) => {
    const ref = doc(db, paths.event(compId, eventId));
    const stored = ((await tx.get(ref)).data()?.entries ?? {})[entryId] as Entry | undefined;
    const now = stored && withTries(stored);
    if (!now || !sameRow(now, seen, !patch)) throw new Error('השורה השתנתה בינתיים. בדקו שוב');
    const uid = getFbAuth().currentUser?.uid ?? '';
    const upd: Record<string, unknown> = { updatedAt: serverTimestamp(), updatedBy: uid };
    if (patch) for (const [k, v] of Object.entries(patch)) upd[`entries.${entryId}.${k}`] = v ?? deleteField();
    else upd[`entries.${entryId}`] = deleteField();
    tx.update(ref, upd);
    const keys = Object.keys(patch ?? {});
    const { createdAt: _c, updatedAt: _u, ...whole } = now;
    tx.set(doc(collection(db, paths.audit(compId))), {
      eventId, entryId, action: patch ? 'update' : 'delete',
      before: patch ? Object.fromEntries(keys.map((k) => [k, (now as unknown as Record<string, unknown>)[k] ?? null])) : whole,
      after: patch ? Object.fromEntries(keys.map((k) => [k, (patch as Record<string, unknown>)[k] ?? null])) : null,
      by: uid, byName: 'מנהל', at: serverTimestamp(),
    });
  });
}

export async function saveAthletes(compId: string, schoolId: string, athletes: Record<string, Athlete>) {
  const bibs = Object.keys(athletes);
  await setDoc(doc(getDb(), `${paths.roster(compId)}/${schoolId}`), { athletes }, { mergeFields: bibs.map((b) => new FieldPath('athletes', b)) });
  await logAdmin(compId, 'athletes', { schoolId, count: bibs.length });
}

export async function deleteAthlete(compId: string, schoolId: string, bib: string, before: Athlete) {
  await updateDoc(doc(getDb(), `${paths.roster(compId)}/${schoolId}`), new FieldPath('athletes', bib), deleteField());
  await logAdmin(compId, 'athleteDelete', { bib, name: before.name, schoolId });
}

export async function updateCompetition(compId: string, data: Partial<Competition>) {
  await updateDoc(doc(getDb(), paths.comp(compId)), data as Record<string, unknown>);
  await logAdmin(compId, 'competition', data as Record<string, unknown>);
}

export async function updateEventMeta(compId: string, eventId: string, data: Partial<CompEvent>) {
  const clean = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v === undefined ? deleteField() : v]));
  await updateDoc(doc(getDb(), paths.event(compId, eventId)), clean);
  await logAdmin(compId, 'event', data as Record<string, unknown>, { eventId });
}

export async function readSecrets(): Promise<{ judgeCode: string; compId: string } | null> {
  const s = await getDoc(doc(getDb(), paths.secrets));
  return s.exists() ? (s.data() as { judgeCode: string; compId: string }) : null;
}

export async function setJudgeBlocked(compId: string, uid: string, name: string, blocked: boolean) {
  await updateDoc(doc(getDb(), paths.judge(uid)), { blocked });
  await logAdmin(compId, 'judge', { name, blocked });
}

export async function listJudges(compId: string) {
  const s = await getDocs(query(collection(getDb(), 'judges'), where('compId', '==', compId)));
  return s.docs.map((d) => ({ uid: d.id, ...(d.data() as { name: string; blocked: boolean; code: string }) }));
}

/** Whole competition log, or one event's. Newest first. */
export async function listAudit(compId: string, eventId?: string): Promise<(AuditRecord & { id: string })[]> {
  const col = collection(getDb(), paths.audit(compId));
  const s = await getDocs(eventId ? query(col, where('eventId', '==', eventId)) : col);
  return s.docs
    .map((d) => ({ id: d.id, ...(d.data() as AuditRecord) }))
    .sort((a, b) => (b.at?.toMillis() ?? 0) - (a.at?.toMillis() ?? 0));
}

// ---------- delete / backup / restore ----------

async function deleteInChunks(refs: DocumentReference[]) {
  const db = getDb();
  for (let i = 0; i < refs.length; i += 400) {
    const b = writeBatch(db);
    refs.slice(i, i + 400).forEach((r) => b.delete(r));
    await b.commit();
  }
}

/** Removes everything of a competition, including audit (minors' privacy). */
export async function deleteCompetitionData(compId: string) {
  const db = getDb();
  const refs: DocumentReference[] = [];
  for (const sub of ['events', 'schools', 'roster', 'audit']) {
    const s = await getDocs(collection(db, `${paths.comp(compId)}/${sub}`));
    refs.push(...s.docs.map((d) => d.ref));
  }
  const judges = await getDocs(query(collection(db, 'judges'), where('compId', '==', compId)));
  refs.push(...judges.docs.map((d) => d.ref));
  refs.push(doc(db, paths.usage(compId)), doc(db, paths.publicStandings(compId)), doc(db, paths.comp(compId)));
  await deleteInChunks(refs);
  const active = await getDoc(doc(db, paths.active));
  if (active.data()?.compId === compId) await deleteDoc(doc(db, paths.active));
}

const TS = '__ts';
function serialize(v: unknown): unknown {
  if (v instanceof Timestamp) return { [TS]: [v.seconds, v.nanoseconds] };
  if (Array.isArray(v)) return v.map(serialize);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, serialize(x)]));
  return v;
}
function revive(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(revive);
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o[TS])) return new Timestamp((o[TS] as number[])[0], (o[TS] as number[])[1]);
    // also accept raw {seconds, nanoseconds}
    if (Object.keys(o).length === 2 && typeof o.seconds === 'number' && typeof o.nanoseconds === 'number') return new Timestamp(o.seconds, o.nanoseconds);
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, revive(x)]));
  }
  return v;
}

export async function backupCompetition(compId: string) {
  const db = getDb();
  const out: Record<string, unknown> = { version: 1, compId, exportedAt: new Date().toISOString() };
  out.competition = serialize((await getDoc(doc(db, paths.comp(compId)))).data());
  for (const sub of ['events', 'schools', 'roster', 'audit']) {
    const s = await getDocs(collection(db, `${paths.comp(compId)}/${sub}`));
    // what HQ publishes for the judges is rebuilt from the events
    out[sub] = s.docs.filter((d) => d.id !== USAGE_ID).map((d) => ({ id: d.id, data: serialize(d.data()) }));
  }
  return out;
}

export async function restoreCompetition(json: Record<string, unknown>, asNewId: boolean): Promise<string> {
  const db = getDb();
  if (json.version !== 1 || !json.competition) throw new Error('קובץ גיבוי לא תקין');
  if (typeof json.compId !== 'string' || !json.compId || json.compId.includes('/')) throw new Error('קובץ גיבוי לא תקין');
  const compId = asNewId ? `${json.compId}-r${newId(4)}` : (json.compId as string);
  const comp = revive(json.competition) as Record<string, unknown>;
  // the same name twice in the list would make it easy to delete the wrong one
  if (asNewId) comp.name = `${String(comp.name ?? '').replace(/ \(שוחזר.*\)$/, '')} (שוחזר ${new Date().toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })})`;
  // the log goes last: whatever happens to it, the results are back
  const writes: [DocumentReference, unknown][] = [];
  for (const sub of ['events', 'schools', 'roster', 'audit']) {
    // listed only once its data is there
    if (sub === 'audit') writes.push([doc(db, paths.comp(compId)), comp]);
    for (const d of ((json[sub] as { id: string; data: unknown }[]) ?? []).filter((x) => x.id !== USAGE_ID)) writes.push([doc(db, `${paths.comp(compId)}/${sub}/${d.id}`), sub === 'audit' ? { ...(revive(d.data) as object), restored: true } : revive(d.data)]);
  }
  const dataCount = writes.findIndex(([r]) => r.path === paths.comp(compId)) + 1;
  for (const part of [writes.slice(0, dataCount), writes.slice(dataCount)]) {
    for (let i = 0; i < part.length; i += 400) {
      const b = writeBatch(db);
      part.slice(i, i + 400).forEach(([r, d]) => b.set(r, d as Record<string, unknown>));
      await b.commit();
    }
  }
  await logAdmin(compId, 'restore');
  return compId;
}

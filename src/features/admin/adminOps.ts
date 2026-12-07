import {
  collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { buildSeedEvents } from '../../data/schedule.seed';
import { DEFAULT_SCHOOLS } from '../../data/schools.seed';
import type { CompEvent, Competition, School } from '../../domain/types';
import { getDb } from '../../firebase/init';
import { newId, newJoinCode, paths } from '../../firebase/db';

export const DEFAULT_COMP: Omit<Competition, 'id' | 'name' | 'date'> = {
  venue: '',
  status: 'setup',
  scoring: { points: [3, 2, 1], relayMultiplier: 1 },
  run60Qualifiers: 6,
  maxPerSchoolPerEvent: null,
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
  if (makeActive) await activateCompetition(compId);
  return compId;
}

/** Point meta/active at a competition and rotate the judge code (old judges are disconnected). */
export async function activateCompetition(compId: string) {
  const db = getDb();
  const batch = writeBatch(db);
  batch.set(doc(db, paths.active), { compId });
  batch.set(doc(db, paths.secrets), { judgeCode: newJoinCode(), compId });
  await batch.commit();
}

export async function rotateJudgeCode(compId: string) {
  await setDoc(doc(getDb(), paths.secrets), { judgeCode: newJoinCode(), compId });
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
}

export async function updateSchool(compId: string, id: string, data: Partial<School>) {
  await updateDoc(doc(getDb(), `${paths.schools(compId)}/${id}`), data);
}

export async function deleteSchool(compId: string, id: string, events: CompEvent[]) {
  const used = events.some((e) => Object.values(e.entries).some((x) => x.schoolId === id));
  if (used) throw new Error('לבית הספר יש תוצאות – אי אפשר למחוק. אפשר לשנות את השם.');
  await deleteDoc(doc(getDb(), `${paths.schools(compId)}/${id}`));
}

export async function updateCompetition(compId: string, data: Partial<Competition>) {
  await updateDoc(doc(getDb(), paths.comp(compId)), data as Record<string, unknown>);
}

export async function updateEventMeta(compId: string, eventId: string, data: Partial<CompEvent>) {
  await updateDoc(doc(getDb(), paths.event(compId, eventId)), data as Record<string, unknown>);
}

export async function readSecrets(): Promise<{ judgeCode: string; compId: string } | null> {
  const s = await getDoc(doc(getDb(), paths.secrets));
  return s.exists() ? (s.data() as { judgeCode: string; compId: string }) : null;
}

export async function setJudgeBlocked(uid: string, blocked: boolean) {
  await updateDoc(doc(getDb(), paths.judge(uid)), { blocked });
}

export async function listJudges(compId: string) {
  const s = await getDocs(query(collection(getDb(), 'judges'), where('compId', '==', compId)));
  return s.docs.map((d) => ({ uid: d.id, ...(d.data() as { name: string; blocked: boolean; code: string }) }));
}

export async function listAudit(compId: string, eventId: string) {
  const s = await getDocs(query(collection(getDb(), paths.audit(compId)), where('eventId', '==', eventId)));
  return s.docs
    .map((d) => ({ id: d.id, ...(d.data() as { action: string; entryId?: string; byName: string; before: unknown; after: unknown; at?: Timestamp }) }))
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
  refs.push(doc(db, paths.publicStandings(compId)), doc(db, paths.comp(compId)));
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
    out[sub] = s.docs.map((d) => ({ id: d.id, data: serialize(d.data()) }));
  }
  return out;
}

export async function restoreCompetition(json: Record<string, unknown>, asNewId: boolean): Promise<string> {
  const db = getDb();
  if (json.version !== 1 || !json.competition) throw new Error('קובץ גיבוי לא תקין');
  const compId = asNewId ? `${json.compId}-r${newId(4)}` : (json.compId as string);
  const writes: [DocumentReference, unknown][] = [[doc(db, paths.comp(compId)), revive(json.competition)]];
  for (const sub of ['events', 'schools', 'roster', 'audit']) {
    for (const d of (json[sub] as { id: string; data: unknown }[]) ?? []) writes.push([doc(db, `${paths.comp(compId)}/${sub}/${d.id}`), revive(d.data)]);
  }
  for (let i = 0; i < writes.length; i += 400) {
    const b = writeBatch(db);
    writes.slice(i, i + 400).forEach(([r, d]) => b.set(r, d as Record<string, unknown>));
    await b.commit();
  }
  return compId;
}

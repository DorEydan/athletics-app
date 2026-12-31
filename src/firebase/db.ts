import {
  collection, deleteField, doc, getDocsFromServer, onSnapshot, query, runTransaction, serverTimestamp, waitForPendingWrites, where, writeBatch,
  type DocumentData, type Firestore,
  type SnapshotMetadata,
} from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { eventState, withTries } from '../domain/attempts';
import { normalizeBib } from '../domain/roster';
import type { CompEvent, Competition, Entry, RosterDoc, School, Station } from '../domain/types';
import { getDb } from './init';
import { confirmEdits, failEdits, outboxItems, reconcileOutbox, recordEdit } from './outbox';
import { newListenerId, removeListener, reportListener } from './connection';

export const USAGE_ID = '_usage';

export const paths = {
  active: 'meta/active',
  secrets: 'config/secrets',
  judge: (uid: string) => `judges/${uid}`,
  comp: (c: string) => `competitions/${c}`,
  schools: (c: string) => `competitions/${c}/schools`,
  events: (c: string) => `competitions/${c}/events`,
  event: (c: string, e: string) => `competitions/${c}/events/${e}`,
  roster: (c: string) => `competitions/${c}/roster`,
  /** Next to the school lists, so judges get it with the same listener and rules. */
  usage: (c: string) => `competitions/${c}/roster/${USAGE_ID}`,
  audit: (c: string) => `competitions/${c}/audit`,
  publicStandings: (c: string) => `publicStandings/${c}`,
};

const ID_CHARS = 'abcdefghijkmnpqrstuvwxyz23456789';
export function newId(len = 12): string {
  const arr = new Uint32Array(len);
  crypto.getRandomValues(arr);
  return Array.from(arr, (n) => ID_CHARS[n % ID_CHARS.length]).join('');
}

/** A new random field code. The owner can change it; comparison ignores case. No fixed default: this code is public. */
export const newFieldCode = () => newId(6);
export const normalizeCode = (c: string) => c.trim().toLowerCase();

export interface SnapState<T> {
  data: T;
  loading: boolean;
  fromCache: boolean;
  pending: boolean;
  error: string | null;
}

function useSnap<T>(subscribe: ((set: (s: SnapState<T>) => void) => () => void) | null, initial: T, deps: unknown[]): SnapState<T> {
  const key = JSON.stringify(deps);
  const [state, setState] = useState<SnapState<T> & { key: string | null }>({ data: initial, loading: true, fromCache: true, pending: false, error: null, key: null });
  useEffect(() => {
    if (!subscribe) {
      setState({ data: initial, loading: false, fromCache: false, pending: false, error: null, key });
      return;
    }
    // never show the previous competition's data under the new one: an edit would go to the wrong place
    setState({ data: initial, loading: true, fromCache: true, pending: false, error: null, key });
    const id = newListenerId();
    const unsub = subscribe((s) => {
      reportListener(id, s.error ? 'error' : s.fromCache ? 'cache' : 'server');
      setState({ ...s, key });
    });
    return () => {
      unsub();
      removeListener(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  // State produced for other inputs (e.g. before the user id arrived) counts as still loading.
  if (state.key !== key) return { data: initial, loading: true, fromCache: true, pending: false, error: null };
  return state;
}

const meta = (m: SnapshotMetadata) => ({ fromCache: m.fromCache, pending: m.hasPendingWrites });
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function useDocData<T>(path: string | null, map: (id: string, d: DocumentData) => T): SnapState<T | null> {
  return useSnap<T | null>(
    path
      ? (set) =>
          onSnapshot(
            doc(getDb(), path),
            { includeMetadataChanges: true },
            (s) => set({ data: s.exists() ? map(s.id, s.data()) : null, loading: false, ...meta(s.metadata), error: null }),
            (e) => set({ data: null, loading: false, fromCache: false, pending: false, error: errMsg(e) }),
          )
      : null,
    null,
    [path],
  );
}

export function useActiveCompId(): SnapState<string | null> {
  return useDocData(paths.active, (_id, d) => (d.compId as string) ?? null);
}

export function useCompetition(compId: string | null): SnapState<Competition | null> {
  return useDocData(compId ? paths.comp(compId) : null, (id, d) => ({ id, ...d }) as Competition);
}

export function useSchools(compId: string | null): SnapState<School[]> {
  return useSnap<School[]>(
    compId
      ? (set) =>
          onSnapshot(
            collection(getDb(), paths.schools(compId)),
            { includeMetadataChanges: true },
            (s) => set({
              data: s.docs.map((d) => ({ id: d.id, ...d.data() }) as School).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'he')),
              loading: false, ...meta(s.metadata), error: null,
            }),
            (e) => set({ data: [], loading: false, fromCache: false, pending: false, error: errMsg(e) }),
          )
      : null,
    [],
    [compId],
  );
}

/** Every school's athletes: one small document per school. */
export function useRosters(compId: string | null): SnapState<RosterDoc[]> {
  return useSnap<RosterDoc[]>(
    compId
      ? (set) =>
          onSnapshot(
            collection(getDb(), paths.roster(compId)),
            { includeMetadataChanges: true },
            (s) => set({ data: s.docs.map((d) => ({ id: d.id, athletes: {}, ...d.data() }) as RosterDoc), loading: false, ...meta(s.metadata), error: null }),
            (e) => set({ data: [], loading: false, fromCache: false, pending: false, error: errMsg(e) }),
          )
      : null,
    [],
    [compId],
  );
}

/** A write that arrives after a row was deleted leaves a partial row: fill the missing fields. Old bibs ("042") get today's form. */
function withFullEntries(ev: CompEvent): CompEvent {
  const entries = Object.fromEntries(Object.entries(ev.entries).map(([id, stored]) => [id, withTries(stored)] as const).map(([id, e]) => [id, { ...e, ...(e.bib ? { bib: normalizeBib(e.bib) ?? e.bib } : {}), name: e.name ?? '', schoolId: e.schoolId ?? '', result: e.result ?? null, status: e.status ?? 'ok' }]));
  return { ...ev, entries };
}

/** Judges pass their station so each phone reads only its own events. */
export function useEvents(compId: string | null, station?: Station | null): SnapState<CompEvent[]> {
  return useSnap<CompEvent[]>(
    compId
      ? (set) =>
          onSnapshot(
            station
              ? query(collection(getDb(), paths.events(compId)), where('station', '==', station))
              : collection(getDb(), paths.events(compId)),
            { includeMetadataChanges: true },
            (s) => {
              const data = s.docs.map((d) => withFullEntries({ entries: {}, ...d.data(), id: d.id } as CompEvent)).sort((a, b) => a.order - b.order);
              reconcileOutbox(compId, data, !s.metadata.fromCache && !s.metadata.hasPendingWrites);
              set({ data, loading: false, ...meta(s.metadata), error: null });
            },
            (e) => set({ data: [], loading: false, fromCache: false, pending: false, error: errMsg(e) }),
          )
      : null,
    [],
    [compId, station ?? null],
  );
}

/** Reads every event once, so a station that was never opened on this phone also works without a network. */
export async function preloadEvents(compId: string): Promise<void> {
  // also settles edits of stations that are not open now
  const read = async () => {
    const s = await getDocsFromServer(collection(getDb(), paths.events(compId)));
    reconcileOutbox(compId, s.docs.map((d) => withFullEntries({ entries: {}, ...d.data(), id: d.id } as CompEvent)), !s.metadata.hasPendingWrites);
    return s.metadata.hasPendingWrites;
  };
  // edits from before a reload are still on their way: look again once the server has answered them
  if (await read() && outboxItems().length) void waitForPendingWrites(getDb()).then(read).catch(() => {});
}

// ---------------- writes ----------------

/**
 * Every judge write says which row it is about and whose row it was on this phone. The rules refuse it when the
 * row was deleted or given to another child in the meantime: a result queued without a network must not land on
 * someone else. HQ is not checked.
 */
type EditMark =
  /** `marks`: what the row holds on this phone. Checked when it is deleted or gets another child, as the marks go along. */
  | { kind: 'new' | 'row'; id: string; who: string; marks?: unknown }
  | { kind: 'tie' }
  /** `removed`: the rows this write takes out of the final. Refused once one of them holds a result. */
  | { kind: 'final'; removed: string[] };
/** `at` = now: a marker left in the document by an earlier write does not count. */
const editMark = (m: EditMark) => ({ ...m, at: serverTimestamp() });
/** Same expression as rowMarks() in firestore.rules. */
const rowMarks = (e: Partial<Entry> | null | undefined) => [e?.tries ?? e?.hj ?? e?.result ?? null, e?.status ?? 'ok'];
/** Same expression as rowOwner() in firestore.rules. */
export const rowOwner = (e: Partial<Entry> | null | undefined) => (e?.bib || e?.schoolId || '') + (e?.review ? `/${e.name ?? ''}` : '');
const rowLabel = (e: Partial<Entry> | null | undefined) => ({ bib: e?.bib ?? '', name: e?.name ?? '' });

/** Sends the batch; a refusal goes to the red "not saved" box at once, with what was typed. */
function commit(batch: ReturnType<typeof writeBatch>, edits: string[]): Promise<void> {
  return batch.commit().then(() => confirmEdits(edits), (e) => {
    failEdits(edits);
    throw e;
  });
}

export interface Actor {
  uid: string;
  name: string;
}

/** Keys may be dotted ("hj.105") to update one value inside a map. */
export type EntryPatch = Partial<Omit<Entry, 'createdAt' | 'updatedAt' | 'updatedBy'>> & { [path: `hj.${number}`]: string | undefined };

/**
 * Field-level entry update + audit record in one batch (works offline).
 * `isNew` also sets createdAt.
 */
export function writeEntry(
  compId: string, eventId: string, entryId: string, patch: EntryPatch, actor: Actor,
  /** `who`: the row's owner, when the row this phone just wrote is not in `before` yet. */
  opts: { before?: Partial<Entry> | null; who?: string; isNew?: boolean; label?: string; clearTiebreak?: boolean; db?: Firestore } = {},
): Promise<void> {
  const db = opts.db ?? getDb();
  const ref = doc(db, paths.event(compId, eventId));
  const upd: Record<string, unknown> = {};
  // `tries` = the attempts this edit touched: only they are written, never what this phone believes about the others
  const { attempts, tries = {}, ...plain } = patch;
  const stored: Record<string, unknown> = { ...plain, ...Object.fromEntries(Object.entries(tries).map(([i, v]) => [`tries.${i}`, v])) };
  for (const [k, v] of Object.entries(stored)) {
    upd[`entries.${entryId}.${k}`] = v === undefined ? deleteField() : v;
  }
  if (opts.clearTiebreak) upd[`entries.${entryId}.tiebreak`] = deleteField();
  upd[`entries.${entryId}.updatedAt`] = serverTimestamp();
  upd[`entries.${entryId}.updatedBy`] = actor.uid;
  if (opts.isNew) upd[`entries.${entryId}.createdAt`] = serverTimestamp();
  upd.updatedAt = serverTimestamp();
  upd.updatedBy = actor.uid;
  upd.edit = editMark({ kind: opts.isNew ? 'new' : 'row', id: entryId, who: opts.who ?? rowOwner(opts.before), marks: rowMarks(opts.before) });

  const logged = attempts ? { ...plain, attempts } : plain;
  const batch = writeBatch(db);
  batch.update(ref, upd);
  batch.set(doc(collection(db, paths.audit(compId))), {
    eventId, entryId, action: opts.isNew ? 'create' : 'update', row: rowLabel(opts.before ?? patch),
    before: opts.before ? pick(opts.before, Object.keys(logged)) : null,
    after: Object.fromEntries(Object.entries(logged).map(([k, v]) => [k, v ?? null])), by: actor.uid, byName: actor.name, at: serverTimestamp(),
  });
  // with attempts, the result on the server may rightly differ from what this phone knew
  const edits = Object.entries(stored).filter(([k]) => !(attempts && k === 'result')).map(([k, v]) => recordEdit({ compId, eventId, entryId, field: k, value: v ?? null, label: opts.label ?? '' }));
  return commit(batch, edits);
}

export function deleteEntry(compId: string, eventId: string, entryId: string, before: Entry, actor: Actor): Promise<void> {
  const db = getDb();
  const batch = writeBatch(db);
  batch.update(doc(db, paths.event(compId, eventId)), {
    [`entries.${entryId}`]: deleteField(), updatedAt: serverTimestamp(), updatedBy: actor.uid,
    edit: editMark({ kind: 'row', id: entryId, who: rowOwner(before), marks: rowMarks(before) }),
  });
  batch.set(doc(collection(db, paths.audit(compId))), {
    eventId, entryId, action: 'delete', row: rowLabel(before), before: stripTimes(before), after: null, by: actor.uid, byName: actor.name, at: serverTimestamp(),
  });
  const edit = recordEdit({ compId, eventId, entryId, field: '__deleted', value: null, label: before.name });
  return commit(batch, [edit]);
}

/** Simple status changes. Judges finish and reopen through submitEvent / reopenEvent. */
export function setEventStatus(compId: string, eventId: string, status: CompEvent['status'], actor: Actor): Promise<void> {
  const db = getDb();
  const batch = writeBatch(db);
  const upd: Record<string, unknown> = { status, updatedAt: serverTimestamp(), updatedBy: actor.uid };
  if (status === 'submitted') {
    upd.submittedBy = actor.uid;
    upd.submittedAt = serverTimestamp();
  }
  batch.update(doc(db, paths.event(compId, eventId)), upd);
  batch.set(doc(collection(db, paths.audit(compId))), {
    eventId, action: `status:${status}`, by: actor.uid, byName: actor.name, at: serverTimestamp(),
  });
  return batch.commit();
}

const NEEDS_NETWORK_MS = 12_000;

/**
 * For the steps that decide something from the whole event (finish, open again, make the final): needs a network.
 * First everything this phone wrote reaches the server, then the step is decided on what the server has now.
 */
async function online<T>(what: string, run: () => Promise<T>): Promise<T> {
  const noNetwork = new Error(`${what}: צריך קליטה. התוצאות שמורות בטלפון. נסו שוב כשהסימן למעלה ירוק.`);
  if (!navigator.onLine) throw noNetwork;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(noNetwork), NEEDS_NETWORK_MS); });
  try {
    await Promise.race([waitForPendingWrites(getDb()), late]);
    return await run();
  } catch (e) {
    throw (e as { code?: string }).code === 'unavailable' ? noNetwork : e;
  } finally {
    clearTimeout(timer);
  }
}

const eventFrom = (id: string, d: DocumentData | undefined) => withFullEntries({ entries: {}, ...d, id } as CompEvent);

const CHANGED = 'הנתונים השתנו בינתיים, ולכן כלום לא נכתב. בדקו את המסך ונסו שוב.';

/** Finishes an event exactly as the judge saw it (`seen`): a refused edit or another phone's change stops it. */
export function submitEvent(compId: string, seen: CompEvent, actor: Actor): Promise<void> {
  const db = getDb();
  return online('סיום מקצה', () => runTransaction(db, async (tx) => {
    const ref = doc(db, paths.event(compId, seen.id));
    if (eventState(eventFrom(seen.id, (await tx.get(ref)).data())) !== eventState(seen)) throw new Error(CHANGED);
    tx.update(ref, { status: 'submitted', submittedBy: actor.uid, submittedAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: actor.uid });
    tx.set(doc(collection(db, paths.audit(compId))), { eventId: seen.id, action: 'status:submitted', by: actor.uid, byName: actor.name, at: serverTimestamp() });
  }));
}

/** The judge's decision on one tie: the tied rows in their order (first = 1), if nothing changed since it was shown. */
export function writeTiebreak(compId: string, seen: CompEvent, order: string[], actor: Actor): Promise<void> {
  const db = getDb();
  return online('הכרעת שוויון', () => runTransaction(db, async (tx) => {
    const ref = doc(db, paths.event(compId, seen.id));
    if (eventState(eventFrom(seen.id, (await tx.get(ref)).data())) !== eventState(seen)) throw new Error(CHANGED);
    const upd: Record<string, unknown> = { updatedAt: serverTimestamp(), updatedBy: actor.uid, edit: editMark({ kind: 'tie' }) };
    order.forEach((id, i) => {
      const before = seen.entries[id];
      upd[`entries.${id}.tiebreak`] = i + 1;
      upd[`entries.${id}.updatedAt`] = serverTimestamp();
      upd[`entries.${id}.updatedBy`] = actor.uid;
      tx.set(doc(collection(db, paths.audit(compId))), {
        eventId: seen.id, entryId: id, action: 'update', row: rowLabel(before), before: pick(before, ['tiebreak']), after: { tiebreak: i + 1 },
        by: actor.uid, byName: actor.name, at: serverTimestamp(),
      });
    });
    tx.update(ref, upd);
  }));
}

/** Opens a finished event again, only if it is still finished when this reaches the server. */
export function reopenEvent(compId: string, eventId: string, actor: Actor): Promise<void> {
  const db = getDb();
  return online('פתיחת מקצה', () => runTransaction(db, async (tx) => {
    const ref = doc(db, paths.event(compId, eventId));
    if ((await tx.get(ref)).data()?.status !== 'submitted') return;
    tx.update(ref, { status: 'open', reopenedAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: actor.uid });
    tx.set(doc(collection(db, paths.audit(compId))), { eventId, action: 'status:open', by: actor.uid, byName: actor.name, at: serverTimestamp() });
  }));
}

export interface FinalPlan { set: Record<string, Entry>; remove: string[]; keep: string[] }

/**
 * Writes the list of the final (see domain/qualify.ts planFinalEntries), all of it or nothing.
 * Only if the heats and the final are still what the plan was made from.
 */
export function applyFinalPlan(
  compId: string, final: CompEvent, heats: CompEvent[], { set, remove, keep }: FinalPlan, actor: Actor,
  /** copyTimes: the plan holds the heat times, write them too. submit: also close the final. */
  { copyTimes, submit }: { copyTimes: boolean; submit: boolean },
): Promise<void> {
  const db = getDb();
  return online('רשימת גמר', () => runTransaction(db, async (tx) => {
    const ref = doc(db, paths.event(compId, final.id));
    for (const seen of [...heats, final]) {
      if (eventState(eventFrom(seen.id, (await tx.get(doc(db, paths.event(compId, seen.id)))).data())) !== eventState(seen)) throw new Error(CHANGED);
    }
    const upd: Record<string, unknown> = { updatedAt: serverTimestamp(), updatedBy: actor.uid, edit: editMark({ kind: 'final', removed: remove }) };
    for (const [id, e] of Object.entries(set)) {
      if (!copyTimes && keep.includes(id)) {
        // already in the final: refresh who they are, never their result or status
        const { result: _r, status: _s, ...identity } = e;
        for (const [k, v] of Object.entries(identity)) upd[`entries.${id}.${k}`] = v;
      } else upd[`entries.${id}`] = { ...e, updatedAt: serverTimestamp(), updatedBy: actor.uid };
    }
    for (const id of remove) upd[`entries.${id}`] = deleteField();
    if (submit) {
      upd.status = 'submitted';
      upd.submittedBy = actor.uid;
      upd.submittedAt = serverTimestamp();
    } else if (copyTimes) {
      // new times with something left to decide: a final that was already closed opens again
      upd.status = 'open';
      upd.reopenedAt = serverTimestamp();
    }
    tx.update(ref, upd);
    tx.set(doc(collection(db, paths.audit(compId))), {
      eventId: final.id, action: 'generateFinal', after: { count: Object.keys(set).length, removed: remove.length, submit, bibs: Object.values(set).map((e) => e.bib ?? '') },
      by: actor.uid, byName: actor.name, at: serverTimestamp(),
    });
  }));
}

/** Add a pasted start list to one event in a single write. */
export function addEntries(compId: string, eventId: string, rows: Entry[], actor: Actor): Promise<void> {
  const db = getDb();
  const upd: Record<string, unknown> = { updatedAt: serverTimestamp(), updatedBy: actor.uid };
  for (const row of rows) upd[`entries.${newId()}`] = { ...row, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: actor.uid };
  const batch = writeBatch(db);
  batch.update(doc(db, paths.event(compId, eventId)), upd);
  batch.set(doc(collection(db, paths.audit(compId))), {
    eventId, action: 'startList', after: { count: rows.length }, by: actor.uid, byName: actor.name, at: serverTimestamp(),
  });
  return batch.commit();
}

function pick(o: Partial<Entry>, keys: string[]) {
  const r: Record<string, unknown> = {};
  for (const k of keys) r[k] = k.split('.').reduce<unknown>((v, part) => (v as Record<string, unknown> | undefined)?.[part], o) ?? null;
  return r;
}
function stripTimes(e: Entry) {
  const { createdAt: _c, updatedAt: _u, ...rest } = e;
  return rest;
}

import {
  collection, deleteField, doc, onSnapshot, query, serverTimestamp, updateDoc, where, writeBatch, type DocumentData, type Firestore,
  type SnapshotMetadata,
} from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { withTries } from '../domain/attempts';
import { normalizeBib } from '../domain/roster';
import type { CompEvent, Competition, Entry, RosterDoc, School, Station } from '../domain/types';
import { getDb } from './init';
import { confirmEdits, reconcileOutbox, recordEdit } from './outbox';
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
              if (!s.metadata.fromCache && !s.metadata.hasPendingWrites) reconcileOutbox(data);
              set({ data, loading: false, ...meta(s.metadata), error: null });
            },
            (e) => set({ data: [], loading: false, fromCache: false, pending: false, error: errMsg(e) }),
          )
      : null,
    [],
    [compId, station ?? null],
  );
}

// ---------------- writes ----------------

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
  opts: { before?: Partial<Entry> | null; isNew?: boolean; label?: string; clearTiebreak?: boolean; db?: Firestore } = {},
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

  const logged = attempts ? { ...plain, attempts } : plain;
  const batch = writeBatch(db);
  batch.update(ref, upd);
  batch.set(doc(collection(db, paths.audit(compId))), {
    eventId, entryId, action: opts.isNew ? 'create' : 'update',
    before: opts.before ? pick(opts.before, Object.keys(logged)) : null,
    after: Object.fromEntries(Object.entries(logged).map(([k, v]) => [k, v ?? null])), by: actor.uid, byName: actor.name, at: serverTimestamp(),
  });
  // with attempts, the result on the server may rightly differ from what this phone knew
  const edits = Object.entries(stored).filter(([k]) => !(attempts && k === 'result')).map(([k, v]) => recordEdit({ compId, eventId, entryId, field: k, value: v ?? null, label: opts.label ?? '' }));
  return batch.commit().then(() => confirmEdits(edits));
}

/** The judge's decision on one tie, in a single write: every tied row gets its order (1 first), or none does. */
export function writeTiebreak(compId: string, eventId: string, order: { id: string; before: Entry }[], actor: Actor): Promise<void> {
  const db = getDb();
  const batch = writeBatch(db);
  const upd: Record<string, unknown> = { updatedAt: serverTimestamp(), updatedBy: actor.uid };
  const edits = order.map(({ id, before }, i) => {
    upd[`entries.${id}.tiebreak`] = i + 1;
    upd[`entries.${id}.updatedAt`] = serverTimestamp();
    upd[`entries.${id}.updatedBy`] = actor.uid;
    batch.set(doc(collection(db, paths.audit(compId))), {
      eventId, entryId: id, action: 'update', before: pick(before, ['tiebreak']), after: { tiebreak: i + 1 },
      by: actor.uid, byName: actor.name, at: serverTimestamp(),
    });
    return recordEdit({ compId, eventId, entryId: id, field: 'tiebreak', value: i + 1, label: before.name });
  });
  batch.update(doc(db, paths.event(compId, eventId)), upd);
  return batch.commit().then(() => confirmEdits(edits));
}

export function deleteEntry(compId: string, eventId: string, entryId: string, before: Entry, actor: Actor): Promise<void> {
  const db = getDb();
  const batch = writeBatch(db);
  batch.update(doc(db, paths.event(compId, eventId)), {
    [`entries.${entryId}`]: deleteField(), updatedAt: serverTimestamp(), updatedBy: actor.uid,
  });
  batch.set(doc(collection(db, paths.audit(compId))), {
    eventId, entryId, action: 'delete', before: stripTimes(before), after: null, by: actor.uid, byName: actor.name, at: serverTimestamp(),
  });
  const edit = recordEdit({ compId, eventId, entryId, field: '__deleted', value: null, label: before.name });
  return batch.commit().then(() => confirmEdits([edit]));
}

/** `reopen` marks a deliberate submitted -> open change (the rules refuse a stale automatic one). */
export function setEventStatus(compId: string, eventId: string, status: CompEvent['status'], actor: Actor, reopen = false): Promise<void> {
  const db = getDb();
  const batch = writeBatch(db);
  const upd: Record<string, unknown> = { status, updatedAt: serverTimestamp(), updatedBy: actor.uid };
  if (status === 'submitted') {
    upd.submittedBy = actor.uid;
    upd.submittedAt = serverTimestamp();
  }
  if (reopen) upd.reopenedAt = serverTimestamp();
  batch.update(doc(db, paths.event(compId, eventId)), upd);
  batch.set(doc(collection(db, paths.audit(compId))), {
    eventId, action: `status:${status}`, by: actor.uid, byName: actor.name, at: serverTimestamp(),
  });
  return batch.commit();
}

/** Replace generated final entries (see domain/qualify.ts planFinalEntries). */
export function applyFinalPlan(
  compId: string, finalId: string, plan: { set: Record<string, Entry>; remove: string[]; keep: string[] }, actor: Actor,
  /** copyTimes: the plan holds the heat times, write them too. submit: also close the final. */
  { copyTimes, submit }: { copyTimes: boolean; submit: boolean },
): Promise<void> {
  const db = getDb();
  const upd: Record<string, unknown> = { updatedAt: serverTimestamp(), updatedBy: actor.uid };
  for (const [id, e] of Object.entries(plan.set)) {
    if (!copyTimes && plan.keep.includes(id)) {
      // already in the final: refresh who they are, never their result or status
      const { result: _r, status: _s, ...identity } = e;
      for (const [k, v] of Object.entries(identity)) upd[`entries.${id}.${k}`] = v;
    } else upd[`entries.${id}`] = { ...e, updatedAt: serverTimestamp(), updatedBy: actor.uid };
  }
  // Rules let a judge remove at most one entry per write: first removal here, the rest one by one.
  const [firstRemove, ...moreRemoves] = plan.remove;
  if (firstRemove) upd[`entries.${firstRemove}`] = deleteField();
  const ref = doc(db, paths.event(compId, finalId));
  const extra = moreRemoves.map((id) => updateDoc(ref, { [`entries.${id}`]: deleteField(), updatedAt: serverTimestamp(), updatedBy: actor.uid }));
  if (submit) {
    upd.status = 'submitted';
    upd.submittedBy = actor.uid;
    upd.submittedAt = serverTimestamp();
  } else if (copyTimes) {
    // new times with something left to decide: a final that was already closed opens again
    upd.status = 'open';
    upd.reopenedAt = serverTimestamp();
  }
  const batch = writeBatch(db);
  batch.update(ref, upd);
  batch.set(doc(collection(db, paths.audit(compId))), {
    eventId: finalId, action: 'generateFinal', after: { count: Object.keys(plan.set).length, removed: plan.remove.length, submit },
    by: actor.uid, byName: actor.name, at: serverTimestamp(),
  });
  return Promise.all([batch.commit(), ...extra]).then(() => undefined);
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

/**
 * Security rules tests. Run with: npm run test:rules  (starts the Firestore emulator)
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { addDoc, collection, deleteDoc, deleteField, doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';

let env: RulesTestEnvironment;
const C = 'comp1';
const CODE = 'ABCDEFGHJK';
const PW = { firebase: { sign_in_provider: 'password' as const } };
const OWNER = 'owner-main';
// the deployed file pins the real owner; the tests use their own uids
const RULES = readFileSync('firestore.rules', 'utf8')
  .replace(/(function OWNER_UIDS\(\) \{ return )\[.*?\]/, "$1['owner-main', 'owner-backup']");

beforeAll(async () => {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
  env = await initializeTestEnvironment({
    // own project: clearFirestore() must never wipe the demo data in 'demo-athletics'
    projectId: 'demo-athletics-rules-test',
    firestore: { rules: RULES, host, port: Number(port) },
  });
});
afterAll(async () => env?.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'config/secrets'), { judgeCode: CODE, compId: C });
    await setDoc(doc(db, 'meta/active'), { compId: C });
    await setDoc(doc(db, `competitions/${C}`), { name: 'אליפות' });
    await setDoc(doc(db, `competitions/${C}/schools/s1`), { name: 'אורנים', order: 0 });
    await setDoc(doc(db, `competitions/${C}/events/e1`), { status: 'open', entries: {} });
    await setDoc(doc(db, `competitions/${C}/events/locked`), { status: 'locked', entries: {} });
    await setDoc(doc(db, `publicStandings/${C}`), { hidden: false });
    await setDoc(doc(db, 'judges/j1'), { name: 'משגיח', code: CODE, compId: C, blocked: false });
    await setDoc(doc(db, 'judges/old'), { name: 'ישן', code: 'OLDCODE123', compId: C, blocked: false });
    await setDoc(doc(db, 'judges/blocked'), { name: 'חסום', code: CODE, compId: C, blocked: true });
  });
});

const admin = () => env.authenticatedContext(OWNER, PW as never).firestore();
const judge = (uid = 'j1') => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } } as never).firestore();
const anon = () => env.unauthenticatedContext().firestore();
const entryUpdate = (uid: string) => ({ 'entries.x1.name': 'דנה', 'entries.x1.result': 985, updatedBy: uid, updatedAt: serverTimestamp() });

describe('public', () => {
  it('anyone reads meta/active and publicStandings', async () => {
    await assertSucceeds(getDoc(doc(anon(), 'meta/active')));
    await assertSucceeds(getDoc(doc(anon(), `publicStandings/${C}`)));
  });
  it('public cannot read events, schools, secrets or write standings', async () => {
    await assertFails(getDoc(doc(anon(), `competitions/${C}/events/e1`)));
    await assertFails(getDoc(doc(anon(), `competitions/${C}/schools/s1`)));
    await assertFails(getDoc(doc(anon(), 'config/secrets')));
    await assertFails(setDoc(doc(anon(), `publicStandings/${C}`), { hidden: true }));
  });
});

describe('admin', () => {
  it('admin reads/writes everything', async () => {
    await assertSucceeds(getDoc(doc(admin(), 'config/secrets')));
    await assertSucceeds(updateDoc(doc(admin(), `competitions/${C}/events/locked`), { status: 'open' }));
    await assertSucceeds(setDoc(doc(admin(), `publicStandings/${C}`), { hidden: true }));
  });
  it('the backup owner account works too', async () => {
    await assertSucceeds(getDoc(doc(env.authenticatedContext('owner-backup', PW as never).firestore(), 'config/secrets')));
  });
  it('another password account is not the owner', async () => {
    await assertFails(getDoc(doc(env.authenticatedContext('someone', { email: 'owner@athletics.local', ...PW } as never).firestore(), 'config/secrets')));
  });
  it('the owner uid with another provider is not the owner', async () => {
    const db = env.authenticatedContext(OWNER, { firebase: { sign_in_provider: 'anonymous' } } as never).firestore();
    await assertFails(getDoc(doc(db, 'config/secrets')));
  });
});

describe('roster', () => {
  const path = `competitions/${C}/roster/s1`;
  const athletes = { athletes: { 214: { name: 'דנה', grade: 4, gender: 'girls' } } };
  it('HQ writes it, a joined judge only reads it, the public sees nothing', async () => {
    await assertSucceeds(setDoc(doc(admin(), path), athletes));
    await assertSucceeds(getDoc(doc(judge(), path)));
    await assertFails(setDoc(doc(judge(), path), athletes));
    await assertFails(getDoc(doc(judge('blocked'), path)));
    await assertFails(getDoc(doc(anon(), path)));
  });
  it('a judge registers by bib and flags a swapped child', async () => {
    await assertSucceeds(updateDoc(doc(judge(), `competitions/${C}/events/e1`), {
      'entries.x1': { name: 'דנה', bib: '214', schoolId: 's1', result: null, status: 'ok', review: 'swapped' }, updatedBy: 'j1', updatedAt: serverTimestamp(),
    }));
  });
});

describe('joining', () => {
  const join = (code: string, compId = C, extra = {}) => ({ name: 'משגיח חדש', code, compId, blocked: false, joinedAt: serverTimestamp(), ...extra });

  it('join with correct code succeeds (secret read inside rules)', async () => {
    await assertSucceeds(setDoc(doc(judge('new'), 'judges/new'), join(CODE)));
  });
  it('join with wrong code or wrong competition fails', async () => {
    await assertFails(setDoc(doc(judge('new'), 'judges/new'), join('WRONGCODE1')));
    await assertFails(setDoc(doc(judge('new'), 'judges/new'), join(CODE, 'other')));
  });
  it('cannot create a judge doc for someone else, or with extra fields, or blocked=true', async () => {
    await assertFails(setDoc(doc(judge('new'), 'judges/someoneelse'), join(CODE)));
    await assertFails(setDoc(doc(judge('new'), 'judges/new'), join(CODE, C, { admin: true })));
    await assertFails(setDoc(doc(judge('new'), 'judges/new'), join(CODE, C, { name: '   ' })));
    await assertFails(setDoc(doc(judge('new'), 'judges/new'), join(CODE, C, { joinedAt: 'yesterday' })));
    await assertFails(setDoc(doc(judge('new'), 'judges/new'), join(CODE, C, { name: 'המנהל הראשי' })));
  });
  it('judge cannot read the secret', async () => {
    await assertFails(getDoc(doc(judge(), 'config/secrets')));
  });
  it('re-join after code rotation (update) works', async () => {
    await assertSucceeds(setDoc(doc(judge('old'), 'judges/old'), join(CODE)));
  });
  it('blocked judge cannot unblock themselves', async () => {
    await assertFails(setDoc(doc(judge('blocked'), 'judges/blocked'), join(CODE)));
  });
  it('judge cannot read other judges', async () => {
    await assertSucceeds(getDoc(doc(judge(), 'judges/j1')));
    await assertFails(getDoc(doc(judge(), 'judges/old')));
  });
});

describe('judge writes', () => {
  it('valid judge reads competition data and updates entries', async () => {
    await assertSucceeds(getDoc(doc(judge(), `competitions/${C}`)));
    await assertSucceeds(getDoc(doc(judge(), `competitions/${C}/schools/s1`)));
    await assertSucceeds(updateDoc(doc(judge(), `competitions/${C}/events/e1`), entryUpdate('j1')));
  });
  it('judge can submit but not lock', async () => {
    await assertSucceeds(updateDoc(doc(judge(), `competitions/${C}/events/e1`), { status: 'submitted', updatedBy: 'j1' }));
    await assertFails(updateDoc(doc(judge(), `competitions/${C}/events/e1`), { status: 'locked', updatedBy: 'j1' }));
  });
  it('judge cannot wipe entries, set non-map entries, or spoof submittedBy', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), `competitions/${C}/events/e1`), {
      status: 'open', entries: { a: { name: 'a' }, b: { name: 'b' }, c: { name: 'c' } },
    }));
    const ref = doc(judge(), `competitions/${C}/events/e1`);
    await assertFails(updateDoc(ref, { entries: {}, updatedBy: 'j1' }));
    await assertFails(updateDoc(ref, { entries: 'x', updatedBy: 'j1' }));
    await assertSucceeds(updateDoc(ref, { 'entries.a': deleteField(), updatedBy: 'j1' }));
    await assertFails(updateDoc(ref, { status: 'submitted', submittedBy: 'someone', updatedBy: 'j1' }));
    await assertSucceeds(updateDoc(ref, { status: 'submitted', submittedBy: 'j1', updatedBy: 'j1' }));
  });
  it('one write cannot add one entry and remove two', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), `competitions/${C}/events/e1`), {
      status: 'open', entries: { a: { name: 'a' }, b: { name: 'b' } },
    }));
    const ref = doc(judge(), `competitions/${C}/events/e1`);
    await assertFails(updateDoc(ref, { 'entries.a': deleteField(), 'entries.b': deleteField(), 'entries.n': { name: 'n' }, updatedBy: 'j1' }));
  });
  it('reopening a submitted event needs the explicit marker', async () => {
    const ref = doc(judge(), `competitions/${C}/events/e1`);
    await assertSucceeds(updateDoc(ref, { status: 'submitted', updatedBy: 'j1' }));
    await assertFails(updateDoc(ref, { status: 'open', updatedBy: 'j1' }));
    await assertSucceeds(updateDoc(ref, { status: 'open', reopenedAt: serverTimestamp(), updatedBy: 'j1' }));
  });
  it('two judges write different fields of the same event', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), 'judges/j2'), { name: 'שני', code: CODE, compId: C, blocked: false }));
    await assertSucceeds(updateDoc(doc(judge(), `competitions/${C}/events/e1`), { 'entries.a.result': 900, updatedBy: 'j1' }));
    await assertSucceeds(updateDoc(doc(judge('j2'), `competitions/${C}/events/e1`), { 'entries.b.result': 910, 'entries.b.hj.105': 'O', updatedBy: 'j2' }));
  });
  it('judge cannot write a locked event', async () => {
    await assertFails(updateDoc(doc(judge(), `competitions/${C}/events/locked`), entryUpdate('j1')));
  });
  it('judge cannot change other event fields or spoof updatedBy', async () => {
    await assertFails(updateDoc(doc(judge(), `competitions/${C}/events/e1`), { scored: false, updatedBy: 'j1' }));
    await assertFails(updateDoc(doc(judge(), `competitions/${C}/events/e1`), entryUpdate('someone')));
  });
  it('judge with an old code is rejected', async () => {
    await assertFails(getDoc(doc(judge('old'), `competitions/${C}/events/e1`)));
    await assertFails(updateDoc(doc(judge('old'), `competitions/${C}/events/e1`), entryUpdate('old')));
  });
  it('blocked judge is rejected', async () => {
    await assertFails(updateDoc(doc(judge('blocked'), `competitions/${C}/events/e1`), entryUpdate('blocked')));
  });
  it('code rotation revokes existing judges immediately', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), 'config/secrets'), { judgeCode: 'NEWCODE123', compId: C }));
    await assertFails(updateDoc(doc(judge(), `competitions/${C}/events/e1`), entryUpdate('j1')));
  });
  it('switching active competition revokes judges of the old one', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), 'config/secrets'), { judgeCode: CODE, compId: 'comp2' }));
    await assertFails(getDoc(doc(judge(), `competitions/${C}/events/e1`)));
  });
  it('judge cannot create/delete events or write schools/standings', async () => {
    await assertFails(setDoc(doc(judge(), `competitions/${C}/events/new`), { status: 'open', entries: {} }));
    await assertFails(deleteDoc(doc(judge(), `competitions/${C}/events/e1`)));
    await assertFails(setDoc(doc(judge(), `competitions/${C}/schools/s2`), { name: 'x' }));
    await assertFails(setDoc(doc(judge(), `publicStandings/${C}`), { hidden: true }));
  });
});

describe('audit', () => {
  it('judge creates own audit entry, cannot read or spoof', async () => {
    const col = collection(judge(), `competitions/${C}/audit`);
    await assertSucceeds(addDoc(col, { by: 'j1', byName: 'משגיח', at: serverTimestamp(), action: 'update' }));
    await assertFails(addDoc(col, { by: 'other', byName: 'משגיח', at: serverTimestamp(), action: 'update' }));
    await assertFails(addDoc(col, { by: 'j1', byName: 'מנהל', at: serverTimestamp(), action: 'update' }));
    await assertFails(addDoc(col, { by: 'j1', byName: 'משגיח', at: serverTimestamp(), action: 'admin:code' }));
    await assertFails(addDoc(col, { by: 'j1', byName: 'משגיח', at: serverTimestamp(), action: 'status:locked' }));
    await assertFails(getDoc(doc(judge(), `competitions/${C}/audit/a`)));
  });
  it('admin can delete audit (privacy cleanup)', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), `competitions/${C}/audit/a1`), { by: 'j1' }));
    await assertSucceeds(deleteDoc(doc(admin(), `competitions/${C}/audit/a1`)));
  });
});

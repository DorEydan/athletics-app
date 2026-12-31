/**
 * Creates a practice competition full of invented children and results, and makes it the active one.
 *   node --use-system-ca scripts/seed-practice.mjs           the live site (asks for the owner password, hidden)
 *   node scripts/seed-practice.mjs --emulator                the local emulators
 * It never changes an existing competition's data. Delete it later in /admin/manage.
 * Uses the app's own code, so the data has the shape the app writes.
 */
import { createServer } from 'vite';
import { hidden } from './hidden-input.mjs';

const emulator = process.argv.includes('--emulator');
const vite = await createServer({ configFile: false, mode: emulator ? 'development' : 'production', logLevel: 'error', appType: 'custom', server: { middlewareMode: true, ws: false }, optimizeDeps: { noDiscovery: true } });
const load = (p) => vite.ssrLoadModule(p);

async function main() {
  const { firebaseConfig, USE_EMULATORS, getDb } = await load('/src/firebase/init.ts');
  if (USE_EMULATORS !== emulator) throw new Error('.env files point at the wrong place');
  const { signInOwner } = await load('/src/firebase/auth.ts');
  const ops = await load('/src/features/admin/adminOps.ts');
  const { paths } = await load('/src/firebase/db.ts');
  const { buildSeedEvents } = await load('/src/data/schedule.seed.ts');
  const { rankEvent } = await load('/src/domain/rank.ts');
  const { selectQualifiers, planFinalEntries } = await load('/src/domain/qualify.ts');
  const { sportsByBib, bibsOverLimit } = await load('/src/domain/sports.ts');
  const { buildPublicPayload } = await load('/src/domain/standings.ts');
  const { collection, doc, getDocs, serverTimestamp, setDoc, writeBatch } = await vite.ssrLoadModule('firebase/firestore');

  console.log(`Project: ${firebaseConfig.projectId}`);
  await signInOwner(await hidden('Owner password: '), false);
  const others = await ops.listCompetitions();
  if (others.some((c) => c.name.startsWith(NAME))) throw new Error('the practice competition is already there; delete it in /admin/manage first');
  const db = getDb();
  const compId = await ops.createCompetition(NAME, '2027-02-25', others.length === 0 || process.argv.includes('--activate'));

  const schools = (await getDocs(collection(db, paths.schools(compId)))).docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.order - b.order);
  await ops.assignRanges(compId, schools);

  // children: 4 per school in each of the 6 categories; child k of a category is number (school * 100 + category * 4 + k)
  const CATS = [4, 5, 6].flatMap((grade) => ['girls', 'boys'].map((gender) => ({ grade, gender })));
  const child = (s, cat, k) => {
    const g = CATS[cat].gender;
    const bib = (s + 1) * 100 + cat * 4 + k + 1;
    return { bib: String(bib), name: `${FIRST[g][(s * 5 + cat * 3 + k * 7) % FIRST[g].length]} ${LAST[(s + k) % LAST.length]}`, schoolId: schools[s].id };
  };
  for (const [s, school] of schools.entries()) {
    const list = {};
    CATS.forEach((c, cat) => { for (let k = 0; k < 4; k++) { const a = child(s, cat, k); list[a.bib] = { name: a.name, ...c }; } });
    await ops.saveAthletes(compId, school.id, list);
  }

  // results, always the same ones
  let seed = 7;
  const rnd = (a, b) => { seed = (seed * 1103515245 + 12345) % 2147483648; return a + Math.floor((seed / 2147483648) * (b - a + 1)); };
  const some = (start, count) => Array.from({ length: count }, (_, i) => (start + i * 2) % schools.length);
  const events = buildSeedEvents();
  const byId = new Map(events.map((e) => [e.id, e]));
  // child 0: 60m + long jump, child 1: shot + high jump, child 2: 350m + relay, child 3: free, to try things with
  for (const ev of events) {
    const cat = CATS.findIndex((c) => c.grade === ev.grade && c.gender === ev.gender);
    const faster = (ev.grade ?? 5) - 4;
    const rows = (k, count) => some(ev.order * 3, count).map((s) => ({ ...child(s, cat, k), status: 'ok', result: null }));
    let list = [];
    if (ev.discipline === 'run60' && ev.round === 'heats') list = rows(0, 12).map((e, i) => ({ ...e, heat: Math.floor(i / 4) + 1, lane: (i % 4) + 1, result: rnd(900, 1120) - faster * 45 }));
    if (ev.discipline === 'run350') list = rows(2, 8).map((e, i) => (i === 7 ? { ...e, status: 'DNF' } : { ...e, result: rnd(6500, 8200) - faster * 350 }));
    if (ev.attemptsCount) list = rows(ev.discipline === 'longJump' ? 0 : 1, 8).map((e) => {
      const [lo, hi] = ev.discipline === 'longJump' ? [240, 340] : [480, 760];
      const attempts = [rnd(lo, hi) + faster * 25, rnd(1, 6) === 1 ? 'X' : rnd(lo, hi) + faster * 25];
      return { ...e, attempts, result: Math.max(...attempts.filter((a) => a !== 'X')) };
    });
    if (ev.discipline === 'highJump') list = rows(1, 7).map((e, i) => {
      const hj = {};
      // the first two clear the same height with the same misses: a shared place
      const cleared = i < 2 ? 4 : rnd(1, 3);
      for (let h = 0; h < cleared; h++) hj[ev.startHeightCm + h * ev.heightStepCm] = i >= 2 && rnd(1, 3) === 1 ? 'XO' : 'O';
      hj[ev.startHeightCm + cleared * ev.heightStepCm] = 'XX';
      return { ...e, hj };
    });
    if (ev.discipline === 'relay6x60') list = some(0, 8).map((s, i) => {
      const team = [0, 2, 4, 1, 3, 5].map((c) => child(s, c, 2));
      return { name: team.map((a) => a.name).join(', '), schoolId: schools[s].id, lane: i + 1, runners: team.map((a) => a.name), runnerBibs: team.map((a) => a.bib), result: null, status: 'ok' };
    });
    ev.entries = Object.fromEntries(list.map((e, i) => [`p${ev.order}_${i}`, e]));
    ev.status = 'locked';
  }
  for (const heats of events.filter((e) => e.round === 'heats')) {
    const final = byId.get(heats.qualifiesTo);
    final.entries = planFinalEntries(final, selectQualifiers([heats], 4).qualifiers, false).set;
    for (const e of Object.values(final.entries)) e.result = heats.entries[e.sourceEntryId].result - rnd(5, 40);
  }
  // no two equal marks where a judge would have to decide
  for (const ev of events.filter((e) => e.scored && e.discipline !== 'highJump')) {
    const seen = new Set();
    for (const e of Object.values(ev.entries)) {
      while (e.result !== null && seen.has(e.result)) { e.result += 1; if (e.attempts) e.attempts[0] = e.result; }
      seen.add(e.result);
    }
  }
  // left for trying: one event half way, the relay not run yet
  const half = byId.get('longJump-6-boys');
  half.status = 'open';
  Object.values(half.entries).slice(4).forEach((e) => { e.attempts = [null, null]; e.result = null; });
  byId.get('relay6x60').status = 'scheduled';

  const comp = { ...ops.DEFAULT_COMP, name: NAME };
  const usage = sportsByBib(events);
  if (bibsOverLimit(usage).length) throw new Error('a child is in more than two sports');
  const blocked = events.filter((e) => e.status === 'locked' && rankEvent(e, comp.scoring).blockingTie);
  if (blocked.length) throw new Error(`undecided ties: ${blocked.map((e) => e.id)}`);

  const batch = writeBatch(db);
  for (const ev of events) batch.update(doc(db, paths.event(compId, ev.id)), { entries: ev.entries, status: ev.status });
  await batch.commit();
  await setDoc(doc(db, paths.usage(compId)), { sports: Object.fromEntries(usage) });
  await setDoc(doc(db, paths.publicStandings(compId)), { ...buildPublicPayload(comp, events, schools), updatedAt: serverTimestamp() });
  const code = (await ops.readSecrets())?.judgeCode;
  console.log(`Done: ${compId}, ${events.length} events, ${schools.length * 24} children. Field code: ${code}`);
}

const NAME = 'תחרות ניסיון – נתונים בדויים';
const FIRST = {
  girls: ['נועה', 'מאיה', 'שירה', 'תמר', 'רוני', 'הילה', 'יעל', 'אביגיל', 'ליה', 'עדי', 'אלה', 'דנה', 'גאיה'],
  boys: ['איתי', 'יונתן', 'אורי', 'עידו', 'נועם', 'דניאל', 'עומר', 'יובל', 'אריאל', 'רועי', 'גיא', 'תומר', 'איתן'],
};
/** On purpose not real surnames: the board is public. */
const LAST = ['בדיקה', 'דוגמה', 'ניסיון', 'הדגמה', 'תרגול'];

let code = 0;
try {
  await main();
} catch (e) {
  console.error(`Failed: ${e.code ?? ''} ${e.message}`);
  code = 1;
}
await vite.close();
process.exit(code);

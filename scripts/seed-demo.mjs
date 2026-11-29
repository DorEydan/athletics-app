/**
 * Fills the ACTIVE competition in the local emulator with demo results (for testing/training).
 * Usage (emulators running):  node scripts/seed-demo.mjs
 * Never touches a real Firebase project: it only talks to 127.0.0.1:8080.
 */
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, updateDoc } from 'firebase/firestore';

const env = await initializeTestEnvironment({ projectId: 'demo-athletics', firestore: { host: '127.0.0.1', port: 8080 } });
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  const compId = (await getDoc(doc(db, 'meta/active'))).data()?.compId;
  if (!compId) throw new Error('no active competition – create one in /admin/manage first');
  const schools = (await getDocs(collection(db, `competitions/${compId}/schools`))).docs.map((d) => d.id);
  if (schools.length < 2) throw new Error('add schools first');
  const names = ['נועה לוי', 'איתי כהן', 'מאיה פרץ', 'יונתן ביטון', 'שירה מזרחי', 'אורי אברהם', 'תמר דהן', 'עידו פרידמן', 'רוני אזולאי', 'הילה שפירא'];
  let n = 0;
  const entry = (result, extra = {}) => ({ name: names[n++ % names.length], schoolId: schools[n % schools.length], result, status: 'ok', ...extra });
  const set = (id, entries, status = 'open') => updateDoc(doc(db, `competitions/${compId}/events/${id}`), { entries, status });

  // 60m heats grade 4 boys: 8 runners in 2 heats
  await set('run60-heats-4-boys', Object.fromEntries([910, 945, 980, 1002, 930, 960, 990, 1050].map((t, i) => [`h4b${i}`, entry(t, { heat: i < 4 ? 1 : 2, lane: (i % 4) + 1 })])), 'submitted');
  // long jump grade 4 girls: tie for 1st (needs tiebreak)
  await set('longJump-4-girls', { lj1: entry(320, { attempts: [300, 'X', 320] }), lj2: entry(320, { attempts: [320, 310, null] }), lj3: entry(290, { attempts: [290, 'X', 'X'] }), lj4: entry(null, { attempts: ['X', 'X', 'X'] }) });
  // 350m grade 4 girls, submitted
  await set('run350-4-girls', { a: entry(7012), b: entry(6890), c: entry(7340), d: entry(null, { status: 'DNF' }) }, 'submitted');
  // relay: two teams from first school
  await set('relay6x60', {
    r1: { name: '', schoolId: schools[0], teamLabel: 'א', result: 6230, status: 'ok' },
    r2: { name: '', schoolId: schools[0], teamLabel: 'ב', result: 6610, status: 'ok' },
    r3: { name: '', schoolId: schools[1], teamLabel: 'א', result: 6400, status: 'ok' },
  }, 'submitted');
  // high jump grade 5 boys, locked
  await set('highJump-5-boys', { hj1: entry(115), hj2: entry(110), hj3: entry(105) }, 'locked');
  console.log(`seeded demo results into ${compId}`);
});
await env.cleanup();

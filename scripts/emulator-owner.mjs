/**
 * Creates the owner accounts in the LOCAL Auth emulator with the uids in firestore.rules.
 * Run it once after the uids change; old demo data (.demo-data) keeps the previous accounts.
 * Usage (emulators running): node scripts/emulator-owner.mjs
 * The password below is a test value for the emulator only.
 */
import { readFileSync } from 'node:fs';

const BASE = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-athletics/accounts';
const TEST_PASSWORD = 'local-test-1234';

const post = (path, body) => fetch(BASE + path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
  body: JSON.stringify(body),
});
// firestore.rules pins the real owner, so the local accounts take the same uids
const uids = [...readFileSync('firestore.rules', 'utf8').match(/OWNER_UIDS\(\) \{ return \[(.*?)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
const emails = ['owner@athletics.local', 'owner2@athletics.local'];
for (const localId of ['owner-main', 'owner-backup']) if (!uids.includes(localId)) await post(':delete', { localId });

for (const [i, localId] of uids.entries()) {
  const res = await post('', { localId, email: emails[i], password: TEST_PASSWORD });
  console.log(localId, res.ok ? 'created' : `skipped (${(await res.json()).error?.message})`);
}

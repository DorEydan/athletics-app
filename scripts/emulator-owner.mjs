/**
 * Creates the two owner accounts in the LOCAL Auth emulator with the uids the default rules expect.
 * Usage (emulators running): node scripts/emulator-owner.mjs
 * The password below is a test value for the emulator only.
 */
const BASE = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-athletics/accounts';
const TEST_PASSWORD = 'local-test-1234';

for (const [localId, email] of [['owner-main', 'owner@athletics.local'], ['owner-backup', 'owner2@athletics.local']]) {
  const res = await fetch(BASE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ localId, email, password: TEST_PASSWORD }),
  });
  console.log(localId, res.ok ? 'created' : `skipped (${(await res.json()).error?.message})`);
}

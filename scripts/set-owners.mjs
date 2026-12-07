/**
 * Pins the owner account(s) in firestore.rules by Firebase uid.
 *   node scripts/set-owners.mjs <primaryUid> [backupUid]   (uids from Firebase console > Authentication)
 *   node scripts/set-owners.mjs --check                    (fails while the emulator defaults are still there)
 */
import { readFileSync, writeFileSync } from 'node:fs';

const LINE = /function OWNER_UIDS\(\) \{ return \[(.*?)\]; \}/;
const rules = readFileSync('firestore.rules', 'utf8');
const current = rules.match(LINE);
if (!current) {
  console.error('OWNER_UIDS line not found in firestore.rules');
  process.exit(1);
}

const args = process.argv.slice(2);
if (args[0] === '--check') {
  if (/'owner-(main|backup)'/.test(current[1])) {
    console.error('firestore.rules still has the emulator owner uids. Run: node scripts/set-owners.mjs <uid> [backupUid]');
    process.exit(1);
  }
  process.exit(0);
}
if (!args.length || args.some((u) => !/^[A-Za-z0-9_-]{6,128}$/.test(u))) {
  console.error('usage: node scripts/set-owners.mjs <primaryUid> [backupUid]');
  process.exit(1);
}
writeFileSync('firestore.rules', rules.replace(LINE, `function OWNER_UIDS() { return [${args.map((u) => `'${u}'`).join(', ')}]; }`));
console.log('OWNER_UIDS =', args.join(', '));

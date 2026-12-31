/**
 * Owner accounts without the Firebase console. Passwords are typed here, hidden, and sent only to Firebase.
 *   node --use-system-ca scripts/owner-accounts.mjs            creates the owner account (and an optional backup) and pins their uids in firestore.rules
 *   node --use-system-ca scripts/owner-accounts.mjs --change   changes the password of one account
 * --use-system-ca: Norton re-signs https here, and Node trusts only its own list without it.
 * AUTH_EMULATOR=http://127.0.0.1:9099 runs it against the local emulator and leaves firestore.rules alone.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const env = Object.fromEntries(readFileSync('.env.production', 'utf8').split(/\r?\n/)
  .filter((l) => /^VITE_/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
const OWNERS = [['main', env.VITE_OWNER_LOGIN], ['backup', env.VITE_OWNER_BACKUP_LOGIN]];
const emulator = process.env.AUTH_EMULATOR;
const base = emulator ? `${emulator}/identitytoolkit.googleapis.com` : 'https://identitytoolkit.googleapis.com';
const MIN = 12;

async function call(method, body) {
  const res = await fetch(`${base}/v1/accounts:${method}?key=${env.VITE_FB_API_KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, returnSecureToken: true }), signal: AbortSignal.timeout(20000),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error?.message ?? `HTTP ${res.status}`);
  return json;
}

// Fail before asking for a password, not after.
if (!emulator) await fetch(base).catch((e) => { console.error(`No connection to Firebase: ${e.cause?.code ?? e.message}`); process.exit(1); });

const piped = process.stdin.isTTY ? null : createInterface({ input: process.stdin })[Symbol.asyncIterator]();

/** Reads one line and shows only a * per character. */
async function hidden(label) {
  process.stdout.write(label);
  if (piped) {
    const { value, done } = await piped.next();
    process.stdout.write('\n');
    if (done) throw new Error('no input');
    return value;
  }
  return new Promise((resolve) => {
    let text = '';
    process.stdin.setRawMode(true);
    process.stdin.setEncoding('utf8');
    process.stdin.resume();
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\u0003') { process.stdin.setRawMode(false); process.stdout.write('\nCancelled.\n'); process.exit(130); }
        if (ch === '\r' || ch === '\n') {
          process.stdin.off('data', onData);
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdout.write('\n');
          resolve(text);
          return;
        }
        if (ch === '\u007f' || ch === '\b') { if (text) { text = text.slice(0, -1); process.stdout.write('\b \b'); } }
        else if (ch >= ' ') { text += ch; process.stdout.write('*'); }
      }
    };
    process.stdin.on('data', onData);
  });
}

async function newPassword(name, optional = false) {
  for (;;) {
    const a = await hidden(`New password for the ${name} account (at least ${MIN} characters${optional ? ', or just Enter to skip' : ''}): `);
    if (optional && !a) return '';
    if (a.length < MIN) { console.log('Too short, try again.'); continue; }
    if (a !== a.trim()) { console.log('It starts or ends with a space, try again.'); continue; }
    if (/[^\x20-\x7e]/.test(a)) { console.log('Use English letters, digits and signs only (check the keyboard language).'); continue; }
    if (a === await hidden('Same password again: ')) return a;
    console.log('The two do not match, try again.');
  }
}

async function create() {
  const uids = [];
  let first = '';
  for (const [name, email] of OWNERS) {
    const optional = name === 'backup';
    let password = await newPassword(name, optional);
    while (password && password === first) { console.log('Use a different password from the main account.'); password = await newPassword(name, optional); }
    if (!password) { console.log('Skipped: no backup account.\n'); continue; }
    first ||= password;
    let user;
    try {
      user = await call('signUp', { email, password });
    } catch (e) {
      if (e.message !== 'EMAIL_EXISTS') throw e;
      // a second run: carry on only if the password is the right one
      user = await call('signInWithPassword', { email, password });
    }
    uids.push(user.localId);
    console.log(`OK: ${name} account is ready.\n`);
  }
  if (!emulator) execFileSync(process.execPath, ['scripts/set-owners.mjs', ...uids], { stdio: 'inherit' });
}

async function change() {
  for (const [name, email] of OWNERS) {
    const current = await hidden(`Current password of the ${name} account (Enter to skip): `);
    if (!current) continue;
    const { idToken } = await call('signInWithPassword', { email, password: current });
    await call('update', { idToken, password: await newPassword(name) });
    console.log(`OK: password of the ${name} account changed.\n`);
  }
}

try {
  await (process.argv.includes('--change') ? change() : create());
  console.log('Done.');
} catch (e) {
  console.error(`Failed: ${e.message}${e.cause?.code ? ` (${e.cause.code})` : ''}`);
  process.exitCode = 1;
}

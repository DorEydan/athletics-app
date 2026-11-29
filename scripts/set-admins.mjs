/**
 * Copies VITE_ADMIN_EMAILS from .env.local into firestore.rules (ADMIN_EMAILS function).
 * Run before deploying:  node scripts/set-admins.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';

const env = readFileSync('.env.local', 'utf8');
const line = env.split(/\r?\n/).find((l) => l.startsWith('VITE_ADMIN_EMAILS='));
const emails = (line?.split('=')[1] ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
if (!emails.length || emails.some((e) => !/^[^@\s'"]+@[^@\s'"]+\.[^@\s'"]+$/.test(e))) {
  console.error('VITE_ADMIN_EMAILS in .env.local is missing or invalid');
  process.exit(1);
}
const rules = readFileSync('firestore.rules', 'utf8');
const next = rules.replace(/function ADMIN_EMAILS\(\) \{ return \[.*?\]; \}/, `function ADMIN_EMAILS() { return [${emails.map((e) => `'${e}'`).join(', ')}]; }`);
if (next === rules && !rules.includes(emails.map((e) => `'${e}'`).join(', '))) {
  console.error('ADMIN_EMAILS line not found in firestore.rules');
  process.exit(1);
}
writeFileSync('firestore.rules', next);
console.log('ADMIN_EMAILS =', emails.join(', '));

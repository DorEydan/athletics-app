import { createInterface } from 'node:readline';

const piped = process.stdin.isTTY ? null : createInterface({ input: process.stdin })[Symbol.asyncIterator]();

/** Reads one line and shows only a * per character. */
export async function hidden(label) {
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

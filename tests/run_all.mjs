// Test runner: executes every tests/*.test.mjs in sequence and aggregates.
//
//   node tests/run_all.mjs
//
// Zero dependencies; only the Node standard library. Each test file runs in its
// own child process so one crash cannot mask the others' results.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const DIR = resolve(dirname(fileURLToPath(import.meta.url)));
const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.test.mjs'))
  .sort();

let totalPass = 0;
let totalFail = 0;
const failing = [];

for (const f of files) {
  console.log(`\n\x1b[1m▶ ${f}\x1b[0m`);
  const r = spawnSync(process.execPath, [resolve(DIR, f)], { encoding: 'utf8' });
  process.stdout.write(r.stdout || '');
  if (r.stderr) process.stderr.write(r.stderr);
  // Parse the trailing "N passed, M failed".
  const m = /(\d+) passed, (\d+) failed/.exec(r.stdout || '');
  if (m) {
    totalPass += Number(m[1]);
    totalFail += Number(m[2]);
  } else {
    totalFail += 1;
    failing.push(f);
  }
  if (r.status !== 0 && !m) failing.push(f);
}

console.log(`\n\x1b[1m═══════════════════════════════════════\x1b[0m`);
console.log(`\x1b[1mTOTAL: ${totalPass} passed, ${totalFail} failed\x1b[0m across ${files.length} files`);
if (totalFail > 0) {
  console.log(`\x1b[31mFAILED\x1b[0m`);
  process.exitCode = 1;
} else {
  console.log(`\x1b[32mALL GREEN\x1b[0m`);
}

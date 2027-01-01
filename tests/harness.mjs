// Test harness: a tiny zero-dependency runner in the spirit of node:test.
//
// Usage in a *.test.mjs file:
//   import { test, run } from './harness.mjs';
//   test('name', () => { assert-equal... });
//   run();  // executes all tests registered by this file, sets exit code
//
// The runner is intentionally minimal so the whole suite runs offline with only
// the Node standard library (no npm install).
import process from 'node:process';

let passed = 0;
let failed = 0;
const failures = [];
const tests = [];

export function test(name, fn) {
  tests.push({ name, fn });
}

export function assert(cond, msg = 'assertion failed') {
  if (!cond) throw new Error(msg);
}

export function assertEqual(actual, expected, msg = '') {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg}\n  expected: ${e}\n  actual:   ${a}`.trim());
}

export function assertDeep(actual, expected, msg = '') {
  assertEqual(actual, expected, msg);
}

export function assertThrows(fn, msg = 'expected throw') {
  let threw = false;
  try {
    fn();
  } catch {
    threw = true;
  }
  if (!threw) throw new Error(msg);
}

export async function run() {
  for (const t of tests) {
    try {
      await t.fn();
      passed++;
      console.log(`  \x1b[32m✓\x1b[0m ${t.name}`);
    } catch (err) {
      failed++;
      failures.push({ name: t.name, err });
      console.log(`  \x1b[31m✗\x1b[0m ${t.name}`);
      console.log(`      ${String(err.message || err).split('\n').join('\n      ')}`);
    }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exitCode = 1;
  }
  return { passed, failed };
}

export function summary() {
  return { passed, failed, failures };
}

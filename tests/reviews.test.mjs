// QA reviews: each review locates to a build version + scene + tick/frame that
// actually exists in a recorded session.
import { test, run, assert, assertEqual } from './harness.mjs';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DS = resolve(ROOT, 'dataset');
const RV = resolve(DS, 'reviews');

function manifest() {
  return JSON.parse(readFileSync(resolve(DS, 'manifest.json'), 'utf8'));
}

test('reviews/index.json exists with the required shape', () => {
  const idx = JSON.parse(readFileSync(resolve(RV, 'index.json'), 'utf8'));
  assertEqual(idx.schema, 'tidewisp.review-index/1');
  assert(idx.reviews.length > 0, 'has reviews');
  assertEqual(idx.counts.total, idx.reviews.length, 'count matches');
});

test('every review references a real session, scene and build', () => {
  const m = manifest();
  const sessionIds = new Set(m.sessions.map((s) => s.id));
  const sceneIds = new Set(m.scenes.map((s) => s.id));
  const idx = JSON.parse(readFileSync(resolve(RV, 'index.json'), 'utf8'));
  for (const r of idx.reviews) {
    const rid = r.id;
    assert(sessionIds.has(r.linkedSession), `${rid}: linked session exists`);
    assert(sceneIds.has(r.scene), `${rid}: scene exists`);
    assertEqual(r.build, m.build.version, `${rid}: build version matches`);
    const file = resolve(RV, `${rid}.json`);
    assert(existsSync(file), `${rid}: review file exists`);
  }
});

test('every review evidence tick/frame lands inside its linked session', () => {
  const idx = JSON.parse(readFileSync(resolve(RV, 'index.json'), 'utf8'));
  for (const r of idx.reviews) {
    const traj = JSON.parse(readFileSync(resolve(DS, 'sessions', `${r.linkedSession}.json`), 'utf8'));
    assert(r.evidence.tick >= 0 && r.evidence.tick <= traj.clock.ticks, `${r.id}: tick ${r.evidence.tick} within [0,${traj.clock.ticks}]`);
    assert(r.evidence.frame >= 0 && r.evidence.frame < traj.frames.length, `${r.id}: frame ${r.evidence.frame} within [0,${traj.frames.length})`);
  }
});

test('each full review file carries the locator triple + recommendation', () => {
  const files = readdirSync(RV).filter((f) => f !== 'index.json' && f.endsWith('.json'));
  assert(files.length > 0, 'has review files');
  for (const f of files) {
    const r = JSON.parse(readFileSync(resolve(RV, f), 'utf8'));
    assertEqual(r.schema, 'tidewisp.review/1');
    for (const k of ['id', 'kind', 'severity', 'title', 'scene', 'build', 'linkedSession', 'evidence', 'recommendation', 'tags']) {
      assert(k in r, `${f} missing ${k}`);
    }
    assert(r.scene.fingerprint, `${f}: scene fingerprint present`);
    assert(['critical', 'major', 'minor', 'nit'].includes(r.severity), `${f}: valid severity`);
  }
});

test('reviews cover multiple kinds and severities (not one-note)', () => {
  const idx = JSON.parse(readFileSync(resolve(RV, 'index.json'), 'utf8'));
  const kinds = new Set(idx.reviews.map((r) => r.kind));
  const sevs = new Set(idx.reviews.map((r) => r.severity));
  assert(kinds.size >= 2, 'at least two review kinds');
  assert(sevs.size >= 2, 'at least two severities');
});

run();

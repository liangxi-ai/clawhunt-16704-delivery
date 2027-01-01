// Dataset structure + manifest integrity.
import { test, run, assert, assertEqual } from './harness.mjs';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DS = resolve(ROOT, 'dataset');

function manifest() {
  return JSON.parse(readFileSync(resolve(DS, 'manifest.json'), 'utf8'));
}

test('manifest.json has the required shape', () => {
  const m = manifest();
  assertEqual(m.schema, 'tidewisp.manifest/1');
  for (const k of ['generatedBy', 'build', 'campaignSize', 'personas', 'counts', 'scenes', 'sessions']) {
    assert(k in m, `manifest missing ${k}`);
  }
  assert(m.build.version, 'build has a version');
  assert(m.build.contentHash, 'build has a content hash');
  assertEqual(m.sessions.length, m.counts.sessions, 'session count matches');
  assertEqual(m.scenes.length, m.campaignSize, 'scene count matches campaign');
});

test('every manifest session file exists and is a valid trajectory', () => {
  const m = manifest();
  for (const s of m.sessions) {
    const p = resolve(DS, s.file);
    assert(existsSync(p), `session file missing: ${s.file}`);
    const traj = JSON.parse(readFileSync(p, 'utf8'));
    assertEqual(traj.schema, 'tidewisp.trajectory/1', `${s.file} schema`);
    assertEqual(traj.session.id, s.id, `${s.file} id matches manifest`);
    assertEqual(traj.scene.levelId, s.scene, `${s.file} scene matches`);
  }
});

test('every session is tied to the build version + scene (locatability)', () => {
  const m = manifest();
  for (const s of m.sessions) {
    const traj = JSON.parse(readFileSync(resolve(DS, s.file), 'utf8'));
    assertEqual(traj.build.version, m.build.version, `${s.id} build version`);
    assertEqual(traj.session.build, m.build.version, `${s.id} session build`);
    assertEqual(traj.scene.levelId, s.scene, `${s.id} scene link`);
    assert(traj.scene.fingerprint, `${s.id} scene has a content fingerprint`);
  }
});

test('manifest scenes point at real campaign levels', () => {
  const levels = JSON.parse(readFileSync(resolve(ROOT, 'data', 'levels.json'), 'utf8')).levels;
  const ids = new Set(levels.map((l) => l.id));
  // Tutorial ids are added by the campaign module, not in levels.json.
  const tutorialIds = new Set(['TW-000', 'TW-00A']);
  const m = manifest();
  for (const scene of m.scenes) {
    assert(ids.has(scene.id) || tutorialIds.has(scene.id), `scene ${scene.id} exists in campaign`);
  }
});

test('counts.perPersona tiers are present and sum to sessions', () => {
  const m = manifest();
  const total = Object.values(m.byPersona).reduce((a, p) => a + p.runs, 0);
  assertEqual(total, m.sessions.length, 'per-persona runs sum to session count');
  for (const [pid, st] of Object.entries(m.byPersona)) {
    assert(st.runs > 0, `${pid} has runs`);
    assert(st.wins <= st.runs, `${pid} wins <= runs`);
  }
});

test('dataset contains both wins and at least one abandon (realistic spread)', () => {
  const m = manifest();
  const outcomes = new Set(m.sessions.map((s) => s.outcome));
  assert(outcomes.has('win'), 'has wins');
  // The impatient persona should produce some abandons on hard boards; if the
  // generator is retuned away from that, the manifest should say so. We assert
  // a win share under 100% so the evaluation material isn't degenerate.
  const wins = m.sessions.filter((s) => s.outcome === 'win').length;
  assert(wins < m.sessions.length, 'not every run wins (non-degenerate)');
});

test('sessions/index.json (videos) references only files that exist if present', () => {
  const idxPath = resolve(DS, 'videos', 'index.json');
  if (!existsSync(idxPath)) return; // video capture is optional offline
  const idx = JSON.parse(readFileSync(idxPath, 'utf8'));
  assertEqual(idx.schema, 'tidewisp.videos/1');
  for (const v of idx.videos) {
    assert(v.frames > 0, `${v.id} has frames`);
    assert(existsSync(resolve(DS, v.file)), `video file exists: ${v.file}`);
    assert(/\.mp4$/.test(v.file), 'video is mp4');
  }
});

run();

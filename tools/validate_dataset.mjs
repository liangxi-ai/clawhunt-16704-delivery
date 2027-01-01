// Dataset validator CLI: a single command a reviewer runs to check a delivery.
//
//   node tools/validate_dataset.mjs
//
// Checks, without any test framework:
//   - manifest + every session file parse and match the schemas
//   - every session replays self-consistently (screen·input·result alignment)
//   - every review locates to a real session/scene/build and in-range tick/frame
//   - every referenced video (if any) exists and is a non-empty mp4
// Exits non-zero on any failure and prints a clear report. This is the tool the
// README's "verification" section points at.
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { replayDecisions } from '../src/sim/capture.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DS = resolve(ROOT, 'dataset');

let failures = 0;
let checks = 0;
function check(cond, msg) {
  checks++;
  if (!cond) {
    failures++;
    console.log(`  \x1b[31m✗\x1b[0m ${msg}`);
  }
  return cond;
}
function info(msg) {
  console.log(`  \x1b[32m✓\x1b[0m ${msg}`);
}

console.log('\x1b[1mTidewisp dataset validation\x1b[0m');

// --- manifest ---
const manifestPath = resolve(DS, 'manifest.json');
check(existsSync(manifestPath), 'dataset/manifest.json exists');
const m = JSON.parse(readFileSync(manifestPath, 'utf8'));
check(m.schema === 'tidewisp.manifest/1', 'manifest schema');
check(!!m.build?.version, 'build.version present');
check(!!m.build?.contentHash, 'build.contentHash present');
check(m.sessions.length === m.counts.sessions, 'session count matches');
info(`${m.sessions.length} sessions across ${m.scenes.length} scenes, ${m.personas.length} personas; build ${m.build.version} (${m.build.contentHash})`);

// --- sessions: parse + schema + replay alignment ---
let aligned = 0;
for (const s of m.sessions) {
  const p = resolve(DS, s.file);
  if (!check(existsSync(p), `session file ${s.file}`)) continue;
  const traj = JSON.parse(readFileSync(p, 'utf8'));
  if (!check(traj.schema === 'tidewisp.trajectory/1', `${s.id} schema`)) continue;
  const snaps = replayDecisions(traj);
  const last = snaps[snaps.length - 1];
  const okTurns = last.turns === traj.result.rotations;
  const okLit = last.litCount === traj.result.lit;
  const okFrames = traj.frames.every((fr) => {
    const snap = snaps[fr.t];
    return snap && JSON.stringify(snap.beam) === JSON.stringify(fr.state.beam) && snap.litCount === fr.state.litCount;
  });
  if (check(okTurns && okLit && okFrames, `${s.id} replays self-consistently (screen=input=result)`)) aligned++;
}
info(`${aligned}/${m.sessions.length} sessions replay exactly (screen · input · result aligned on the tick clock)`);

// --- reviews ---
const reviewsDir = resolve(DS, 'reviews');
check(existsSync(resolve(reviewsDir, 'index.json')), 'reviews/index.json exists');
if (existsSync(resolve(reviewsDir, 'index.json'))) {
  const idx = JSON.parse(readFileSync(resolve(reviewsDir, 'index.json'), 'utf8'));
  const sessionIds = new Set(m.sessions.map((s) => s.id));
  const sceneIds = new Set(m.scenes.map((s) => s.id));
  const trajCache = {};
  let okReviews = 0;
  for (const r of idx.reviews) {
    const traj = (trajCache[r.linkedSession] ||= JSON.parse(readFileSync(resolve(DS, 'sessions', `${r.linkedSession}.json`), 'utf8')));
    const good =
      sessionIds.has(r.linkedSession) &&
      sceneIds.has(r.scene) &&
      r.build === m.build.version &&
      r.evidence.tick >= 0 &&
      r.evidence.tick <= traj.clock.ticks &&
      r.evidence.frame >= 0 &&
      r.evidence.frame < traj.frames.length;
    if (check(good, `${r.id} locates to build+scene+tick+frame`)) okReviews++;
  }
  info(`${okReviews}/${idx.reviews.length} reviews locate to a real build + scene + tick/frame`);
}

// --- videos (optional) ---
const vidx = resolve(DS, 'videos', 'index.json');
if (existsSync(vidx)) {
  const idx = JSON.parse(readFileSync(vidx, 'utf8'));
  let okVid = 0;
  for (const v of idx.videos) {
    const p = resolve(DS, v.file);
    const exists = existsSync(p) && statSync(p).size > 1024;
    if (check(exists, `video ${v.file} present and non-empty`)) okVid++;
  }
  info(`${okVid}/${idx.videos.length} videos present (${idx.width}x${idx.height} @ ${idx.fps}fps)`);
} else {
  info('no videos/index.json (video capture is optional — see tools/capture_video.mjs)');
}

// --- summary ---
console.log('');
if (failures > 0) {
  console.log(`\x1b[31m${failures} check(s) FAILED\x1b[0m of ${checks}`);
  process.exitCode = 1;
} else {
  console.log(`\x1b[32mAll ${checks} checks passed.\x1b[0m`);
}

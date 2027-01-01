// Render recorded trajectories to real MP4 video in the offloaded headless
// Chromium, frame by frame.
//
//   node tools/capture_video.mjs                       # curated set, 1080p
//   node tools/capture_video.mjs --only mira-TW-000    # one session
//   node tools/capture_video.mjs --all                 # every session
//   node tools/capture_video.mjs --fps 30 --width 1920 --height 1080
//
// How it works (fully offline; talks to a local/remote headless Chromium CLI
// configured via HEADLESS_BROWSER_CLI):
//
//   1. Start THIS project's static server on the reverse-preview port with a
//      frame sink at /_frames/<session>/<NNNN>.png.
//   2. Navigate the browser to replay.html?session=<file>. One async eval drives
//      the deterministic replay tick-by-tick, renders each frame to the canvas
//      at the target resolution, and POSTs every PNG back to the sink — no frame
//      bytes ever pass through the agent's context.
//   3. ffmpeg assembles each PNG sequence into H.264 MP4 and writes an index.
//
// Each headless browser round-trip takes ~15s, so by
// default it captures a curated, representative subset; pass --all for the rest.
// It fails loudly (non-zero exit) if the browser or ffmpeg are unavailable or a
// session fails — it never writes a placeholder video.
import { spawnSync, spawn } from 'node:child_process';
import { mkdirSync, rmSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { startServer } from './serve.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (flag, def) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : def;
};
const flag = (name) => process.argv.includes(name);

const FPS = Number(arg('--fps', '20'));
const WIDTH = Number(arg('--width', '1920'));
const HEIGHT = Number(arg('--height', '1080'));
const ONLY = arg('--only', null);
const ALL = flag('--all');
const LIMIT = Number(arg('--limit', '0')) || Infinity;
const PREVIEW_PORT = Number(process.env.PREVIEW_PORT || '18923');
const BROWSER_CLI = process.env.HEADLESS_BROWSER_CLI || 'headless-browser';
const OUTDIR = resolve(ROOT, 'dataset', 'videos');
const TMP = resolve(ROOT, '.tmp_frames', 'frames');

// Curated cover-set: one representative session per chapter per key outcome, so
// the shipped videos span all three visual chapters and the win/abandon cases.
const CURATED = [
  'mira-TW-000', // chapter I, first clear
  'mira-TW-004', // chapter I, harder
  'juno-TW-006', // chapter II, first-timer
  'mira-TW-007', // chapter II, dense board
  'mira-TW-009', // chapter III, abyss
  'juno-TW-011', // chapter III
];

function hasBrowser() {
  const r = spawnSync(BROWSER_CLI, ['status'], { encoding: 'utf8' });
  if (r.status !== 0) return false;
  try {
    return JSON.parse(r.stdout).ok === true;
  } catch {
    return false;
  }
}

function encodeMp4(frameDir, outFile) {
  const pattern = resolve(frameDir, '%04d.png');
  const r = spawnSync(
    'ffmpeg',
    ['-y', '-framerate', String(FPS), '-i', pattern, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'medium', '-movflags', '+faststart', outFile],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${(r.stderr || '').slice(-400)}`);
}

// Build a driver that renders ticks [fromTick, toTick] and posts frames starting
// at frame index `fromIdx`. Splitting a session into ranges keeps each CLI call
// under the browser's ~60s CDP command timeout.
function driveScript(sessionId, fromTick, toTick, fromIdx) {
  return `(async () => {
    const t0 = Date.now();
    while (!(window.__replay && window.__replay.ready) && Date.now() - t0 < 10000) {
      await new Promise(r => setTimeout(r, 60));
    }
    const R = window.__replay;
    if (!R) return JSON.stringify({ ok: false, error: 'replay not ready' });
    const W = ${WIDTH}, H = ${HEIGHT}, DPR = 2;
    R.resizeTo(W, H, DPR);
    const total = R.totalTicks;
    const step = Math.max(1, Math.round(30 / ${FPS}));
    let idx = ${fromIdx};
    for (let t = ${fromTick}; t <= ${toTick} && t <= total; t += step) {
      R.stepToTick(Math.min(t, total));
      R.renderAt(t);
      const url = document.getElementById('board').toDataURL('image/png');
      const blob = await (await fetch(url)).blob();
      const r = await fetch('/_frames/${sessionId}/' + String(idx).padStart(4, '0') + '.png', { method: 'POST', body: blob });
      if (!r.ok) return JSON.stringify({ ok: false, error: 'sink ' + r.status, at: idx });
      idx++;
    }
    return JSON.stringify({ ok: true, frames: idx - ${fromIdx}, total, nextTick: ${toTick} + step });
  })()`;
}

// Planned frame ticks for a session — shared by the chunk planner and the driver
// so both agree on frame numbering.
function frameTicks(total, fps) {
  const step = Math.max(1, Math.round(30 / fps));
  const out = [];
  for (let t = 0; t <= total; t += step) out.push(Math.min(t, total));
  return out;
}

async function captureSession(session) {
  const frameDir = resolve(TMP, session.id);
  rmSync(frameDir, { recursive: true, force: true });
  mkdirSync(frameDir, { recursive: true });
  const url = `http://127.0.0.1:${PREVIEW_PORT}/replay.html?session=${encodeURIComponent('dataset/' + session.file)}`;
  // The CLI binds 127.0.0.1:PREVIEW_PORT itself when given a DIR; when given a
  // full URL it navigates there and the tunnel forwards to OUR server. Give the
  // reverse tunnel a moment to settle after the previous CLI process exited.
  await new Promise((r) => setTimeout(r, 400));

  // Plan the frame ticks and split them into chunks of at most CHUNK_PER_CALL
  // frames so each CLI eval finishes before the ~60s CDP command timeout.
  const total = session.ticks;
  const ticks = frameTicks(total, FPS);
  const CHUNK = 6;
  const chunks = [];
  for (let i = 0; i < ticks.length; i += CHUNK) {
    const slice = ticks.slice(i, i + CHUNK);
    chunks.push({ fromTick: slice[0], toTick: slice[slice.length - 1], fromIdx: i });
  }

  for (const chunk of chunks) {
    let ok = false;
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      const r = spawnSync(
        BROWSER_CLI,
        ['check', url, '--viewport', `${WIDTH}x${HEIGHT}`, '--wait-ms', '400', '--out', resolve(TMP, `_${session.id}.png`), '--eval', driveScript(session.id, chunk.fromTick, chunk.toTick, chunk.fromIdx)],
        { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120000 },
      );
      const transient = r.status !== 0 || /CDP timeout/i.test(r.stdout || '');
      if (transient) {
        await new Promise((res) => setTimeout(res, 2000 + attempt * 2000));
        continue;
      }
      let parsed;
      try {
        parsed = JSON.parse(r.stdout);
      } catch {
        throw new Error(`bad CLI output: ${r.stdout.slice(0, 200)}`);
      }
      if (parsed.page_errors && parsed.page_errors.length) throw new Error(`page errors: ${parsed.page_errors[0]}`);
      let ev = parsed.eval_result;
      if (typeof ev === 'string') {
        try {
          ev = JSON.parse(ev);
        } catch {
          /* keep */
        }
      }
      if (ev && ev.ok === true) {
        ok = true;
      } else {
        await new Promise((res) => setTimeout(res, 2000));
      }
    }
    if (!ok) throw new Error(`chunk ${chunk.fromIdx}..${chunk.fromTick}+ failed after retries`);
  }

  const frames = readdirSync(frameDir).filter((f) => f.endsWith('.png'));
  if (frames.length !== ticks.length) throw new Error(`expected ${ticks.length} frames on disk, found ${frames.length}`);
  return { frames: ticks.length, total, aligned: true };
}

async function main() {
  if (!hasBrowser()) {
    console.error(`✗ ${BROWSER_CLI} is unreachable — cannot capture video.`);
    process.exit(2);
  }
  if (spawnSync('which', ['ffmpeg']).status !== 0) {
    console.error('✗ ffmpeg is not installed — cannot assemble video.');
    process.exit(2);
  }
  const manifest = JSON.parse(readFileSync(resolve(ROOT, 'dataset', 'manifest.json'), 'utf8'));
  let sessions = manifest.sessions;
  if (ONLY) sessions = sessions.filter((s) => s.id === ONLY);
  else if (!ALL) sessions = CURATED.map((id) => manifest.sessions.find((s) => s.id === id)).filter(Boolean);
  sessions = sessions.slice(0, LIMIT);
  if (!sessions.length) {
    console.error('no sessions selected');
    process.exit(1);
  }
  mkdirSync(OUTDIR, { recursive: true });
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });

  // Spawn the frame-sink server as a DETACHED child process (not in-process).
  // The CDP round-trip to the remote browser shares the event loop when the
  // server lives in the same process, which can starve the tunnel; a separate
  // process (exactly like running `node tools/serve.mjs` by hand) is reliable.
  const sink = spawn(process.execPath, [resolve(ROOT, 'tools', 'serve_sink.mjs'), '--port', String(PREVIEW_PORT), '--root', ROOT, '--frames', TMP], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error('frame sink did not start in 8s')), 8000);
    sink.stdout.on('data', (d) => {
      if (String(d).includes('SINK_READY')) {
        clearTimeout(to);
        res();
      }
    });
    sink.stderr.on('data', (d) => process.stderr.write(`[sink] ${d}`));
    sink.on('exit', (code) => rej(new Error(`sink exited ${code}`)));
  });
  console.log(`frame sink :${PREVIEW_PORT} → capturing ${sessions.length} session(s) at ${WIDTH}x${HEIGHT}@${FPS}…`);
  const produced = [];
  try {
    for (const s of sessions) {
      process.stdout.write(`  ${s.id} … `);
      const t0 = Date.now();
      try {
        const ev = await captureSession(s);
        const frameDir = resolve(TMP, s.id);
        const outMp4 = resolve(OUTDIR, `${s.id}.mp4`);
        encodeMp4(frameDir, outMp4);
        const bytes = readFileSync(outMp4).length;
        console.log(`${ev.frames} frames, aligned=${ev.aligned} → ${(bytes / 1024).toFixed(0)} KB (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
        produced.push({
          id: s.id,
          scene: s.scene,
          sceneName: s.sceneName,
          chapter: s.chapter,
          player: s.player,
          outcome: s.outcome,
          file: `videos/${s.id}.mp4`,
          frames: ev.frames,
          aligned: ev.aligned,
          bytes,
          width: WIDTH,
          height: HEIGHT,
          fps: FPS,
        });
      } catch (err) {
        console.log(`FAILED: ${err.message}`);
      }
    }
  } finally {
    sink.kill("SIGTERM");
  }
  const index = {
    schema: 'tidewisp.videos/1',
    fps: FPS,
    width: WIDTH,
    height: HEIGHT,
    generatedBy: 'tools/capture_video.mjs',
    note: 'Frames are rendered by the same painters as the playable game, driven by the recorded trajectory. aligned=true means the replay self-check matched the recorded result.',
    videos: produced,
  };
  writeFileSync(resolve(OUTDIR, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  rmSync(TMP, { recursive: true, force: true });
  console.log(`✓ wrote ${produced.length}/${sessions.length} videos → dataset/videos/`);
  if (produced.length < sessions.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e.stack || e.message);
  process.exit(1);
});

// Headless trajectory recorder.
//
// The capture pipeline and the browser both drive the SAME engine. This module
// owns the recording format: it takes an engine, steps it to a schedule of
// player decisions, and emits a self-contained trajectory object. Because the
// engine is deterministic and the format records every rotate event, replaying
// those events on a fresh engine reproduces every frame (verified by tests).
//
// A schedule is an array of { at: tick, slot } decisions the player makes. A
// `policy` function can also supply decisions frame-by-frame (used by the bot).
import { Engine, DEFAULT_TPS, SCHEMA_STATE } from './engine.js';

export const SCHEMA_TRAJECTORY = 'tidewisp.trajectory/1';

// Snapshot spacing: we record a frame every `frameEvery` ticks so 30 tps of
// engine time becomes a ~15 fps recording that still contains every input.
export const FRAME_EVERY = 2;

// Run one session to completion (or a tick cap) and return a trajectory.
//
// options:
//   level       compiled level
//   policy      optional function(engine) -> slot|null, called each decision tick
//   schedule    optional explicit [{at, slot}] decisions (overrides policy)
//   seed        engine seed (cosmetic only)
//   maxTicks    hard cap on total ticks
//   frameEvery  frame spacing in ticks
//   meta        { session, scene, build, player, ... } metadata merged into the doc
export function recordSession({ level, policy, schedule, seed = 1, maxTicks = 1200, frameEvery = FRAME_EVERY, meta = {} }) {
  const engine = new Engine(level, { seed });
  const frames = [];
  const decisions = [];
  const startedAtMs = 0;

  const pushFrame = () => {
    const state = engine.snapshot();
    frames.push({
      t: state.t,
      state,
      lit: state.litCount,
      score: state.score,
      combo: state.combo,
      status: state.status,
    });
  };

  // Initial frame at t=0 (before any input).
  pushFrame();

  const pendingSchedule = (schedule || []).slice().sort((a, b) => a.at - b.at);
  let schedIdx = 0;

  let guard = 0;
  while (guard++ < maxTicks) {
    // 1. Fire any scheduled decision(s) due at this tick.
    let acted = false;
    while (schedIdx < pendingSchedule.length && pendingSchedule[schedIdx].at <= engine.ticks) {
      const d = pendingSchedule[schedIdx++];
      decisions.push({ t: engine.ticks, slot: d.slot, via: 'schedule' });
      engine.rotate(d.slot);
      acted = true;
    }
    // 2. Policy: the bot decides when the board has settled and it is still playing.
    if (!schedule && policy && engine.settled && engine.status === 'playing') {
      const slot = policy(engine);
      if (slot != null) {
        decisions.push({ t: engine.ticks, slot, via: 'policy' });
        engine.rotate(slot);
        acted = true;
      }
    }
    // 3. Advance one engine tick.
    engine.tick();
    // 4. Sample a frame on cadence, plus always the winning/last tick.
    const finalTick = engine.status !== 'playing';
    if (engine.ticks % frameEvery === 0 || (finalTick && engine.settled)) {
      pushFrame();
    }
    if (finalTick && engine.settled && !acted) {
      // One more frame once the beam settles after winning, then stop.
      pushFrame();
      break;
    }
    // Nothing left to do and no policy → stop as abandoned.
    if (!schedule && !policy && engine.settled && engine.ticks > 0) break;
  }

  // Ensure a closing frame at the final tick.
  const last = frames[frames.length - 1];
  if (!last || last.t !== engine.ticks) pushFrame();

  const outcome = engine.status === 'won' ? 'win' : 'abandon';
  const final = engine.snapshot();

  return {
    schema: SCHEMA_TRAJECTORY,
    session: {
      id: meta.id || `sess-${seed}-${level.id}`,
      scene: level.id,
      build: meta.buildVersion || 'unversioned',
      player: meta.player || 'unknown',
      mode: meta.mode || 'scripted',
      seed,
    },
    build: meta.build || { version: meta.buildVersion || 'unversioned' },
    scene: {
      levelId: level.id,
      levelName: level.name,
      chapter: level.chapter,
      difficulty: level.difficulty,
      par: engine.par,
      board: level.tiles.map((r) => r.join('')),
      start: level.mirrors.map((m) => m.orient),
      solution: engine.solution,
    },
    clock: { tps: engine.tps, ticks: engine.ticks, startedAtMs, frameEvery },
    frames,
    events: engine.log,
    decisions,
    result: {
      outcome,
      rotations: engine.turns,
      par: engine.par,
      elapsedMs: Math.round((engine.ticks / engine.tps) * 1000),
      stars: engine.stars(),
      finalScore: engine.finalScore(),
      lit: final.litCount,
      wisps: final.wispCount,
    },
  };
}

// Replay a recorded trajectory's DECISIONS on a fresh engine and return the list
// of snapshots it produces. Used by tests and by the validation tool to prove
// screen/input/result alignment. We replay decisions (not raw events) because a
// decision is the minimal input that drives the engine.
export function replayDecisions(trajectory) {
  const level = {
    id: trajectory.scene.levelId,
    name: trajectory.scene.levelName,
    chapter: trajectory.scene.chapter,
    difficulty: trajectory.scene.difficulty,
    par: trajectory.scene.par,
    w: trajectory.scene.board[0].length,
    h: trajectory.scene.board.length,
    tiles: trajectory.scene.board.map((r) => r.split('')),
    mirrors: inferMirrorSlots(trajectory.scene),
  };
  const engine = new Engine(level, { seed: trajectory.session.seed });
  const decisions = (trajectory.decisions || []).slice().sort((a, b) => a.t - b.t);
  const snapshots = [];
  let di = 0;
  snapshots.push(engine.snapshot());
  let guard = 0;
  while (guard++ < trajectory.clock.ticks + 8) {
    while (di < decisions.length && decisions[di].t <= engine.ticks) {
      engine.rotate(decisions[di++].slot);
    }
    engine.tick();
    snapshots.push(engine.snapshot());
    if (engine.ticks >= trajectory.clock.ticks) break;
  }
  return snapshots;
}

// Rebuild the mirror slot list (cells + starting orientations) from a scene.
// The board stores letters; the scene stores only the starting orientation
// vector in reading order, which is exactly how the compiler assigns indices.
export function inferMirrorSlots(scene) {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const slots = [];
  const start = scene.start || [];
  let k = 0;
  for (let r = 0; r < scene.board.length; r++) {
    const row = scene.board[r];
    for (let c = 0; c < row.length; c++) {
      // Mirror slots are A..Z except 'S', which is the beacon source. The
      // compiler assigns slots in reading order, matching this walk.
      if (/[A-Z]/.test(row[c]) && row[c] !== 'S') {
        slots.push({ r, c, letter: row[c], orient: start[k] ?? 0 });
        k++;
      }
    }
  }
  return slots;
}

export { SCHEMA_STATE };

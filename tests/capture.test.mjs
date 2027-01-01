// Capture + replay: trajectory self-consistency.
//
// This is the test that makes the dataset trustworthy: for a recorded session,
// reconstruct the engine from ONLY the scene + decisions and assert every frame
// (beam, lit count, turns) matches the recording, and the final state matches
// the recorded result. If screen, input and result ever drift apart, this fails.
import { test, run, assert, assertEqual } from './harness.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { recordSession, replayDecisions, inferMirrorSlots, SCHEMA_TRAJECTORY } from '../src/sim/capture.js';
import { compileLevel } from '../src/sim/levels.js';
import { Engine } from '../src/sim/engine.js';
import { makeSmartBot } from '../src/sim/bot.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const SMALL = compileLevel({
  id: 'C1',
  map: ['..w......', '.........', '.........', 'S.A......', '.........', '.........', '.........'],
  start: { A: 1 },
});

test('recordSession emits the trajectory schema with aligned axes', () => {
  const traj = recordSession({ level: SMALL, policy: makeSmartBot({ seed: 3 }), seed: 3, maxTicks: 200, meta: { id: 'x', player: 'bot', mode: 'bot' } });
  assertEqual(traj.schema, SCHEMA_TRAJECTORY);
  for (const k of ['session', 'build', 'scene', 'clock', 'frames', 'events', 'decisions', 'result']) {
    assert(k in traj, `trajectory missing ${k}`);
  }
  assert(traj.frames.length >= 2, 'has frames');
  assertEqual(traj.frames[0].t, 0, 'first frame at t=0');
  assertEqual(traj.clock.tps, 30);
  // Every rotate in the event log is also a recorded decision.
  const rotEvents = traj.events.filter((e) => e.type === 'rotate');
  assertEqual(rotEvents.length, traj.decisions.length, 'every rotate event has a decision');
});

test('replaying decisions reproduces every recorded frame (screen alignment)', () => {
  const traj = recordSession({ level: SMALL, policy: makeSmartBot({ seed: 5 }), seed: 5, maxTicks: 300, meta: { id: 'y' } });
  const snaps = replayDecisions(traj);
  for (const fr of traj.frames) {
    const snap = snaps[fr.t];
    assert(snap, `replay has a snapshot at tick ${fr.t}`);
    assertEqual(snap.beam, fr.state.beam, `beam matches at t=${fr.t}`);
    assertEqual(snap.litCount, fr.state.litCount, `lit matches at t=${fr.t}`);
    assertEqual(snap.turns, fr.state.turns, `turns match at t=${fr.t}`);
  }
});

test('replayed final state matches the recorded result (result alignment)', () => {
  const traj = recordSession({ level: SMALL, policy: makeSmartBot({ seed: 7 }), seed: 7, maxTicks: 300, meta: { id: 'z' } });
  const snaps = replayDecisions(traj);
  const last = snaps[snaps.length - 1];
  assertEqual(last.turns, traj.result.rotations, 'rotations match');
  assertEqual(last.litCount, traj.result.lit, 'lit matches');
  const finalStatus = traj.result.outcome === 'win' ? 'won' : last.status;
  assertEqual(last.status, finalStatus, 'status matches outcome');
});

test('inferMirrorSlots rebuilds exactly the compiled slots (excludes source S)', () => {
  const traj = recordSession({ level: SMALL, policy: makeSmartBot({ seed: 1 }), seed: 1, maxTicks: 100, meta: { id: 'q' } });
  const slots = inferMirrorSlots(traj.scene);
  assertEqual(slots.length, SMALL.mirrors.length, 'slot count matches');
  assertEqual(slots.map((s) => s.letter), SMALL.mirrors.map((m) => m.letter));
  // 'S' must never be mistaken for a mirror slot.
  assert(!slots.some((s) => s.letter === 'S'), 'source S excluded');
});

test('an explicit schedule drives the engine deterministically', () => {
  const traj = recordSession({ level: SMALL, schedule: [{ at: 0, slot: 0 }], seed: 9, maxTicks: 60, meta: { id: 'sched' } });
  assertEqual(traj.result.outcome, 'win');
  assertEqual(traj.result.rotations, 1);
  // Replay must reproduce the win.
  const snaps = replayDecisions(traj);
  assertEqual(snaps[snaps.length - 1].status, 'won');
});

test('a no-policy session that never acts records as abandon', () => {
  const traj = recordSession({ level: SMALL, schedule: [], seed: 1, maxTicks: 20, meta: { id: 'idle' } });
  assertEqual(traj.result.outcome, 'abandon');
  assertEqual(traj.result.rotations, 0);
});

test('every shipped trajectory in dataset/sessions replays self-consistently', () => {
  const dir = resolve(ROOT, 'dataset', 'sessions');
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
  assert(files.length > 0, 'dataset has sessions');
  for (const f of files) {
    const traj = JSON.parse(readFileSync(resolve(dir, f), 'utf8'));
    assertEqual(traj.schema, SCHEMA_TRAJECTORY, `${f} schema`);
    const snaps = replayDecisions(traj);
    const last = snaps[snaps.length - 1];
    assertEqual(last.turns, traj.result.rotations, `${f}: final rotations align`);
    assertEqual(last.litCount, traj.result.lit, `${f}: final lit aligns`);
    // Spot-check the recorded frames too.
    for (const fr of traj.frames) {
      const snap = snaps[fr.t];
      assertEqual(snap.beam, fr.state.beam, `${f}: beam aligns at t=${fr.t}`);
      assertEqual(snap.litCount, fr.state.litCount, `${f}: lit aligns at t=${fr.t}`);
    }
  }
});

test('trajectory clock is monotonic and within bounds', () => {
  const dir = resolve(ROOT, 'dataset', 'sessions');
  const f = readdirSync(dir).filter((x) => x.endsWith('.json'))[0];
  const traj = JSON.parse(readFileSync(resolve(dir, f), 'utf8'));
  for (let i = 1; i < traj.frames.length; i++) {
    assert(traj.frames[i].t >= traj.frames[i - 1].t, 'frame ticks non-decreasing');
  }
  assert(traj.frames[traj.frames.length - 1].t <= traj.clock.ticks, 'frames within clock');
  assertEqual(traj.clock.ticks, Math.max(...traj.frames.map((fr) => fr.t)), 'clock.ticks = last frame tick');
});

run();

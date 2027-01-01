// Solver + bot behaviour.
import { test, run, assert, assertEqual } from './harness.mjs';
import { compileLevel } from '../src/sim/levels.js';
import { solveAll, solveOne, bestHint, allOrientations, litAfterAllSingleRotations } from '../src/sim/solver.js';
import { makeSmartBot, makeCasualBot } from '../src/sim/bot.js';
import { Engine } from '../src/sim/engine.js';
import { recordSession } from '../src/sim/capture.js';
import { traceLevel, withOrients } from '../src/sim/geometry.js';

const SIMPLE = compileLevel({
  id: 'S',
  map: ['..w......', '.........', '.........', 'S.A......', '.........', '.........', '.........'],
  start: { A: 1 },
});

test('allOrientations enumerates 2^k vectors', () => {
  assertEqual([...allOrientations(3)].length, 8);
  assertEqual([...allOrientations(0)], [[]]);
});

test('solveAll finds the unique solution for the simple level', () => {
  const sols = solveAll(SIMPLE);
  assertEqual(sols.length, 1);
  assertEqual(traceLevel(withOrients(SIMPLE, sols[0])).allLit, true);
});

test('solveOne returns a solution or null', () => {
  const s = solveOne(SIMPLE);
  assert(Array.isArray(s));
  // An unsolvable level returns null.
  const unsolvable = compileLevel({ id: 'U', map: ['..w......', '.........', '.........', 'S........', '.........', '.........', '.........'] });
  assertEqual(solveOne(unsolvable), null);
});

test('solveAll respects the solution cap', () => {
  // A level with many solutions (no wisps reachable only one way) would exceed cap;
  // we just verify the cap parameter bounds output.length.
  const capped = solveAll(SIMPLE, 1);
  assert(capped.length <= 1);
});

test('bestHint returns the minimal-rotation solution', () => {
  const cur = SIMPLE.mirrors.map((m) => m.orient);
  const hint = bestHint(SIMPLE, cur);
  assert(hint);
  assertEqual(hint.orients.length, 1);
  assert(hint.cost >= 1);
  assertEqual(traceLevel(withOrients(SIMPLE, hint.orients)).allLit, true);
});

test('litAfterAllSingleRotations reports per-slot wisp counts', () => {
  const rows = litAfterAllSingleRotations(SIMPLE);
  assertEqual(rows.length, 1);
  assert('slot' in rows[0] && 'lit' in rows[0]);
});

test('smartBot solves the simple level in exactly par rotations', () => {
  const e = new Engine(SIMPLE, { seed: 1 });
  const bot = makeSmartBot({ seed: 1, slip: 0 });
  let guard = 0;
  while (e.status === 'playing' && guard++ < 50) {
    const slot = bot(e);
    if (slot == null) break;
    e.rotate(slot);
    e.tick();
  }
  assertEqual(e.status, 'won');
  assertEqual(e.turns, e.par, 'optimal bot uses par turns');
});

test('smartBot with slip still solves but may take extra turns', () => {
  const traj = recordSession({ level: SIMPLE, policy: makeSmartBot({ seed: 4, slip: 0.9 }), seed: 4, maxTicks: 300, meta: { id: 'slip' } });
  assertEqual(traj.result.outcome, 'win', 'slip bot still ultimately solves');
  assert(traj.result.rotations >= traj.result.par, 'uses at least par');
});

test('casualBot is deterministic for a fixed seed', () => {
  function runOnce() {
    const traj = recordSession({ level: SIMPLE, policy: makeCasualBot({ seed: 8 }), seed: 8, maxTicks: 300, meta: { id: 'casual' } });
    return traj.decisions;
  }
  assertEqual(runOnce(), runOnce());
});

test('casualBot eventually reaches the win on the trivial level', () => {
  const e = new Engine(SIMPLE, { seed: 1 });
  const bot = makeCasualBot({ seed: 2, explore: 0.2 });
  let guard = 0;
  while (e.status === 'playing' && guard++ < 200) {
    const slot = bot(e);
    if (slot == null) break;
    e.rotate(slot);
    e.tick();
  }
  assertEqual(e.status, 'won', 'casual bot solves the 1-slot level');
});

run();

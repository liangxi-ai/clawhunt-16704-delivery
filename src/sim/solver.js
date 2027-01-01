// Level solver for Tidewisp.
//
// The puzzle is small by construction (<= 16 mirror slots), so we can be exact:
// exhaustive search over every orientation assignment gives us
//   - whether the level is solvable at all,
//   - every distinct solution (used for difficulty / uniqueness checks),
//   - the minimum number of rotations from a given state (used for hints).
import { traceLevel, withOrients } from './geometry.js';

// Enumerate every orientation vector for k slots. Slot ordering is
// level.mirrors order, which is grid reading order.
export function* allOrientations(k) {
  const total = 1 << k;
  for (let mask = 0; mask < total; mask++) {
    const out = new Array(k);
    for (let i = 0; i < k; i++) out[i] = (mask >> i) & 1;
    yield out;
  }
}

// Return every solution as an orientation vector. A solution lights all wisps.
export function solveAll(level, cap = 4096) {
  const k = level.mirrors.length;
  if (k > 20) throw new Error(`level ${level.id}: ${k} slots is beyond exhaustive solve`);
  const solutions = [];
  for (const orients of allOrientations(k)) {
    const res = traceLevel(withOrients(level, orients));
    if (res.allLit) {
      solutions.push(orients.slice());
      if (solutions.length >= cap) break;
    }
  }
  return solutions;
}

// First solution found, or null.
export function solveOne(level) {
  const k = level.mirrors.length;
  for (const orients of allOrientations(k)) {
    if (traceLevel(withOrients(level, orients)).allLit) return orients.slice();
  }
  return null;
}

// Best-effort hint: the orientation vector minimising rotations from the current
// state among solutions. Returns { orients, cost } or null.
export function bestHint(level, currentOrients) {
  const solutions = solveAll(level);
  if (!solutions.length) return null;
  let best = null;
  for (const sol of solutions) {
    let cost = 0;
    for (let i = 0; i < sol.length; i++) {
      if (sol[i] !== (currentOrients[i] ?? level.mirrors[i].orient)) cost++;
    }
    if (!best || cost < best.cost) best = { orients: sol, cost };
  }
  return best;
}

// How many wisps would be lit at each candidate next rotation — used by the
// difficulty rating to measure how "hot/cold" feedback is.
export function litAfterAllSingleRotations(level) {
  const k = level.mirrors.length;
  const base = level.mirrors.map((m) => m.orient);
  const out = [];
  for (let i = 0; i < k; i++) {
    const o = base.slice();
    o[i] = 1 - o[i];
    out.push({ slot: i, lit: traceLevel(withOrients(level, o)).lit.length });
  }
  return out;
}

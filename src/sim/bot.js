// Reference bot players.
//
// These are not UI conveniences: they are the "input" generators the capture
// pipeline uses to produce scripted trajectories, and the behavioural yardstick
// the tests hold the puzzle to. Each policy receives the live engine and
// returns the mirror slot to rotate (or null to do nothing this tick).
//
// Two personas:
//   smartBot   solves with the optimal remaining-flip count and sometimes wastes a
//              move — the "competent player" baseline.
//   casualBot  rotates semi-randomly with a bias toward progress — the "first
//              time player" baseline used to exercise losing/near-miss states.
import { bestHint } from './solver.js';
import { makeRng } from './rng.js';

// Optimal-plus-slip policy. `slip` is the probability it takes a deliberately
// suboptimal move (still a legal rotate) instead of the best one.
export function makeSmartBot({ seed = 7, slip = 0 } = {}) {
  const rng = makeRng(seed);
  return function smartBot(engine) {
    const cur = engine.level.mirrors.map((m) => m.orient);
    const hint = bestHint(engine.level, cur);
    if (!hint) return null;
    if (slip > 0 && rng.next() < slip) {
      // Take a random wrong move on purpose.
      const k = engine.level.mirrors.length;
      const wrong = [];
      for (let i = 0; i < k; i++) if (hint.orients[i] !== cur[i]) wrong.push(i);
      if (wrong.length > 1) return rng.pick(wrong);
    }
    // Pick any slot that must change; otherwise we're solved.
    for (let i = 0; i < hint.orients.length; i++) {
      if (hint.orients[i] !== cur[i]) return i;
    }
    return null;
  };
}

// Semi-random policy: scores each candidate single rotate by how many NEW wisps
// it would light, then picks with softmax-ish bias toward improvement, plus a
// healthy dose of exploration. Produces realistic messy trajectories.
export function makeCasualBot({ seed = 11, explore = 0.35 } = {}) {
  const rng = makeRng(seed);
  return function casualBot(engine) {
    const k = engine.level.mirrors.length;
    if (k === 0) return null;
    if (rng.next() < explore) return rng.int(k);
    // Evaluate every rotate: which improves the lit count fastest?
    const base = engine.litNow.length;
    let bestSlot = 0;
    let bestGain = -Infinity;
    for (let i = 0; i < k; i++) {
      // Simulate cheaply by cloning the level.
      const clone = {
        ...engine.level,
        mirrors: engine.level.mirrors.map((m, j) => (j === i ? { ...m, orient: 1 - m.orient } : m)),
      };
      const gain = traceLitCount(clone) - base;
      if (gain > bestGain) {
        bestGain = gain;
        bestSlot = i;
      }
    }
    return bestSlot;
  };
}

// Local import to avoid a cycle: geometry is a leaf module, importing it here is
// safe and keeps engine.js unaware of the bot.
import { traceLevel } from './geometry.js';
function traceLitCount(level) {
  return traceLevel(level).lit.length;
}

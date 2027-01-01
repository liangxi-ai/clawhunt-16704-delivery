// The Tidewisp engine: the authoritative, framework-free state machine.
//
// Everything that must agree — the playable game, the headless capture pipeline,
// the bot player and the tests — runs THIS code. A trajectory is nothing more
// than a recording of the states this engine emits, so replaying the recorded
// rotate events against a fresh engine must reproduce the recording exactly
// (tests/engine.test.mjs asserts this).
//
// Time model: the board runs on an integer tick clock at a fixed rate
// (default 30 ticks/second, ~33ms per tick). Beams advance one cell per tick,
// which is also the granularity of the recorded video, so screen, input and
// result share ONE clock and are trivially aligned.

import { traceLevel, withOrients, findTile, TILE, dirName } from './geometry.js';
import { bestHint, solveAll } from './solver.js';

export const DEFAULT_TPS = 30;
export const SCHEMA_STATE = 'tidewisp.state/1';

// Distance between the start orientation and the unique solution, used to size
// par and to award stars.
function rotationsBetween(a, b) {
  let d = 0;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) d++;
  return d;
}

export class Engine {
  // `level` is a compiled level (see levels.js). `seed` seeds cosmetic-only
  // randomness (particle jitter), never gameplay, so runs are reproducible.
  constructor(level, { seed = 1, tps = DEFAULT_TPS } = {}) {
    this.level = level;
    this.seed = seed >>> 0;
    this.tps = tps;
    this.ticks = 0;
    this.startedAtMs = 0;
    this.turns = 0; // player rotate actions so far
    this.status = 'playing'; // playing | won
    this.combo = 0;
    this.score = 0;
    this.shake = 0;
    // A "beat" is one committed orientation vector being animated.
    this.beamTick = 0;
    this.beamPath = []; // current animated polyline, truncated to beamTick
    this.beamEnd = null;
    this.litNow = [];
    this.litEver = [];
    this.newlyLit = [];
    this.solution = solveAll(level, 1)[0] || null;
    this.par = rotationsBetween(level.mirrors.map((m) => m.orient), this.solution || []);
    this.log = []; // event log: the trajectory's INPUT + RESULT axis
    this._recompute(/* record */ true);
  }

  // ---- internal: recompute beam from current orientations --------------------
  _recompute(record = false) {
    const trace = traceLevel(this.level);
    this.trace = trace;
    this.beamPath = trace.segments[0];
    this.beamEnd = trace.end;
    this.beamTick = this.beamPath.length; // fully drawn unless animating
    const litKeys = new Set(this.litEver.map((p) => `${p.r},${p.c}`));
    this.newlyLit = trace.lit.filter((p) => !litKeys.has(`${p.r},${p.c}`));
    this.litNow = trace.lit;
    if (record) {
      for (const p of trace.lit) {
        if (!this.litEver.some((q) => q.r === p.r && q.c === p.c)) this.litEver.push(p);
      }
    }
    return trace;
  }

  // ---- player action: rotate the mirror in the given slot -------------------
  // One rotate is one player input. It re-commits the beam, animating from the
  // source again so the player sees the whole path re-route.
  rotate(slot) {
    if (this.status !== 'playing') return false;
    const m = this.level.mirrors[slot];
    if (!m) return false;
    // Immutable level mirrors: mutate our own copy, not the shared definition.
    this.level = {
      ...this.level,
      mirrors: this.level.mirrors.map((mm, i) => (i === slot ? { ...mm, orient: 1 - mm.orient } : mm)),
    };
    this.turns++;
    const before = new Set(this.litEver.map((p) => `${p.r},${p.c}`));
    const trace = this._recompute(true);
    const gained = trace.lit.filter((p) => !before.has(`${p.r},${p.c}`)).length;
    if (gained > 0) {
      this.combo += gained;
      this.score += gained * 100 * Math.max(1, this.combo);
      this.shake = Math.min(6, 2 + gained);
    } else {
      this.combo = 0;
    }
    // Begin the beeline animation.
    this.beamTick = 0;
    const rec = {
      t: this.ticks,
      type: 'rotate',
      slot,
      letter: m.letter,
      cell: { r: m.r, c: m.c },
      orient: this.level.mirrors[slot].orient,
      lit: trace.lit.length,
      allLit: trace.allLit,
      combo: this.combo,
      score: this.score,
    };
    this.log.push(rec);
    if (trace.allLit && this.status === 'playing') {
      this.status = 'won';
      this.log.push({ t: this.ticks, type: 'win', rotations: this.turns, par: this.par, score: this.finalScore() });
    }
    return true;
  }

  // Advance one tick of the simulation clock; the beam animation catches up.
  tick() {
    this.ticks++;
    if (this.beamTick < this.beamPath.length) {
      this.beamTick++;
      const p = this.beamPath[this.beamTick - 1];
      const kind =
        this.beamTick === this.beamPath.length
          ? traceEndKind(this.beamEnd, p)
          : this.beamPath[this.beamTick] && isMirrorCell(this.level, p)
          ? 'reflect'
          : 'travel';
      this.log.push({ t: this.ticks, type: 'beam-step', r: p.r, c: p.c, dir: stepDir(this.beamPath, this.beamTick - 1), kind });
    }
    if (this.shake > 0) this.shake = Math.max(0, this.shake - 0.35);
    return this.ticks;
  }

  // True when the beam animation has caught up to the resolved path.
  get settled() {
    return this.beamTick >= this.beamPath.length;
  }

  // ---- scoring -------------------------------------------------------------
  finalScore() {
    const base = this.score;
    const efficiency = this.par > 0 ? Math.max(0, this.par - Math.max(0, this.turns - this.par)) : 0;
    return base + efficiency * 50;
  }

  stars() {
    if (this.status !== 'won') return 0;
    const extra = this.turns - this.par;
    if (extra <= 0) return 3;
    if (extra <= Math.max(1, Math.ceil(this.par / 2))) return 2;
    return 1;
  }

  // ---- serialisation: a single frame's worth of render state --------------
  // This object is PURELY derived from engine state and fully serialisable, so a
  // recorded frame carries everything a viewer (or a model) needs to reconstruct
  // exactly what the screen showed at that tick.
  snapshot() {
    const animPath = this.beamPath.slice(0, Math.max(1, this.beamTick));
    const mirrors = this.level.mirrors.map((m) => ({
      letter: m.letter,
      r: m.r,
      c: m.c,
      orient: m.orient,
      glyph: m.orient === 0 ? '/' : '\\',
    }));
    const litSet = new Set(this.litNow.map((p) => `${p.r},${p.c}`));
    const wisps = findTile(this.level, TILE.WISP).map((w) => ({
      r: w.r,
      c: w.c,
      lit: litSet.has(`${w.r},${w.c}`),
    }));
    return {
      schema: SCHEMA_STATE,
      t: this.ticks,
      levelId: this.level.id,
      levelName: this.level.name,
      chapter: this.level.chapter,
      w: this.level.w,
      h: this.level.h,
      tiles: this.level.tiles.map((row) => row.join('')),
      mirrors,
      wisps,
      beam: animPath.map((p) => ({ r: p.r, c: p.c })),
      beamSettled: this.settled,
      beamEnd: this.beamEnd,
      litCount: this.litNow.length,
      wispCount: wisps.length,
      allLit: this.trace.allLit,
      turns: this.turns,
      par: this.par,
      combo: this.combo,
      score: this.score,
      shake: Math.round(this.shake * 1000) / 1000,
      status: this.status,
      stars: this.stars(),
    };
  }

  // A hint for the UI: the minimal set of remaining flips to solve.
  hint() {
    if (!this.solution) return null;
    const cur = this.level.mirrors.map((m) => m.orient);
    const slots = [];
    for (let i = 0; i < this.solution.length; i++) if (this.solution[i] !== cur[i]) slots.push(i);
    return { slots, cost: slots.length };
  }
}

function isMirrorCell(level, p) {
  return level.mirrors.some((m) => m.r === p.r && m.c === p.c);
}

function stepDir(path, i) {
  const a = path[i];
  const b = path[i + 1];
  if (!b) return 'rest';
  return dirName(b.r - a.r, b.c - a.c);
}

function traceEndKind(end, p) {
  if (end === 'rock' || end === 'source') return 'absorbed';
  if (end === 'edge') return 'edge';
  if (end === 'loop') return 'loop';
  return 'travel';
}

// Level generator for Tidewisp.
//
// Random free-form placement almost never yields a solvable *and* unique
// multi-wisp level, so levels are constructed path-first:
//
//   1. Grow a random self-avoiding Manhattan walk from the beacon source
//      (which always faces east on the left wall).
//   2. Wherever the walk turns, drop a mirror whose orientation is exactly the
//      one that makes the beam follow the walk. That walk is therefore a witness
//      solution by construction.
//   3. Scatter rocks off the walk so the beam has to be steered, and plant the
//      wisps on open cells of the walk.
//   4. Enumerate every orientation vector. Keep the level only when exactly one
//      solves it, and when that unique solution is at least `minRotations`
//      rotations away from the scrambled start the player sees.
//
// The result is deterministic for a given --seed and is re-verified by the test
// suite (tests/levels.test.mjs re-solves every shipped level).
//
// Usage:
//   node tools/generate_levels.mjs --seed 7601 --out data/levels.json
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { compileLevel } from '../src/sim/levels.js';
import { traceLevel, withOrients, reflect, TILE } from '../src/sim/geometry.js';
import { allOrientations } from '../src/sim/solver.js';
import { makeRng } from '../src/sim/rng.js';

export const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

// Orientation that turns an incoming beam (inDr,inDc) into outgoing (outDr,outDc).
export function orientFor(inDr, inDc, outDr, outDc) {
  for (const o of [0, 1]) {
    const [a, b] = reflect(inDr, inDc, o);
    if (a === outDr && b === outDc) return o;
  }
  return -1;
}

// Grow a self-avoiding walk. Prefers straight segments so paths read cleanly.
export function growPath(rng, W, H, src, targetLen) {
  const occ = new Set([`${src.r},${src.c}`]);
  const path = [{ ...src }];
  let dir = [0, 1]; // east
  while (path.length < targetLen) {
    const cur = path[path.length - 1];
    const opts = [];
    const cands = [
      [dir[0], dir[1]], // straight
      [-dir[1], dir[0]], // left turn
      [dir[1], -dir[0]], // right turn
    ];
    for (const [dr, dc] of cands) {
      const nr = cur.r + dr;
      const nc = cur.c + dc;
      if (nr < 0 || nc < 0 || nr >= H || nc >= W) continue;
      if (occ.has(`${nr},${nc}`)) continue;
      opts.push({ r: nr, c: nc, dr, dc });
    }
    if (!opts.length) break;
    const straight = opts.filter((o) => o.dr === dir[0] && o.dc === dir[1]);
    const useStraight = straight.length > 0 && rng.next() < 0.62;
    const pick = useStraight ? straight[rng.int(straight.length)] : opts[rng.int(opts.length)];
    dir = [pick.dr, pick.dc];
    path.push({ r: pick.r, c: pick.c });
    occ.add(`${pick.r},${pick.c}`);
  }
  return path;
}

// Lay the walk as tiles + mirrors. Returns null when the walk cannot be realised
// (overlaps, too many turns). `mirrors[i].orient` is the witness orientation.
export function buildFromPath(W, H, src, path) {
  const rows = [];
  for (let r = 0; r < H; r++) rows.push(new Array(W).fill(TILE.EMPTY));
  rows[src.r][src.c] = TILE.SOURCE;
  const mirrors = [];
  let k = 0;
  for (let i = 1; i < path.length; i++) {
    const p = path[i];
    const prev = path[i - 1];
    const next = path[i + 1];
    if (rows[p.r][p.c] !== TILE.EMPTY) return null;
    if (next) {
      const inDr = p.r - prev.r;
      const inDc = p.c - prev.c;
      const outDr = next.r - p.r;
      const outDc = next.c - p.c;
      if (inDr !== outDr || inDc !== outDc) {
        const o = orientFor(inDr, inDc, outDr, outDc);
        if (o < 0) return null;
        rows[p.r][p.c] = LETTERS[k];
        mirrors.push({ r: p.r, c: p.c, letter: LETTERS[k], orient: o });
        k++;
        if (k > 16) return null;
      }
    }
  }
  return { rows, mirrors };
}

// Count solutions, early-exiting once `cap` is exceeded.
export function countSolutions(level, cap = 3) {
  let n = 0;
  for (const o of allOrientations(level.mirrors.length)) {
    if (traceLevel(withOrients(level, o)).allLit) {
      n++;
      if (n > cap) return n;
    }
  }
  return n;
}

// Rotations needed to move from `from` to `to`.
export function rotationDistance(from, to) {
  let d = 0;
  for (let i = 0; i < to.length; i++) if (from[i] !== to[i]) d++;
  return d;
}

// One construction attempt. Returns { level, start, distance, path } or null.
export function attemptLevel(rng, spec) {
  const { W, H, srcRow, pathLen, wispCount, rockCount, minRotations } = spec;
  const src = { r: srcRow, c: 0 };
  const path = growPath(rng, W, H, src, pathLen);
  if (path.length < pathLen) return null;

  const built = buildFromPath(W, H, src, path);
  if (!built) return null;
  const { rows, mirrors } = built;
  if (mirrors.length < 2) return null;

  // Wisps on open cells of the walk, spread out (>= 2 manhattan apart) so the
  // path has to snake rather than collect them in a clump.
  const openCells = path.filter((p) => rows[p.r][p.c] === TILE.EMPTY).filter((p) => !(p.r === src.r && p.c === src.c));
  const wispCells = [];
  for (const p of rng.shuffle(openCells)) {
    if (wispCells.length >= wispCount) break;
    if (wispCells.some((w) => Math.abs(w.r - p.r) + Math.abs(w.c - p.c) < 2)) continue;
    wispCells.push(p);
  }
  if (wispCells.length < wispCount) return null;
  for (const w of wispCells) rows[w.r][w.c] = TILE.WISP;

  // Rocks off the walk: they never block the witness path but clip the wider
  // board so sloppy orientations get punished harder.
  const pathSet = new Set(path.map((p) => `${p.r},${p.c}`));
  const free = [];
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      if (rows[r][c] !== TILE.EMPTY) continue;
      if (pathSet.has(`${r},${c}`)) continue;
      if (r === src.r && c < 2) continue;
      free.push({ r, c });
    }
  }
  for (const cell of rng.shuffle(free).slice(0, rockCount)) rows[cell.r][cell.c] = TILE.ROCK;

  // Scramble the start: flip every mirror, add a couple of extra flips. Retry
  // until the start is far enough from the (unique) witness.
  const witness = mirrors.map((m) => m.orient);
  const startVec = witness.map((o) => 1 - o);
  if (rotationDistance(startVec, witness) < minRotations) return null;

  const start = Object.fromEntries(mirrors.map((m, i) => [m.letter, startVec[i]]));
  let level;
  try {
    level = compileLevel({ id: 'gen', map: rows.map((r) => r.join('')), start });
  } catch {
    return null;
  }
  if (level.mirrors.length !== mirrors.length) return null;

  const n = countSolutions(level, 1);
  if (n !== 1) return null;

  // Re-map witness/start from the path-order `mirrors` into the compiled
  // reading order that `level.mirrors` uses (letters are the join key).
  const byLetter = new Map();
  mirrors.forEach((m, i) => byLetter.set(m.letter, { orient: witness[i], start: startVec[i] }));
  const witnessOrdered = level.mirrors.map((m) => byLetter.get(m.letter).orient);
  const startByLetter = Object.fromEntries(level.mirrors.map((m) => [m.letter, byLetter.get(m.letter).start]));
  // Confirm the re-mapped witness really solves the compiled level.
  const check = { ...level, mirrors: level.mirrors.map((m, i) => ({ ...m, orient: witnessOrdered[i] })) };
  if (!traceLevel(check).allLit) return null;

  return {
    level,
    start: startByLetter,
    witness: witnessOrdered,
    distance: rotationDistance(level.mirrors.map((m) => startByLetter[m.letter]), witnessOrdered),
    path,
    wispCells,
  };
}

// Deterministic generator. Produces a tiered campaign under data/levels.json.
export function generate({ seed = 7601, W = 11, H = 8 } = {}) {
  const rng = makeRng(seed);
  const tiers = [
    { chapter: 1, name: 'Harbour', pathLen: 8, wisps: 2, rocks: 4, minRot: 2, target: 4 },
    { chapter: 2, name: 'Reef', pathLen: 13, wisps: 3, rocks: 8, minRot: 3, target: 4 },
    { chapter: 3, name: 'Abyss', pathLen: 18, wisps: 4, rocks: 12, minRot: 4, target: 4 },
  ];
  const ROMAN = ['I', 'II', 'III'];
  const results = [];
  let idNum = 0;
  const report = [];
  for (const tier of tiers) {
    let got = 0;
    let tries = 0;
    while (got < tier.target && tries < 200000) {
      tries++;
      const srcRow = 1 + rng.int(H - 2);
      const a = attemptLevel(rng, {
        W,
        H,
        srcRow,
        pathLen: tier.pathLen,
        wispCount: tier.wisps,
        rockCount: tier.rocks,
        minRotations: tier.minRot,
      });
      if (!a) continue;
      idNum++;
      const slots = a.level.mirrors.length;
      // a.start and a.witness are already in the compiled (reading) slot order.
      results.push({
        id: `TW-${String(idNum).padStart(3, '0')}`,
        name: `${tier.name} ${ROMAN[tier.chapter - 1]}-${got + 1}`,
        chapter: tier.chapter,
        difficulty: tier.chapter * 10 + slots,
        par: a.distance + 2,
        map: a.level.tiles.map((r) => r.join('')),
        start: a.start,
        witness: a.witness,
        _meta: { seed, tier: tier.chapter, pathLen: tier.pathLen, slots, rocks: tier.rocks, wisps: tier.wisps, distance: a.distance },
      });
      got++;
    }
    report.push({ chapter: tier.chapter, produced: got, target: tier.target, tries });
  }
  return { generator: 'tools/generate_levels.mjs', seed, W, H, report, levels: results };
}

// CLI entrypoint.
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const arg = (flag, def) => {
    const i = process.argv.indexOf(flag);
    return i >= 0 ? process.argv[i + 1] : def;
  };
  const seed = parseInt(arg('--seed', '7601'), 10);
  const out = arg('--out', resolve(dirname(fileURLToPath(import.meta.url)), '../data/levels.json'));
  const data = generate({ seed });
  writeFileSync(out, JSON.stringify(data, null, 2) + '\n');
  for (const r of data.report) console.error(`chapter ${r.chapter}: ${r.produced}/${r.target} levels (${r.tries} tries)`);
  console.error(`wrote ${data.levels.length} levels -> ${out}`);
}

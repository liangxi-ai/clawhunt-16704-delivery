// Level compilation and validation.
//
// Levels are authored as human-readable ASCII art and compiled into the runtime
// structure the sim consumes. Letters A..Z mark mirror slots; the compiler walks
// the grid in reading order so slot indices (and therefore trajectories, hints
// and solution vectors) are stable across builds.
//
// Authored source (levels.json) -> compiled (level object):
//   { id, name, chapter, difficulty, par, w, h, tiles: char[][],
//     mirrors: [{r,c,letter,orient}], hints: string,
//     cells: { wisp: n, rock: n, slot: n } }
import { TILE } from './geometry.js';
import { hashString } from './rng.js';

const SLOT_RE = /^[A-Z]$/;

export function compileLevel(src) {
  if (!src || typeof src !== 'object') throw new Error('compileLevel: expected an object');
  const rows = src.map;
  if (!Array.isArray(rows) || rows.length === 0) throw new Error(`${src.id}: "map" must be a non-empty array of strings`);

  const w = rows[0].length;
  rows.forEach((row, r) => {
    if (typeof row !== 'string') throw new Error(`${src.id}: row ${r} is not a string`);
    if (row.length !== w) throw new Error(`${src.id}: row ${r} has length ${row.length}, expected ${w}`);
  });
  const h = rows.length;

  const tiles = rows.map((row) => row.split(''));
  const mirrors = [];
  const seen = new Set();
  let sourceCount = 0;
  let wispCount = 0;
  let rockCount = 0;

  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const t = tiles[r][c];
      if (t === TILE.SOURCE) sourceCount++;
      else if (t === TILE.WISP) wispCount++;
      else if (t === TILE.ROCK) rockCount++;
      else if (t === TILE.EMPTY) {
        /* fine */
      } else if (SLOT_RE.test(t)) {
        if (seen.has(t)) throw new Error(`${src.id}: duplicate mirror letter ${t}`);
        seen.add(t);
        mirrors.push({ r, c, letter: t, orient: 0 });
      } else {
        throw new Error(`${src.id}: unknown tile '${t}' at ${r},${c}`);
      }
    }
  }

  if (sourceCount !== 1) throw new Error(`${src.id}: needs exactly 1 source, found ${sourceCount}`);
  if (wispCount < 1) throw new Error(`${src.id}: needs at least 1 wisp`);
  if (mirrors.length > 16) throw new Error(`${src.id}: ${mirrors.length} mirror slots exceeds the 16-slot design ceiling`);

  // The authored starting orientation may be given as `start: {A:1, B:0, ...}`.
  // Anything unspecified starts at '/'.
  if (src.start) {
    for (const m of mirrors) {
      if (m.letter in src.start) {
        const o = src.start[m.letter];
        if (o !== 0 && o !== 1) throw new Error(`${src.id}: start.${m.letter} must be 0 or 1`);
        m.orient = o;
      }
    }
  }

  return {
    id: src.id,
    name: src.name || src.id,
    chapter: src.chapter || 1,
    difficulty: src.difficulty || 1,
    par: src.par || 0,
    hint: src.hint || '',
    w,
    h,
    tiles,
    mirrors,
    cells: { wisp: wispCount, rock: rockCount, slot: mirrors.length },
    fingerprint: hashString(rows.join('/') + '|' + JSON.stringify(src.start || {})),
  };
}

export function compileAll(list) {
  return list.map(compileLevel);
}

// Auto-assign a deterministic starting orientation to every mirror so the level
// begins in a scrambled (and ideally unsolved) state.
export function scrambleLevel(level, rng, opts = {}) {
  const { traceLevel, withOrients } = opts.geometry;
  const base = level.mirrors.map(() => (rng.next() < 0.5 ? 0 : 1));
  // Re-roll until the starting state does not already solve the level.
  for (let attempt = 0; attempt < 24; attempt++) {
    const trial = base.map(() => (rng.next() < 0.5 ? 0 : 1));
    const res = traceLevel(withOrients(level, trial));
    if (!res.allLit) {
      return level.mirrors.map((m, i) => ({ ...m, orient: trial[i] }));
    }
  }
  return level.mirrors.map((m, i) => ({ ...m, orient: base[i] }));
}

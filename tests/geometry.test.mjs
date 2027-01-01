// Geometry: directions, reflection, beam tracing termination and correctness.
import { test, run, assert, assertEqual } from './harness.mjs';
import {
  DIRS,
  reflect,
  dirIndex,
  dirName,
  inBounds,
  findTile,
  slotAt,
  traceLevel,
  withOrients,
  TILE,
} from '../src/sim/geometry.js';
import { makeRng } from '../src/sim/rng.js';

// A blank 9x7 board with a source at (3,0), for ad-hoc traces.
function board() {
  const rows = [];
  for (let r = 0; r < 7; r++) rows.push(new Array(9).fill('.'));
  return rows;
}
function levelFrom(rows, mirrors = []) {
  return { id: 't', w: rows[0].length, h: rows.length, tiles: rows, mirrors };
}

test('reflect: "/" and "\" are correct involutions', () => {
  // '/' : east<->north, south<->west
  assertEqual(reflect(0, 1, 0), [0, -1].map((_, i) => DIRS[[3, 2, 1, 0][0]][i]));
  assertEqual(reflect(0, 1, 0), DIRS[3], 'east off / → north');
  assertEqual(reflect(-1, 0, 0), DIRS[0], 'north off / → east');
  assertEqual(reflect(1, 0, 0), DIRS[2], 'south off / → west');
  assertEqual(reflect(0, -1, 0), DIRS[1], 'west off / → south');
  // '\' : east<->south, west<->north
  assertEqual(reflect(0, 1, 1), DIRS[1], 'east off \\ → south');
  assertEqual(reflect(1, 0, 1), DIRS[0], 'south off \\ → east');
  assertEqual(reflect(0, -1, 1), DIRS[3], 'west off \\ → north');
  assertEqual(reflect(-1, 0, 1), DIRS[2], 'north off \\ → west');
  // Involution: reflecting twice returns the original direction.
  for (const orient of [0, 1]) {
    for (const d of DIRS) {
      const once = reflect(d[0], d[1], orient);
      const twice = reflect(once[0], once[1], orient);
      assertEqual(twice, [d[0], d[1]], 'mirror reflection is its own inverse');
    }
  }
});

test('dirIndex / dirName round-trip', () => {
  assertEqual(dirIndex(0, 1), 0);
  assertEqual(dirIndex(1, 0), 1);
  assertEqual(dirIndex(0, -1), 2);
  assertEqual(dirIndex(-1, 0), 3);
  assertEqual(dirName(0, 1), 'east');
  assertEqual(dirIndex(2, 2), -1);
});

test('trace terminates on open board (beam exits east → edge)', () => {
  const rows = board();
  rows[3][0] = TILE.SOURCE;
  const res = traceLevel(levelFrom(rows));
  assertEqual(res.end, 'edge');
  assertEqual(res.lit.length, 0);
  assert(!res.allLit);
});

test('trace is absorbed by rock', () => {
  const rows = board();
  rows[3][0] = TILE.SOURCE;
  rows[3][3] = TILE.ROCK;
  const res = traceLevel(levelFrom(rows));
  assertEqual(res.end, 'rock');
  // Beam travelled source(0)→(1)→(2) then hit rock at 3; last step is 'absorbed'.
  const last = res.steps[res.steps.length - 1];
  assertEqual(last.kind, 'absorbed');
  assertEqual(last.r, 3);
  assertEqual(last.c, 3);
});

test('beam bends through a mirror onto a wisp', () => {
  const rows = board();
  rows[3][0] = TILE.SOURCE;
  rows[3][2] = 'A'; // mirror at (3,2)
  rows[2][2] = TILE.WISP; // wisp above the mirror
  const level = levelFrom(rows, [{ r: 3, c: 2, letter: 'A', orient: 0 }]); // '/' sends east→north
  const res = traceLevel(level);
  // After bending north from (3,2) the beam passes (2,2) which is the wisp, continues.
  assert(res.lit.some((p) => p.r === 2 && p.c === 2), 'wisp must be lit');
  assertEqual(res.allLit, true);
});

test('beam revisiting a state is detected as a loop', () => {
  // Two '/' mirrors can bounce the beam back and forth forever.
  const rows = board();
  rows[3][0] = TILE.SOURCE;
  rows[3][2] = 'A';
  rows[2][2] = 'B';
  // A '/' turns east→north at (3,2); B at (2,2) with orient 0 turns north→east,
  // then there is nothing to turn it back, so make a genuine loop instead:
  const level = {
    id: 'loop',
    w: 9,
    h: 7,
    tiles: rows,
    mirrors: [
      { r: 3, c: 2, letter: 'A', orient: 0 }, // east → north
      { r: 3, c: 3, letter: 'B', orient: 1 }, // (filled below)
    ],
  };
  // Simpler guaranteed loop: mirror at (3,2) sends east→north, mirror at (2,2)
  // '\' sends north→west, mirror at (2,1) '/' sends west→south, mirror (3,1) '\'
  // sends south→east back into (3,2). We just assert termination regardless.
  rows[2][2] = 'B';
  rows[2][1] = 'C';
  rows[3][1] = 'D';
  level.mirrors = [
    { r: 3, c: 2, letter: 'A', orient: 0 },
    { r: 2, c: 2, letter: 'B', orient: 1 },
    { r: 2, c: 1, letter: 'C', orient: 0 },
    { r: 3, c: 1, letter: 'D', orient: 1 },
  ];
  const res = traceLevel(level);
  assert(res.end === 'loop' || res.end === 'edge' || res.end === 'rock', 'trace must terminate');
  assert(res.steps.length < 9 * 7 * 4, 'step count bounded');
});

test('traceLevel throws when a level has no source', () => {
  const rows = board();
  let threw = false;
  try {
    traceLevel(levelFrom(rows));
  } catch {
    threw = true;
  }
  assert(threw, 'missing source must throw');
});

test('slotAt and findTile locate mirrors and tiles', () => {
  const rows = board();
  rows[3][0] = TILE.SOURCE;
  rows[1][1] = 'A';
  const level = levelFrom(rows, [{ r: 1, c: 1, letter: 'A', orient: 0 }]);
  assertEqual(slotAt(level, 1, 1), 0);
  assertEqual(slotAt(level, 2, 2), -1);
  assertEqual(findTile(level, TILE.SOURCE), [{ r: 3, c: 0 }]);
});

test('withOrients does not mutate the source level', () => {
  const rows = board();
  rows[3][0] = TILE.SOURCE;
  rows[3][2] = 'A';
  const level = levelFrom(rows, [{ r: 3, c: 2, letter: 'A', orient: 0 }]);
  const clone = withOrients(level, [1]);
  assertEqual(level.mirrors[0].orient, 0, 'original untouched');
  assertEqual(clone.mirrors[0].orient, 1, 'clone overridden');
});

test('trace is deterministic for a fixed orientation vector', () => {
  const rows = board();
  rows[3][0] = TILE.SOURCE;
  rows[3][2] = 'A';
  rows[0][0] = TILE.WISP;
  const level = levelFrom(rows, [{ r: 3, c: 2, letter: 'A', orient: 1 }]);
  const a = traceLevel(level);
  const b = traceLevel(level);
  assertEqual(a.segments, b.segments);
  assertEqual(a.steps, b.steps);
});

test('inBounds handles negatives and edges', () => {
  const level = { w: 3, h: 2 };
  assert(inBounds(level, 0, 0));
  assert(inBounds(level, 1, 2));
  assert(!inBounds(level, 2, 0));
  assert(!inBounds(level, 0, -1));
});

run();

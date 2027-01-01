// Level compiler + campaign integrity tests.
import { test, run, assert, assertEqual, assertThrows } from './harness.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { compileLevel, compileAll } from '../src/sim/levels.js';
import { buildCampaign, TUTORIALS } from '../src/sim/campaign.js';
import { solveAll } from '../src/sim/solver.js';
import { traceLevel, findTile, TILE } from '../src/sim/geometry.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('compileLevel builds slots in reading order and validates', () => {
  const lvl = compileLevel({
    id: 'T',
    name: 'T',
    map: ['S.A.B', '.....', '..w..'],
    start: { A: 1 },
  });
  assertEqual(lvl.w, 5);
  assertEqual(lvl.h, 3);
  assertEqual(lvl.mirrors.length, 2);
  assertEqual(lvl.mirrors.map((m) => m.letter), ['A', 'B'], 'reading order: A before B');
  assertEqual(lvl.mirrors[0].orient, 1, 'start.A applied');
  assertEqual(lvl.mirrors[1].orient, 0, 'unspecified starts at /');
  assertEqual(lvl.cells.wisp, 1);
  assertEqual(lvl.cells.slot, 2);
  assert(lvl.fingerprint && lvl.fingerprint.length === 8, 'fingerprint present');
});

test('compileLevel rejects ragged rows, bad tiles, duplicates, bad source count', () => {
  assertThrows(() => compileLevel({ id: 'x', map: ['S.w', 'S.'], start: {} }), 'ragged');
  assertThrows(() => compileLevel({ id: 'x', map: ['S@w'] }), 'unknown tile');
  assertThrows(() => compileLevel({ id: 'x', map: ['S.A.A.w'] }), 'duplicate letter');
  assertThrows(() => compileLevel({ id: 'x', map: ['...w.'] }), 'no source');
  assertThrows(() => compileLevel({ id: 'x', map: ['S.S.w'] }), 'two sources');
  assertThrows(() => compileLevel({ id: 'x', map: ['S...'] }), 'no wisp');
});

test('data/levels.json exists and compiles', () => {
  const doc = JSON.parse(readFileSync(resolve(ROOT, 'data', 'levels.json'), 'utf8'));
  assert(Array.isArray(doc.levels) && doc.levels.length > 0, 'has levels');
  const compiled = compileAll(doc.levels.map((l) => ({ ...l, map: l.map })));
  assertEqual(compiled.length, doc.levels.length);
});

test('every campaign level is solvable with exactly one solution', () => {
  const doc = JSON.parse(readFileSync(resolve(ROOT, 'data', 'levels.json'), 'utf8'));
  const campaign = buildCampaign(doc);
  assert(campaign.length >= 12, `expected >=12 campaign levels, got ${campaign.length}`);
  for (const level of campaign) {
    const sols = solveAll(level, 2);
    assertEqual(sols.length, 1, `level ${level.id} (${level.name}) must have exactly one solution, found ${sols.length}`);
  }
});

test('every campaign level witnesses its authored orientations light all wisps', () => {
  const doc = JSON.parse(readFileSync(resolve(ROOT, 'data', 'levels.json'), 'utf8'));
  // For generated levels the `witness` vector is the guaranteed solution.
  for (const raw of doc.levels) {
    const level = compileLevel({ ...raw, map: raw.map });
    const witness = raw.witness;
    if (!witness) continue;
    const withWitness = { ...level, mirrors: level.mirrors.map((m, i) => ({ ...m, orient: witness[i] })) };
    const res = traceLevel(withWitness);
    assert(res.allLit, `level ${raw.id} witness orientation must light all wisps`);
  }
});

test('campaign is ordered: tutorials first, then chapters ascending', () => {
  const doc = JSON.parse(readFileSync(resolve(ROOT, 'data', 'levels.json'), 'utf8'));
  const campaign = buildCampaign(doc);
  const firstNonTutorial = campaign.findIndex((l) => !TUTORIALS.some((t) => t.id === l.id));
  // All tutorial levels come before any generated level.
  for (let i = firstNonTutorial; i < campaign.length; i++) {
    assert(!TUTORIALS.some((t) => t.id === campaign[i].id), 'no tutorial after generated levels');
  }
  // Chapters non-decreasing among generated levels.
  const genChapters = campaign.filter((l) => !TUTORIALS.some((t) => t.id === l.id)).map((l) => l.chapter);
  for (let i = 1; i < genChapters.length; i++) assert(genChapters[i] >= genChapters[i - 1], 'chapters ascending');
});

test('compiled levels carry all wisps and exactly one source', () => {
  const doc = JSON.parse(readFileSync(resolve(ROOT, 'data', 'levels.json'), 'utf8'));
  for (const raw of doc.levels) {
    const level = compileLevel({ ...raw, map: raw.map });
    assertEqual(findTile(level, TILE.SOURCE).length, 1, `${raw.id} source count`);
    assert(findTile(level, TILE.WISP).length >= 1, `${raw.id} has wisps`);
  }
});

test('compiler caps slots at 16 (exhaustive-solve ceiling)', () => {
  // 17 distinct letters on one row would exceed the ceiling.
  const letters = 'ABCDEFGHIJKLMNOPQ';
  const row = 'S' + letters.split('').map((c) => '.' + c).join('') + '.w';
  assertThrows(() => compileLevel({ id: 'many', map: [row] }), '17 slots rejected');
});

run();

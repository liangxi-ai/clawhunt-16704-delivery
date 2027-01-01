// Grid geometry + beam tracing for the Tidewisp light puzzle.
//
// Tiles are row-major on a `w x h` grid:
//   '.'  open water (beam passes)
//   '#'  tide rock (beam is absorbed)
//   'S'  the beacon source (exactly one); a beam returning into it is absorbed
//   'w'  a wisp (goal): transmissive — the beam passes through and lights it
//   'A'..'Z'  a rotatable mirror slot; its current orientation lives in
//             level.mirrors[i] as 0 ('/') or 1 ('\\')
//
// Mirrors behave as plain reflectors:
//   '/'  east->north, north->east, west->south, south->west
//   '\'  east->south, south->east, west->north, north->west
//
// A beam is {r, c, dr, dc}: the cell it occupies and the direction it faces. It
// steps one cell per tick of the simulation; `traceLevel` runs it to rest.
//
// The win condition is "route the single beam through every wisp". Because the
// beam passes through wisps rather than dying on them, a well-routed path can
// collect many wisps, which is what makes the finite mirror set a real puzzle.

export const TILE = Object.freeze({
  EMPTY: '.',
  ROCK: '#',
  SOURCE: 'S',
  WISP: 'w',
});

export const DIRS = [
  [0, 1], // 0 east
  [1, 0], // 1 south
  [0, -1], // 2 west
  [-1, 0], // 3 north
];

const DIR_NAME = ['east', 'south', 'west', 'north'];

export function dirIndex(dr, dc) {
  for (let i = 0; i < 4; i++) if (DIRS[i][0] === dr && DIRS[i][1] === dc) return i;
  return -1;
}

export function dirName(dr, dc) {
  const i = dirIndex(dr, dc);
  return i < 0 ? '?' : DIR_NAME[i];
}

export function inBounds(level, r, c) {
  return r >= 0 && c >= 0 && r < level.h && c < level.w;
}

export function tileAt(level, r, c) {
  return inBounds(level, r, c) ? level.tiles[r][c] : null;
}

// Reflect a direction off a mirror orientation (0='/', 1='\\').
export function reflect(dr, dc, orient) {
  const d = dirIndex(dr, dc);
  if (d < 0) throw new Error(`reflect: bad direction ${dr},${dc}`);
  // '/' : east(0)->north(3), south(1)->west(2), west(2)->south(1), north(3)->east(0)
  if (orient === 0) return DIRS[[3, 2, 1, 0][d]];
  // '\' : east(0)->south(1), south(1)->east(0), west(2)->north(3), north(3)->west(2)
  return DIRS[[1, 0, 3, 2][d]];
}

export function findTile(level, ch) {
  const out = [];
  for (let r = 0; r < level.h; r++) {
    for (let c = 0; c < level.w; c++) {
      if (level.tiles[r][c] === ch) out.push({ r, c });
    }
  }
  return out;
}

// Map a grid cell to the mirror slot occupying it, or -1.
export function slotAt(level, r, c) {
  for (let i = 0; i < level.mirrors.length; i++) {
    if (level.mirrors[i].r === r && level.mirrors[i].c === c) return i;
  }
  return -1;
}

// Trace the beam from the source under the CURRENT mirror orientations.
//
// Returns:
//   {
//     segments: [[{r,c}, ...], ...]  polyline(s), each starting at the source cell
//     steps:    [{r,c,dr,dc,kind}]   ordered per-cell trace events for replay
//     lit:      [{r,c}]              every wisp the beam passed through
//     end:      'rock' | 'edge' | 'source' | 'loop'
//     allLit:   boolean              every wisp on the level was lit
//     wisps:    [{r,c}]              all wisp cells on the level
//     visitedCells: [{r,c}]          distinct open cells the beam occupied
//   }
//
// A beam revisiting a (cell, direction) pair is a loop and is stopped, so a
// single trace always terminates in at most w*h*4 steps.
export function traceLevel(level) {
  const sources = findTile(level, TILE.SOURCE);
  if (sources.length !== 1) {
    throw new Error(`level ${level.id}: expected exactly one source, found ${sources.length}`);
  }
  const src = sources[0];
  const wisps = findTile(level, TILE.WISP);
  const lit = [];
  const steps = [];
  const segment = [{ r: src.r, c: src.c }];
  const visited = new Set();
  const cells = new Map();

  // Beams leave the source east. (Levels always place the source on the left wall.)
  let beam = { r: src.r, c: src.c, dr: 0, dc: 1 };
  let end = null;
  let guard = 0;

  while (end === null) {
    if (guard++ > level.w * level.h * 4 + 8) {
      end = 'loop';
      break;
    }
    const key = `${beam.r},${beam.c},${beam.dr},${beam.dc}`;
    if (visited.has(key)) {
      end = 'loop';
      break;
    }
    visited.add(key);
    cells.set(`${beam.r},${beam.c}`, { r: beam.r, c: beam.c });

    const nr = beam.r + beam.dr;
    const nc = beam.c + beam.dc;
    if (!inBounds(level, nr, nc)) {
      end = 'edge';
      break;
    }
    const t = level.tiles[nr][nc];

    if (t === TILE.ROCK) {
      steps.push({ r: nr, c: nc, dr: beam.dr, dc: beam.dc, kind: 'absorbed' });
      end = 'rock';
      break;
    }
    if (t === TILE.SOURCE) {
      steps.push({ r: nr, c: nc, dr: beam.dr, dc: beam.dc, kind: 'absorbed' });
      end = 'source';
      break;
    }

    const slot = slotAt(level, nr, nc);
    if (slot >= 0) {
      const orient = level.mirrors[slot].orient;
      const [dr, dc] = reflect(beam.dr, beam.dc, orient);
      segment.push({ r: nr, c: nc });
      steps.push({ r: nr, c: nc, dr, dc, kind: 'reflect' });
      beam = { r: nr, c: nc, dr, dc };
      continue;
    }

    if (t === TILE.WISP) {
      segment.push({ r: nr, c: nc });
      steps.push({ r: nr, c: nc, dr: beam.dr, dc: beam.dc, kind: 'lit' });
      if (!lit.some((l) => l.r === nr && l.c === nc)) lit.push({ r: nr, c: nc });
      beam = { r: nr, c: nc, dr: beam.dr, dc: beam.dc };
      continue;
    }

    // open water: carry on
    segment.push({ r: nr, c: nc });
    steps.push({ r: nr, c: nc, dr: beam.dr, dc: beam.dc, kind: 'travel' });
    beam = { r: nr, c: nc, dr: beam.dr, dc: beam.dc };
  }

  const allLit = wisps.length > 0 && wisps.every((w) => lit.some((l) => l.r === w.r && l.c === w.c));
  return {
    segments: [segment],
    steps,
    lit,
    end,
    allLit,
    wisps,
    visitedCells: [...cells.values()],
  };
}

// Shallow clone of a level with mirror orientations overridden.
export function withOrients(level, orients) {
  return {
    ...level,
    mirrors: level.mirrors.map((m, i) => ({ ...m, orient: orients[i] ?? m.orient })),
  };
}

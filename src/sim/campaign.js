// Campaign assembly: stitch tutorial beats and generated levels into a single
// ordered, compiled playable list, and persist progress to localStorage.
//
// The tutorial beats are hand-authored so a first-time player meets one idea at
// a time; the rest of the campaign is the generated + verified set (see
// data/levels.json and tools/generate_levels.mjs).
import { compileLevel } from './levels.js';

// Hand-authored opening beats. Each introduces exactly one new idea.
export const TUTORIALS = [
  {
    id: 'TW-000',
    name: '初潮 · 第一道光',
    chapter: 1,
    difficulty: 1,
    par: 1,
    hint: '转动 A 棱镜，让光束转向下方的微光。',
    map: [
      '.........',
      '..w......',
      '.........',
      'S.A......',
      '.........',
      '.........',
      '.........',
    ],
    start: { A: 1 },
  },
  {
    id: 'TW-00A',
    name: '初潮 · 折返',
    chapter: 1,
    difficulty: 2,
    par: 2,
    hint: '两枚棱镜接力：A 先折向北，B 再折向东。',
    map: [
      '.........',
      '..B..w...',
      '.........',
      'S.A......',
      '.........',
      '.........',
      '.........',
    ],
    start: { A: 1, B: 1 },
  },
];

// Compile the full campaign. `generatedDoc` is the parsed data/levels.json.
export function buildCampaign(generatedDoc) {
  const gens = (generatedDoc.levels || []).map((l) =>
    compileLevel({
      id: l.id,
      name: l.name,
      chapter: l.chapter,
      difficulty: l.difficulty,
      par: l.par,
      hint: l._meta ? `共 ${l._meta.slots} 枚棱镜，${l._meta.wisps} 处微光。` : '',
      map: l.map,
      start: l.start,
    }),
  );
  const tuts = TUTORIALS.map((t) => compileLevel(t));
  const tutorialIds = new Set(TUTORIALS.map((t) => t.id));
  // Tutorials first (in authored order), then generated levels by chapter, id.
  const order = new Map(tuts.map((t, i) => [t.id, i]));
  return [...tuts, ...gens].sort((a, b) => {
    const at = tutorialIds.has(a.id) ? 0 : 1;
    const bt = tutorialIds.has(b.id) ? 0 : 1;
    if (at !== bt) return at - bt;
    if (at === 0) return order.get(a.id) - order.get(b.id);
    return a.chapter - b.chapter || a.id.localeCompare(b.id);
  });
}

// ---- progress persistence -------------------------------------------------
const KEY = 'tidewisp.progress.v1';

export function loadProgress(storage) {
  try {
    const raw = storage && storage.getItem(KEY);
    if (!raw) return { cleared: {}, best: {}, lastIndex: 0 };
    const p = JSON.parse(raw);
    return { cleared: p.cleared || {}, best: p.best || {}, lastIndex: p.lastIndex || 0 };
  } catch {
    return { cleared: {}, best: {}, lastIndex: 0 };
  }
}

export function saveProgress(storage, progress) {
  try {
    storage && storage.setItem(KEY, JSON.stringify(progress));
  } catch {
    /* storage may be unavailable (private mode); progress is best-effort */
  }
}

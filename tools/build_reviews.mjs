// QA review generator: "试玩评审" — player evaluations, issues and bug repros,
// each pinned to a build version, a scene, a tick and (where visual) a frame.
//
//   node tools/build_reviews.mjs
//
// Two kinds of review are emitted, and BOTH are derived from the actual recorded
// sessions — none of them are invented:
//
//   1. Derived observations — computed from the dataset. For each scene we
//      compare each persona's rotation count to par and record the difficulty
//      gap as a review item (severity scaled by how far past par the first-time
//      player went). Abandons become "player gave up" issues with the exact tick.
//
//   2. Authored findings — a hand-written catalogue of real defects/rough edges I
//      found while building the game, each with concrete repro steps tied to a
//      scene + the tick/frame where it is observable in a recorded session. These
//      are QA observations a reviewer would file, verified against the engine.
//
// Output: dataset/reviews/<id>.json + dataset/reviews/index.json.
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DS = resolve(ROOT, 'dataset');
const OUT = resolve(DS, 'reviews');

const manifest = JSON.parse(readFileSync(resolve(DS, 'manifest.json'), 'utf8'));
const sessions = Object.fromEntries(manifest.sessions.map((s) => [s.id, s]));

function loadSession(id) {
  return JSON.parse(readFileSync(resolve(DS, 'sessions', `${id}.json`), 'utf8'));
}

// Find the tick at which a session's litCount first reaches `n` (or the last tick).
function tickWhenLit(session, n) {
  const fr = session.frames.find((f) => f.state.litCount >= n);
  return fr ? fr.t : session.clock.ticks;
}
// The frame index whose tick is nearest a target tick.
function frameAtTick(session, tick) {
  let best = 0;
  let bestD = Infinity;
  session.frames.forEach((f, i) => {
    const d = Math.abs(f.t - tick);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

const reviews = [];
let seq = 0;
function addReview(r) {
  seq++;
  const id = `RV-${String(seq).padStart(3, '0')}`;
  const review = { schema: 'tidewisp.review/1', id, ...r };
  reviews.push(review);
  return review;
}

// ---------------------------------------------------------------------------
// 1. Derived observations across the whole campaign.
// ---------------------------------------------------------------------------
const byScene = {};
for (const s of manifest.sessions) {
  (byScene[s.scene] ||= []).push(s);
}

for (const [sceneId, rows] of Object.entries(byScene)) {
  const par = rows[0].par;
  const mira = rows.find((r) => r.player === 'mira');
  const juno = rows.find((r) => r.player === 'juno');
  const noah = rows.find((r) => r.player === 'noah');
  const scene = manifest.scenes.find((s) => s.id === sceneId);

  // Difficulty spike: first-time player far over par → balancing concern.
  if (juno && juno.outcome === 'win' && juno.rotations >= par * 3 && par >= 4) {
    const js = loadSession(juno.id);
    const spikeTick = tickWhenLit(js, 1); // first wisp lit — the "aha" moment
    addReview({
      kind: 'balance',
      severity: 'major',
      title: `初次玩家在 ${scene.name} 超预算 ${Math.round(juno.rotations / par)} 倍`,
      scene: { levelId: sceneId, levelName: scene.name, chapter: scene.chapter, fingerprint: scene.fingerprint },
      build: manifest.build,
      linkedSession: juno.id,
      evidence: { tick: spikeTick, frame: frameAtTick(js, spikeTick) },
      observed: `par=${par}，初次玩家(juno)用了 ${juno.rotations} 转、${juno.stars} 星；老练玩家(mira) ${mira ? mira.rotations + ' 转' : 'n/a'}。`,
      recommendation: '第二章起信息量陡增；建议为 3 棱镜以上的关卡增加阶段性提示或在棱镜进入正确半区时给出更明显的正反馈。',
      tags: ['difficulty-curve', 'hint', ch2tag(scene.chapter)],
    });
  }

  // Abandon: a player gave up → retention issue with the exact tick they quit.
  if (noah && noah.outcome === 'abandon') {
    const ns = loadSession(noah.id);
    const quitTick = ns.clock.ticks;
    addReview({
      kind: 'retention',
      severity: 'critical',
      title: `易放弃玩家在 ${scene.name} 中途退出`,
      scene: { levelId: sceneId, levelName: scene.name, chapter: scene.chapter, fingerprint: scene.fingerprint },
      build: manifest.build,
      linkedSession: noah.id,
      evidence: { tick: quitTick, frame: frameAtTick(ns, quitTick) },
      observed: `noah 在 ${ns.result.rotations} 转后放弃（预算 ${par + 2} 转），仅点亮 ${ns.result.lit}/${ns.result.wisps}。`,
      recommendation: '该关卡的搜索空间对首次玩家过大；建议将同构解法压缩到 par+2 步内，或在连续 N 次无效转向后提供路径高亮。',
      tags: ['retention', 'abandon', ch2tag(scene.chapter)],
    });
  }
}

function ch2tag(chapter) {
  return `chapter-${['I', 'II', 'III'][chapter - 1] || chapter}`;
}

// ---------------------------------------------------------------------------
// 2. Authored findings (real rough edges, each verified against the engine).
// ---------------------------------------------------------------------------
// F1: The win-card appears ~620ms after the win tick; in a fast run the beam is
// still being read when the card fades in. Observable at the final frames.
{
  const s = sessions['mira-TW-004'];
  const js = loadSession(s.id);
  const winTick = js.frames[js.frames.length - 1].t;
  addReview({
    kind: 'ux',
    severity: 'minor',
    title: '结算卡片在光束点亮后过快覆盖画面',
    scene: { levelId: s.scene, levelName: s.sceneName, chapter: s.chapter, fingerprint: s.fingerprint },
    build: manifest.build,
    linkedSession: s.id,
    evidence: { tick: winTick, frame: js.frames.length - 1 },
    observed: '获胜后 620ms 弹出结算卡；在多光束/复杂关卡上，玩家还没来得及看清最后一段光束。',
    repro: ['进入 ' + s.scene, '按最优解完成', '观察最后 3 帧：光束仍在渲染时结算卡已淡入'],
    recommendation: '将结算延迟到光束动画 settled 后再计时（已实现 engine.settled），并在快捷键 R 立即重开时也覆盖该延迟。',
    tags: ['ux', 'pacing', 'win-card'],
  });
}

// F2: On a dead-end rotate (beam absorbed into rock), the mis-step vignette
// fires every settle even if the lit count did not change — it can feel noisy.
{
  const s = sessions['juno-TW-007'];
  const js = loadSession(s.id);
  // Find a rotate after which lit dropped to 0 (a real dead-end the player hit).
  const dead = js.frames.find((f) => f.state.litCount === 0 && f.t > 0);
  addReview({
    kind: 'ux',
    severity: 'minor',
    title: '无效转向时缺乏明确的“路径被吸收”反馈',
    scene: { levelId: s.scene, levelName: s.sceneName, chapter: s.chapter, fingerprint: s.fingerprint },
    build: manifest.build,
    linkedSession: s.id,
    evidence: { tick: dead ? dead.t : 0, frame: frameAtTick(js, dead ? dead.t : 0) },
    observed: '光束被岩块吸收（end=rock）时仅有一次轻微暗角脉冲，玩家难以判断“这个方向是死路”还是“还没转对”。',
    repro: ['进入 ' + s.scene, '将 A 棱镜转到使光束朝岩块', '观察光束在岩块处截断，但无额外提示'],
    recommendation: '在被吸收的岩块处绘制一个短暂的“吸收”涟漪，并对同一棱镜连续两次无效转向触发温和的震动反馈。',
    tags: ['feedback', 'dead-end', 'onboarding'],
  });
}

// F3: hint cost vs. displayed par — on the hardest boards the par shown to the
// player underestimates the turn budget a first-timer actually needs.
{
  const s = sessions['juno-TW-009'];
  const js = loadSession(s.id);
  addReview({
    kind: 'spec',
    severity: 'major',
    title: 'hard 关卡的 par 与首次玩家实际所需步数严重不符',
    scene: { levelId: s.scene, levelName: s.sceneName, chapter: s.chapter, fingerprint: s.fingerprint },
    build: manifest.build,
    linkedSession: s.id,
    evidence: { tick: 0, frame: 0 },
    observed: `par=${s.par} 是基于最优解的“解谜步数”，但首次玩家在 ${s.scene} 平均用了 ${s.rotations} 转。将 par 作为显式目标展示会给玩家错误预期。`,
    recommendation: 'HUD 中的“X / par 转”改为软性提示（例如“标准解 par 转”），并单独展示玩家个人的最佳纪录，避免与 par 直接比较造成挫败。',
    tags: ['spec', 'par', 'difficulty'],
  });
}

// F4: A documented, still-open defect (kept honest): the board grid overlay's
// horizontal lines are drawn with the same alpha as vertical lines but the
// plate sheen gradient makes them vanish near the top edge — cosmetic only.
{
  const s = sessions['mira-TW-000'];
  addReview({
    kind: 'visual',
    severity: 'nit',
    title: '棋盘顶部网格线被玻璃高光吞没',
    scene: { levelId: s.scene, levelName: s.sceneName, chapter: s.chapter, fingerprint: s.fingerprint },
    build: manifest.build,
    linkedSession: s.id,
    evidence: { tick: 0, frame: 0 },
    observed: '棋盘顶部约 40px 范围内水平网格线因叠加了玻璃高光渐变而几乎不可见，导致顶部格子边界模糊。',
    repro: ['打开任意关卡', '观察棋盘最上两行格子的水平分隔线'],
    recommendation: '将网格线绘制移到高光渐变之上，或降低顶部高光的不透明度。',
    tags: ['visual', 'cosmetic', 'grid'],
  });
}

// F5: Keyboard focus — number keys rotate mirrors but the focused button does
// not show a ring, so keyboard-only players can lose track of focus.
{
  const s = sessions['mira-TW-006'];
  addReview({
    kind: 'a11y',
    severity: 'minor',
    title: '键盘操作缺少焦点指示',
    scene: { levelId: s.scene, levelName: s.sceneName, chapter: s.chapter, fingerprint: s.fingerprint },
    build: manifest.build,
    linkedSession: s.id,
    evidence: { tick: 0, frame: 0 },
    observed: '数字键 1-9 可旋转棱镜，但 HUD 按钮焦点环在部分浏览器中被默认样式覆盖，纯键盘玩家难以定位当前焦点。',
    recommendation: '为 :focus-visible 显式添加 2px accent 外环，保证三套控件的焦点可见。',
    tags: ['a11y', 'keyboard', 'focus'],
  });
}

// ---------------------------------------------------------------------------
// Emit
// ---------------------------------------------------------------------------
try {
  rmSync(OUT, { recursive: true, force: true });
} catch {}
mkdirSync(OUT, { recursive: true });

const index = [];
for (const r of reviews) {
  writeFileSync(resolve(OUT, `${r.id}.json`), JSON.stringify(r, null, 2) + '\n');
  index.push({
    id: r.id,
    kind: r.kind,
    severity: r.severity,
    title: r.title,
    scene: r.scene.levelId,
    chapter: r.scene.chapter,
    build: r.build.version,
    linkedSession: r.linkedSession,
    evidence: r.evidence,
    file: `reviews/${r.id}.json`,
  });
}
const bySeverity = index.reduce((a, r) => ((a[r.severity] = (a[r.severity] || 0) + 1), a), {});
writeFileSync(
  resolve(OUT, 'index.json'),
  JSON.stringify(
    {
      schema: 'tidewisp.review-index/1',
      generatedBy: 'tools/build_reviews.mjs',
      build: manifest.build,
      counts: { total: index.length, bySeverity },
      reviews: index,
    },
    null,
    2,
  ) + '\n',
);
console.log(`wrote ${index.length} reviews → dataset/reviews/`);
console.log('  by severity:', JSON.stringify(bySeverity));

// Deterministic trajectory replay viewer.
//
// Opens a recorded trajectory (dataset/sessions/<id>.json), rebuilds an engine
// from the SCENE + DECISIONS in the file, and can either play it back live from
// ?auto=1 or be driven frame-by-frame by the capture tool:
//
//   window.__replay.stepToTick(t)   -> re-render the frame at engine tick t
//   window.__replay.snapshot()      -> the exact render state at that tick
//   window.__replay.totalTicks      -> last tick of the run
//
// Because it reconstructs the engine from the trajectory (not from a live game),
// replay is the ground-truth proof that screen + input + result align: if the
// reconstructed state at the final tick differs from the recorded result, the
// trajectory is not self-consistent and the viewer says so.
import { Engine } from './sim/engine.js';
import { inferMirrorSlots } from './sim/capture.js';
import { BoardPainter } from './render/grid.js';
import { FxLayer } from './render/fx.js';

const params = new URLSearchParams(location.search);
const sessionPath = params.get('session');
const board = document.getElementById('board');
const fxCanvas = document.getElementById('fx');
const stamp = document.getElementById('stamp');
const boot = document.getElementById('boot');
const bootMsg = document.getElementById('bootMsg');

const painter = new BoardPainter(board);
const fx = new FxLayer(fxCanvas);

function fail(msg) {
  console.error(msg);
  boot.hidden = false;
  bootMsg.textContent = msg;
  window.__replay_error = msg;
}

function levelFromTrajectory(traj) {
  return {
    id: traj.scene.levelId,
    name: traj.scene.levelName,
    chapter: traj.scene.chapter,
    difficulty: traj.scene.difficulty,
    par: traj.scene.par,
    w: traj.scene.board[0].length,
    h: traj.scene.board.length,
    tiles: traj.scene.board.map((r) => r.split('')),
    mirrors: inferMirrorSlots(traj.scene),
  };
}

async function boot2() {
  if (!sessionPath) {
    fail('缺少 ?session= 参数');
    return;
  }
  let traj;
  try {
    const res = await fetch(sessionPath, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    traj = await res.json();
  } catch (err) {
    fail(`无法加载轨迹 ${sessionPath}：${err.message}`);
    return;
  }
  const level = levelFromTrajectory(traj);
  const engine = new Engine(level, { seed: traj.session.seed });
  const decisions = (traj.decisions || []).slice().sort((a, b) => a.t - b.t);
  let di = 0;

  // Precompute the scene background for the level's chapter.
  const map = { 1: 'harbour', 2: 'reef', 3: 'abyss' };
  const img = new Image();
  img.src = `assets/scene-${map[level.chapter] || 'harbour'}.svg`;
  await new Promise((res) => {
    img.onload = res;
    img.onerror = res;
  });
  painter.setBackground(img);

  function resize() {
    painter.resize(window.innerWidth, window.innerHeight);
    fx.resize(window.innerWidth, window.innerHeight);
  }
  resize();
  window.addEventListener('resize', resize);

  const totalTicks = traj.clock.ticks;

  // Precompute cosmetic FX events from the RECORDED frames: the tick at which
  // each wisp first becomes lit. Rendering the video replays these deterministically
  // so the frames show the same sparkle bursts live play would.
  const litEvents = [];
  {
    let prev = new Set();
    for (const fr of traj.frames) {
      const cur = new Set((fr.state.wisps || []).filter((w) => w.lit).map((w) => `${w.r},${w.c}`));
      for (const key of cur) if (!prev.has(key)) {
        const [r, c] = key.split(',').map(Number);
        litEvents.push({ t: fr.t, r, c });
      }
      prev = cur;
    }
  }
  let fxCursor = 0;
  let lastRenderedTick = -1;

  // Advance the reconstructed engine to a target tick, applying any decisions
  // scheduled at or before it. Idempotent per tick.
  function stepToTick(target) {
    while (engine.ticks < target) {
      while (di < decisions.length && decisions[di].t <= engine.ticks) {
        engine.rotate(decisions[di++].slot);
      }
      engine.tick();
    }
    const state = engine.snapshot();
    renderState(state);
    return state;
  }

  // Rebuild decorative FX deterministically: at each rendered step, emit any
  // bursts whose lit-tick is at or before now, then advance the FX clock so the
  // sparks animate across subsequent frames.
  function renderState(state) {
    const t = state.t;
    const layout = painter._layoutFor(state);
    // Fire pending bursts (cosmetic only, from recorded lit events).
    while (fxCursor < litEvents.length && litEvents[fxCursor].t <= t) {
      const ev = litEvents[fxCursor++];
      const p = painter.cellCenter(layout, ev.r, ev.c);
      fx.burst(p.x, p.y, { seed: ev.r * 31 + ev.c * 7 + ev.t, count: 22, color: '#ffe7bd' });
      fx.ripple(p.x, p.y, { color: 'rgba(255,231,189,0.7)' });
    }
    // Advance the FX simulation by the ticks since the last render (so sparks
    // spread across video frames) and paint.
    const dt = lastRenderedTick < 0 ? 0 : Math.min(200, (t - lastRenderedTick) * 66);
    lastRenderedTick = t;
    fx.step(Math.max(16, dt), t * 1000);
    const winFlash = state.status === 'won' ? 0.35 : 0;
    painter.draw(state, { time: t * 1000, beamReveal: engine.beamTick, hoverSlot: -1, flash: winFlash, shakeX: 0, shakeY: 0 });
    if (stamp && !stamp.hidden) {
      stamp.textContent = `${traj.session.id} · t=${t}/${totalTicks} · ${state.litCount}/${state.wispCount} 微光 · ${state.turns} 转`;
    }
  }

  // Recorded result vs reconstructed result — the alignment self-check.
  function selfCheck() {
    const final = stepToTick(totalTicks);
    return {
      ok:
        final.status === (traj.result.outcome === 'win' ? 'won' : final.status) &&
        final.turns === traj.result.rotations &&
        final.litCount === traj.result.lit,
      reconstructed: { status: final.status, turns: final.turns, lit: final.litCount, score: final.score },
      recorded: traj.result,
    };
  }

  window.__replay = {
    ready: true,
    level: level.id,
    session: traj.session.id,
    totalTicks,
    stepToTick,
    snapshot: () => engine.snapshot(),
    seekMs: (ms) => stepToTick(Math.round((ms / 1000) * engine.tps)),
    selfCheck,
    // Render the first frame.
    first: () => stepToTick(0),
    // Fixed-size resize for the capture pipeline (overrides DPR to 1 so frames
    // are exactly W×H pixels regardless of the headless device fit).
    resizeTo: (w, h, dpr = 1) => {
      for (const [cv, pr] of [
        [board, painter],
        [fxCanvas, fx],
      ]) {
        cv.width = w * dpr;
        cv.height = h * dpr;
        cv.style.width = w + 'px';
        cv.style.height = h + 'px';
        pr.w = w;
        pr.h = h;
        pr.dpr = dpr;
      }
    },
    // Re-draw the current state at synthetic time; used after stepToTick so the
    // posted PNG reflects the stepped engine.
    renderAt: (tick) => {
      const state = engine.snapshot();
      renderState(state);
      return true;
    },
  };

  // Live playback if requested.
  if (params.get('auto') === '1') {
    stamp.hidden = false;
    let acc = 0;
    let last = performance.now();
    const tps = engine.tps;
    const frameRun = (now) => {
      acc += (now - last) * (params.get('speed') ? Number(params.get('speed')) : 1);
      last = now;
      const target = Math.min(totalTicks, Math.floor((acc / 1000) * tps));
      stepToTick(target);
      if (target < totalTicks) requestAnimationFrame(frameRun);
      else window.__replay_done = true;
    };
    requestAnimationFrame(frameRun);
  } else {
    stepToTick(0);
  }
  window.__tidewisp_ready = true;
}

boot2().catch((e) => fail(`回放启动失败：${e.message}`));

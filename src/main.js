// Tidewisp browser entrypoint.
//
// Wires the deterministic engine to the canvas painters, the FX layer, the
// WebAudio kit and the HUD. Gameplay decisions (rotate) are the only inputs;
// everything visual is derived from an Engine.snapshot() each frame, so live
// play and recorded playback render through identical code.
//
// A hidden capture mode is exposed for the trajectory pipeline:
//   index.html?capture=1&level=TW-003&set=0132&seed=5
// loads one level, applies a rotate sequence, and can be scraped frame-by-frame
// by the headless browser. See tools/capture_trajectories.mjs.
import { Engine } from './sim/engine.js';
import { buildCampaign } from './sim/campaign.js';
import { BoardPainter } from './render/grid.js';
import { FxLayer } from './render/fx.js';
import { AudioKit } from './audio/kit.js';
import { Hud } from './ui/hud.js';
import { hydrateIcons, ICONS } from './ui/icons.js';

const REDUCED_MOTION =
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const els = {
  board: document.getElementById('board'),
  fx: document.getElementById('fx'),
  overlay: document.getElementById('overlay'),
  cardEyebrow: document.getElementById('cardEyebrow'),
  cardTitle: document.getElementById('cardTitle'),
  cardBody: document.getElementById('cardBody'),
  stars: document.getElementById('stars'),
  nextBtn: document.getElementById('nextBtn'),
  replayBtn: document.getElementById('replayBtn'),
  muteBtn: document.getElementById('muteBtn'),
  hintBtn: document.getElementById('hintBtn'),
  restartBtn: document.getElementById('restartBtn'),
  boot: document.getElementById('boot'),
  bootMsg: document.getElementById('bootMsg'),
};

function fail(msg) {
  console.error(msg);
  els.boot.hidden = false;
  els.bootMsg.textContent = msg;
  window.__tidewisp_error = msg;
}

class Game {
  constructor() {
    this.painter = new BoardPainter(els.board);
    this.fx = new FxLayer(els.fx);
    this.audio = new AudioKit();
    this.hud = new Hud(document);
    this.campaign = [];
    this.index = 0;
    this.engine = null;
    this.pending = []; // queued rotate slots (buffered input between ticks)
    this.view = { time: 0, beamReveal: 0, shakeX: 0, shakeY: 0, hoverSlot: -1, flash: 0 };
    this.acc = 0; // tick accumulator (ms)
    this.lastTs = 0;
    this.muted = false;
    this.won = false;
    this.settleFrames = 0;
    this.bgCache = {};
    this.prevLit = 0;
    this.hintSlots = null;
    this.hintUntil = 0;
    this._winToken = 0;
    this._lastHintRing = 0;
  }

  async boot() {
    hydrateIcons(document);
    try {
      const res = await fetch('data/levels.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`无法加载关卡数据 data/levels.json（HTTP ${res.status}）`);
      const doc = await res.json();
      this.campaign = buildCampaign(doc);
    } catch (err) {
      fail(`关卡加载失败：${err.message}。请通过本地静态服务器打开本页面，例如 \`node tools/serve.mjs\`。`);
      return;
    }
    if (!this.campaign.length) {
      fail('关卡数据为空 data/levels.json');
      return;
    }
    // Capture mode overrides normal boot.
    const params = new URLSearchParams(location.search);
    if (params.get('capture') === '1') {
      this.bootCapture(params);
      return;
    }
    const start = Math.min(Number(localStorage.getItem('tidewisp.lastIndex') || 0), this.campaign.length - 1);
    this.loadLevel(Number.isFinite(start) ? start : 0);
    this.bindUI();
    this.audio.setMuted(this.muted);
    this.hud.setMuted(this.muted);
    this.resize();
    window.addEventListener('resize', () => this.resize());
    requestAnimationFrame((t) => this.loop(t));
    window.__tidewisp_ready = true;
  }

  loadLevel(index) {
    this.index = Math.max(0, Math.min(index, this.campaign.length - 1));
    const level = this.campaign[this.index];
    this.engine = new Engine(level, { seed: 1 + this.index });
    this.won = false;
    this.settleFrames = 0;
    this.pending = [];
    this.prevLit = 0;
    this.hintSlots = null;
    this._lastHintRing = 0;
    this.fx.clear();
    this.fx._winFired = false;
    this.view.flash = 0;
    els.overlay.hidden = true;
    this.preloadBackground(level.chapter);
    try {
      localStorage.setItem('tidewisp.lastIndex', String(this.index));
    } catch {
      /* best-effort */
    }
    this.hud.update(this.engine.snapshot());
  }

  preloadBackground(chapter) {
    if (this.bgCache[chapter]) {
      this.painter.setBackground(this.bgCache[chapter]);
      return;
    }
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      this.bgCache[chapter] = img;
      this.painter.setBackground(img);
    };
    img.onerror = () => {
      /* fall back to gradient */
    };
    const map = { 1: 'harbour', 2: 'reef', 3: 'abyss' };
    img.src = `assets/scene-${map[chapter] || 'harbour'}.svg`;
    this.bgCache[chapter] = img;
    this.painter.setBackground(img);
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.painter.resize(w, h);
    this.fx.resize(w, h);
  }

  bindUI() {
    els.board.addEventListener('pointerdown', (e) => this.onPointer(e));
    els.board.addEventListener('pointermove', (e) => this.onHover(e));
    els.board.addEventListener('pointerleave', () => {
      this.view.hoverSlot = -1;
    });
    els.muteBtn.addEventListener('click', () => {
      this.audio.ensure();
      this.muted = !this.muted;
      this.audio.setMuted(this.muted);
      this.hud.setMuted(this.muted);
    });
    els.restartBtn.addEventListener('click', () => {
      this.audio.ensure();
      this.audio.ui();
      this.loadLevel(this.index);
    });
    els.hintBtn.addEventListener('click', () => {
      this.audio.ensure();
      this.audio.ui();
      this.showHint();
    });
    els.nextBtn.addEventListener('click', () => {
      this.audio.ensure();
      this.audio.ui();
      if (this.index + 1 < this.campaign.length) this.loadLevel(this.index + 1);
      else this.loadLevel(0);
    });
    els.replayBtn.addEventListener('click', () => {
      this.audio.ui();
      this.loadLevel(this.index);
    });
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  showHint() {
    const hint = this.engine.hint();
    if (!hint || !hint.slots.length) return;
    this.hintSlots = new Set(hint.slots);
    this.hintUntil = performance.now() + 2600;
  }

  onPointer(e) {
    this.audio.ensure();
    const rect = els.board.getBoundingClientRect();
    const state = this.engine.snapshot();
    const hit = this.painter.pick(state, e.clientX - rect.left, e.clientY - rect.top);
    if (hit && hit.slot >= 0) {
      this.queueRotate(hit.slot);
    }
  }

  onHover(e) {
    const rect = els.board.getBoundingClientRect();
    const state = this.engine.snapshot();
    const hit = this.painter.pick(state, e.clientX - rect.left, e.clientY - rect.top);
    this.view.hoverSlot = hit ? hit.slot : -1;
  }

  onKey(e) {
    if (this.won) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        els.nextBtn.click();
      }
      return;
    }
    // 1-9 rotate the nth mirror slot.
    if (/^[1-9]$/.test(e.key)) {
      const slot = Number(e.key) - 1;
      if (slot < this.engine.level.mirrors.length) this.queueRotate(slot);
    } else if (e.key === 'r' || e.key === 'R') {
      this.loadLevel(this.index);
    } else if (e.key === 'h' || e.key === 'H') {
      this.showHint();
    }
  }

  queueRotate(slot) {
    if (this.won) return;
    if (this.pending.length > 2) return; // cap buffered inputs
    this.pending.push(slot);
  }

  // --- capture mode -------------------------------------------------------
  bootCapture(params) {
    const levelId = params.get('level');
    const level = this.campaign.find((l) => l.id === levelId) || this.campaign[0];
    this.engine = new Engine(level, { seed: Number(params.get('seed') || 1) });
    this.index = this.campaign.indexOf(level);
    this.won = false;
    this.preloadBackground(level.chapter);
    this.painter.resize(window.innerWidth, window.innerHeight);
    this.fx.resize(window.innerWidth, window.innerHeight);
    document.body.classList.add('capture');
    // Expose a synchronous stepping API for the capture pipeline / browser eval.
    const seq = (params.get('set') || '')
      .split('')
      .filter((c) => /\d/.test(c))
      .map((c) => Number(c));
    this.captureSeq = seq;
    window.__tw = {
      ready: true,
      // Advance the engine `n` ticks after applying (optionally) a rotate.
      step({ slot = null, ticks = 1 } = {}) {
        if (slot != null) game.engine.rotate(slot);
        for (let i = 0; i < ticks; i++) game.engine.tick();
        return game.engine.snapshot();
      },
      snapshot: () => game.engine.snapshot(),
      state: () => game.engine.snapshot(),
      // Render one frame at synthetic time (ms) for screenshot capture.
      render(timeMs = 0) {
        game.view.time = timeMs;
        game.fx.step(16, timeMs);
        game.painter.draw(game.engine.snapshot(), { ...game.view, beamReveal: game.engine.beamTick });
        return true;
      },
      seq,
      level: level.id,
      campaign: campaignIds(game.campaign),
    };
    const game = this;
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.renderStatic();
    window.__tidewisp_ready = true;
  }

  renderStatic() {
    this.painter.draw(this.engine.snapshot(), { ...this.view, beamReveal: this.engine.beamTick });
  }

  // --- main loop ----------------------------------------------------------
  loop(ts) {
    if (!this.lastTs) this.lastTs = ts;
    const dt = Math.min(64, ts - this.lastTs);
    this.lastTs = ts;
    this.view.time = ts;

    // Fixed tick step: 30 tps engine clock.
    const step = 1000 / this.engine.tps;
    this.acc += dt;
    while (this.acc >= step) {
      this.acc -= step;
      // Apply queued input exactly at a tick boundary for determinism.
      if (this.pending.length && !this.won) {
        const slot = this.pending.shift();
        this.audio.rotate(this.engine.turns);
        const before = this.engine.litNow.length;
        this.engine.rotate(slot);
        if (this.engine.litNow.length > before) {
          this.audio.wisp(this.engine.litNow.length - 1);
          this.hud.pulse('wispCounter');
        }
        // FX handled when the beam settles (see below) to match the recorded frames.
      }
      this.engine.tick();
    }

    const state = this.engine.snapshot();

    // FX: fire once per newly lit wisp, at the tick the beam settles.
    if (state.beamSettled) {
      const newly = state.litCount;
      if (newly > this.prevLit) {
        for (const w of state.wisps) {
          if (w.lit) {
            const layout = this.painter._layoutFor(state);
            const p = this.painter.cellCenter(layout, w.r, w.c);
            this.fx.burst(p.x, p.y, { seed: w.r * 31 + w.c * 7 + newly, count: 20, color: '#ffe7bd' });
            this.fx.ripple(p.x, p.y, { color: 'rgba(255,231,189,0.65)' });
          }
        }
        this.view.shakeTimer = 0.18;
      } else if (state.allLit === false && state.litCount < this.prevLit) {
        this.fx.vignette();
        this.audio && this.audio.thud();
      }
      this.prevLit = state.litCount;
    }

    // Screen shake decay.
    if (this.view.shakeTimer > 0) {
      this.view.shakeTimer -= dt / 1000;
      const amp = (REDUCED_MOTION ? 0 : 3.5) * Math.max(0, this.view.shakeTimer) * 5;
      this.view.shakeX = (Math.sin(ts * 0.9) + Math.sin(ts * 1.7)) * amp;
      this.view.shakeY = (Math.cos(ts * 1.1) + Math.sin(ts * 2.3)) * amp;
    } else {
      this.view.shakeX = 0;
      this.view.shakeY = 0;
    }

    // Win flash + card.
    if (state.status === 'won' && !this.fx._winFired) {
      this.fx._winFired = true;
      this.fx.ring(this.painter.w / 2, this.painter.h * 0.44, { max: 780, color: 'rgba(255,217,154,0.85)' });
      this.audio.win();
      this.won = true;
      this.view.flash = 0.6;
      this.settleFrames = 0;
      this.showWinCard(state);
    } else if (state.status !== 'won') {
      // reset the win latch when a new level loads
    }
    if (this.view.flash > 0) this.view.flash = Math.max(0, this.view.flash - dt / 700);

    // Hint glow hint expiry.
    if (this.hintUntil && ts > this.hintUntil) this.hintSlots = null;

    // Draw.
    const paintView = {
      time: ts,
      beamReveal: this.engine.beamTick,
      shakeX: this.view.shakeX,
      shakeY: this.view.shakeY,
      hoverSlot: this.view.hoverSlot,
      flash: this.view.flash,
    };
    this.painter.draw(state, paintView);
    // Hint overlay: pulse a ripple on each slot to rotate, ~3 times/sec.
    if (this.hintSlots) {
      if (!this._lastHintRing || ts - this._lastHintRing > 340) {
        this._lastHintRing = ts;
        const layout = this.painter._layoutFor(state);
        for (const slot of this.hintSlots) {
          const m = state.mirrors[slot];
          const p = this.painter.cellCenter(layout, m.r, m.c);
          this.fx.ripple(p.x, p.y, { color: 'rgba(255,217,154,0.85)', max: layout.cell * 0.66 });
        }
      }
    }
    this.fx.step(dt, ts);
    this.hud.update(state);

    requestAnimationFrame((t) => this.loop(t));
  }

  showWinCard(state) {
    const stars = state.stars;
    const chapterClear = this.index === this.campaign.length - 1;
    els.cardEyebrow.textContent = chapterClear ? 'ALL WISPS GATHERED' : 'BEACON STEADY';
    els.cardTitle.textContent = chapterClear ? '长夜归一' : '微光归流';
    els.cardBody.textContent = `你在 ${state.turns} 转内点亮 ${state.wispCount} 处微光。标准 ${state.par} 转。`;
    els.stars.innerHTML = [0, 1, 2].map((i) => ICONS.star(i < stars)).join('');
    els.nextBtn.textContent = chapterClear ? '重游潮汐' : '下一关';
    // Guard against a stale timeout firing after the player already moved on to
    // another level (win → restart/next within the 620ms delay).
    const token = ++this._winToken;
    const levelAtWin = this.index;
    setTimeout(() => {
      if (this._winToken === token && this.index === levelAtWin) els.overlay.hidden = false;
    }, REDUCED_MOTION ? 0 : 620);
  }
}

function campaignIds(list) {
  return list.map((l) => l.id);
}

const game = new Game();
game.boot().catch((err) => fail(`启动失败：${err.message}`));
window.__game = game;

// "Game juice" effects layer, drawn on a transparent canvas ABOVE the board.
//
// The board canvas owns the level; this canvas owns ephemeral feedback:
//   - sparkle bursts when a wisp is lit,
//   - a soft ripple where a mirror is turned,
//   - floating combo text that scales-and-settles,
//   - expanding rings on a win,
//   - a gentle vignette pulse on a mis-step.
// It is deliberately frame-rate independent: every effect carries its own age in
// milliseconds, so the recorded trajectory (which drives the SAME effects with
// synthetic time) matches live play.
export class FxLayer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.w = 0;
    this.h = 0;
    this.particles = [];
    this.rings = [];
    this.texts = [];
    this.pulse = 0;
    this.now = 0;
  }

  resize(cssW, cssH) {
    const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    this.dpr = dpr;
    this.w = cssW;
    this.h = cssH;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';
  }

  clear() {
    this.particles.length = 0;
    this.rings.length = 0;
    this.texts.length = 0;
    this.pulse = 0;
  }

  // Deterministic burst seed so recorded fx match the live fx exactly.
  _rand(seed) {
    const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  burst(x, y, { seed = 1, count = 22, color = '#ffe7bd', spread = 1 } = {}) {
    for (let i = 0; i < count; i++) {
      const r1 = this._rand(seed + i * 3.1);
      const r2 = this._rand(seed + i * 7.7);
      const a = r1 * Math.PI * 2;
      const speed = (0.06 + r2 * 0.18) * spread;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 0.02,
        life: 520 + r2 * 380,
        age: 0,
        r: 1.5 + r1 * 2.8,
        color,
      });
    }
  }

  ripple(x, y, { color = 'rgba(255,255,255,0.5)', max = 46 } = {}) {
    this.rings.push({ x, y, age: 0, life: 460, max, color, kind: 'ripple' });
  }

  ring(x, y, { color = 'rgba(255,231,189,0.9)', max = 620, life = 900 } = {}) {
    this.rings.push({ x, y, age: 0, life, max, color, kind: 'ring' });
  }

  floatText(x, y, text, { color = '#fff7e4', size = 30, life = 900 } = {}) {
    this.texts.push({ x, y, text, color, size, age: 0, life });
  }

  vignette() {
    this.pulse = 1;
  }

  // Advance every effect by dt milliseconds and draw. `time` drives idle shimmer.
  step(dt, time) {
    this.now = time;
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.w, this.h);

    // Vignette pulse on mis-step.
    if (this.pulse > 0) {
      this.pulse = Math.max(0, this.pulse - dt / 500);
      const g = c.createRadialGradient(this.w / 2, this.h / 2, this.h * 0.3, this.w / 2, this.h / 2, this.h * 0.75);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, `rgba(40, 10, 20, ${0.28 * this.pulse})`);
      c.fillStyle = g;
      c.fillRect(0, 0, this.w, this.h);
    }

    // Rings / ripples.
    for (const ring of this.rings) {
      ring.age += dt;
      const t = Math.min(1, ring.age / ring.life);
      const r = ring.max * easeOutCubic(t);
      c.globalAlpha = (1 - t) * (ring.kind === 'ring' ? 0.9 : 0.6);
      c.strokeStyle = ring.color;
      c.lineWidth = ring.kind === 'ring' ? 3 : 2;
      c.beginPath();
      c.arc(ring.x, ring.y, r, 0, Math.PI * 2);
      c.stroke();
    }
    this.rings = this.rings.filter((r) => r.age < r.life);

    // Particles.
    for (const p of this.particles) {
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 0.00018 * dt; // gentle gravity
      const t = p.age / p.life;
      if (t >= 1) continue;
      c.globalAlpha = (1 - t) * 0.95;
      c.fillStyle = p.color;
      c.beginPath();
      c.arc(p.x, p.y, p.r * (1 - t * 0.5), 0, Math.PI * 2);
      c.fill();
    }
    this.particles = this.particles.filter((p) => p.age < p.life);

    // Floating text.
    for (const tx of this.texts) {
      tx.age += dt;
      const t = Math.min(1, tx.age / tx.life);
      const pop = t < 0.18 ? easeOutBack(t / 0.18) : 1;
      const drift = -34 * easeOutCubic(t);
      c.globalAlpha = 1 - t * t;
      c.font = `700 ${Math.round(tx.size * pop)}px "Georgia", "Songti SC", serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = tx.color;
      c.shadowColor = 'rgba(0,0,0,0.4)';
      c.shadowBlur = 8;
      c.fillText(tx.text, tx.x, tx.y + drift);
      c.shadowBlur = 0;
    }
    this.texts = this.texts.filter((t) => t.age < t.life);

    c.globalAlpha = 1;
  }
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}
function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

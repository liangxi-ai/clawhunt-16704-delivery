// WebAudio instrument kit.
//
// These are synthesised instruments, not bleeps: a warm marimba for rotations
// (wood + a soft sine body), a bright water-chime for a wisp lighting (two
// detuned sines through a short reverb-ish decay), a low log-drum for a dead end,
// and a rising arpeggio for a solve. Each is a small additive/subtractive patch
// with a proper ADSR envelope, so they sound musical and never harsh.
//
// The AudioContext is created lazily on the first user gesture (browser policy).
// A global mute flag silences everything; persistence is the caller's job.
export class AudioKit {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.volume = 0.7;
    this._lastRot = 0;
  }

  // Must be called from a user gesture.
  ensure() {
    if (this.ctx) return this.ctx;
    const AC = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
    if (!AC) return null;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    // A tiny convolver-less reverb: a short feedback delay.
    const delay = this.ctx.createDelay(0.25);
    delay.delayTime.value = 0.13;
    const fb = this.ctx.createGain();
    fb.gain.value = 0.22;
    const wet = this.ctx.createGain();
    wet.gain.value = 0.18;
    delay.connect(fb);
    fb.connect(delay);
    delay.connect(wet);
    wet.connect(this.master);
    this.reverb = { input: delay, wet };
    this.master.connect(this.ctx.destination);
    return this.ctx;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : this.volume;
  }

  _env(node, t0, peak, attack, decay) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
    node.connect(g);
    return g;
  }

  _route(g, wetAmount = 0.15) {
    g.connect(this.master);
    if (this.reverb) {
      const w = this.ctx.createGain();
      w.gain.value = wetAmount;
      g.connect(w);
      w.connect(this.reverb.input);
    }
  }

  // Marimba: sine fundamental + octave + a brief triangle attack.
  rotate(step = 0) {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    const t0 = ctx.currentTime;
    const base = 392 * Math.pow(2, Math.min(step, 8) / 12); // G4 rising with progress
    [1, 2, 3].forEach((mult, i) => {
      const o = ctx.createOscillator();
      o.type = i === 0 ? 'sine' : 'triangle';
      o.frequency.value = base * mult;
      const g = this._env(o, t0, i === 0 ? 0.5 : 0.12 / i, 0.006, 0.5 - i * 0.1);
      this._route(g, 0.2);
      o.start(t0);
      o.stop(t0 + 0.6);
    });
  }

  // Water chime: two detuned bells, bright and airy.
  wisp(index = 0) {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    const t0 = ctx.currentTime;
    const base = [659.25, 830.61, 987.77, 1174.66][index % 4]; // E5, G#5, B5, D6
    [1, 2.01].forEach((mult) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = base * mult;
      const g = this._env(o, t0, 0.32, 0.004, 1.1);
      this._route(g, 0.35);
      o.start(t0);
      o.stop(t0 + 1.2);
    });
  }

  // Dead-end: a soft log drum.
  thud() {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    const t0 = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(140, t0);
    o.frequency.exponentialRampToValueAtTime(70, t0 + 0.18);
    const g = this._env(o, t0, 0.4, 0.004, 0.22);
    this._route(g, 0.12);
    o.start(t0);
    o.stop(t0 + 0.3);
  }

  // Solve: a rising pentatonic arpeggio + a shimmer.
  win() {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    const t0 = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const g = this._env(o, t0 + i * 0.09, 0.28, 0.006, 0.9);
      this._route(g, 0.4);
      o.start(t0 + i * 0.09);
      o.stop(t0 + i * 0.09 + 1);
    });
  }

  // UI tick: a woodblock click.
  ui() {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    const t0 = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = 880;
    const g = this._env(o, t0, 0.12, 0.002, 0.08);
    this._route(g, 0.05);
    o.start(t0);
    o.stop(t0 + 0.12);
  }
}

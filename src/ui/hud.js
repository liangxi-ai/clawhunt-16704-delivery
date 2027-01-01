// HUD controller: keeps the glass capsules in sync with engine state.
// Pure DOM writes, no layout thrash — every field is only touched when it
// changes, so the render loop stays 60fps even on modest hardware.
import { ICONS } from './icons.js';

export class Hud {
  constructor(root = document) {
    this.$score = root.getElementById('scoreValue');
    this.$chapter = root.getElementById('chapterValue');
    this.$levelName = root.getElementById('levelName');
    this.$wispLit = root.getElementById('wispLit');
    this.$wispTotal = root.getElementById('wispTotal');
    this.$turnCounter = root.getElementById('turnCounter');
    this.$mute = root.getElementById('muteBtn');
    this._last = {};
  }

  update(state) {
    const score = fmtScore(Math.round(state.score));
    if (score !== this._last.score) {
      this.$score.textContent = score;
      this._last.score = score;
    }
    const chap = ['I', 'II', 'III'][(state.chapter || 1) - 1] || String(state.chapter);
    if (chap !== this._last.chap) {
      this.$chapter.textContent = chap;
      this._last.chap = chap;
    }
    if (state.levelName && state.levelName !== this._last.name) {
      this.$levelName.textContent = state.levelName;
      this._last.name = state.levelName;
    }
    if (state.litCount !== this._last.lit) {
      this.$wispLit.textContent = String(state.litCount);
      this._last.lit = state.litCount;
    }
    if (state.wispCount !== this._last.wts) {
      this.$wispTotal.textContent = String(state.wispCount);
      this._last.wts = state.wispCount;
    }
    const turns = `${state.turns} / ${state.par} 转`;
    if (turns !== this._last.turns) {
      this.$turnCounter.textContent = turns;
      this._last.turns = turns;
    }
  }

  setMuted(muted) {
    this.$mute.classList.toggle('is-muted', muted);
    this.$mute.innerHTML = muted ? ICONS.mute : ICONS.sound;
    this.$mute.setAttribute('aria-label', muted ? '开启声音' : '静音');
  }

  pulse(sel) {
    const el = document.getElementById(sel);
    if (!el) return;
    el.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(1.12)' },
        { transform: 'scale(1)' },
      ],
      { duration: 320, easing: 'cubic-bezier(0.34,1.35,0.52,1)' },
    );
  }
}

function fmtScore(n) {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

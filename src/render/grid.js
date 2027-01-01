// Canvas painter for the Tidewisp board.
//
// One device-pixel-ratio-aware <canvas> draws the whole play field: water,
// rocks (tide stones), rotatable mirrors (glass prisms), wisps, the lighthouse
// beacon and the travelling light beam. It reads a render *state* (exactly the
// object Engine.snapshot() returns), so the same painter renders live play and
// recorded frames. All colours come from a per-chapter palette so each chapter
// reads as its own place.
//
// The painter is pure with respect to its inputs plus a small `view` of
// interpolated animation values supplied by the main loop (beam reveal, shake,
// time for shimmer) — it never touches the engine directly.

const PALETTES = {
  1: {
    // Harbour · cool dawn
    waterA: '#12384a',
    waterB: '#0b2434',
    cell: 'rgba(148, 208, 220, 0.06)',
    cellEdge: 'rgba(196, 236, 240, 0.14)',
    rockA: '#26404f',
    rockB: '#0d1f2b',
    beam: '#ffe7bd',
    beamCore: '#fff7e4',
    wisp: '#ffd27a',
    mirrorGlass: 'rgba(198, 235, 245, 0.20)',
    mirrorEdge: 'rgba(224, 248, 252, 0.75)',
    accent: '#ffd99a',
    text: '#eaf6f4',
    subtext: 'rgba(234,246,244,0.62)',
    glow: 'rgba(255, 231, 189, 0.55)',
  },
  2: {
    // Reef · teal noon
    waterA: '#0f3340',
    waterB: '#082228',
    cell: 'rgba(160, 226, 210, 0.07)',
    cellEdge: 'rgba(196, 240, 226, 0.16)',
    rockA: '#215049',
    rockB: '#0a2422',
    beam: '#f4ffe6',
    beamCore: '#ffffff',
    wisp: '#ffe0b0',
    mirrorGlass: 'rgba(200, 240, 226, 0.22)',
    mirrorEdge: 'rgba(224, 252, 240, 0.8)',
    accent: '#ffe0b0',
    text: '#e6fff9',
    subtext: 'rgba(230,255,249,0.62)',
    glow: 'rgba(244, 255, 230, 0.55)',
  },
  3: {
    // Abyss · indigo night
    waterA: '#0c1730',
    waterB: '#040814',
    cell: 'rgba(140, 170, 230, 0.07)',
    cellEdge: 'rgba(180, 204, 255, 0.15)',
    rockA: '#1c2b4d',
    rockB: '#070c1c',
    beam: '#cfe6ff',
    beamCore: '#ffffff',
    wisp: '#e8c98a',
    mirrorGlass: 'rgba(190, 214, 255, 0.2)',
    mirrorEdge: 'rgba(214, 232, 255, 0.8)',
    accent: '#e8c98a',
    text: '#eaf2ff',
    subtext: 'rgba(234,242,255,0.6)',
    glow: 'rgba(207, 230, 255, 0.55)',
  },
};

export function paletteFor(chapter) {
  return PALETTES[chapter] || PALETTES[1];
}

export class BoardPainter {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true });
    this.dpr = 1;
    this.w = 0;
    this.h = 0;
    this.layout = null;
    this.background = null; // an Image of the painted scene, set once loaded
  }

  // Size the backing store to the CSS box at devicePixelRatio (capped at 2).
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

  setBackground(img) {
    this.background = img;
  }

  // Compute the board rect + per-cell size from the level dimensions.
  _layoutFor(state) {
    const padX = this.w < 560 ? 20 : 48;
    const padTop = this.w < 560 ? 78 : 92;
    const padBottom = this.w < 560 ? 118 : 108;
    const availW = this.w - padX * 2;
    const availH = this.h - padTop - padBottom;
    const cell = Math.floor(Math.min(availW / state.w, availH / state.h));
    const boardW = cell * state.w;
    const boardH = cell * state.h;
    const ox = Math.round((this.w - boardW) / 2);
    const oy = Math.round(padTop + (availH - boardH) / 2);
    return { cell, ox, oy, boardW, boardH };
  }

  cellCenter(layout, r, c) {
    return { x: layout.ox + (c + 0.5) * layout.cell, y: layout.oy + (r + 0.5) * layout.cell };
  }

  // Convert a pointer position (CSS px within the canvas) to a board cell.
  pick(state, px, py) {
    const layout = this._layoutFor(state);
    const c = Math.floor((px - layout.ox) / layout.cell);
    const r = Math.floor((py - layout.oy) / layout.cell);
    if (r < 0 || c < 0 || r >= state.h || c >= state.w) return null;
    const slot = state.mirrors.findIndex((m) => m.r === r && m.c === c);
    return { r, c, slot };
  }

  // Draw one frame. `view` = { time, shakeX, shakeY, beamReveal, hoverSlot, flash }
  draw(state, view = {}) {
    const ctx = this.ctx;
    const { ctx: c } = this;
    const pal = paletteFor(state.chapter || 1);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.w, this.h);

    // Painted backdrop (soft, blurred) so the board floats on a real scene.
    if (this.background && this.background.complete) {
      c.globalAlpha = 0.9;
      const img = this.background;
      const s = Math.max(this.w / img.width, this.h / img.height);
      c.drawImage(img, (this.w - img.width * s) / 2, (this.h - img.height * s) / 2, img.width * s, img.height * s);
      c.globalAlpha = 1;
      // Darkening veil for contrast.
      const veil = c.createLinearGradient(0, 0, 0, this.h);
      veil.addColorStop(0, 'rgba(6,14,22,0.55)');
      veil.addColorStop(1, 'rgba(4,9,16,0.82)');
      c.fillStyle = veil;
      c.fillRect(0, 0, this.w, this.h);
    } else {
      const g = c.createLinearGradient(0, 0, 0, this.h);
      g.addColorStop(0, pal.waterA);
      g.addColorStop(1, pal.waterB);
      c.fillStyle = g;
      c.fillRect(0, 0, this.w, this.h);
    }

    // Screen shake applied to the board only.
    const layout = this._layoutFor(state);
    const sx = (view.shakeX || 0) * this.dpr;
    const sy = (view.shakeY || 0) * this.dpr;
    c.save();
    c.translate(sx, sy);

    // Board plate: frosted glass panel with a soft ambient shadow.
    this._drawPlate(c, layout, pal);

    // Cells.
    for (let r = 0; r < state.h; r++) {
      for (let col = 0; col < state.w; col++) {
        const ch = state.tiles[r][col];
        const { x, y } = this.cellCenter(layout, r, col);
        const cell = layout.cell;
        if (ch === '#') this._drawRock(c, x, y, cell, pal);
      }
    }

    // Wisps (under the beam so the beam reads as passing through them).
    for (const w of state.wisps) {
      const { x, y } = this.cellCenter(layout, w.r, w.c);
      this._drawWisp(c, x, y, layout.cell, pal, w.lit, view.time || 0, w.r + w.c);
    }

    // Beam.
    this._drawBeam(c, state, layout, pal, view);

    // Mirrors (prisms).
    state.mirrors.forEach((m, i) => {
      const { x, y } = this.cellCenter(layout, m.r, m.c);
      this._drawMirror(c, x, y, layout.cell, pal, m.orient, i, view);
    });

    // Beacon at the source.
    const src = findSourceCell(state);
    if (src) {
      const { x, y } = this.cellCenter(layout, src.r, src.c);
      this._drawBeacon(c, x, y, layout.cell, pal, view.time || 0);
    }

    // Win flash overlay.
    if (view.flash > 0) {
      c.globalAlpha = Math.min(0.5, view.flash);
      c.fillStyle = pal.glow;
      c.fillRect(layout.ox, layout.oy, layout.boardW, layout.boardH);
      c.globalAlpha = 1;
    }

    c.restore();
  }

  _drawPlate(c, layout, pal) {
    const { ox, oy, boardW, boardH } = layout;
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.45)';
    c.shadowBlur = 40;
    c.shadowOffsetY = 18;
    const radius = Math.min(28, layout.cell * 0.4);
    roundRect(c, ox - 10, oy - 10, boardW + 20, boardH + 20, radius + 8);
    const g = c.createLinearGradient(ox, oy, ox, oy + boardH);
    g.addColorStop(0, 'rgba(18, 40, 52, 0.72)');
    g.addColorStop(1, 'rgba(7, 18, 26, 0.82)');
    c.fillStyle = g;
    c.fill();
    c.restore();

    // Inner sheen (top-edge highlight) = frosted glass.
    c.save();
    roundRect(c, ox - 10, oy - 10, boardW + 20, boardH + 20, radius + 8);
    c.clip();
    const sheen = c.createLinearGradient(ox, oy - 10, ox, oy + 40);
    sheen.addColorStop(0, 'rgba(255,255,255,0.16)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = sheen;
    c.fillRect(ox - 10, oy - 10, boardW + 20, boardH + 20);
    // Faint cell grid.
    c.strokeStyle = pal.cellEdge;
    c.lineWidth = 1;
    for (let gi = 0; gi <= (boardW / layout.cell); gi++) {
      const x = ox + gi * layout.cell;
      c.globalAlpha = 0.5;
      c.beginPath();
      c.moveTo(x, oy);
      c.lineTo(x, oy + boardH);
      c.stroke();
    }
    for (let gj = 0; gj <= (boardH / layout.cell); gj++) {
      const y = oy + gj * layout.cell;
      c.globalAlpha = 0.5;
      c.beginPath();
      c.moveTo(ox, y);
      c.lineTo(ox + boardW, y);
      c.stroke();
    }
    c.globalAlpha = 1;
    c.restore();
  }

  _drawRock(c, x, y, cell, pal) {
    const s = cell * 0.72;
    c.save();
    c.translate(x, y);
    // Shadowed base.
    const g = c.createLinearGradient(0, -s / 2, 0, s / 2);
    g.addColorStop(0, pal.rockA);
    g.addColorStop(1, pal.rockB);
    c.fillStyle = g;
    // Faceted stone: a rounded irregular hexagon.
    c.beginPath();
    const R = s * 0.5;
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 2 + 0.12;
      const rr = R * (0.92 + 0.06 * Math.sin(i * 2.3));
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr * 0.92;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
    c.fill();
    // Rim light.
    c.strokeStyle = 'rgba(255,255,255,0.12)';
    c.lineWidth = 1.2;
    c.stroke();
    // Top facet highlight.
    c.fillStyle = 'rgba(255,255,255,0.08)';
    c.beginPath();
    c.ellipse(-s * 0.1, -s * 0.18, s * 0.22, s * 0.1, -0.3, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  _drawWisp(c, x, y, cell, pal, lit, time, seed) {
    const pulse = 0.5 + 0.5 * Math.sin(time * 0.003 + seed);
    const r = cell * (lit ? 0.24 : 0.16);
    c.save();
    c.translate(x, y);
    // Halo.
    const halo = c.createRadialGradient(0, 0, 0, 0, 0, cell * 0.62);
    halo.addColorStop(0, lit ? 'rgba(255,236,192,0.9)' : 'rgba(255,210,122,0.32)');
    halo.addColorStop(1, 'rgba(255,210,122,0)');
    c.fillStyle = halo;
    c.globalAlpha = lit ? 0.95 : 0.55 + pulse * 0.2;
    c.beginPath();
    c.arc(0, 0, cell * 0.62, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 1;
    // Core.
    c.fillStyle = lit ? '#ffffff' : pal.wisp;
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.fill();
    // Teardrop glint when lit.
    if (lit) {
      c.strokeStyle = 'rgba(255,247,228,0.85)';
      c.lineWidth = 1.6;
      c.beginPath();
      c.arc(0, 0, r + 3, Math.PI * 0.15, Math.PI * 1.15);
      c.stroke();
    }
    c.restore();
  }

  _drawMirror(c, x, y, cell, pal, orient, idx, view) {
    const s = cell * 0.74;
    const hover = view.hoverSlot === idx;
    c.save();
    c.translate(x, y);
    // Hover halo.
    if (hover) {
      const halo = c.createRadialGradient(0, 0, 0, 0, 0, cell * 0.72);
      halo.addColorStop(0, 'rgba(255,255,255,0.22)');
      halo.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = halo;
      c.beginPath();
      c.arc(0, 0, cell * 0.72, 0, Math.PI * 2);
      c.fill();
    }
    // Glass plate with bevel.
    roundRect(c, -s / 2, -s / 2, s, s, s * 0.28);
    const g = c.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(140,180,200,0.08)');
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = hover ? 'rgba(255,255,255,0.95)' : pal.mirrorEdge;
    c.lineWidth = hover ? 2 : 1.4;
    c.stroke();

    // The mirror line strokes the reflector: '/' or '\'.
    c.strokeStyle = pal.beam;
    c.lineWidth = Math.max(2.4, cell * 0.09);
    c.lineCap = 'round';
    const h = s * 0.34;
    c.beginPath();
    if (orient === 0) {
      // '/'
      c.moveTo(-h, h);
      c.lineTo(h, -h);
    } else {
      // '\'
      c.moveTo(-h, -h);
      c.lineTo(h, h);
    }
    c.stroke();
    // Specular glint.
    c.strokeStyle = 'rgba(255,255,255,0.7)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(-h * 0.6, h * 0.6 - 1);
    c.lineTo(h * 0.6, -h * 0.6 - 1);
    c.stroke();
    c.restore();
  }

  _drawBeacon(c, x, y, cell, pal, time) {
    const rot = time * 0.0006;
    c.save();
    c.translate(x, y);
    // Emitter halo.
    const halo = c.createRadialGradient(0, 0, 0, 0, 0, cell * 0.8);
    halo.addColorStop(0, 'rgba(191,233,255,0.7)');
    halo.addColorStop(1, 'rgba(191,233,255,0)');
    c.fillStyle = halo;
    c.beginPath();
    c.arc(0, 0, cell * 0.8, 0, Math.PI * 2);
    c.fill();
    // Faceted crystal.
    c.rotate(rot);
    const R = cell * 0.3;
    for (let i = 0; i < 3; i++) {
      c.rotate((Math.PI * 2) / 3);
      c.beginPath();
      c.moveTo(0, -R);
      c.lineTo(R * 0.62, R * 0.5);
      c.lineTo(-R * 0.62, R * 0.5);
      c.closePath();
      c.fillStyle = i === 0 ? 'rgba(255,255,255,0.9)' : 'rgba(159,216,236,0.55)';
      c.fill();
    }
    c.restore();
  }

  _drawBeam(c, state, layout, pal, view) {
    const pts = state.beam;
    if (pts.length < 1) return;
    const reveal = view.beamReveal == null ? pts.length : view.beamReveal;
    const show = pts.slice(0, Math.max(1, reveal));
    const centers = show.map((p) => this.cellCenter(layout, p.r, p.c));
    if (centers.length === 1) {
      // Just the emitter point: draw a soft core dot.
      const p = centers[0];
      c.fillStyle = pal.beamCore;
      c.beginPath();
      c.arc(p.x, p.y, layout.cell * 0.1, 0, Math.PI * 2);
      c.fill();
      return;
    }
    // Outer glow stroke.
    c.save();
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.shadowColor = pal.glow;
    c.shadowBlur = 22;
    c.strokeStyle = pal.beam;
    c.globalAlpha = 0.6;
    c.lineWidth = Math.max(6, layout.cell * 0.2);
    strokePolyline(c, centers);
    // Mid stroke.
    c.shadowBlur = 10;
    c.globalAlpha = 0.95;
    c.lineWidth = Math.max(3, layout.cell * 0.1);
    strokePolyline(c, centers);
    // Hot core.
    c.shadowBlur = 0;
    c.strokeStyle = pal.beamCore;
    c.lineWidth = Math.max(1.5, layout.cell * 0.045);
    strokePolyline(c, centers);
    c.globalAlpha = 1;
    c.restore();

    // Leading spark at the beam head.
    if (reveal < pts.length || state.beamEnd === 'rock') {
      const head = centers[centers.length - 1];
      const g = c.createRadialGradient(head.x, head.y, 0, head.x, head.y, layout.cell * 0.35);
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(1, 'rgba(255,231,189,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(head.x, head.y, layout.cell * 0.35, 0, Math.PI * 2);
      c.fill();
    }
  }
}

function strokePolyline(c, pts) {
  c.beginPath();
  c.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y);
  c.stroke();
}

export function roundRect(c, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rr, y);
  c.arcTo(x + w, y, x + w, y + h, rr);
  c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr);
  c.arcTo(x, y, x + w, y, rr);
  c.closePath();
}

function findSourceCell(state) {
  for (let r = 0; r < state.h; r++) {
    const col = state.tiles[r].indexOf('S');
    if (col >= 0) return { r, c: col };
  }
  return null;
}

// Procedural vector SVG asset generator.
//
// All visual art is authored procedurally as layered SVG (atmospheric gradients,
// volumetric light shafts, frosted-glass highlights) for 100% offline deterministic
// reproducibility and clean self-generated licensing.
//
// Run:  node tools/make_assets.mjs
//
// Outputs (in assets/):
//   cover.svg          16:9 storefront cover, no text
//   scene-harbour.svg  painted board backdrop, cool dawn
//   scene-reef.svg     painted board backdrop, teal noon
//   scene-abyss.svg    painted board backdrop, deep indigo night
//   wisp.svg           collectible light sprite (transparent)
//   beacon.svg         transparent lighthouse beacon sprite
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = resolve(ROOT, 'assets');
mkdirSync(ASSETS, { recursive: true });

const PALETTES = {
  harbour: {
    skyTop: '#f7d9c4',
    skyMid: '#cfe4ea',
    skyLow: '#8fb8c9',
    waterTop: '#5f9fb4',
    waterLow: '#12384a',
    accent: '#ffd99a',
    glow: '#ffe7bd',
    foam: '#eaf6f4',
  },
  reef: {
    skyTop: '#dff2ec',
    skyMid: '#b8e0d8',
    skyLow: '#5fa9a4',
    waterTop: '#3f8f97',
    waterLow: '#0d2f3f',
    accent: '#ffe0b0',
    glow: '#f4ffe6',
    foam: '#e6fff9',
  },
  abyss: {
    skyTop: '#25314f',
    skyMid: '#1b2746',
    skyLow: '#0e1730',
    waterTop: '#22335c',
    waterLow: '#050a18',
    accent: '#e8c98a',
    glow: '#cfe6ff',
    foam: '#bcd7ff',
  },
};

// A soft radial blob used for volumetric haze and light pools.
function glowBlob(cx, cy, r, color, opacity) {
  return `<radialGradient id="g${Math.round(cx)}_${Math.round(cy)}" cx="50%" cy="50%" r="50%">
    <stop offset="0%" stop-color="${color}" stop-opacity="${opacity}"/>
    <stop offset="100%" stop-color="${color}" stop-opacity="0"/>
  </radialGradient>`;
}

function sceneSvg(kind, w = 1280, h = 720) {
  const p = PALETTES[kind];
  const horizon = Math.round(h * 0.42);
  // Deterministic pseudo-random star/light positions (no Math.random) for abyss.
  const stars = [];
  for (let i = 0; i < 60; i++) {
    const x = ((i * 2654435761) >>> 0) % w;
    const y = ((i * 40503) >>> 0) % horizon;
    const r = 0.8 + ((i * 13) % 17) / 10;
    stars.push(`<circle cx="${x}" cy="${y}" r="${r.toFixed(1)}" fill="#eaf2ff" opacity="${(0.25 + ((i * 7) % 10) / 20).toFixed(2)}"/>`);
  }
  // Layered water bands for depth.
  const bands = [];
  for (let i = 0; i < 7; i++) {
    const y = horizon + ((h - horizon) * i) / 7;
    const op = 0.08 + i * 0.03;
    bands.push(`<rect x="0" y="${y.toFixed(1)}" width="${w}" height="${((h - horizon) / 7 + 1).toFixed(1)}" fill="${p.waterTop}" opacity="${op.toFixed(2)}"/>`);
  }
  // Volumetric shafts.
  const shafts = [];
  for (let i = 0; i < 5; i++) {
    const x = w * (0.15 + i * 0.17);
    shafts.push(`<polygon points="${x},0 ${x + 60},0 ${x + 190},${horizon} ${x + 40},${horizon}" fill="url(#shaft)" opacity="${(0.1 + i * 0.02).toFixed(2)}"/>`);
  }
  // Foam crests near horizon.
  const foam = [];
  for (let i = 0; i < 24; i++) {
    const x = (i / 24) * w + ((i * 37) % 20);
    const y = horizon + ((i * 53) % 30) - 15;
    foam.push(`<ellipse cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" rx="${(16 + (i % 5) * 8).toFixed(0)}" ry="2.4" fill="${p.foam}" opacity="0.12"/>`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${p.skyTop}"/>
      <stop offset="55%" stop-color="${p.skyMid}"/>
      <stop offset="100%" stop-color="${p.skyLow}"/>
    </linearGradient>
    <linearGradient id="water" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${p.waterTop}"/>
      <stop offset="100%" stop-color="${p.waterLow}"/>
    </linearGradient>
    <radialGradient id="sun" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${p.glow}" stop-opacity="0.95"/>
      <stop offset="40%" stop-color="${p.accent}" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="${p.accent}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="shaft" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${p.glow}" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="${p.glow}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="haze" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${p.foam}" stop-opacity="0"/>
      <stop offset="100%" stop-color="${p.foam}" stop-opacity="0.14"/>
    </linearGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#sky)"/>
  ${kind === 'abyss' ? stars.join('\n  ') : ''}
  <circle cx="${Math.round(w * 0.78)}" cy="${Math.round(horizon * 0.36)}" r="${Math.round(h * 0.42)}" fill="url(#sun)"/>
  ${shafts.join('\n  ')}
  <rect x="0" y="${horizon}" width="${w}" height="${h - horizon}" fill="url(#water)"/>
  ${bands.join('\n  ')}
  ${foam.join('\n  ')}
  <rect x="0" y="${horizon}" width="${w}" height="${Math.round(h * 0.12)}" fill="url(#haze)"/>
  <line x1="0" y1="${horizon}" x2="${w}" y2="${horizon}" stroke="${p.foam}" stroke-width="1.2" opacity="0.35"/>
</svg>`;
}

// Storefront cover: a Monument-Valley-flavoured isometric sliver of the reef with
// one luminous beam catching wisps. No text, no emoji.
function coverSvg(w = 1280, h = 720) {
  const p = PALETTES.reef;
  const cx = w * 0.5;
  const cy = h * 0.62;
  // Isometric board diamonds.
  const diamonds = [];
  const n = 6;
  const tw = 120;
  const th = 60;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x = cx + (i - j) * (tw / 2);
      const y = cy + (i + j) * (th / 2) - n * (th / 2);
      const lift = Math.max(0, 3 - Math.abs(i - 2.5) - Math.abs(j - 2.5)) * 10;
      const shade = 0.35 + ((i + j) % 3) * 0.08;
      diamonds.push(
        `<polygon points="${x},${y - lift} ${x + tw / 2},${y + th / 2 - lift} ${x},${y + th - lift} ${x - tw / 2},${y + th / 2 - lift}" fill="#eaf4f2" opacity="${shade.toFixed(2)}"/>`,
      );
    }
  }
  // A single beam sweep across the board.
  const beamPath = `M ${cx - tw * 1.4} ${cy - th} L ${cx + tw * 0.2} ${cy - th * 2.4} L ${cx + tw * 1.5} ${cy + th * 0.4}`;
  // Wisps as glowing ellipses along the beam.
  const wisps = [];
  for (let i = 0; i < 5; i++) {
    const t = 0.2 + i * 0.15;
    const x = cx - tw * 1.4 + (tw * 2.9) * t;
    const y = cy - th - 30 + (th * 1.4) * t;
    wisps.push(`<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(10 + (i % 3) * 4).toFixed(0)}" fill="#fff6e0" opacity="0.9"/>
    <circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(20 + (i % 3) * 6).toFixed(0)}" fill="#ffe7bd" opacity="0.28"/>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0e1c33"/>
      <stop offset="60%" stop-color="#16324a"/>
      <stop offset="100%" stop-color="#0a1626"/>
    </linearGradient>
    <radialGradient id="vig" cx="50%" cy="46%" r="60%">
      <stop offset="0%" stop-color="#8fd0d8" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#0a1626" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="beam" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#ffe7bd" stop-opacity="0"/>
      <stop offset="45%" stop-color="#fff2cf" stop-opacity="0.85"/>
      <stop offset="100%" stop-color="#ffe7bd" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#bg)"/>
  <rect width="${w}" height="${h}" fill="url(#vig)"/>
  ${diamonds.join('\n  ')}
  <path d="${beamPath}" stroke="url(#beam)" stroke-width="26" fill="none" stroke-linecap="round" opacity="0.9"/>
  ${wisps.join('\n  ')}
</svg>`;
}

// The collectible wisp: a small luminous teardrop/firefly, transparent background.
function wispSvg(size = 512) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}">
  <defs>
    <radialGradient id="core" cx="50%" cy="46%" r="50%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="45%" stop-color="#ffeec0"/>
      <stop offset="100%" stop-color="#ffd27a" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="halo" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#fff4d0" stop-opacity="0.7"/>
      <stop offset="100%" stop-color="#ffd27a" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <circle cx="256" cy="256" r="240" fill="url(#halo)"/>
  <circle cx="256" cy="256" r="120" fill="url(#core)"/>
  <circle cx="256" cy="256" r="54" fill="#ffffff"/>
  <path d="M256 110 C300 190 320 214 320 256 C320 300 292 322 256 322 C220 322 192 300 192 256 C192 214 212 190 256 110Z" fill="#fff6dd" opacity="0.35"/>
</svg>`;
}

// The lighthouse beacon sprite: a faceted crystal torus with a bright core.
function beaconSvg(size = 512) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}">
  <defs>
    <radialGradient id="bglow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#bfe9ff" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="#bfe9ff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="crystal" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#eafaff"/>
      <stop offset="60%" stop-color="#9fd8ec"/>
      <stop offset="100%" stop-color="#5fa9c9"/>
    </linearGradient>
  </defs>
  <circle cx="256" cy="256" r="250" fill="url(#bglow)"/>
  <polygon points="256,60 420,200 256,320 92,200" fill="url(#crystal)" opacity="0.95"/>
  <polygon points="256,320 420,200 256,452 200,392" fill="#5fa9c9" opacity="0.8"/>
  <polygon points="256,320 92,200 168,248" fill="#cfeedc" opacity="0.75"/>
  <circle cx="256" cy="200" r="26" fill="#ffffff"/>
</svg>`;
}

function write(name, content) {
  writeFileSync(resolve(ASSETS, name), content);
  console.error(`wrote assets/${name} (${content.length} bytes)`);
}

write('cover.svg', coverSvg());
for (const kind of ['harbour', 'reef', 'abyss']) write(`scene-${kind}.svg`, sceneSvg(kind));
write('wisp.svg', wispSvg());
write('beacon.svg', beaconSvg());
console.error('assets authored.');

// Crisp inline SVG icons (1.6px stroke), used for HUD controls and badges.
// These are vector UI chrome, not core game graphics — the game's art lives on
// the canvas. Every icon is a pure string so it can be injected anywhere.
const S = (body, extra = '') =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" ${extra}>${body}</svg>`;

export const ICONS = {
  beacon: S(
    '<path d="M12 3v3M12 18v3M5.6 6.5l2.1 2.1M16.3 15.4l2.1 2.1M3 12h3M18 12h3M6.5 18.4l2.1-2.1M15.4 8.6l2.1-2.1"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1"/>',
  ),
  sound: S(
    '<path d="M4 9h3l4-3v12l-4-3H4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18 6a8 8 0 0 1 0 12"/>',
  ),
  mute: S('<path d="M4 9h3l4-3v12l-4-3H4z"/><path d="M16 9l5 6M21 9l-5 6"/>'),
  hint: S('<path d="M12 3a6 6 0 0 0-3.6 10.8c.5.4.8 1 .9 1.6l.1.6h5.2l.1-.6c.1-.6.4-1.2.9-1.6A6 6 0 0 0 12 3z"/><path d="M9.6 19h4.8M10.5 21.5h3"/>'),
  restart: S('<path d="M4 12a8 8 0 1 1 2.3 5.6"/><path d="M4 20v-5h5"/>'),
  wisp: S('<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.2 5.2l2 2M16.8 16.8l2 2M18.8 5.2l-2 2M7.2 16.8l-2 2"/>', 'stroke-width="1.4"'),
  star: (filled) =>
    `<svg viewBox="0 0 24 24" class="${filled ? 'star-on' : 'star-off'}"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.9 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z"/></svg>`,
};

// Replace every [data-icon] span's innerHTML with the matching icon.
export function hydrateIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    const name = el.getAttribute('data-icon');
    if (ICONS[name]) el.innerHTML = ICONS[name];
  }
}

// SPDX-License-Identifier: AGPL-3.0-or-later
// Small, dependency-free UI symbols. `icon` only emits names in this table.

const paths = {
  receipt: '<path d="M6 3.75h12v16.5l-2.2-1.45-1.8 1.45-2-1.45-2 1.45-1.8-1.45L6 20.25z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  swap: '<path d="M5 8h12l-2.5-2.5M19 16H7l2.5 2.5"/><path d="M17 8l2 0M7 16l-2 0"/>',
  wallet: '<path d="M4 6.75A2.75 2.75 0 0 1 6.75 4H18v16H6.75A2.75 2.75 0 0 1 4 17.25z"/><path d="M4 8h14v7H4"/><path d="M14 11.5h.01"/>',
  vault: '<path d="M4 8.25 12 4l8 4.25v10.5L12 23l-8-4.25z"/><path d="M4 8.25 12 13l8-4.75M12 13v10"/><path d="M9.25 9.4h5.5"/>',
  lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v2"/>',
  shield: '<path d="M12 3.25 19 6v5.35c0 4.35-2.8 7.6-7 9.4-4.2-1.8-7-5.05-7-9.4V6z"/><path d="m8.8 12 2.05 2.05 4.35-4.35"/>',
  agent: '<rect x="4" y="5.5" width="16" height="14" rx="4"/><path d="M12 2.75v2.5M9 12h.01M15 12h.01M8.5 15.25c1.9 1.1 5.1 1.1 7 0"/><path d="M7 8.5h10"/>',
  home: '<path d="m3.5 11.25 8.5-7 8.5 7V20H15v-5.25H9V20H3.5z"/>',
  activity: '<path d="M3.5 12h3l2.15-5.25 4.1 10.5 2.25-5.25h5.5"/>',
  sliders: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="1.75"/><circle cx="15" cy="12" r="1.75"/><circle cx="11" cy="18" r="1.75"/>',
  "file-check": '<path d="M6 3.5h8l4 4V20.5H6z"/><path d="M14 3.5v4h4M9 14l2 2 4-4"/>',
  book: '<path d="M4 5.75A2.75 2.75 0 0 1 6.75 3H12v17H6.75A2.75 2.75 0 0 0 4 22.75z" transform="translate(0 -1.75)"/><path d="M20 5.75A2.75 2.75 0 0 0 17.25 3H12v17h5.25A2.75 2.75 0 0 1 20 22.75z" transform="translate(0 -1.75)"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  "arrow-right": '<path d="M5 12h14M13 6l6 6-6 6"/>',
  "arrow-left": '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  "chevron-right": '<path d="m9 5 7 7-7 7"/>',
  "chevron-down": '<path d="m5 9 7 7 7-7"/>',
  search: '<circle cx="10.75" cy="10.75" r="5.75"/><path d="m15 15 4.25 4.25"/>',
  eye: '<path d="M3.5 12s3.1-5 8.5-5 8.5 5 8.5 5-3.1 5-8.5 5-8.5-5-8.5-5z"/><circle cx="12" cy="12" r="2.25"/>',
  "eye-off": '<path d="m4 4 16 16M9.9 6.25A9.8 9.8 0 0 1 12 6c5.4 0 8.5 6 8.5 6a15.7 15.7 0 0 1-2.1 2.55M6.15 8.1A15.25 15.25 0 0 0 3.5 12s3.1 6 8.5 6c.85 0 1.65-.15 2.4-.4"/><path d="M10.35 10.35a2.25 2.25 0 0 0 3.3 3.3"/>',
  refresh: '<path d="M19 8.5V4.75L21 6.7A8.5 8.5 0 1 0 20.2 16"/><path d="M19 4.75h-4"/>',
  play: '<path d="m9 6 8 6-8 6z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8.5 6v12M15.5 6v12"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
  pie: '<path d="M12 3.5V12h8.5A8.5 8.5 0 0 0 12 3.5z"/><path d="M19.5 15.5A8.5 8.5 0 1 1 8.5 4.1V15.5z"/>',
  table: '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M3.5 10h17M9 5v14M15 5v14"/>',
  external: '<path d="M13 5h6v6M19 5l-8 8"/><path d="M17 13v5a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V8.5A1.5 1.5 0 0 1 6 7h5"/>',
};

const tokenPaths = {
  coin: '<circle cx="12" cy="12" r="10.25" fill="#2775CA" stroke="none"/><path d="M12 5.3v13.4M14.35 7.5c-.7-.55-1.5-.82-2.35-.82-1.65 0-2.85.87-2.85 2.18 0 1.3 1.05 1.9 2.85 2.34 1.8.44 2.85 1.04 2.85 2.35 0 1.3-1.2 2.17-2.85 2.17-.94 0-1.88-.32-2.63-.96" stroke="#fff" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.65 9.65a6.85 6.85 0 0 0 0 4.7M18.35 9.65a6.85 6.85 0 0 1 0 4.7" stroke="#fff" stroke-width="1.15" stroke-linecap="round"/>',
  btc: '<circle cx="12" cy="12" r="10.25" fill="#F7931A" stroke="none"/><g transform="rotate(-10 12 12)" stroke="#fff" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5.75v12.5M11 5.75v12.5M8.2 6.75h4.45a2.45 2.45 0 0 1 0 4.9H8.2h4.9a2.65 2.65 0 0 1 0 5.3H8.2"/></g>',
};

/** Returns a vetted inline SVG, or an empty string for an unknown icon name. */
export function icon(name) {
  if (!Object.hasOwn(paths, name) && !Object.hasOwn(tokenPaths, name)) return "";
  const path = tokenPaths[name] || paths[name];
  return `<svg class="icon icon-${name}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" focusable="false">${path}</svg>`;
}

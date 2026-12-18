// SPDX-License-Identifier: AGPL-3.0-or-later
// An ASCII ripple behind the glass vault, drawn with the same character ramp as the homepage field.
// It is static text in the #wires SVG, redrawn only when the hero changes size.
const ramp = " .:-=+*#%@";

function ripple() {
  const svg = document.getElementById("wires");
  if (!svg) return;
  const box = svg.getBoundingClientRect();
  if (!box.width || !box.height) return;
  const art = svg.parentElement.querySelector(":scope > img");
  const target = art?.getBoundingClientRect();
  const loaded = target && target.width > 0;
  const centerX = loaded ? target.left - box.left + target.width / 2 : box.width * 0.76;
  const centerY = loaded ? target.top - box.top + target.height * 0.62 : box.height * 0.6;
  const span = Math.max(loaded ? target.height : box.height * 0.8, 1);
  const cell = box.width < 640 ? 11 : 12;
  const step = cell * 0.62;
  const columns = Math.ceil(box.width / step);
  const rows = Math.ceil(box.height / cell);
  let out = "";
  for (let y = 0; y < rows; y++) {
    // Rows are squashed, so the rings lie on a floor seen at a low angle around the vault.
    const dy = (((y + 0.5) * cell - centerY) / span) * 2.2;
    const levels = [[], [], [], [], []];
    for (let x = 0; x < columns; x++) {
      const dx = ((x + 0.5) * step - centerX) / span;
      const r = Math.sqrt(dx * dx + dy * dy);
      const wave = Math.sin(r * 14) * 0.6 + Math.sin(dx * 4.5 + dy * 2.5) * 0.4;
      const band = Math.exp(-(((r - 0.8) / 0.48) ** 2));
      const level = (wave * 0.5 + 0.5) * band;
      if (level < 0.16) continue;
      const char = ramp[Math.min(ramp.length - 1, Math.floor(level * ramp.length))];
      // Only the crest of each ring turns signal orange.
      const tier = level > 0.93 ? 4 : Math.min(3, Math.floor(level * 4.4));
      levels[tier].push([(x * step).toFixed(1), char]);
    }
    const baseline = ((y + 1) * cell).toFixed(1);
    levels.forEach((glyphs, tier) => {
      if (!glyphs.length) return;
      out += `<text class="t${tier}" y="${baseline}" x="${glyphs.map(([x]) => x).join(" ")}">${glyphs.map(([, c]) => c).join("")}</text>`;
    });
  }
  svg.setAttribute("viewBox", `0 0 ${box.width.toFixed(1)} ${box.height.toFixed(1)}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.innerHTML = out;
}

let pending = 0;
function schedule() {
  cancelAnimationFrame(pending);
  pending = requestAnimationFrame(ripple);
}
const svg = document.getElementById("wires");
if (svg) {
  new ResizeObserver(schedule).observe(svg);
  const art = svg.parentElement.querySelector(":scope > img");
  if (art && !art.complete) art.addEventListener("load", schedule, { once: true });
  document.fonts?.ready.then(schedule);
  schedule();
}

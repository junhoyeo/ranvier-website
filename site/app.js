// SPDX-License-Identifier: AGPL-3.0-or-later
// The landing page is a deterministic policy preview. No wallet is connected here.
const slider = document.getElementById("size");
const panel = document.getElementById("outcome");
const trial = document.getElementById("trial");

function preview() {
  const cap = Number(trial.elements.limit.value);
  const amount = slider.valueAsNumber;
  const capLabel = document.getElementById("cap");
  const percent = (value) =>
    (100 * (value - Number(slider.min))) / (Number(slider.max) - Number(slider.min)) + "%";
  capLabel.textContent = cap + " limit";
  trial.style.setProperty("--limit", percent(cap));
  const allowed = amount <= cap;
  slider.style.setProperty("--pos", percent(amount));
  slider.setAttribute("aria-valuetext", amount + " tUSDC");
  document.getElementById("size-value").value = amount + " tUSDC";
  panel.classList.toggle("ok", allowed);
  document.getElementById("symbol").src = "/assets/3d/" + (allowed ? "shield" : "lock") + ".webp";
  document.getElementById("decision").textContent = allowed ? "Within your limit" : "Order blocked";
  document.getElementById("detail").textContent = allowed
    ? "This order fits your " + cap + " tUSDC limit."
    : amount - cap + " tUSDC over your limit. No funds moved.";
}
trial.addEventListener("input", preview);
trial.addEventListener("submit", (event) => event.preventDefault());
preview();

const diagram = document.querySelector(".architecture");
diagram.querySelectorAll("details").forEach((section, index) => {
  section.addEventListener("toggle", () => {
    if (section.open) diagram.dataset.step = index;
  });
});

// Project both grids onto the two lower edges of the vault.
const traces = document.getElementById("traces");
const svg = (tag, attributes) => {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  traces.append(node);
  return node;
};
for (const dx of [-1, 1])
  for (const dy of [-1, 1]) {
    for (let i = -8; i <= 8; i++) {
      const x = (218 + (i % 4) * 16 + i * 4) * dx;
      const y = (Math.abs(x) * (dx === dy ? 0.406 : 0.73) + 16 * i) * dy + 57;
      const jump = dx * (52 + 1.5 * i);
      const d =
        "M " +
        dx * 41 +
        " " +
        (57 + dy * (22 + i * 16)) +
        " L " +
        x +
        " " +
        y +
        " h " +
        jump +
        " l " +
        dx * 265 +
        " " +
        dy * 119;
      const hot = [1, -6].includes(i);
      svg("path", {
        d,
        stroke: hot ? "#fe6123" : "#ee9a66",
        opacity: hot ? 0.69 : 0.2,
        "stroke-width": hot ? 1.5 : 1,
      });
      if (i % 3 === 0 || hot)
        svg("circle", { cx: x, cy: y, r: hot ? 3 : 2, fill: hot ? "#ffa767" : "#c3764e" });
      if (hot)
        svg("path", {
          d,
          stroke: "url(#light)",
          "stroke-width": 2.5,
          "stroke-dasharray": "36 578",
          "stroke-dashoffset": i * 36,
          style: "animation:pulse " + (6.4 + i / 3) + "s linear infinite",
        });
    }
  }
if (matchMedia("(hover:hover) and (prefers-reduced-motion:no-preference)").matches) {
  const hero = document.querySelector(".hero");
  hero.addEventListener("pointermove", (event) => {
    const rect = hero.getBoundingClientRect();
    hero.style.setProperty("--dx", ((event.clientX - rect.left) / rect.width - 0.5) * 20 + "px");
    hero.style.setProperty("--dy", ((event.clientY - rect.top) / rect.height - 0.5) * 18 + "px");
  });
}

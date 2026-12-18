// SPDX-License-Identifier: AGPL-3.0-or-later
// Both controls edit the same simulated mandate. No wallet is connected.
const slider = document.getElementById("size");
const trial = document.getElementById("trial");
const controls = [...trial.elements.limit];
const dial = document.getElementById("dial-control");
const ticks = document.getElementById("ticks");
const percent = (value) =>
  (100 * (value - Number(slider.min))) / (Number(slider.max) - Number(slider.min)) + "%";
const angle = (index) => (index - 1) * 105;
const ns = "http://www.w3.org/2000/svg";
for (let i = -60; i <= 60; i++) {
  const major = i % 10 === 0;
  const line = document.createElementNS(ns, "line");
  line.setAttribute("x1", 250);
  line.setAttribute("x2", 250);
  line.setAttribute("y1", 70);
  line.setAttribute("y2", major ? 93 : i % 5 === 0 ? 86 : 80);
  line.setAttribute("stroke-width", major ? 2.4 : 1.25);
  line.setAttribute("transform", `rotate(${i * 2.625} 250 250)`);
  ticks.append(line);
}
for (const [i, control] of controls.entries()) {
  const label = document.createElementNS(ns, "text");
  const a = (angle(i) * Math.PI) / 180;
  label.setAttribute("x", 250 + 132 * Math.sin(a));
  label.setAttribute("y", 256 - 132 * Math.cos(a));
  label.textContent = control.value;
  ticks.append(label);
}

function preview() {
  const index = controls.findIndex((input) => input.checked);
  const cap = Number(controls[index].value);
  dial.value = index;
  dial.setAttribute("aria-valuetext", cap + " tUSDC");
  document.getElementById("needle").style.transform = `rotate(${angle(index)}deg)`;
  document.getElementById("readout").textContent = cap;
  document.getElementById("less").disabled = index === 0;
  document.getElementById("more").disabled = index === controls.length - 1;
  const amount = slider.valueAsNumber;
  document.getElementById("cap").textContent = cap + " limit";
  trial.style.setProperty("--limit", percent(cap));
  slider.style.setProperty("--pos", percent(amount));
  slider.setAttribute("aria-valuetext", amount + " tUSDC");
  document.getElementById("size-value").value = amount + " tUSDC";
  const allowed = amount <= cap;
  document.getElementById("dial-order").textContent = amount + " tUSDC test order";
  const result = document.getElementById("dial-verdict");
  result.textContent = allowed ? "Allowed" : "Blocked";
  result.classList.toggle("ok", allowed);
  document.getElementById("outcome").classList.toggle("ok", allowed);
  document.getElementById("decision").textContent = allowed ? "Within your limit" : "Order blocked";
  document.getElementById("detail").textContent = allowed
    ? `The ${amount} tUSDC order fits your ${cap} tUSDC limit.`
    : `${amount - cap} tUSDC over your limit. No funds moved.`;
}

function setLimit(index) {
  if (!controls[index]) return;
  controls[index].checked = true;
  preview();
}
dial.addEventListener("input", () => setLimit(dial.valueAsNumber));
document.getElementById("less").addEventListener("click", () => setLimit(dial.valueAsNumber - 1));
document.getElementById("more").addEventListener("click", () => setLimit(dial.valueAsNumber + 1));
function point(event) {
  const box = dial.getBoundingClientRect();
  const x = event.clientX - box.left - box.width / 2;
  const y = event.clientY - box.top - box.height / 2;
  if (Math.hypot(x, y) < box.width * 0.12) return;
  const degrees = (Math.atan2(x, -y) * 180) / Math.PI;
  if (Math.abs(degrees) < 165) setLimit(1 + Math.round(Math.max(-105, Math.min(105, degrees)) / 105));
}
dial.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary || event.button !== 0) return;
  event.preventDefault();
  dial.focus({ preventScroll: true });
  dial.setPointerCapture(event.pointerId);
  point(event);
});
dial.addEventListener("pointermove", (event) => {
  if (dial.hasPointerCapture(event.pointerId)) point(event);
});
trial.addEventListener("input", preview);
trial.addEventListener("submit", (event) => event.preventDefault());
preview();

const diagram = document.querySelector(".architecture");
diagram.querySelectorAll("details").forEach((section, index) => {
  section.addEventListener("toggle", () => {
    if (section.open) diagram.dataset.step = index;
  });
});

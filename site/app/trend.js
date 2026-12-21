// SPDX-License-Identifier: AGPL-3.0-or-later
// A what-if valuation of the current demo holdings. No wallet or price service is involved.
import { icon } from "./icons.js";
import { DEMO_PRICE } from "./plan.js";

// An invented quarter. Scaled below so that the last day is the demo price.
const shape = [
  61800, 63100, 64700, 64300, 65400, 65200, 65800, 67800, 67100, 67500,
  67300, 66500, 67200, 69300, 70100, 70000, 71000, 70200, 68700, 68400,
  65900, 66900, 65800, 65200, 65700, 68100, 69200, 69000, 69800, 69700,
  69800, 70300, 70000, 71800, 73200, 72000, 72400, 73000, 71700, 69800,
  69200, 67000, 67200, 69100, 69600, 70100, 70200, 71000, 73000, 73300,
  74500, 73900, 74200, 73700, 72900, 72100, 71000, 71700, 70400, 70100,
  70100, 70600, 72000, 72900, 72300, 72700, 73100, 73400, 74300, 74000,
  74800, 76800, 77100, 76700, 77900, 77300, 76400, 76500, 75500, 74800,
  74500, 75000, 77200, 77700, 76900, 77600, 79200, 79600, 80600, 80000,
];
const prices = shape.map((value) => value / shape.at(-1) * DEMO_PRICE);
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const width = 520, height = 134;

// Smooth between samples without overshooting a daily high or low.
function curve(points) {
  const dx = width / (points.length - 1);
  const slopes = points.map((y, i) => {
    const a = y - points[i - 1], b = points[i + 1] - y;
    return a * b > 0 ? 2 * a * b / (a + b) : 0;
  });
  let line = `M0 ${points[0]}`;
  for (let i = 1; i < points.length; i++) {
    const x = i * dx;
    line += `C${x - 2 * dx / 3} ${points[i - 1] + slopes[i - 1] / 3} ${x - dx / 3} ${points[i] - slopes[i] / 3} ${x} ${points[i]}`;
  }
  return line;
}

export function drawTrend(root, { usdc, btc, ko }) {
  if (!root.childElementCount) {
    root.innerHTML = `<div class="trend-heading">
        <button type="button" class="trend-help" popovertarget="valuation-info"><span></span>${icon("info")}</button>
        <div id="valuation-info" popover></div>
        <div class="trend-ranges" role="group">
          ${[7, 30, 90].map(n => `<button type="button" value="${n}" aria-pressed="${n === 30}">${n}D</button>`).join("")}
        </div>
      </div>
      <div class="trend-plot">
        <svg class="trend-graphic" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id="trend-fill" x1="0" x2="0" y1="0" y2="1">
            <stop stop-color="var(--chart)" stop-opacity=".26"/>
            <stop offset="1" stop-color="var(--chart)" stop-opacity=".045"/>
          </linearGradient></defs>
          <path fill="url(#trend-fill)"/><path class="trend-line"/>
        </svg>
        <div class="trend-input" tabindex="0" role="slider" aria-valuemin="1">
          <span class="trend-guide" hidden></span><span class="trend-dot"></span>
          <div class="trend-tooltip" hidden></div>
        </div>
      </div><div class="trend-ticks" aria-hidden="true"></div>`;
  }

  const find = selector => root.querySelector(selector);
  const range = find(".trend-ranges");
  const graph = find(".trend-input");
  const tip = find(".trend-tooltip");
  const guide = find(".trend-guide");
  const label = ko ? "시뮬레이션 추이" : "Simulated trend";
  const info = find("#valuation-info");
  find(".trend-help span").textContent = label;
  info.textContent = ko
    ? "현재 보유량에 가상의 일별 tBTC 가격을 적용한 예시입니다. 실제 계좌 기록이 아닙니다."
    : "This example values your current holdings at simulated daily tBTC prices. It does not show your account history.";
  range.setAttribute("aria-label", ko ? "기간 선택" : "Choose range");
  graph.setAttribute("aria-label", label);
  graph.setAttribute("aria-describedby", info.id);
  range.onclick = (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    for (const item of range.children) item.setAttribute("aria-pressed", String(item === button));
    drawTrend(root, { usdc, btc, ko });
  };
  const days = Number(find('[aria-pressed="true"]').value);
  const values = prices.slice(-days).map(price => usdc + btc * price);
  const max = Math.max(...values), min = Math.min(...values);
  const ys = values.map(value => max === min ? height / 2 : 14 + (max - value) * 92 / (max - min));
  const line = curve(ys);
  find(".trend-line").setAttribute("d", line);
  find("path[fill]").setAttribute("d", `${line} L${width} ${height} H0Z`);
  const date = new Intl.DateTimeFormat(ko ? "ko-KR" : "en-US", { month: "short", day: "numeric" });
  const dates = values.map((_, i) => {
    const day = new Date();
    day.setDate(day.getDate() - (days - 1 - i));
    return date.format(day);
  });
  find(".trend-ticks").innerHTML = [0, 1, 2, 3, 4]
    .map(i => `<span>${dates[Math.round(i * (days - 1) / 4)]}</span>`).join("");
  let index;
  graph.setAttribute("aria-valuemax", days);
  function show(i, active = true) {
    index = Math.max(0, Math.min(days - 1, i));
    const value = usd.format(values[index]);
    graph.style.setProperty("--x", (index / (days - 1) * 100) + "%");
    graph.style.setProperty("--y", (ys[index] / height * 100) + "%");
    graph.setAttribute("aria-valuenow", index + 1);
    graph.setAttribute("aria-valuetext", dates[index] + ": " + value);
    tip.hidden = guide.hidden = !active;
    if (active) tip.innerHTML = `<span>${dates[index]}</span><strong>${value}</strong>`;
  }
  graph.onpointerdown = graph.onpointermove = (event) => {
    const box = graph.getBoundingClientRect();
    show(Math.round((event.clientX - box.left) / box.width * (days - 1)));
  };
  graph.onpointerleave = graph.onblur = () => show(days - 1, false);
  graph.onkeydown = (event) => {
    const target = {ArrowLeft: index - 1, ArrowDown: index - 1, ArrowRight: index + 1, ArrowUp: index + 1, Home: 0, End: days - 1}[event.key];
    if (typeof target !== "number") return;
    event.preventDefault();
    show(target);
  };
  show(days - 1, false);
}

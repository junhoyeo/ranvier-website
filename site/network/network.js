// SPDX-License-Identifier: AGPL-3.0-or-later
// /network/ page behavior: the ASCII field behind the hero, the mandate simulator, the sticky
// call-to-action bar, and the mobile menu. Nothing here connects a wallet or moves funds.

// ---------------------------------------------------------------- ASCII field
// A slow interference pattern drawn with characters, in the spirit of an oscilloscope. It renders
// one frame when the user prefers reduced motion and pauses while the hero is off screen.
(() => {
  const canvas = document.getElementById("ascii-field");
  if (!canvas) return;
  // The ripples spread from the glass rings, wherever the centered layout puts them.
  const anchor = document.getElementById("hero-rings")?.parentElement;
  const context = canvas.getContext("2d");
  const ramp = " .:-=+*#%@";
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let cell = 14;
  let columns = 0;
  let rows = 0;
  let visible = true;
  let frame = 0;
  let centerX = 0;
  let centerY = 0;
  let span = 1;

  function resize() {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const box = canvas.getBoundingClientRect();
    cell = box.width < 640 ? 13 : 15;
    canvas.width = Math.round(box.width * ratio);
    canvas.height = Math.round(box.height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.font = `${cell}px Code, ui-monospace, monospace`;
    context.textBaseline = "top";
    columns = Math.ceil(box.width / (cell * 0.62));
    rows = Math.ceil(box.height / cell);
    // Use the stationary frame's short side so the ripple crests just beyond the wide orbits.
    const rings = anchor?.getBoundingClientRect();
    span = Math.max(rings?.height || box.width / 3, 1);
    centerX = rings ? rings.left - box.left + rings.width / 2 : box.width / 2;
    centerY = rings ? rings.top - box.top + rings.height / 2 : box.height * 0.7;
  }

  function draw(time) {
    const t = time / 1000;
    const { width, height } = canvas.getBoundingClientRect();
    context.clearRect(0, 0, width, height);
    const step = cell * 0.62;
    for (let y = 0; y < rows; y++) {
      // Rows are squashed, so the ripples lie on a floor seen at a low angle around the rings.
      const dy = (((y + 0.5) * cell - centerY) / span) * 2.4;
      for (let x = 0; x < columns; x++) {
        const dx = ((x + 0.5) * step - centerX) / span;
        // Rings travel outward from the glass object, brightest in a band just outside it, with a slow
        // diagonal swell so the pattern never repeats exactly.
        const r = Math.sqrt(dx * dx + dy * dy);
        const wave = Math.sin(r * 15 - t * 1.3) * 0.6 + Math.sin(dx * 4.5 + dy * 2.5 + t * 0.5) * 0.4;
        const band = Math.exp(-(((r - 0.85) / 0.5) ** 2));
        const level = (wave * 0.5 + 0.5) * band;
        if (level < 0.14) continue;
        const index = Math.min(ramp.length - 1, Math.floor(level * ramp.length));
        // Only the crest of each ring turns signal orange, so the color reads as a spark, not a band.
        const hot = level > 0.93;
        context.fillStyle = hot ? "rgba(255, 138, 92, 0.85)" : `rgba(185, 200, 255, ${0.16 + level * 0.42})`;
        context.fillText(ramp[index], x * step, y * cell);
      }
    }
  }

  let last = 0;
  function loop(time) {
    // The wave moves slowly, so 30 frames a second looks the same and halves the drawing work.
    if (visible && time - last >= 33) {
      last = time;
      draw(time);
    }
    frame = requestAnimationFrame(loop);
  }

  resize();
  addEventListener("resize", () => {
    resize();
    if (still) draw(0);
  });
  if (still) {
    // CSS cannot stop SMIL, so pause the dot that travels along the hero arc here.
    document.getElementById("hero-arc")?.pauseAnimations();
    document.fonts.ready.then(() => {
      resize();
      draw(0);
    });
    return;
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
  }).observe(canvas);
  document.fonts.ready.then(() => {
    resize();
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(loop);
  });
})();

// ------------------------------------------------------------- ASCII Ranvier mark
// The mark from ranvier.svg, rasterized into characters for the blue band. Static text, drawn once.
(() => {
  const target = document.getElementById("ascii-mark");
  if (!target) return;
  const shapes = [
    [[22, 0], [93, 0], [80, 22], [9, 22]],
    [[5, 30], [76, 30], [62, 52], [37, 52], [21, 78], [-24, 78]],
    [[44, 58], [72, 58], [84, 78], [56, 78]],
  ];
  const inside = (x, y, points) => {
    let hit = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, yi] = points[i];
      const [xj, yj] = points[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  const columns = 150;
  const rows = 64;
  const lines = [];
  for (let row = 0; row < rows; row++) {
    let line = "";
    for (let column = 0; column < columns; column++) {
      // Map the grid onto the mark's box (-24..93 by 0..78) with a margin, characters being taller than wide.
      const x = -44 + (column / columns) * 157;
      const y = -9 + (row / rows) * 96;
      const shape = shapes.findIndex((points) => inside(x, y, points));
      if (shape === 2) line += "#";
      else if (shape >= 0) line += (row + column) % 7 === 0 ? "+" : ":";
      else line += (row * 31 + column * 17) % 53 === 0 ? "." : " ";
    }
    lines.push(line.trimEnd());
  }
  target.textContent = lines.join("\n");
})();

// ------------------------------------------------------------ mandate simulator
// The same four checks the Autopilot vault makes, run locally on the signed terms.
(() => {
  const form = document.getElementById("mandate-form");
  if (!form) return;
  const log = document.getElementById("vault-log");
  const chip = document.getElementById("verdict-chip");
  const title = document.getElementById("verdict-title");
  const detail = document.getElementById("verdict-detail");
  const attempts = {
    buy: { amount: 80, slippage: null, outbound: false, label: "swap 80 tUSDC → tBTC" },
    big: { amount: 250, slippage: null, outbound: false, label: "swap 250 tUSDC → tBTC" },
    slip: { amount: 80, slippage: 3, outbound: false, label: "swap 80 tUSDC, 3% slip" },
    drain: { amount: 80, slippage: null, outbound: true, label: "send 80 tUSDC → agent" },
  };
  const pad = (text, width) => String(text).padEnd(width, " ");
  const format = (value) => Number(value).toLocaleString("en-US", { maximumFractionDigits: 2 });

  function evaluate() {
    const data = new FormData(form);
    const budget = Number(data.get("budget"));
    const cap = Number(data.get("cap"));
    const maxSlip = Number(data.get("slippage"));
    const hours = Number(data.get("hours"));
    const attempt = attempts[data.get("attempt")];
    const slip = attempt.slippage ?? Math.min(maxSlip, 0.3);
    const checks = [];
    let code = "OK";

    checks.push(["mandate", `signed, ${hours}h`, true]);
    if (attempt.outbound) {
      checks.push(["destination", "outside vault", false]);
      code = "E_OUTBOUND_TRANSFER";
    } else {
      checks.push(["destination", "vault only", true]);
      const capOk = attempt.amount <= cap;
      checks.push(["order size", `${format(attempt.amount)} ≤ ${format(cap)}`, capOk]);
      if (!capOk) code = "E_TRADE_CAP";
      const budgetOk = attempt.amount <= budget;
      if (code === "OK") {
        checks.push(["budget left", `${format(attempt.amount)} ≤ ${format(budget)}`, budgetOk]);
        if (!budgetOk) code = "E_BUDGET_EXHAUSTED";
      }
      if (code === "OK") {
        const slipOk = slip <= maxSlip;
        checks.push(["slippage", `${format(slip)}% ≤ ${format(maxSlip)}%`, slipOk]);
        if (!slipOk) code = "E_SLIPPAGE";
      }
    }

    // Narrow screens fold the pass/fail column into the value, so each check still fits on one line.
    const wide = matchMedia("(min-width: 30rem)").matches;
    const lines = [`> ${attempt.label}`, ""];
    for (const [name, value, ok] of checks)
      lines.push(wide ? `${pad(name, 15)}${pad(value, 21)}${ok ? "pass" : "FAIL"}` : `${pad(name, 13)}${ok ? value : "FAIL " + value}`);
    lines.push("");
    const key = wide ? 15 : 13;
    lines.push(code === "OK" ? `${pad("status", key)}committed` : `${pad("abort", key)}${code}`);
    lines.push(`${pad("balance", key)}${code === "OK" ? "updated" : "unchanged"}`);
    log.textContent = lines.join("\n");

    const allowed = code === "OK";
    chip.textContent = allowed ? "Allowed" : "Blocked";
    chip.toggleAttribute("data-blocked", !allowed);
    const messages = {
      OK: ["Within your limit", "The vault accepts the order and records the swap."],
      E_TRADE_CAP: ["Order blocked", `The order is ${format(attempt.amount - cap)} tUSDC over your limit per trade. No funds moved.`],
      E_BUDGET_EXHAUSTED: ["Order blocked", "The order is larger than the budget you signed. No funds moved."],
      E_SLIPPAGE: ["Order blocked", "The minimum output is below your signed slippage limit. No funds moved."],
      E_OUTBOUND_TRANSFER: ["Transfer blocked", "External transfers are disabled. The agent can trade but cannot send funds out."],
    };
    [title.textContent, detail.textContent] = messages[code];
  }

  form.addEventListener("input", evaluate);
  form.addEventListener("change", evaluate);
  form.addEventListener("submit", (event) => event.preventDefault());
  matchMedia("(min-width: 30rem)").addEventListener("change", evaluate);
  evaluate();
})();

// ------------------------------------------------------------- sticky CTA bar
(() => {
  const bar = document.getElementById("cta-bar");
  const hero = document.querySelector("main > section");
  const footer = document.querySelector("footer");
  if (!bar || !hero || !footer) return;
  let pastHero = false;
  let atFooter = false;
  const update = () => bar.toggleAttribute("data-shown", pastHero && !atFooter);
  new IntersectionObserver(([entry]) => {
    pastHero = !entry.isIntersecting;
    update();
  }).observe(hero);
  new IntersectionObserver(([entry]) => {
    atFooter = entry.isIntersecting;
    update();
  }).observe(footer);
})();

// ---------------------------------------------------------------- mobile menu
(() => {
  const menu = document.getElementById("mobile-menu");
  const open = document.getElementById("menu-open");
  const close = document.getElementById("menu-close");
  if (!menu || !open || !close) return;
  open.addEventListener("click", () => {
    menu.showModal();
    open.setAttribute("aria-expanded", "true");
  });
  const shut = () => {
    menu.close();
    open.setAttribute("aria-expanded", "false");
  };
  close.addEventListener("click", shut);
  menu.addEventListener("click", (event) => {
    if (event.target.closest("a")) shut();
  });
  menu.addEventListener("close", () => open.setAttribute("aria-expanded", "false"));
})();

// SPDX-License-Identifier: AGPL-3.0-or-later
// Enhancements for index.html. The page reads completely without this script: every value is printed
// in the markup, and the ticker, charts, and roadmap only gain motion and hover details here.
(() => {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

  // Ticker: copy the figures once so the loop is seamless, and offer a pause button.
  const marquee = document.querySelector("[data-marquee]");
  if (marquee) {
    const list = marquee.querySelector("ul:not([data-marquee-copy])");
    const copy = marquee.querySelector("[data-marquee-copy]");
    const toggle = marquee.querySelector("[data-marquee-toggle]");
    copy.replaceChildren(...[...list.children].map((item) => item.cloneNode(true)));
    const sync = () => {
      copy.hidden = reduce.matches;
      toggle.hidden = reduce.matches;
    };
    sync();
    reduce.addEventListener("change", sync);
    toggle.addEventListener("click", () => {
      const paused = toggle.getAttribute("aria-pressed") !== "true";
      toggle.setAttribute("aria-pressed", String(paused));
      marquee.toggleAttribute("data-paused", paused);
    });
  }

  // Bars grow once, when their chart scrolls into view.
  const reveals = document.querySelectorAll("[data-reveal]");
  if ("IntersectionObserver" in window && !reduce.matches) {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.setAttribute("data-revealed", "");
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -10% 0px" },
    );
    reveals.forEach((chart) => observer.observe(chart));
  } else {
    reveals.forEach((chart) => chart.setAttribute("data-revealed", ""));
  }

  // One tooltip for every bar. Values come from data attributes and are set with textContent.
  const tip = document.getElementById("chart-tip");
  const tipValue = tip.querySelector("[data-tip-value]");
  const tipNote = tip.querySelector("[data-tip-note]");
  let tipOwner = null;
  const placeTip = (x, y) => {
    const pad = 12;
    const { width, height } = tip.getBoundingClientRect();
    const left = Math.max(pad, Math.min(x + pad, window.innerWidth - width - pad));
    const top = y - height - pad < pad ? y + pad : y - height - pad;
    tip.style.setProperty("--tip-x", `${Math.round(left)}px`);
    tip.style.setProperty("--tip-y", `${Math.round(top)}px`);
  };
  const showTip = (row, x, y) => {
    tipOwner = row;
    tipValue.textContent = row.dataset.value;
    tipNote.textContent = row.dataset.note;
    tip.hidden = false;
    placeTip(x, y);
  };
  const hideTip = () => {
    tipOwner = null;
    tip.hidden = true;
  };
  for (const row of document.querySelectorAll("[data-tip]")) {
    row.addEventListener("pointermove", (event) => {
      if (event.pointerType === "mouse") showTip(row, event.clientX, event.clientY);
    });
    row.addEventListener("pointerleave", (event) => {
      if (event.pointerType === "mouse" && document.activeElement !== row) hideTip();
    });
    row.addEventListener("focus", () => {
      const box = row.getBoundingClientRect();
      showTip(row, box.left + box.width / 2, box.top);
    });
    row.addEventListener("blur", hideTip);
  }
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hideTip();
  });
  window.addEventListener(
    "scroll",
    () => {
      if (tipOwner && document.activeElement !== tipOwner) hideTip();
    },
    { passive: true },
  );

  // Utility curve: a crosshair follows the pointer, and the arrow keys step through latency.
  const figure = document.querySelector("[data-utility]");
  if (figure) {
    const plot = figure.querySelector("[data-plot]");
    const cross = figure.querySelector("[data-cross]");
    const dot = figure.querySelector("[data-dot]");
    const readout = figure.querySelector("[data-readout]");
    const live = figure.querySelector("[data-live]");
    const resting = readout.textContent;
    const TAU = 250;
    const DEADLINE = 2000;
    const MAX = 2400;
    const format = new Intl.NumberFormat("en-US");
    let latency = TAU;
    const utility = (ms) => (ms <= DEADLINE ? TAU / (TAU + ms) : 0);
    const describe = (ms) =>
      ms <= DEADLINE
        ? `L = ${format.format(ms)} ms gives u = ${Number(utility(ms).toFixed(3))}`
        : `L = ${format.format(ms)} ms is past the deadline, so u = 0`;
    const draw = (ms) => {
      latency = Math.min(MAX, Math.max(0, Math.round(ms / 10) * 10));
      plot.style.setProperty("--cross-x", `${(latency / MAX) * 100}%`);
      plot.style.setProperty("--cross-y", `${(1 - utility(latency)) * 100}%`);
      cross.hidden = false;
      dot.hidden = false;
      readout.textContent = describe(latency);
    };
    const rest = () => {
      cross.hidden = true;
      dot.hidden = true;
      readout.textContent = resting;
    };
    plot.addEventListener("pointermove", (event) => {
      const box = plot.getBoundingClientRect();
      draw(((event.clientX - box.left) / box.width) * MAX);
    });
    plot.addEventListener("pointerleave", () => {
      if (document.activeElement !== plot) rest();
    });
    plot.addEventListener("focus", () => draw(latency));
    plot.addEventListener("blur", rest);
    plot.addEventListener("keydown", (event) => {
      const step = event.shiftKey ? 250 : 50;
      const targets = { ArrowRight: latency + step, ArrowUp: latency + step, ArrowLeft: latency - step, ArrowDown: latency - step, Home: 0, End: MAX };
      if (!(event.key in targets)) return;
      event.preventDefault();
      draw(targets[event.key]);
      live.textContent = describe(latency);
    });
  }

  // Roadmap: previous and next buttons for the horizontal list.
  const scroller = document.querySelector("[data-scroller]");
  const controls = document.querySelector("[data-scroll-controls]");
  if (scroller && controls) {
    const [previous, next] = controls.querySelectorAll("[data-scroll]");
    const update = () => {
      const end = scroller.scrollWidth - scroller.clientWidth;
      controls.hidden = end <= 1;
      previous.disabled = scroller.scrollLeft <= 1;
      next.disabled = scroller.scrollLeft >= end - 1;
    };
    controls.addEventListener("click", (event) => {
      const button = event.target.closest("[data-scroll]");
      if (!button) return;
      const card = scroller.firstElementChild;
      const gap = parseFloat(getComputedStyle(scroller).columnGap) || 0;
      scroller.scrollBy({ left: Number(button.dataset.scroll) * (card.offsetWidth + gap), behavior: reduce.matches ? "auto" : "smooth" });
    });
    scroller.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    update();
  }

  // Mobile menu: close after choosing a section.
  const menu = document.getElementById("mobile-menu");
  menu?.addEventListener("click", (event) => {
    if (event.target.closest("a")) menu.hidePopover();
  });
})();

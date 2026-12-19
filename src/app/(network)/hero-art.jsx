// SPDX-License-Identifier: AGPL-3.0-or-later
"use client";

import { useEffect, useRef } from "react";

// Keep the drawing surface and the orbit in the same coordinate system when fonts or breakpoints change.
function animateField(canvas, anchor, arc) {
  const context = canvas.getContext("2d");
  if (!context) return;

  const ramp = " .:-=+*#%@";
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let active = true;
  let visible = false;
  let frame = 0;
  let last = 0;
  let width, height, cell, columns, rows, centerX, centerY, span;

  function resize() {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const box = canvas.getBoundingClientRect();
    width = box.width;
    height = box.height;
    cell = width < 640 ? 13 : 15;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.font = `${cell}px Code, ui-monospace, monospace`;
    context.textBaseline = "top";
    columns = Math.ceil(width / (cell * 0.62));
    rows = Math.ceil(height / cell);
    // Use the stationary frame's short side so the ripple crests just beyond the wide orbits.
    const rings = anchor.getBoundingClientRect();
    span = Math.max(rings.height, 1);
    centerX = rings.left - box.left + rings.width / 2;
    centerY = rings.top - box.top + rings.height / 2;
    if (reducedMotion.matches) draw(0);
  }

  function draw(time) {
    const t = time / 1000;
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

  function loop(time) {
    if (time - last >= 33) {
      last = time;
      draw(time);
    }
    frame = requestAnimationFrame(loop);
  }

  function updateMotion() {
    cancelAnimationFrame(frame);
    // SMIL animation is independent of CSS motion preferences.
    if (!visible || reducedMotion.matches) {
      arc.pauseAnimations();
      if (visible) draw(0);
    } else {
      arc.unpauseAnimations();
      frame = requestAnimationFrame(loop);
    }
  }

  const viewport = new IntersectionObserver(([entry]) => {
    if (!active) return;
    visible = entry.isIntersecting;
    updateMotion();
  });
  const dimensions = new ResizeObserver(resize);
  resize();
  updateMotion();
  viewport.observe(canvas);
  dimensions.observe(canvas);
  dimensions.observe(anchor);
  reducedMotion.addEventListener("change", updateMotion);
  document.fonts.ready.then(() => {
    if (active) resize();
  });

  return () => {
    active = false;
    cancelAnimationFrame(frame);
    dimensions.disconnect();
    viewport.disconnect();
    reducedMotion.removeEventListener("change", updateMotion);
    arc.unpauseAnimations();
  };
}

export function HeroArt({ children }) {
  const field = useRef(null);
  const anchor = useRef(null);
  const arc = useRef(null);

  useEffect(() => animateField(field.current, anchor.current, arc.current), []);

  return (
    <>
      <canvas
        ref={field}
        id="ascii-field"
        className="absolute inset-0 size-full [mask-image:linear-gradient(to_bottom,transparent_32%,black_72%)]"
        aria-hidden="true"
      />
      <div className="relative mx-auto max-w-6xl pt-28 pb-10 sm:pt-32 sm:pb-14 short-screen:pt-26">
        {children}
        <div ref={anchor} className="relative mx-auto mt-8 sm:mt-6 short-screen:mt-4 short-screen:max-w-[125svh]">
          <div className="absolute inset-x-[23%] inset-y-[16%] rounded-full bg-[#3a4dff]/35 blur-3xl" aria-hidden="true"></div>
          <svg ref={arc} id="hero-arc" viewBox="0 0 400 200" className="absolute inset-0 size-full" aria-hidden="true">
            <g transform="rotate(-6 200 100)">
              <path id="signal-path" d="M4 100a196 55 0 1 0 392 0a196 55 0 1 0-392 0" className="fill-none stroke-white/20" strokeWidth="0.4" />
              <circle r="2.1" className="fill-signal">
                <animateMotion dur="14s" repeatCount="indefinite"><mpath href="#signal-path" /></animateMotion>
              </circle>
            </g>
          </svg>
          <img
            id="hero-rings"
            src="/assets/3d/glass-vector-1600.webp"
            srcSet="/assets/3d/glass-vector-1024.webp 1024w, /assets/3d/glass-vector-1600.webp 1600w, /assets/3d/glass-vector-2560.webp 2560w"
            sizes="(min-width: 64rem) and (max-height: 58rem) min(100vw, 125svh, 72rem), min(100vw, 72rem)"
            width="2560"
            height="1280"
            alt=""
            fetchPriority="high"
            className="relative w-full motion-safe:animate-drift"
          />
        </div>
      </div>
    </>
  );
}

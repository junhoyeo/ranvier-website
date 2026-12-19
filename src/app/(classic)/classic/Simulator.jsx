// SPDX-License-Identifier: AGPL-3.0-or-later
"use client";

import { useState } from "react";

const limits = [50, 100, 250];
const minOrder = 25;
const maxOrder = 500;
const percent = (value) => (100 * (value - minOrder)) / (maxOrder - minOrder) + "%";
const angle = (index) => (index - 1) * 105;

const ticks = Array.from({ length: 121 }, (_, index) => {
  const tick = index - 60;
  const major = tick % 10 === 0;
  return (
    <line
      key={tick}
      x1="250"
      x2="250"
      y1="70"
      y2={major ? 93 : tick % 5 === 0 ? 86 : 80}
      strokeWidth={major ? 2.4 : 1.25}
      transform={`rotate(${tick * 2.625} 250 250)`}
    />
  );
});

const labels = limits.map((limit, index) => {
  const radians = (angle(index) * Math.PI) / 180;
  return (
    <text key={limit} x={250 + 132 * Math.sin(radians)} y={256 - 132 * Math.cos(radians)}>
      {limit}
    </text>
  );
});

function Dial({ index, setIndex, amount, allowed }) {
  const limit = limits[index];

  function point(event) {
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left - box.width / 2;
    const y = event.clientY - box.top - box.height / 2;
    if (Math.hypot(x, y) < box.width * 0.12) return;
    const degrees = (Math.atan2(x, -y) * 180) / Math.PI;
    if (Math.abs(degrees) < 165) setIndex(1 + Math.round(Math.max(-105, Math.min(105, degrees)) / 105));
  }

  function startDrag(event) {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    point(event);
  }

  return (
    <div className="instrument">
      <div className="dial" id="dial">
        <img
          className="core"
          src="/assets/3d/dial.webp"
          width="1240"
          height="1240"
          alt=""
          fetchPriority="high"
        />
        <svg viewBox="0 0 500 500" className="face" aria-hidden="true">
          <g id="ticks">
            {ticks}
            {labels}
          </g>
          <g id="needle" style={{ transform: `rotate(${angle(index)}deg)` }}>
            <path d="M246 69h8l-1 34-3 8-3-8z" fill="#ff6425" />
          </g>
          <text x="250" y="183" className="dial-label">
            TRADE LIMIT
          </text>
          <text x="250" y="285" id="readout">
            {limit}
          </text>
          <text x="250" y="327" className="dial-unit">
            tUSDC
          </text>
          <g transform="translate(237 379) scale(.38)" fill="#e7e7e4">
            <path d="M22 0H93L80 22H9ZM5 30H76L62 52H37L21 78H-24Z" />
            <path d="M44 58H72L84 78H56Z" fill="#ff682e" />
          </g>
        </svg>
        <input
          type="range"
          id="dial-control"
          min="0"
          max={limits.length - 1}
          value={index}
          aria-label="Simulated limit per trade"
          aria-valuetext={`${limit} tUSDC`}
          onInput={(event) => setIndex(event.currentTarget.valueAsNumber)}
          onPointerDown={startDrag}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) point(event);
          }}
        />
      </div>
      <div className="dial-caption">
        <button
          type="button"
          id="less"
          aria-label="Lower trade limit"
          disabled={index === 0}
          onClick={() => setIndex(index - 1)}
        >
          −
        </button>
        <span className="dial-status" aria-live="polite">
          <span id="dial-order">{amount} tUSDC test order</span>
          <strong id="dial-verdict" className={allowed ? "ok" : undefined}>
            {allowed ? "Allowed" : "Blocked"}
          </strong>
        </span>
        <button
          type="button"
          id="more"
          aria-label="Raise trade limit"
          disabled={index === limits.length - 1}
          onClick={() => setIndex(index + 1)}
        >
          +
        </button>
      </div>
    </div>
  );
}

export default function Simulator() {
  const [index, setIndex] = useState(1);
  const [amount, setAmount] = useState(150);
  const limit = limits[index];
  const allowed = amount <= limit;

  return (
    <>
      <section className="hero wrap" aria-labelledby="headline">
        <div className="intro">
          <h1 id="headline">Autopilot</h1>
          <p>
            Let your agent buy on a schedule. Sign a limit for each trade and keep your private key in your
            wallet.
          </p>
          <div className="buttons">
            <a className="button primary" href="/app/">
              Try the demo <span aria-hidden="true">↗</span>
            </a>
            <a className="muted" href="#playground">
              Test an order <span aria-hidden="true">↓</span>
            </a>
          </div>
        </div>
        <Dial index={index} setIndex={setIndex} amount={amount} allowed={allowed} />
      </section>
      <section id="playground" className="playground" aria-labelledby="problem">
        <div className="wrap">
          <div className="section-line" id="how">
            <span id="demo">Autopilot simulator</span>
            <span>tUSDC / tBTC</span>
          </div>
          <form
            id="trial"
            className="testbench"
            style={{ "--limit": percent(limit) }}
            onSubmit={(event) => event.preventDefault()}
          >
            <div className="controls">
              <fieldset className="limits">
                <legend>Your limit per trade</legend>
                <div className="limit-options">
                  {limits.map((value, i) => (
                    <label key={value}>
                      <input
                        name="limit"
                        type="radio"
                        value={value}
                        checked={index === i}
                        onChange={() => setIndex(i)}
                      />
                      {value} tUSDC
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="amount" htmlFor="size">
                Agent order{" "}
                <output htmlFor="size" id="size-value">
                  {amount} tUSDC
                </output>
              </label>
              <input
                id="size"
                type="range"
                min={minOrder}
                max={maxOrder}
                step="25"
                value={amount}
                aria-valuetext={`${amount} tUSDC`}
                style={{ "--pos": percent(amount) }}
                onInput={(event) => setAmount(event.currentTarget.valueAsNumber)}
              />
              <div className="scale" aria-hidden="true">
                <span>{minOrder}</span>
                <span id="cap">{limit} limit</span>
                <span>{maxOrder}</span>
              </div>
            </div>
            <div className={allowed ? "verdict ok" : "verdict"} id="outcome">
              <h2 id="problem" aria-live="polite">
                <span id="decision">{allowed ? "Within your limit" : "Order blocked"}</span>
              </h2>
              <p id="detail">
                {allowed
                  ? `The ${amount} tUSDC order fits your ${limit} tUSDC limit.`
                  : `${amount - limit} tUSDC over your limit. No funds moved.`}
              </p>
              <a className="textlink" href="/app/#funded">
                See a recorded trade <span aria-hidden="true">↗</span>
              </a>
            </div>
          </form>
        </div>
      </section>
    </>
  );
}

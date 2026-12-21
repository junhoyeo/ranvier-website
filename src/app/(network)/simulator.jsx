// SPDX-License-Identifier: AGPL-3.0-or-later
"use client";

import { useEffect, useRef, useState } from "react";
import { attempts, evaluateMandate, formatLog } from "./mandate";

const initialTerms = { budget: "1000", cap: "100", slippage: "0.5", hours: "24", attempt: "buy" };

function Term({ name, label, unit, min = 1, max = 20000, step = 1 }) {
  return (
    <label className="grid gap-y-2">
      <span className="text-base font-medium sm:text-sm">{label}</span>
      <span className="flex items-center rounded-lg bg-white px-3 py-2.5 ring-1 ring-zinc-950/15 focus-within:ring-2 focus-within:ring-signal sm:py-2">
        <input
          name={name}
          type="number"
          min={min}
          max={max}
          step={step}
          defaultValue={initialTerms[name]}
          required
          className="no-spin w-full min-w-0 bg-transparent text-lg tabular-nums outline-none sm:text-base"
        />
        <span className="shrink-0 font-mono text-sm text-zinc-500">{unit}</span>
      </span>
    </label>
  );
}

function VaultLog({ verdict }) {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const media = matchMedia("(min-width: 30rem)");
    const update = () => setWide(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const allowed = verdict.code === "OK";
  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-2xl bg-navy-950 text-white ring-1 ring-navy-950">
      <div className="flex items-center justify-between gap-x-4 border-b border-white/10 px-6 py-4 sm:px-8">
        <p className="font-mono text-sm tracking-wide text-white/60 uppercase">Vault log</p>
        <p
          id="verdict-chip"
          data-blocked={allowed ? undefined : ""}
          className="rounded-full bg-emerald-400/15 px-2.5 py-1 font-mono text-sm text-emerald-300 data-blocked:bg-signal/15 data-blocked:text-signal-soft"
        >
          {allowed ? "Allowed" : "Blocked"}
        </p>
      </div>
      <pre id="vault-log" className="min-w-0 flex-1 overflow-x-auto whitespace-pre-wrap break-words px-5 py-6 font-mono text-sm/6 text-white/80 sm:px-8">
        {formatLog(verdict, wide)}
      </pre>
      <div className="border-t border-white/10 px-6 py-5 sm:px-8" aria-live="polite" aria-atomic="true">
        <p id="verdict-title" className="text-2xl font-light tracking-tight">{verdict.title}</p>
        <p id="verdict-detail" className="mt-2 text-base text-pretty text-white/65 sm:text-sm">{verdict.detail}</p>
      </div>
    </div>
  );
}

export function Simulator() {
  const form = useRef(null);
  const [terms, setTerms] = useState(initialTerms);

  useEffect(() => {
    const element = form.current;
    // Native change also covers radio changes that do not come from a click.
    function update({ target }) {
      const { name, value } = target;
      setTerms((previous) => previous[name] === value ? previous : { ...previous, [name]: value });
    }
    element.addEventListener("input", update);
    element.addEventListener("change", update);
    return () => {
      element.removeEventListener("input", update);
      element.removeEventListener("change", update);
    };
  }, []);

  return (
    <div className="mt-14 grid gap-x-12 gap-y-10 lg:grid-cols-2">
      <form
        id="mandate-form"
        ref={form}
        onSubmit={(event) => event.preventDefault()}
        className="rounded-2xl bg-white p-6 ring-1 ring-zinc-950/10 sm:p-8"
      >
        <div className="flex items-center justify-between gap-x-4">
          <p className="font-mono text-sm tracking-wide text-zinc-500 uppercase">Mandate</p>
          <p className="font-mono text-sm text-zinc-500">EIP-712</p>
        </div>
        <div className="mt-6 grid gap-x-6 gap-y-5 sm:grid-cols-2">
          <Term name="budget" label="Budget" unit="tUSDC" />
          <Term name="cap" label="Limit per trade" unit="tUSDC" />
          <Term name="slippage" label="Max slippage" unit="%" min={0} max={5} step={0.01} />
          <Term name="hours" label="Expires after" unit="hours" max={168} />
        </div>
        <fieldset className="mt-8">
          <legend className="text-base font-medium sm:text-sm">The agent tries to</legend>
          <div className="mt-3 grid gap-2 sm:grid-cols-2" id="attempts">
            {Object.entries(attempts).map(([key, { action }]) => (
              <label
                key={key}
                className="flex cursor-pointer items-start gap-x-3 rounded-lg p-3 ring-1 ring-zinc-950/10 has-checked:bg-zinc-950 has-checked:text-white has-checked:ring-zinc-950"
              >
                <input type="radio" name="attempt" value={key} defaultChecked={key === initialTerms.attempt} className="mt-1 shrink-0 accent-signal" />
                <span className="text-base sm:text-sm">{action}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </form>
      <VaultLog verdict={evaluateMandate(terms)} />
    </div>
  );
}

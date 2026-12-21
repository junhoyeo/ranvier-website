// SPDX-License-Identifier: AGPL-3.0-or-later
// Local simulation. It persists only compact, replayable demo receipts in this tab.
import { btcUnits, DEMO_PRICE } from "./plan.js";

const STORAGE_KEY = "ranvier.demo.v1";
const MAX_SAVED_BYTES = 96_000;
const MAX_EVENTS = 240;
const QUOTE_TTL_SECONDS = 30;

function browserStorage() {
  try {
    return globalThis.sessionStorage || null;
  } catch {
    return null;
  }
}

export function createVault({ storage = browserStorage(), now = () => Date.now() } = {}) {
  const state = { events: [] };
  let serial = 0,
    quoteSerial = 0,
    revision = 0,
    schedulePausedOnReload = false;
  let pendingQuote;
  const active = (t = now()) => state.enabled && t < state.expires;
  const snapshot = () => ({ usdc: state.usdc, btc: state.btc, used: state.used, enabled: state.enabled });
  const value = (a) => a.usdc + a.btc * DEMO_PRICE;
  const terms = () => {
    const { budget, cap, slippage, duration, expires, grantId } = state;
    return { budget, cap, slippage, duration, expires, grantId };
  };
  const invalidateQuotes = () => {
    revision++;
    pendingQuote = null;
  };
  function record(type, time, before, data = {}) {
    const row = {
      id: ++serial,
      type,
      time,
      before,
      policy: terms(),
      after: snapshot(),
      ok: true,
      code: "OK",
      amount: 0,
      output: 0,
      slippage: 0,
      ...data,
    };
    state.events.unshift(row);
    return row;
  }
  function valid(p, a) {
    return (
      [p.budget, p.cap, p.duration].every((n) => Number.isInteger(n) && n > 0) &&
      p.cap <= p.budget &&
      p.budget <= a.usdc &&
      p.duration <= 168 &&
      Number.isFinite(p.slippage) &&
      p.slippage >= 0 &&
      p.slippage <= 5 &&
      Math.abs(p.slippage * 100 - Math.round(p.slippage * 100)) < 1e-7
    );
  }
  function grant(p, time = now(), persist = true) {
    if (!valid(p, state) || !Number.isFinite(time)) return null;
    const before = snapshot();
    const { budget, cap, slippage, duration } = p;
    Object.assign(state, {
      budget,
      cap,
      slippage,
      duration,
      expires: time + duration * 3600000,
      enabled: true,
      used: 0,
      grantId: serial + 1,
      targetMet: false,
      automatic: false,
      orderUSDC: cap,
      targetBtc: null,
      intervalSeconds: 10,
      nextRun: null,
    });
    const event = record("grant", time, before);
    if (persist) changed();
    return event;
  }
  function revoke(persist = true, time = now()) {
    const before = snapshot();
    stop(false);
    state.enabled = false;
    const event = record("revoke", time, before);
    if (persist) changed();
    return event;
  }
  function evaluate(type, amount, slip, p, a, time) {
    if (!a.enabled) return "E_CAPABILITY_REVOKED";
    if (time >= p.expires) return "E_MANDATE_EXPIRED";
    if (type === "transfer") return "E_OUTBOUND_TRANSFER";
    if (amount > p.cap) return "E_TRADE_CAP";
    if (slip > p.slippage) return "E_SLIPPAGE";
    if (amount <= 0 || a.used + amount > p.budget || amount > a.usdc) return "E_BUDGET_EXHAUSTED";
    return "OK";
  }
  const nextAmount = () => Math.max(0, Math.min(state.cap, state.budget - state.used, state.usdc));
  function request(type) {
    return {
      amount: type === "limit" ? state.cap * 5 : nextAmount() || state.cap,
      slippage: type === "slip" ? +(state.slippage + 2).toFixed(2) : 0,
    };
  }
  function perform(type, amount, slippage, time = now(), automatic = false, persist = true) {
    if (!["swap", "transfer", "limit", "slip"].includes(type)) return null;
    const before = snapshot(),
      code = evaluate(type, amount, slippage, terms(), before, time),
      ok = code === "OK",
      output = ok ? btcUnits(amount, DEMO_PRICE) / 1e8 : 0;
    if (ok) {
      state.usdc -= amount;
      state.btc = +(state.btc + output).toFixed(8);
      state.used += amount;
    }
    if (state.automatic && (!canSchedule(time) || (automatic && !ok))) stop(false);
    const event = record(type, time, before, { ok, code, amount, output, slippage, automatic });
    if (persist) changed();
    return event;
  }
  function run(type, time = now(), automatic = false) {
    if (!["swap", "transfer", "limit", "slip"].includes(type)) return null;
    const requested = request(type),
      amount = automatic ? Math.min(state.orderUSDC, requested.amount) : requested.amount;
    return perform(type, amount, requested.slippage, time, automatic);
  }
  function canSchedule(time) {
    return (
      active(time) && nextAmount() > 0 && (!state.targetBtc || Math.round(state.btc * 1e8) < state.targetBtc)
    );
  }
  function stop(persist = true) {
    const wasRunning = state.automatic || state.nextRun !== null;
    state.automatic = false;
    state.nextRun = null;
    if (persist && wasRunning) changed();
  }
  function schedule(intervalSeconds, orderUSDC, targetBtc) {
    const time = now();
    if (
      !active(time) ||
      !Number.isInteger(intervalSeconds) ||
      intervalSeconds < 5 ||
      intervalSeconds > 86400 ||
      !Number.isInteger(orderUSDC) ||
      orderUSDC < 1 ||
      orderUSDC > nextAmount() ||
      (targetBtc !== null &&
        (!Number.isSafeInteger(targetBtc) ||
          targetBtc > 36_000_000 ||
          targetBtc <= Math.round(state.btc * 1e8)))
    )
      throw Error("Invalid demo schedule");
    Object.assign(state, {
      automatic: true,
      intervalSeconds,
      orderUSDC,
      targetBtc,
      nextRun: Math.floor(time / 1000) + intervalSeconds,
    });
    changed();
  }
  function tick(time = now()) {
    if (!state.automatic || time < state.nextRun * 1000) return null;
    if (!canSchedule(time)) {
      stop();
      return null;
    }
    state.nextRun = Math.floor(time / 1000) + state.intervalSeconds;
    return run("swap", time, true);
  }
  function quote(amount, time = now()) {
    if (!Number.isSafeInteger(amount) || amount < 1) throw Error("Invalid demo quote");
    const before = snapshot();
    if (evaluate("swap", amount, 0, terms(), before, time) !== "OK")
      throw Error("Demo quote rejected by mandate");
    const output = btcUnits(amount, DEMO_PRICE),
      minOutput = Math.ceil((output * (10000 - Math.round(state.slippage * 100))) / 10000);
    const nonce = `${revision}:${++quoteSerial}:${Math.floor(time)}`;
    const result = {
      amount,
      output,
      minOutput,
      budgetLeft: state.budget - state.used - amount,
      expiresAt: Math.min(Math.floor(time / 1000) + QUOTE_TTL_SECONDS, Math.ceil(state.expires / 1000)),
      nonce,
    };
    pendingQuote = { ...result, revision };
    return { ...result };
  }
  function confirm(quoted, time = now()) {
    if (!quoted || typeof quoted !== "object") throw Error("Invalid demo quote");
    const saved = pendingQuote,
      fields = ["amount", "output", "minOutput", "budgetLeft", "expiresAt", "nonce"],
      same =
        saved &&
        Object.keys(quoted).length === fields.length &&
        fields.every((key) => Object.hasOwn(quoted, key) && saved[key] === quoted[key]);
    if (!same || saved.revision !== revision || Math.floor(time / 1000) >= saved.expiresAt)
      throw Error("Demo quote is stale");
    pendingQuote = null;
    if (evaluate("swap", saved.amount, 0, terms(), snapshot(), time) !== "OK")
      throw Error("Demo quote is stale");
    return perform("swap", saved.amount, 0, time, false);
  }
  function check(e) {
    if (!e || typeof e !== "object") return false;
    const { type, amount, slippage, time, policy: p, before: a, after: b } = e;
    if (!p || !a || !b || !Number.isFinite(time)) return false;
    const unmoved = a.usdc === b.usdc && a.btc === b.btc;
    if (type === "grant")
      return valid(p, a) && p.expires === time + p.duration * 3600000 && unmoved && b.used === 0 && b.enabled;
    if (type === "revoke") return unmoved && b.used === a.used && !b.enabled;
    const code = evaluate(type, amount, slippage, p, a, time);
    if (e.code !== code || e.ok !== (code === "OK") || b.enabled !== a.enabled) return false;
    if (!e.ok) return unmoved && b.used === a.used && !e.output;
    return (
      type === "swap" &&
      slippage === 0 &&
      e.output === btcUnits(amount, DEMO_PRICE) / 1e8 &&
      b.usdc === a.usdc - amount &&
      b.btc === +(a.btc + e.output).toFixed(8) &&
      b.used === a.used + amount
    );
  }
  function save() {
    if (!storage?.setItem) return;
    if (state.events.length > MAX_EVENTS) return clearSaved();
    const saved = {
      version: 1,
      events: [...state.events].reverse(),
      schedule:
        state.automatic || state.targetBtc !== null
          ? { running: state.automatic, intervalSeconds: state.intervalSeconds, orderUSDC: state.orderUSDC, targetBtc: state.targetBtc }
          : null,
    };
    try {
      const encoded = JSON.stringify(saved);
      if (encoded.length > MAX_SAVED_BYTES) storage.removeItem?.(STORAGE_KEY);
      else storage.setItem(STORAGE_KEY, encoded);
    } catch {
      clearSaved();
    }
  }
  function changed() {
    schedulePausedOnReload = false;
    invalidateQuotes();
    save();
  }
  function clearSaved() {
    try {
      storage?.removeItem?.(STORAGE_KEY);
    } catch {
      /* optional storage */
    }
  }
  function seed(time = now()) {
    serial = 0;
    quoteSerial = 0;
    Object.assign(state, { usdc: 20000, btc: 0.06, enabled: false, used: 0, events: [] });
    grant({ budget: 1000, cap: 100, slippage: 0.5, duration: 24 }, time - 10 * 60000, false);
    perform("swap", 100, 0, time - 2 * 60000, false, false);
  }
  function restore() {
    let saved;
    try {
      const raw = storage?.getItem?.(STORAGE_KEY);
      if (!raw || raw.length > MAX_SAVED_BYTES) return false;
      saved = JSON.parse(raw);
    } catch {
      return false;
    }
    try {
      if (
        !saved ||
        saved.version !== 1 ||
        !Array.isArray(saved.events) ||
        !saved.events.length ||
        saved.events.length > MAX_EVENTS
      )
        return false;
      const entries = saved.events,
        first = entries[0];
      if (
        first?.type !== "grant" ||
        first.before?.usdc !== 20000 ||
        first.before?.btc !== 0.06 ||
        first.before?.used !== 0 ||
        first.before?.enabled !== false
      )
        return false;
      serial = 0;
      Object.assign(state, { usdc: 20000, btc: 0.06, enabled: false, used: 0, events: [] });
      for (const event of entries) {
        if (
          !event ||
          typeof event !== "object" ||
          !Number.isSafeInteger(event.time) || event.time <= 0 || event.time > 8.64e15 ||
          !Number.isSafeInteger(event.amount) || event.amount < 0 ||
          !Number.isFinite(event.slippage) || event.slippage < 0 ||
          !event.policy ||
          !event.before ||
          !event.after
        )
          return false;
        let replay;
        if (event.type === "grant") replay = grant(event.policy, event.time, false);
        else if (event.type === "revoke") replay = revoke(false, event.time);
        else if (["swap", "transfer", "limit", "slip"].includes(event.type))
          replay = perform(event.type, event.amount, event.slippage, event.time, !!event.automatic, false);
        else return false;
        if (!replay || JSON.stringify(replay) !== JSON.stringify(event) || !check(replay)) return false;
      }
      if (saved.schedule !== null && saved.schedule !== undefined) {
        const s = saved.schedule;
        if (
          !s ||
          !Number.isInteger(s.intervalSeconds) ||
          s.intervalSeconds < 5 ||
          s.intervalSeconds > 86400 ||
          !Number.isInteger(s.orderUSDC) ||
          s.orderUSDC < 1 ||
          s.orderUSDC > state.cap ||
          (s.targetBtc !== null && (!Number.isSafeInteger(s.targetBtc) || s.targetBtc < 1 || s.targetBtc > 36_000_000))
        )
          return false;
        Object.assign(state, {
          automatic: false,
          intervalSeconds: s.intervalSeconds,
          orderUSDC: s.orderUSDC,
          targetBtc: s.targetBtc,
          targetMet: s.targetBtc !== null && s.targetBtc <= Math.round(state.btc * 1e8),
          nextRun: null,
        });
        schedulePausedOnReload = s.running === true && !state.targetMet && active() && nextAmount() > 0;
      }
      return true;
    } catch {
      return false;
    }
  }
  function reset() {
    clearSaved();
    invalidateQuotes();
    schedulePausedOnReload = false;
    seed();
  }
  if (!restore()) seed();
  return {
    state,
    value,
    grant,
    revoke,
    active,
    nextAmount,
    request,
    run,
    quote,
    confirm,
    check,
    reset,
    schedule,
    stop,
    tick,
    get schedulePausedOnReload() {
      return schedulePausedOnReload;
    },
  };
}

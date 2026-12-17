// SPDX-License-Identifier: AGPL-3.0-or-later
// Local simulation. A single policy evaluator also powers receipt replay.
export function createVault() {
  const price = 80000;
  const state = { events: [] };
  let serial = 0;
  const active = (t = Date.now()) => state.enabled && t < state.expires;
  const snapshot = () => ({ usdc: state.usdc, btc: state.btc, used: state.used, enabled: state.enabled });
  const value = (a) => a.usdc + a.btc * price;
  const terms = () => {
    const { budget, cap, slippage, duration, expires, grantId } = state;
    return { budget, cap, slippage, duration, expires, grantId };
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
      p.slippage >= 0 &&
      p.slippage <= 5 &&
      Math.abs(p.slippage * 100 - Math.round(p.slippage * 100)) < 1e-7
    );
  }
  function grant(p, time = Date.now()) {
    if (!valid(p, state)) return null;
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
      automatic: false,
      orderUSDC: cap,
      targetBtc: null,
      intervalSeconds: 10,
      nextRun: null,
    });
    return record("grant", time, before);
  }
  function revoke() {
    const before = snapshot();
    stop();
    state.enabled = false;
    return record("revoke", Date.now(), before);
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
  function run(type, time = Date.now(), automatic = false) {
    if (!["swap", "transfer", "limit", "slip"].includes(type)) return null;
    const before = snapshot(),
      requested = request(type);
    const { slippage } = requested;
    const amount = automatic ? Math.min(state.orderUSDC, requested.amount) : requested.amount;
    const code = evaluate(type, amount, slippage, terms(), before, time);
    const ok = code === "OK";
    const output = ok ? amount / price : 0;
    if (ok) {
      state.usdc -= amount;
      state.btc = +(state.btc + output).toFixed(8);
      state.used += amount;
    }
    if (state.automatic && (!canSchedule(time) || (automatic && !ok))) stop();
    return record(type, time, before, { ok, code, amount, output, slippage, automatic });
  }
  function canSchedule(time) {
    return (
      active(time) && nextAmount() > 0 && (!state.targetBtc || Math.round(state.btc * 1e8) < state.targetBtc)
    );
  }
  function stop() {
    state.automatic = false;
    state.nextRun = null;
  }
  function schedule(intervalSeconds, orderUSDC, targetBtc) {
    const now = Date.now();
    if (
      !active(now) ||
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
      nextRun: Math.floor(now / 1000) + intervalSeconds,
    });
  }
  function tick(now = Date.now()) {
    if (!state.automatic || now < state.nextRun * 1000) return null;
    if (!canSchedule(now)) {
      stop();
      return null;
    }
    state.nextRun = Math.floor(now / 1000) + state.intervalSeconds;
    return run("swap", now, true);
  }
  function check(e) {
    const { type, amount, slippage, time, policy: p, before: a, after: b } = e;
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
      e.output === amount / price &&
      b.usdc === a.usdc - amount &&
      b.btc === +(a.btc + e.output).toFixed(8) &&
      b.used === a.used + amount
    );
  }
  function reset() {
    const time = Date.now();
    serial = 0;
    Object.assign(state, { usdc: 20000, btc: 0.06, enabled: false, used: 0, events: [] });
    grant({ budget: 1000, cap: 100, slippage: 0.5, duration: 24 }, time - 10 * 60000);
    run("swap", time - 2 * 60000);
  }
  reset();
  return {
    state,
    value,
    grant,
    revoke,
    active,
    nextAmount,
    request,
    run,
    check,
    reset,
    schedule,
    stop,
    tick,
  };
}

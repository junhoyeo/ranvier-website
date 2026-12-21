// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { createVault } from "../site/app/demo.js";
import { DEMO_PRICE, projectBuys } from "../site/app/plan.js";

function memory() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    get size() {
      return values.size;
    },
  };
}
function clock(ms = 1_800_000_000_000) {
  let time = ms;
  return { now: () => time, add: (n) => (time += n) };
}

test("does not touch storage while creating the in-memory seed", () => {
  const store = memory();
  const vault = createVault({ storage: store, now: () => 1_800_000_000_000 });
  assert.equal(store.size, 0);
  assert.equal(vault.state.usdc, 19_900);
  assert.equal(vault.state.btc, 0.06222222);
  assert.equal(vault.state.used, 100);
});

test("restores validated receipts and pauses an active schedule on reload", () => {
  const store = memory(),
    time = clock();
  const first = createVault({ storage: store, now: time.now });
  first.schedule(10, 50, null);
  const expected = structuredClone(first.state);
  const restored = createVault({ storage: store, now: time.now });
  assert.equal(restored.schedulePausedOnReload, true);
  assert.equal(restored.state.automatic, false);
  assert.equal(restored.state.nextRun, null);
  assert.equal(restored.state.usdc, expected.usdc);
  assert.equal(restored.state.btc, expected.btc);
  assert.equal(restored.state.targetBtc, expected.targetBtc);
  time.add(86_400_000);
  assert.equal(restored.tick(time.now()), null, "a reloaded tab never catches up unseen buys");
});

test("ignores malformed or untrusted persisted content", () => {
  const store = memory();
  store.setItem("ranvier.demo.v1", "{nope");
  assert.equal(createVault({ storage: store }).state.usdc, 19_900);
  store.setItem("ranvier.demo.v1", JSON.stringify({ version: 1, events: [{ type: "swap", before: {} }] }));
  const vault = createVault({ storage: store });
  assert.equal(vault.state.usdc, 19_900);
  assert.equal(vault.state.events.length, 2);

  for (const events of [null, {}, [null], [{ type: "grant", time: Infinity, before: {} }]]) {
    store.setItem("ranvier.demo.v1", JSON.stringify({ version: 1, events }));
    assert.doesNotThrow(() => createVault({ storage: store }));
    assert.equal(createVault({ storage: store }).state.usdc, 19_900);
  }
});

test("quote is mutation-free and confirmation executes exactly the reviewed order", () => {
  const store = memory(),
    time = clock();
  const vault = createVault({ storage: store, now: time.now });
  const before = structuredClone(vault.state);
  const quote = vault.quote(25);
  assert.deepEqual(vault.state, before);
  assert.deepEqual(Object.keys(quote).sort(), [
    "amount",
    "budgetLeft",
    "expiresAt",
    "minOutput",
    "nonce",
    "output",
  ]);
  assert.equal(quote.output, 55_555);
  assert.equal(quote.minOutput, 55_278);
  const event = vault.confirm(quote);
  assert.equal(event.amount, 25);
  assert.equal(event.output, 0.00055555);
  assert.equal(vault.check(event), true);
  assert.throws(() => vault.confirm(quote), /stale/);
});

test("quotes reject invalid amounts and go stale after state changes, expiry, or tampering", () => {
  const time = clock(),
    vault = createVault({ storage: memory(), now: time.now });
  for (const amount of [0, -1, 1.5, 101, 901]) assert.throws(() => vault.quote(amount));
  const changed = vault.quote(10);
  vault.run("swap");
  assert.throws(() => vault.confirm(changed), /stale/);
  const expired = vault.quote(10);
  time.add(31_000);
  assert.throws(() => vault.confirm(expired), /stale/);
  const clean = vault.quote(10);
  assert.throws(() => vault.confirm({ ...clean, amount: 99 }), /stale/);
  const revoked = vault.quote(10);
  vault.revoke();
  assert.throws(() => vault.confirm(revoked), /stale/);
});

test("reset drops prior demo activity without writing a new session value", () => {
  const store = memory(),
    vault = createVault({ storage: store });
  vault.run("swap");
  assert.equal(store.size, 1);
  vault.reset();
  assert.equal(store.size, 0);
  assert.equal(vault.state.usdc, 19_900);
  assert.equal(vault.state.events.length, 2);
});

test("the planner matches actual fills, including a smaller final order", () => {
  const store = memory(), time = clock();
  const v = createVault({ storage: store, now: time.now });
  v.grant({ budget: 61, cap: 25, duration: 24, slippage: 0.5 });
  const plan = projectBuys({ remaining: 61, held: 6222222, order: 25, interval: 3600, price: DEMO_PRICE,
    target: 8000000, expiresAt: v.state.expires / 1000, now: time.now() / 1000 });
  assert.equal(plan.reason, "budget");
  assert.equal(plan.finalOrder, 11);
  v.schedule(3600, 25, 8000000);
  for (let i = 0; i < plan.count; i++) {
    time.add(3600000);
    assert(v.tick().ok);
  }
  const restored = createVault({ storage: store, now: time.now });
  assert.equal(restored.state.used, plan.spend);
  assert.equal(Math.round(restored.state.btc * 1e8), plan.balance);
  assert(!restored.state.automatic);
  assert(!restored.schedulePausedOnReload);
  v.revoke();
  assert.equal(createVault({ storage: store, now: time.now }).state.enabled, false);
});

test("planner excludes expiry itself and stops on the first order reaching the target", () => {
  const plan = { price: DEMO_PRICE, remaining: 900, held: 6125000, order: 25, interval: 60, target: null, now: 100, expiresAt: 280 };
  assert.equal(projectBuys(plan).count, 2);
  assert.equal(projectBuys({ ...plan, target: 6125001 }).count, 1);
  assert.equal(projectBuys({ ...plan, interval: 180 }).count, 0);
});

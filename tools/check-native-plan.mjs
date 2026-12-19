// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test tools/check-native-plan.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { projectNativeBuys } from "../site/app/native-plan.js";

const state = {
  enabled: true, budget: 500, used: 0, daily: 200, dayUsed: 0, dayStartsAt: 0, cap: 100,
  btc: 10000, usdc: 500e6, expiresAt: 172800, market: { price: 100000, priceValid: true },
};
const project = (changes, options = {}, csv = false) => projectNativeBuys({ ...state, ...changes },
  { order: 80, interval: 10, target: null, now: 0, ...options }, csv);

test("daily spending stops the agent immediately, even if the next buy would be tomorrow", () => {
  const plan = project({ dayUsed: 90 }, { now: 86375 }, true);
  assert.equal(plan.reason, "daily");
  assert.equal(plan.spend, 110);
  assert.equal(plan.finalOrder, 30);
  assert.equal(plan.balance, 120000);
  assert.deepEqual(plan.csv.split("\r\n").slice(1), [
    "1,1970-01-01T23:59:45.000Z,80,0.00080000,420,0.00090000,100000",
    "2,1970-01-01T23:59:55.000Z,30,0.00030000,390,0.00120000,100000",
  ]);
});

test("a buy at UTC midnight uses the new day's full limit", () => {
  const plan = project({ dayUsed: 90 }, { now: 86380 });
  assert.equal(plan.reason, "daily");
  assert.equal(plan.count, 4);
  assert.equal(plan.spend, 280);
  assert.equal(plan.last, 86420);
  assert.equal(plan.finalOrder, 40);
  assert.equal(plan.csv, undefined);
});

test("budget, available whole tUSDC and strict expiry independently limit buys", () => {
  const budget = project({ used: 325 });
  assert.equal(budget.reason, "budget");
  assert.equal(budget.finalOrder, 15);
  const cash = project({ usdc: 95_999_999 });
  assert.equal(cash.reason, "funds");
  assert.equal(cash.spend, 95);
  const expiry = project({ expiresAt: 20 });
  assert.equal(expiry.reason, "expiry");
  assert.equal(expiry.count, 1);
  assert.equal(expiry.last, 10);
  assert.equal(project({ expiresAt: 10 }).error, "expiry");
});

test("target is checked against estimated holdings after each full buy", () => {
  const plan = project({ market: { price: 80000, priceValid: true } }, { target: 105000 });
  assert.equal(plan.reason, "target");
  assert.equal(plan.count, 1);
  assert.equal(plan.balance, 110000);
  assert.equal(plan.spend, 80);
  assert.equal(project({}, { target: 10000 }).error, "target");
});

test("invalid orders and oversized or exhausted mandates cannot produce a CSV", () => {
  for (const order of [0, 1.5, 101, NaN]) assert.equal(project({}, { order }, true).error, "order");
  for (const interval of [4, 86401, NaN]) assert.equal(project({}, { interval }).error, "interval");
  assert.equal(project({ budget: 20001 }, {}, true).error, "unavailable");
  assert.equal(project({ dayUsed: 200 }).error, "unavailable");
});

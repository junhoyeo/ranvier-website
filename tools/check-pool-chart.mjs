// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { tokenAmounts, tokenRates } from "../site/app/liquidity-model.js";
import { liquidityBins, priceBounds } from "../site/app/pool-chart.js";

// Move's native-liquidity seed plus a narrower position and two single-sided ranges.
const sqrtPriceX64 = 652190891266639110n;
const price = 80_000;
const ranges = [
  { lower: -73800, upper: -60000, liquidity: "60000000000" },
  { lower: -69000, upper: -63000, liquidity: "4040000000" },
  { lower: -73980, upper: -70020, liquidity: "6400000000" },
  { lower: -66000, upper: -65940, liquidity: "5600000000000" },
];

test("band totals match Q64 position amounts before per-position rounding", () => {
  for (const group of [ranges, ...ranges.map(r => [r])]) {
    const bins = liquidityBins({ price, ranges: group }, 30_000, 180_000, 88);
    let usdc = 0, btc = 0;
    for (const range of group) {
      const amounts = tokenAmounts(tokenRates(range, sqrtPriceX64), range.liquidity, true);
      usdc += Number(amounts.x);
      btc += Number(amounts.y);
    }
    // The editor rounds each deposit up to the nearest atomic unit.
    const sum = key => bins.reduce((total, bin) => total + bin[key], 0);
    assert.ok(Math.abs(sum("usdc") * 1e6 - usdc) <= group.length);
    assert.ok(Math.abs(sum("btc") * 1e8 - btc) <= group.length);
    assert.ok(Math.abs(sum("value") - usdc / 1e6 - price * btc / 1e8) < 0.001 * group.length);
  }
});

test("price clipping and token ordering preserve the same principal", () => {
  const reversed = ranges.map(({ lower, upper, liquidity }) => ({ lower: -upper, upper: -lower, liquidity }));
  const bins = liquidityBins({ price, ranges }, 40_000, 160_000, 64);
  assert.deepEqual(bins, liquidityBins({ price, ranges: reversed, usdcIsX: false }, 40_000, 160_000, 64));
  assert.deepEqual(bins.slice(0, 32), liquidityBins({ price, ranges }, 40_000, price, 32));
  assert.ok(bins.slice(0, 32).every(b => b.btc === 0));
  assert.ok(bins.slice(32).every(b => b.usdc === 0));
  const [min] = priceBounds(ranges[0]);
  assert.ok(liquidityBins({ price, ranges: [ranges[0]] }, min / 2, min, 16).every(b => b.value === 0));
});

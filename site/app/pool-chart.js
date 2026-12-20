// SPDX-License-Identifier: AGPL-3.0-or-later
// Prices are always tUSDC per tBTC, independent of the pool's on-chain ordering.
export function priceBounds({ lower, upper }, usdcIsX = true) {
  const at = tick => 100 * Math.exp((usdcIsX ? -tick : tick) * Math.log1p(0.0001));
  return usdcIsX ? [at(upper), at(lower)] : [at(lower), at(upper)];
}

// Integrate the part of each position inside each log-price band. Below spot
// its principal is tUSDC, above spot tBTC. In human price units both deltas
// scale by sqrt(10^6 * 10^8). This is a visualization, not a settlement quote.
export function liquidityBins(pool, minPrice, maxPrice, count) {
  const spot = Number(pool.price);
  if (!(spot > 0 && minPrice > 0 && maxPrice > minPrice && count > 0)) return [];
  const ranges = (pool.ranges ?? []).map(range => {
    const [min, max] = priceBounds(range, pool.usdcIsX);
    return { min, max, scale: Number(range.liquidity) / 1e7 };
  });
  const edge = i => minPrice * (maxPrice / minPrice) ** (i / count);
  return Array.from({ length: count }, (_, i) => {
    const low = edge(i), high = edge(i + 1);
    let usdc = 0, btc = 0;
    for (const { min, max, scale } of ranges) {
      const lo = Math.max(low, min), hi = Math.min(high, max);
      if (lo >= hi) continue;
      const mid = Math.min(hi, Math.max(lo, spot));
      usdc += scale * (Math.sqrt(mid) - Math.sqrt(lo));
      btc += scale * (1 / Math.sqrt(mid) - 1 / Math.sqrt(hi));
    }
    return { low, high, usdc, btc, value: usdc + btc * spot };
  });
}

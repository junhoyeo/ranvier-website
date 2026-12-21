// SPDX-License-Identifier: AGPL-3.0-or-later
// tUSDC per tBTC. The demo price is a rounded market price from December 2026. The
// single-owner engine, its contracts and its recorded proofs are fixed at 80,000.
export const DEMO_PRICE = 45_000;
export const ENGINE_PRICE = 80_000;

/** tBTC base units bought with a tUSDC amount, rounded down like the pool. */
export const btcUnits = (usdc, price) => Math.floor(usdc * 1e8 / price);

// Preview at a reference price, without writing future events to the ledger.
export function projectBuys({ remaining, held, order, interval, target, expiresAt, now, price }) {
  if (!Number.isSafeInteger(order) || order < 1 || order > remaining ||
      !Number.isSafeInteger(interval) || interval < 5 || interval > 86400 ||
      (target !== null && (!Number.isSafeInteger(target) || target <= held || target > 36_000_000)))
    return null;
  // The scheduler only executes strictly before the mandate expires.
  const slots = Math.max(0, Math.ceil((expiresAt - now) / interval) - 1);
  const budgetOrders = Math.ceil(remaining / order);
  const targetOrders = target === null ? Infinity : Math.ceil((target - held) / btcUnits(order, price));
  const count = Math.min(slots, budgetOrders, targetOrders);
  const spend = Math.min(remaining, order * count);
  const finalOrder = count ? spend - (count - 1) * order : 0;
  const balance = held + Math.max(0, count - 1) * btcUnits(order, price) + btcUnits(finalOrder, price);
  const reached = target !== null && balance >= target;
  const reason = reached ? "target" : spend === remaining ? "budget" : "expiry";
  return {
    count, spend, balance, reason, finalOrder,
    first: count ? now + interval : null,
    last: count ? now + count * interval : null,
  };
}

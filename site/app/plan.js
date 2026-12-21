// SPDX-License-Identifier: AGPL-3.0-or-later
// Preview at the demo reference price, without writing future events to the ledger.
export function projectBuys({ remaining, held, order, interval, target, expiresAt, now }) {
  if (!Number.isSafeInteger(order) || order < 1 || order > remaining ||
      !Number.isSafeInteger(interval) || interval < 5 || interval > 86400 ||
      (target !== null && (!Number.isSafeInteger(target) || target <= held || target > 36_000_000)))
    return null;
  // The scheduler only executes strictly before the mandate expires.
  const slots = Math.max(0, Math.ceil((expiresAt - now) / interval) - 1);
  const budgetOrders = Math.ceil(remaining / order);
  const targetOrders = target === null ? Infinity : Math.ceil((target - held) / (order * 1250));
  const count = Math.min(slots, budgetOrders, targetOrders);
  const spend = Math.min(remaining, order * count);
  const balance = held + spend * 1250;
  const reached = target !== null && balance >= target;
  const reason = reached ? "target" : spend === remaining ? "budget" : "expiry";
  return {
    count, spend, balance, reason,
    finalOrder: count ? spend - (count - 1) * order : 0,
    first: count ? now + interval : null,
    last: count ? now + count * interval : null,
  };
}

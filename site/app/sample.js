// SPDX-License-Identifier: AGPL-3.0-or-later
// An archived native run. Browser checks bind the download to the recorded
// example. The separate device check runs the SP1 verifier in a Web Worker.
const hash = "3348c4b0c41b67a4b1639b2cfd4544e5938f134547d1ab1b24c298cefbcbe948";
const inclusionHash = "34ffb0ecb8c553b7e870812f5acf8320d5f98ec68a6dbe158a583152633ec543";
async function loadArchive(url, expected) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("The proof archive is unavailable.");
  const bytes = await res.arrayBuffer();
  const got = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  if (got !== expected) throw new Error("The downloaded receipt differs from the recorded example.");
  return JSON.parse(new TextDecoder().decode(bytes));
}

export async function example() {
  const [trade, history] = await Promise.all([
    loadArchive("/app/verified-swap.json", hash),
    loadArchive("/app/private-policy.json", inclusionHash),
  ]);
  const included = history.runs.find((run) => run.path === "worker");
  if (
    history.archiveSha256 !== hash ||
    included.transaction !== trade.event.txHash ||
    included.programKey !== trade.programKey ||
    included.id !== trade.evidenceDigest
  )
    throw new Error("The receipt refers to another trade.");
  const market = history.settlement;
  if (
    market.transaction !== trade.event.txHash ||
    market.registry !== included.registry ||
    market.statementSha256 !== included.statementSha256 ||
    market.status !== "settled-private" ||
    market.balances.usdc !== trade.event.after.usdc ||
    market.balances.btc !== trade.event.after.btc ||
    market.balances.usdc + market.makerBalances.usdc !== 20_000_000_000 ||
    market.balances.btc + market.makerBalances.btc !== 36_000_000
  )
    throw new Error("Private settlement does not match the recorded swap.");
  const { finality } = history;
  if (
    finality.registry.transaction !== included.txHash ||
    finality.market.transaction !== market.txHash ||
    finality.number < market.block ||
    market.block <= included.block
  )
    throw new Error("The private checkpoint does not cover both transactions.");
  return { ...trade, included, market, finality };
}

export async function executionExample() {
  const trade = await loadArchive(
    "/app/verified-execution.json",
    "e4a799767acce36cd08d41d4a9f488404cc9631c719f92d950b66499fd07a70c",
  );
  const { privateReceipt: record, privateSettlement: market, event, settlement } = trade;
  if (
    trade.kind !== "execution" ||
    record.kind !== "execution" ||
    market.kind !== "execution" ||
    record.transaction !== event.txHash ||
    market.transaction !== event.txHash ||
    record.id !== event.txHash ||
    record.programKey !== trade.programKey ||
    market.registry !== record.registry ||
    market.statementSha256 !== record.statementSha256 ||
    record.block >= market.block ||
    market.status !== "settled-private" ||
    settlement.status !== "settled-local" ||
    ["usdc", "btc", "used", "actionNonce", "epoch"].some(
      (k) => market.balances[k] !== event.after[k] || settlement.balances[k] !== event.after[k],
    ) ||
    market.balances.usdc + market.makerBalances.usdc !== 20_000_000_000 ||
    market.balances.btc + market.makerBalances.btc !== 36_000_000
  )
    throw new Error("The execution record does not match this trade.");
  return trade;
}

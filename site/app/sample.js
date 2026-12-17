// SPDX-License-Identifier: AGPL-3.0-or-later
// An archived native run. Browser checks bind the download to the recorded
// example; cryptographic Groth16 verification is performed by the Solidity verifier.
const hash = "3348c4b0c41b67a4b1639b2cfd4544e5938f134547d1ab1b24c298cefbcbe948";
const inclusionHash = "5baaaa3454327434a12027c64649f9dae937e8690fb0db6eceff1fa9e77ac3fe";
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
  return { ...trade, included, market };
}

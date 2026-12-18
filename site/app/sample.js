// SPDX-License-Identifier: AGPL-3.0-or-later
// Keep the two trades distinct. The device verifier independently checks
// the selected statement; the chain verifier consumes the public captures.
import { importReceipt, validateMarketProof } from "./runtime.js";
const pins = {
  policy: {
    receipt: "3348c4b0c41b67a4b1639b2cfd4544e5938f134547d1ab1b24c298cefbcbe948",
    history: "e4df27e857c9899ff4d62dc8912385745b0256a177898d6ad02c8210a48da09d",
  },
  execution: {
    receipt: "e4a799767acce36cd08d41d4a9f488404cc9631c719f92d950b66499fd07a70c",
    history: "94ca53982700f3c83104cfe3a32954e582a94d7ab224f78925db13a37b28a75a",
  },
};
export async function loadPinned(url, expected) {
  const res = await fetch(url, { redirect: "error" });
  if (!res.ok) throw new Error("The proof archive is unavailable.");
  const bytes = new Uint8Array(await res.arrayBuffer());
  const got = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  if (got !== expected) throw new Error("The downloaded receipt differs from the recorded example.");
  return bytes;
}
export async function loadArchive(url, expected) {
  return JSON.parse(new TextDecoder().decode(await loadPinned(url, expected)));
}

async function recordedSwap(kind) {
  const { receipt, history: historyPin } = pins[kind];
  const [trade, history] = await Promise.all([
    loadArchive(kind === "policy" ? "/app/verified-swap.json" : "/app/verified-execution.json", receipt),
    loadArchive("/app/private-" + kind + ".json", historyPin),
  ]);
  const { event, settlement } = trade;
  const record = kind === "policy" ? history.runs.find((run) => run.path === "worker") : trade.privateReceipt;
  const market = kind === "policy" ? history.settlement : trade.privateSettlement;
  const { finality } = history;
  if (
    history.archiveSha256 !== receipt ||
    (kind === "execution" && trade.kind !== kind) ||
    record.kind !== kind ||
    market.kind !== kind ||
    record.transaction !== event.txHash ||
    market.transaction !== event.txHash ||
    record.programKey !== trade.programKey ||
    record.id !== (kind === "execution" ? event.txHash : trade.evidenceDigest) ||
    market.registry !== record.registry ||
    market.statementSha256 !== record.statementSha256 ||
    market.status !== "settled-private" ||
    settlement.status !== "settled-local" ||
    ["usdc", "btc", "used", "actionNonce", "epoch"].some(
      (k) => market.balances[k] !== event.after[k] || settlement.balances[k] !== event.after[k],
    ) ||
    market.balances.usdc + market.makerBalances.usdc !== 20_000_000_000 ||
    market.balances.btc + market.makerBalances.btc !== 36_000_000
  )
    throw new Error("The settlement does not match this trade.");
  if (
    finality.registry.transaction !== record.txHash ||
    finality.market.transaction !== market.txHash ||
    finality.number < market.block ||
    market.block <= record.block ||
    finality.registry.stateRoot !== finality.marketProof.registryStateRoot ||
    finality.market.stateRoot !== finality.marketProof.marketStateRoot
  )
    throw new Error("The private checkpoint does not cover this settlement.");
  validateMarketProof(finality.marketProof, market);
  return { ...trade, privateReceipt: record, privateSettlement: market, privateFinality: finality };
}

export const example = () => recordedSwap("policy");
export const executionExample = () => recordedSwap("execution");

// Persist a verified public example in the same file format as a wallet receipt.
// Keep the policy evidence hash stable: proof metadata never enters its signed event.
export function sampleReceipt(trade, kind) {
  const receipt = importReceipt({ ...trade, kind });
  const { privateReceipt, privateSettlement, privateFinality: f } = trade;
  Object.assign(receipt.proof, {
    privateReceipt,
    privateSettlement,
    privateFinality: {
      status: "finalized-private",
      kind,
      transaction: trade.txHash,
      statementSha256: privateReceipt.statementSha256,
      registryTxHash: f.registry.transaction,
      marketTxHash: f.market.transaction,
      registryBlockHash: f.registry.blockHash,
      marketBlockHash: f.market.blockHash,
      number: f.number,
      checkpoint: f.checkpoint,
      marketProof: f.marketProof,
    },
  });
  return receipt;
}

// A real scheduled trade on the earlier, isolated test-token reserve.
// Only the Move transition is proved by SP1. The exit report is a pinned observation.
export async function fundedExample() {
  const [trade, report] = await Promise.all([
    loadArchive(
      "/app/funded-execution.json",
      "0d08494686fa1f47ba337fc46cd69eefd5f04165aeca5d0ebc4b7bee0b0ec723",
    ),
    loadArchive(
      "/app/funded-lifecycle.json",
      "5b2f3bd08667f8efcdf8ca22bbf0cae26abacc777270977a0c58d149d24db659",
    ),
  ]);
  const { event, settlement } = trade;
  const { lifecycle: legs, supply, journal } = report;
  const { ownerExit, makerExit, ownerFunding, makerFunding } = legs;
  const [grant, denial, fill] = journal.records;
  if (
    trade.kind !== "execution" ||
    !event.automatic ||
    !event.ok ||
    report.profile !== "anvil-fixed-supply-test-reserve" ||
    report.chainId !== 31337 ||
    report.owner !== event.before.owner ||
    report.owner !== journal.owner ||
    journal.vault !== event.before.vault ||
    journal.head !== event.postRoot ||
    grant.type !== "grant" ||
    denial.code !== "E_TRADE_CAP" ||
    denial.amount <= event.before.cap * 1e6 ||
    fill.txHash !== event.txHash ||
    fill.amount !== event.amount ||
    fill.output !== event.output ||
    report.proof.transaction !== event.txHash ||
    report.proof.programKey !== trade.programKey ||
    settlement.status !== "settled-local" ||
    settlement.chainId !== report.chainId ||
    settlement.market !== report.execution.address ||
    settlement.txHash !== report.execution.settlement.transaction ||
    Math.max(ownerFunding.block, makerFunding.block) >= report.execution.settlement.block ||
    Math.min(ownerExit.block, makerExit.block) <= report.execution.settlement.block ||
    ownerFunding.usdc !== event.before.usdc ||
    ownerFunding.btc !== event.before.btc ||
    makerFunding.btc + ownerFunding.btc !== supply.btc ||
    ownerFunding.usdc !== supply.usdc ||
    ["usdc", "btc"].some(
      (k) =>
        supply.reserve[k] !== 0 ||
        ownerExit[k] !== event.after[k] ||
        ownerExit[k] !== settlement.balances[k] ||
        ownerExit[k] + makerExit[k] !== supply[k],
    )
  )
    throw Error("The wallet trial differs from the recorded execution.");
  return { trade, report };
}

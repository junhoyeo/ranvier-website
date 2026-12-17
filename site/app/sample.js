// SPDX-License-Identifier: AGPL-3.0-or-later
// An archived native run. Browser checks bind the download to the recorded
// example; cryptographic Groth16 verification is performed by the Solidity verifier.
const hash = "3348c4b0c41b67a4b1639b2cfd4544e5938f134547d1ab1b24c298cefbcbe948";
const inclusionHash = "ad538a8a7dcc6573199f86b6d3806356ba7c30a4583c34f4674fb3b262d16069";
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
  return { ...trade, included };
}

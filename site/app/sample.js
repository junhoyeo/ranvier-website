// SPDX-License-Identifier: AGPL-3.0-or-later
// An archived native run. Browser checks bind the download to the recorded
// example; cryptographic Groth16 verification is performed by the Solidity verifier.
const hash = "3348c4b0c41b67a4b1639b2cfd4544e5938f134547d1ab1b24c298cefbcbe948";
export async function example() {
  const res = await fetch("/app/verified-swap.json");
  if (!res.ok) throw new Error("The proof archive is unavailable.");
  const bytes = await res.arrayBuffer();
  const got = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  if (got !== hash) throw new Error("The downloaded receipt differs from the recorded example.");
  return JSON.parse(new TextDecoder().decode(bytes));
}

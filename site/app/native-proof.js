// SPDX-License-Identifier: AGPL-3.0-or-later
// Check the exact signed transaction and its in-kind effect in the shared RVNM batch.
// This establishes execution from the supplied parent, not L1 finality.
const PROGRAM = "0x00851406273fdc93ca000efec792d59fbc20cd1c6dadde825dfed0df00004b5b";
const WASM = "394e4a7cade1ef9ac64c95d983dbdf6c905eed9a5d2734e5271157c9c53dc18d";
const kinds = { deposit: 1, grant: 2, revoke: 3, swap: 4, withdraw: 5 };
function check(ok) {
  if (!ok) throw Error("RVNM receipt mismatch");
}
function parse(value, n) {
  check(typeof value === "string" && value.length === 2 + n * 2 && /^0x[0-9a-f]+$/.test(value));
  return Uint8Array.from(value.slice(2).match(/../g), (part) => parseInt(part, 16));
}
const hex = (data) => Array.from(data, (b) => b.toString(16).padStart(2, "0")).join("");
const sha = async (data) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", data)));

export async function bindNativeReceipt(bundle, event, instance, owner) {
  const proof = event.proof;
  check(bundle.profile === "native-market-v1" && proof.programKey === PROGRAM && proof.kind === "native");
  check(
    ["id", "txHash", "owner", "type", "ok", "amount", "output", "parentVersion", "executedAt", "index"].every(
      (k) => bundle.receipt[k] === event[k],
    ),
  );
  check(
    bundle.receipt.proof.programKey === PROGRAM &&
      bundle.receipt.proof.statementSha256 === proof.statementSha256,
  );
  check(Number.isSafeInteger(proof.firstEvent) && Number.isSafeInteger(proof.lastEvent));
  const count = proof.lastEvent - proof.firstEvent + 1;
  check(count > 0 && count <= 16 && event.id >= proof.firstEvent && event.id <= proof.lastEvent);
  const values = parse(bundle.publicValues, 112 + 117 * count);
  const seal = parse(bundle.solidityProof, 356);
  const view = new DataView(values.buffer);
  check((await sha(values)) === proof.statementSha256 && (await sha(seal)) === proof.proofSha256);
  check(hex(values.subarray(0, 6)) === "52564e4d0104" && view.getUint16(6) === count);
  check("0x" + hex(values.subarray(8, 40)) === instance);
  const offset = event.id - proof.firstEvent;
  check(view.getBigUint64(40) + BigInt(offset) === BigInt(event.parentVersion));
  const pos = 112 + 117 * offset;
  check(values[pos] === (event.ok ? kinds[event.type] : 0));
  check("0x" + hex(values.subarray(pos + 1, pos + 21)) === owner && event.owner === owner);
  check("0x" + hex(values.subarray(pos + 53, pos + 85)) === event.txHash);
  const fields = [
    event.ok ? event.index : 0,
    event.ok ? event.amount : 0,
    event.ok ? event.output : 0,
    event.executedAt,
  ];
  fields.forEach((x, i) =>
    check(Number.isSafeInteger(x) && view.getBigUint64(pos + 21 + 8 * i) === BigInt(x)),
  );
  return { values, seal };
}

export async function verifyNativeProof(bundle, event, instance, owner) {
  const { values, seal } = await bindNativeReceipt(bundle, event, instance, owner);
  const response = await fetch("/app/verify-native.wasm", { redirect: "error", credentials: "omit" });
  if (!response.ok) throw Error("Verifier unavailable");
  const binary = await response.arrayBuffer();
  check((await sha(binary)) === WASM);
  const wasm = (await WebAssembly.instantiate(binary)).instance.exports;
  const bytes = new Uint8Array(wasm.memory.buffer, wasm.input(), seal.length + values.length);
  bytes.set(seal);
  bytes.set(values, seal.length);
  check(wasm.verify(values.length) === 1);
}

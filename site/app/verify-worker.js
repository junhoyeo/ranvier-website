// SPDX-License-Identifier: AGPL-3.0-or-later
// Verify one receipt inside an isolated worker. No wallet, RPC or upload.
const wasmHash = "2a93518cea2a63a83dca89811de469311df0cea1efac0c0f59ac1e6cafc3b181";
const profile = "lab-native-batch-v1";
const keys = {
  policy: "0x00d4ec2fc1f2f6ced747e63944892dbc782cd62a8dea6e9e0f3c4062c27cf31d",
  execution: "0x00f8d064e9ea00246f46cb053e8a662eb640c71d23a083f734edd7a74d234ee8",
};
function requireThat(condition) {
  if (!condition) throw Error("Receipt mismatch");
}
function bytes(value, size) {
  requireThat(typeof value === "string" && value.length === size * 2 + 2 && /^0x[0-9a-f]+$/.test(value));
  return Uint8Array.from(value.slice(2).match(/../g), (v) => parseInt(v, 16));
}
const hex = (data) => Array.from(data, (x) => x.toString(16).padStart(2, "0")).join("");
const digest = async (data) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", data)));
function checkFields(values, offset, fields) {
  const view = new DataView(values.buffer);
  fields.forEach((x, i) => {
    requireThat(Number.isSafeInteger(x) && x >= 0 && BigInt(x) === view.getBigUint64(offset + i * 8));
  });
}

// The lab policy guest receives SHA-256(domain || canonical evidence), then
// fifteen big-endian u64s. Compare every field independently of displayed text.
async function policyBinding(event, artifacts, values) {
  const { before: a, after: b, txHash, preRoot, postRoot } = event;
  const evidence = { profile, artifacts, txHash, preRoot, postRoot, action: event };
  const json = JSON.stringify(evidence, (_, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]]),
        )
      : value,
  );
  const input = new TextEncoder().encode("ranvier:autopilot:lab:v1\0" + json);
  requireThat((await digest(input)) === hex(values.slice(0, 32)));
  checkFields(values, 32, [
    a.usdc,
    b.usdc,
    a.btc,
    b.btc,
    a.used,
    b.used,
    a.budget,
    a.cap,
    a.slippageBps,
    a.expiresAt,
    event.executedAt,
    a.actionNonce,
    b.actionNonce,
    event.amount,
    event.output,
  ]);
}

function executionBinding(event, artifacts, values) {
  const { before: a, after: b } = event;
  requireThat(hex(values.slice(0, 6)) === "525641450104");
  for (const [start, end, value] of [
    [14, 46, event.preRoot],
    [46, 78, event.postRoot],
    [78, 110, event.txHash],
    [110, 142, "0x" + artifacts["output.bcs"]],
    [174, 206, a.agent],
    [206, 226, a.owner],
  ])
    requireThat("0x" + hex(values.slice(start, end)) === value);
  if (a.vault) requireThat("0x" + hex(values.slice(142, 174)) === a.vault);
  requireThat(
    a.usdc - b.usdc === event.amount &&
      b.btc - a.btc === event.output &&
      a.actionNonce + 1 === b.actionNonce &&
      (b.used - a.used) * 1e6 === event.amount &&
      ["epoch", "agent", "owner", "slippageBps"].every((field) => a[field] === b[field]),
  );
  requireThat(Number.isSafeInteger(a.slippageBps) && a.slippageBps >= 0 && a.slippageBps <= 500);
  const min = (BigInt(event.amount) * BigInt(10000 - a.slippageBps) + 7999999n) / 8000000n;
  checkFields(values, 226, [
    event.executedAt,
    a.epoch,
    a.actionNonce,
    event.amount,
    event.output,
    Number(min),
    b.used * 1e6,
  ]);
}

async function verifyReceipt(receipt, kind) {
  const { id, proof, proofs, artifacts, settlement, ...liveEvent } = receipt;
  const event = receipt.event || liveEvent;
  const bundle = receipt.event ? receipt : proofs[kind];
  requireThat(Object.hasOwn(keys, kind) && keys[kind] === bundle.programKey);
  requireThat(
    event.type === "swap" && event.ok === true && event.txHash === "0x" + artifacts["signed-transaction.bcs"],
  );
  if (receipt.event) {
    requireThat(receipt.profile === profile);
    for (const field of ["preRoot", "postRoot", "txHash"]) requireThat(receipt[field] === event[field]);
  } else requireThat(bundle.kind === kind && bundle.status === "proven");
  const values = bytes(bundle.publicValues, kind === "policy" ? 152 : 282);
  const seal = bytes(bundle.proofBytes, 356);
  if (kind === "policy") await policyBinding(event, artifacts, values);
  else executionBinding(event, artifacts, values);

  const res = await fetch("./verify.wasm", { redirect: "error" });
  if (!res.ok) throw Error("Verifier unavailable");
  const binary = await res.arrayBuffer();
  requireThat((await digest(binary)) === wasmHash);
  const { instance } = await WebAssembly.instantiate(binary);
  const { memory, input, verify } = instance.exports;
  const buffer = new Uint8Array(memory.buffer, input(), seal.length + values.length);
  buffer.set(seal);
  buffer.set(values, seal.length);
  requireThat(verify(values.length) === 1);
}

self.onmessage = async ({ data }) => {
  try {
    await verifyReceipt(data.receipt, data.kind);
    if (data.chain) {
      self.postMessage("checking-chain");
      const { verifyChain } = await import("./finality.js");
      const bundle = await verifyChain(data.receipt, data.kind, data.bundle);
      if (data.receipt.event) return self.postMessage({ status: "verified", bundle });
    }
    self.postMessage("verified");
  } catch (error) {
    self.postMessage(
      error.message === "Receipt mismatch" ||
        error.message?.startsWith("Contract code verification:") ||
        error instanceof WebAssembly.RuntimeError
        ? "invalid"
        : "unavailable",
    );
  }
};

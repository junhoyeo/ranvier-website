// SPDX-License-Identifier: AGPL-3.0-or-later
// Run in a disposable worker. Inputs are the recorded private chain's two
// signed transactions and their trie witnesses; no wallet or RPC is involved.
import { loadArchive, loadPinned } from "./sample.js";
import { checkContracts } from "./contract-code.js";

const wasmHash = "bfa83cb2c46e81d4bc9587c1cfbf8ebeebea68d712461229e9305d8025f3309c";
const captures = {
  policy: [
    "b47c807ad3f3be71bdf16b0a32bd038aa478a861556df101cbefc3633a554f63",
    "3844843ff747c57679daf02ac6df04f2f772fb04a1623771853a1d717f9db38c",
  ],
  execution: [
    "e8a0f6a5037a5a1cd58b753e1eaffeb8dbc82841ec415e49fcc5650bf1c7db33",
    "b27406313e7e140a3fb1f44c780d9324cc41897278c1dedc250546f369142e67",
  ],
};
const witnessPins = {
  policy: "4e4a358ef5b247592e9f87a14c5402c2b8048874d7f30a1c029509193144084e",
  execution: "d3ca4bc33325eaff423ab097e6d47c08ef3b1b970fff32f3ee09ea8491b9a34a",
};
const registered = "0xb24d3783539347a75bcf6160ad352f66dbf19b30b609ac584f7bfd1f186621e9";
const settled = "0xf5591160ed1c5cda9ebf0ee9f7f8caf600a1cbfa098dd101365c9e4a44e98e5b";
const word = (n) => BigInt(n).toString(16).padStart(64, "0");
const hexOctets = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
function hex(bytes) {
  let s = "";
  for (const value of bytes) s += hexOctets[value];
  return s;
}
function check(ok) {
  if (!ok) throw Error("Receipt mismatch");
}

async function verifier(binary) {
  let memory;
  const wasi = {
    random_get(start, length) {
      crypto.getRandomValues(new Uint8Array(memory.buffer, start, length));
      return 0;
    },
    environ_sizes_get(count, size) {
      const view = new DataView(memory.buffer);
      view.setUint32(count, 0, true);
      view.setUint32(size, 0, true);
      return 0;
    },
    environ_get: () => 0,
    fd_write: () => 8, // No file descriptors.
    proc_exit: () => {
      throw Error("Verifier stopped");
    },
  };
  const { instance } = await WebAssembly.instantiate(binary, { wasi_snapshot_preview1: wasi });
  const api = instance.exports;
  memory = api.memory;
  return (frame) => {
    const input = new TextEncoder().encode(JSON.stringify(frame));
    const start = api.alloc(input.byteLength);
    if (!start) throw Error("Frame too large");
    new Uint8Array(memory.buffer, start, input.length).set(input);
    const packed = api.verify_json(start, input.length);
    api.dealloc(start, input.length);
    const location = Number(packed >> 32n),
      size = Number(packed & 0xffffffffn);
    check(location && size && size <= 131072);
    const response = new TextDecoder().decode(new Uint8Array(memory.buffer, location, size));
    api.dealloc(location, size);
    return JSON.parse(response);
  };
}

export async function verifyChain(input, kind, bundle = null) {
  const live = !input.event;
  const receipt = live ? { ...input.proofs[kind], event: input } : input;
  const { privateReceipt: record, privateSettlement: market, privateFinality: finality, event } = receipt;
  check(Object.hasOwn(captures, kind) && record.kind === kind && market.kind === kind);
  const root = "/app/chain/" + kind + "/";
  if (live) {
    check(
      bundle?.version === 1 &&
        bundle.kind === kind &&
        bundle.transaction === event.txHash &&
        bundle.checkpoint === finality.checkpoint &&
        bundle.captures?.length === 2 &&
        typeof bundle.export === "string" &&
        bundle.export.length <= 2796204,
    );
  }
  await checkContracts(receipt, kind);
  const wasm = await loadPinned("/app/chain/verify.wasm", wasmHash);
  const [history, registryCapture, marketCapture, witness] = live
    ? [Uint8Array.from(atob(bundle.export), (c) => c.charCodeAt(0)), ...bundle.captures, bundle.witness]
    : await Promise.all([
        loadPinned(root + "export.bin", finality.exportSha256),
        loadArchive(root + "registry.json", captures[kind][0]),
        loadArchive(root + "market.json", captures[kind][1]),
        loadArchive(root + "witness.json", witnessPins[kind]),
      ]);
  check(new DataView(history.buffer).getBigUint64(0, true) === BigInt(finality.number));
  const values = Uint8Array.from(receipt.publicValues.slice(2).match(/../g), (x) => parseInt(x, 16));
  const digest = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", values)));
  const id = "0x" + hex(kind === "policy" ? values.subarray(0, 32) : values.subarray(78, 110));
  check(
    digest === record.statementSha256 &&
      digest === market.statementSha256 &&
      id === record.id &&
      market.registry === record.registry &&
      record.programKey === receipt.programKey &&
      event.txHash === record.transaction &&
      event.txHash === market.transaction,
  );
  const expectedLogs = [
    { address: record.registry, topics: [registered, receipt.programKey, id, "0x" + digest], data: "0x" },
    {
      address: market.market,
      topics: [settled, id, "0x" + digest],
      data: "0x" + word(event.amount) + word(event.output),
    },
  ];
  const addresses = { market: market.market, registry: record.registry, verifier: record.verifier };
  const pack = (...args) =>
    args
      .map((x) => BigInt(x).toString(16).padStart(16, "0"))
      .reverse()
      .join("")
      .padStart(64, "0");
  function proofState(index, side) {
    const role = index === 0 ? "registry" : "market";
    const captured = witness[role][side];
    const contracts = index === 0 ? ["registry", "verifier"] : ["market", "registry"];
    const evidence = {
      storage: captured.storage,
      programs: contracts.map((name) => ({
        address: addresses[name],
        proof: captured.code[name],
        sha256: finality.marketProof.codeSha256[name],
      })),
    };
    if (index === 0) return evidence;
    const state = event[side];
    const maker =
      side === "before"
        ? { usdc: 20_000_000_000 - state.usdc, btc: 36_000_000 - state.btc }
        : market.makerBalances;
    return {
      ...evidence,
      balances: pack(state.usdc, state.btc, maker.usdc, maker.btc),
      counters: pack(state.used, state.actionNonce, state.epoch),
      risk: pack(state.budget, state.cap, state.slippageBps, state.expiresAt),
      pending: kind === "execution" && side === "before" ? event.preRoot : word(0),
    };
  }
  const records = [record, market],
    pins = live
      ? ["registry", "market"].map((role) => ({
          blockHash: finality[role + "BlockHash"],
          stateRoot: finality.marketProof[role + "StateRoot"],
        }))
      : [finality.registry, finality.market];
  const transactions = [registryCapture, marketCapture].map((capture, i) => ({
    ...Object.fromEntries(
      Object.entries(capture).map(([key, v]) => [key.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), v]),
    ),
    blockNumber: records[i].block,
    parentHash: capture.parent_code_proof.at,
    expectedLogs: [expectedLogs[i]],
    before: proofState(i, "before"),
    after: proofState(i, "after"),
  }));
  const run = await verifier(wasm);
  const result = run({
    version: 1,
    export: hex(history),
    finalizedHash: finality.checkpoint,
    expected: {
      transactionHashes: records.map((r) => r.txHash),
      blockHashes: pins.map((p) => p.blockHash),
      stateRoots: pins.map((p) => p.stateRoot),
    },
    transactions,
  });
  check(
    result.version === 1 &&
      result.ok === true &&
      result.finalizedHash === finality.checkpoint &&
      result.transactions.length === 2,
  );
  for (const [i, tx] of result.transactions.entries()) {
    check(
      tx.transactionHash === records[i].txHash &&
        tx.ethereumBlockHash === records[i].blockHash &&
        tx.stateRoot === pins[i].stateRoot &&
        tx.blockHash === pins[i].blockHash,
    );
  }
}

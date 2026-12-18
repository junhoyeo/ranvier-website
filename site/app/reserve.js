/** Local Anvil-only transaction boundary for the optional Autopilot test reserve. */
const CHAIN_ID = 31337n;
const EXECUTION_KEY = "0x00f8d064e9ea00246f46cb053e8a662eb640c71d23a083f734edd7a74d234ee8";
const EXECUTION_SETTLED = "0x538f8c2ede0678d35af8901ecfae708d66ce6bbafdf29afb40ed16f6fc155ab3";
const MANDATE_AUTHORIZED = "0x25427e8070e1e1771c1e93a2ac61dfe1f74516874c5a09708a615430b475c7bb";
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const HASH = /^0x[0-9a-fA-F]{64}$/;
const HEX = /^0x[0-9a-fA-F]*$/;
const ACTIONS = new Set(["approveUsdc", "approveBtc", "deposit", "freeze", "withdraw", "cancelOwner"]);
const ALLOWANCE = Object.freeze({ approveUsdc: 20_000_000_000n, approveBtc: 6_000_000n });
// Fixed selectors generated with `cast sig`.
const SELECTOR = Object.freeze({
  settle: "0x5fdc7c12",
  settled: "0xd945af1d",
  settledTransactions: "0xad51698a",
  lastPostRoot: "0xd52c1c85",
  pendingPreRoot: "0xa9810b05",
  epoch: "0x900cf0cf",
  actionNonce: "0x2d162369",
  spent: "0x7ab71b7a",
  balanceOf: "0x70a08231",
  approve: "0x095ea7b3",
  fundOwner: "0x735fb8e0",
  freeze: "0x62a5af3b",
  exitOwner: "0x45287caf",
  cancelUnmatchedOwner: "0x766b51a7",
  frozen: "0x054f7d9c",
  ownerFunded: "0xb69bb3ac",
  makerFunded: "0xa438880a",
  ownerExited: "0x8590b951",
  ownerCancelled: "0x9d7c05af",
  programKey: "0x93c8642a",
  instance: "0x022ec095",
  agent: "0xf5ff5c76",
  vault: "0x33194c0a",
  authorizedEpoch: "0xadb8961a",
  mandateDigest: "0x280c9b63",
  digestFor: "0x75b0f444",
  owner: "0x8da5cb5b",
  reserve: "0xcd3293de",
  execution: "0x4918f569",
  usdc: "0x3e413bee",
  btc: "0xa28d57d8",
  maker: "0x50655d8c",
  decimals: "0x313ce567",
});
const POLLS = 30;
const POLL_MS = 750;

const fail = (message) => {
  throw new Error(`Ranvier reserve: ${message}`);
};
const address = (value, name) => {
  if (typeof value !== "string" || !ADDRESS.test(value)) fail(`${name} must be an EVM address`);
  return value.toLowerCase();
};
const wordAddress = (value, name) => {
  if (
    typeof value !== "string" ||
    !/^0x[0-9a-fA-F]{64}$/.test(value) ||
    !/^0{24}[0-9a-fA-F]{40}$/.test(value.slice(2))
  )
    fail(`${name} returned an invalid address`);
  return `0x${value.slice(-40)}`.toLowerCase();
};
const wordUint = (value, name) => {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(value))
    fail(`${name} returned an invalid uint256 word`);
  return BigInt(value);
};
const word = (n) => {
  const value = BigInt(n);
  if (value < 0n || value >= 1n << 256n) fail("invalid unsigned integer");
  return value.toString(16).padStart(64, "0");
};
const paddedAddress = (value) => address(value, "calldata address").slice(2).padStart(64, "0");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function provider() {
  if (!window.ethereum || typeof window.ethereum.request !== "function")
    fail("an EIP-1193 wallet is required");
  return window.ethereum;
}

async function rpc(method, params = []) {
  return provider().request({ method, params });
}

async function selectedOwner(expected) {
  const accounts = await rpc("eth_accounts");
  if (!Array.isArray(accounts) || !accounts[0]) fail("wallet has no selected account");
  const current = address(accounts[0], "wallet selected account");
  if (current !== expected) fail("wallet selected account changed; reconnect before sending");
  return current;
}

async function requireAnvil(owner) {
  const chain = await rpc("eth_chainId");
  if (typeof chain !== "string" || !/^0x[0-9a-fA-F]+$/.test(chain) || BigInt(chain) !== CHAIN_ID)
    fail("wallet must be connected to Anvil chain 31337; no chain switch was attempted");
  return selectedOwner(owner);
}

async function call(to, data, label, block = "latest") {
  const result = await rpc("eth_call", [{ to, data }, block]);
  if (typeof result !== "string" || !HEX.test(result)) fail(`${label} returned invalid call data`);
  return result;
}

function normalized(state) {
  if (!state || typeof state !== "object") fail("state is required");
  const reserve = state.reserve;
  if (!reserve || typeof reserve !== "object") fail("state.reserve is required");
  const owner = address(state.owner, "state.owner");
  if (Number(reserve.chainId) !== Number(CHAIN_ID)) fail("state reserve chainId must be 31337");
  return {
    owner,
    reserve: {
      usdc: address(reserve.usdc, "reserve.usdc"),
      btc: address(reserve.btc, "reserve.btc"),
      execution: address(reserve.execution, "reserve.execution"),
      reserve: address(reserve.reserve, "reserve.reserve"),
      maker: address(reserve.maker, "reserve.maker"),
    },
  };
}

async function verifyBindings(input) {
  const { owner, reserve } = input;
  const [
    executionOwner,
    executionReserve,
    reserveExecution,
    reserveUsdc,
    reserveBtc,
    reserveMaker,
    usdcDecimals,
    btcDecimals,
  ] = await Promise.all([
    call(reserve.execution, SELECTOR.owner, "execution.owner()"),
    call(reserve.execution, SELECTOR.reserve, "execution.reserve()"),
    call(reserve.reserve, SELECTOR.execution, "reserve.execution()"),
    call(reserve.reserve, SELECTOR.usdc, "reserve.usdc()"),
    call(reserve.reserve, SELECTOR.btc, "reserve.btc()"),
    call(reserve.reserve, SELECTOR.maker, "reserve.maker()"),
    call(reserve.usdc, SELECTOR.decimals, "USDC decimals()"),
    call(reserve.btc, SELECTOR.decimals, "BTC decimals()"),
  ]);
  if (wordAddress(executionOwner, "execution.owner()") !== owner)
    fail("execution owner does not match selected owner");
  if (
    wordAddress(executionReserve, "execution.reserve()") !== reserve.reserve ||
    wordAddress(reserveExecution, "reserve.execution()") !== reserve.execution
  )
    fail("execution and reserve are not mutually bound");
  if (
    wordAddress(reserveUsdc, "reserve.usdc()") !== reserve.usdc ||
    wordAddress(reserveBtc, "reserve.btc()") !== reserve.btc
  )
    fail("reserve token bindings do not match supplied state");
  if (wordAddress(reserveMaker, "reserve.maker()") !== reserve.maker)
    fail("reserve maker does not match supplied state");
  if (wordUint(usdcDecimals, "USDC decimals()") !== 6n || wordUint(btcDecimals, "BTC decimals()") !== 8n)
    fail("test token decimals must be USDC=6 and BTC=8");
}

async function verifyPermission(state) {
  const { execution, authorization } = state.reserve;
  if (
    !authorization ||
    !state.enabled ||
    state.expiresAt * 1000 <= Date.now() ||
    authorization.epoch !== state.epoch
  )
    fail("An active, registered grant is required to deposit");
  await verifyRegistration(state, execution, authorization);
}

// Historical verification must use the grant at execution time, even after renewal or expiry.
async function verifyRegistration(state, execution, authorization, settlement) {
  const block = settlement ? atBlock(settlement) : "latest";
  const args = [state.budget, state.cap, state.slippageBps, state.expiresAt, state.epoch - 1];
  if (!args.every((x) => Number.isSafeInteger(x) && x >= 0) || !HASH.test(authorization.txHash))
    fail("invalid registered grant");
  const fields = args.map(word).join("");
  const [instance, agent, vault, epoch, recorded, expected, mined] = await Promise.all([
    ...["instance", "agent", "vault", "authorizedEpoch", "mandateDigest"].map((field) =>
      call(execution, SELECTOR[field], field, block),
    ),
    call(execution, SELECTOR.digestFor + fields, "signed limits", block),
    rpc("eth_getTransactionReceipt", [authorization.txHash]),
  ]);
  if (
    instance !== state.instance ||
    agent !== state.agent ||
    vault !== state.vault ||
    wordUint(epoch, "authorized epoch") !== BigInt(state.epoch) ||
    recorded !== expected ||
    expected !== authorization.digest ||
    authorization.epoch !== state.epoch ||
    state.nonce !== state.epoch
  )
    fail("The registered grant does not match your Move vault and limits");
  matchEvent(
    mined,
    execution,
    authorization.txHash,
    [MANDATE_AUTHORIZED, "0x" + word(state.epoch), expected],
    "0x",
  );
  if (
    settlement &&
    (BigInt(mined.blockNumber) > BigInt(settlement.blockNumber) ||
      (mined.blockNumber === settlement.blockNumber &&
        (mined.blockHash !== settlement.blockHash ||
          BigInt(mined.transactionIndex) >= BigInt(settlement.transactionIndex))) ||
      address(mined.from, "registration sender") !== address(settlement.from, "operator"))
  )
    fail("registration not confirmed by this settlement");
}

function matchEvent(mined, target, hash, topics, data) {
  const log = mined?.logs?.[0];
  if (
    mined?.status !== "0x1" ||
    mined.transactionHash !== hash ||
    address(mined.to, "receipt target") !== target ||
    !HASH.test(mined.blockHash) ||
    !/^0x[1-9a-f][0-9a-f]*$/i.test(mined.blockNumber) ||
    !Array.isArray(mined.logs) ||
    mined.logs.length !== 1 ||
    !log ||
    log.removed ||
    address(log.address, "emitter") !== target ||
    log.transactionHash !== hash ||
    log.blockHash !== mined.blockHash ||
    log.blockNumber !== mined.blockNumber ||
    log.transactionIndex !== mined.transactionIndex ||
    !Array.isArray(log.topics) ||
    log.topics.length !== topics.length ||
    topics.some((value, i) => log.topics[i] !== value) ||
    log.data !== data
  )
    fail("unexpected ledger event");
  return log;
}

function payload(action, input) {
  const { reserve } = input;
  if (action === "approveUsdc")
    return {
      to: reserve.usdc,
      data: `${SELECTOR.approve}${paddedAddress(reserve.reserve)}${ALLOWANCE.approveUsdc.toString(16).padStart(64, "0")}`,
    };
  if (action === "approveBtc")
    return {
      to: reserve.btc,
      data: `${SELECTOR.approve}${paddedAddress(reserve.reserve)}${ALLOWANCE.approveBtc.toString(16).padStart(64, "0")}`,
    };
  if (action === "deposit") return { to: reserve.reserve, data: SELECTOR.fundOwner };
  if (action === "freeze") return { to: reserve.execution, data: SELECTOR.freeze };
  if (action === "withdraw") return { to: reserve.reserve, data: SELECTOR.exitOwner };
  if (action === "cancelOwner") return { to: reserve.reserve, data: SELECTOR.cancelUnmatchedOwner };
  fail("unsupported reserve action");
}

async function waitForReceipt(hash, owner, to) {
  for (let attempt = 0; attempt < POLLS; attempt += 1) {
    const receipt = await rpc("eth_getTransactionReceipt", [hash]);
    if (receipt !== null) {
      if (!receipt || typeof receipt !== "object") fail("wallet returned an invalid transaction receipt");
      if (String(receipt.transactionHash || "").toLowerCase() !== hash.toLowerCase())
        fail("receipt transaction hash mismatch");
      if (address(receipt.from, "receipt.from") !== owner || address(receipt.to, "receipt.to") !== to)
        fail("receipt sender or destination mismatch");
      if (receipt.status !== "0x1") fail("transaction reverted on Anvil");
      return receipt;
    }
    await sleep(POLL_MS);
  }
  fail("timed out waiting for Anvil transaction receipt");
}

/**
 * Send exactly one predefined local-reserve transaction and return its successful receipt.
 * This never switches networks, accepts external calldata, or transfers native ETH.
 */
export async function sendReserveTransaction(action, state) {
  if (!ACTIONS.has(action)) fail("unsupported reserve action");
  const input = normalized(state);
  await requireAnvil(input.owner);
  await verifyBindings(input);
  if (action === "approveUsdc" || action === "approveBtc" || action === "deposit")
    await verifyPermission(state);
  await requireAnvil(input.owner);
  const transaction = payload(action, input);
  const hash = await rpc("eth_sendTransaction", [
    { from: input.owner, to: transaction.to, data: transaction.data, value: "0x0" },
  ]);
  if (typeof hash !== "string" || !HASH.test(hash)) fail("wallet returned an invalid transaction hash");
  await requireAnvil(input.owner);
  return waitForReceipt(hash, input.owner, transaction.to);
}

// Recovery works without the gateway, signed sessions or a trusted API snapshot.
// Only read the owner and its fixed destinations from the selected Anvil chain.
export async function readRecovery(reserveAddress, connect = false) {
  const contract = address(reserveAddress, "reserve");
  const accounts = await rpc(connect ? "eth_requestAccounts" : "eth_accounts");
  const owner = address(accounts?.[0], "selected account");
  await requireAnvil(owner);
  const read = (target, field) => call(target, SELECTOR[field], field);
  const getAddress = async (field) => wordAddress(await read(contract, field), field);
  const [boundOwner, execution, usdc, btc, maker] = await Promise.all(
    ["owner", "execution", "usdc", "btc", "maker"].map(getAddress),
  );
  if (boundOwner !== owner) fail("this wallet does not own the reserve");
  const reserve = { chainId: Number(CHAIN_ID), reserve: contract, execution, usdc, btc, maker };
  await verifyBindings({ owner, reserve });
  const key = await read(execution, "programKey");
  if (key.toLowerCase() !== EXECUTION_KEY) fail("unrecognized Move execution program");
  const flag = async (target, field) => {
    const value = wordUint(await read(target, field), field);
    if (value > 1n) fail("invalid " + field);
    return value === 1n;
  };
  const [funded, matched, exited, cancelled, frozen, amountIn, amountOut] = await Promise.all([
    flag(contract, "ownerFunded"),
    flag(contract, "makerFunded"),
    flag(contract, "ownerExited"),
    flag(contract, "ownerCancelled"),
    flag(execution, "frozen"),
    read(execution, "usdc"),
    read(execution, "btc"),
  ]);
  const x = wordUint(amountIn, "tUSDC"),
    y = wordUint(amountOut, "tBTC");
  if (x > 20_000_000_000n || y > 36_000_000n) fail("invalid reserve balance");
  await requireAnvil(owner);
  const action =
    exited || cancelled
      ? "closed"
      : !funded
        ? "unfunded"
        : !frozen
          ? "freeze"
          : matched
            ? "withdraw"
            : "cancelOwner";
  return { owner, reserve, action, usdc: Number(x), btc: Number(y) };
}

// EIP-1898 pins every state and code read to the same canonical block.
const atBlock = (receipt) => ({ blockHash: receipt.blockHash, requireCanonical: true });

function settlementInput(proof) {
  const { publicValues, proofBytes } = proof;
  if (!/^0x525641450104[0-9a-f]{552}$/.test(publicValues) || !/^0x[0-9a-f]{712}$/.test(proofBytes))
    fail("invalid execution bundle");
  const encodeBytes = (value) => {
    const bytes = value.slice(2);
    return word(bytes.length / 2) + bytes.padEnd(Math.ceil(bytes.length / 64) * 64, "0");
  };
  const first = encodeBytes(publicValues);
  return SELECTOR.settle + word(64) + word(64 + first.length / 2) + first + encodeBytes(proofBytes);
}

async function checkFill(receipt, reserve) {
  const proof = receipt.proofs.execution;
  const record = proof.settlement;
  const target = reserve.execution;
  if (
    proof.status !== "proven" ||
    proof.programKey !== EXECUTION_KEY ||
    record?.status !== "settled-local" ||
    record.chainId !== 31337 ||
    address(record.market, "market") !== target ||
    !HASH.test(record.txHash) ||
    (record.reserve !== undefined && address(record.reserve, "recorded reserve") !== reserve.reserve)
  )
    fail("unexpected settlement deployment");
  const input = settlementInput(proof);
  const values = Uint8Array.from(proof.publicValues.slice(2).match(/../g), (pair) => parseInt(pair, 16));
  const [mined, tx, digestBytes] = await Promise.all([
    rpc("eth_getTransactionReceipt", [record.txHash]),
    rpc("eth_getTransactionByHash", [record.txHash]),
    crypto.subtle.digest("SHA-256", values),
  ]);
  const digest =
    "0x" + Array.from(new Uint8Array(digestBytes), (b) => b.toString(16).padStart(2, "0")).join("");
  const log = matchEvent(
    mined,
    target,
    record.txHash,
    [EXECUTION_SETTLED, digest, receipt.txHash, receipt.postRoot],
    "0x" + word(receipt.amount) + word(receipt.output),
  );
  const sender = address(mined.from, "operator");
  if (
    tx?.hash !== record.txHash ||
    address(tx.to, "settlement target") !== target ||
    address(tx.from, "sender") !== sender ||
    tx.value !== "0x0" ||
    BigInt(tx.chainId) !== CHAIN_ID ||
    tx.blockHash !== mined.blockHash ||
    tx.blockNumber !== mined.blockNumber ||
    tx.transactionIndex !== mined.transactionIndex ||
    tx.input !== input ||
    proof.evidenceDigest !== digest ||
    (record.operator !== undefined && address(record.operator, "operator") !== sender) ||
    (record.vaultId !== undefined && record.vaultId !== receipt.before.vault) ||
    (record.block !== undefined && record.block !== Number(mined.blockNumber)) ||
    (record.blockHash !== undefined && record.blockHash !== mined.blockHash) ||
    (record.executionEvent !== undefined &&
      (record.executionEvent.receiptDigest !== digest ||
        record.executionEvent.logIndex !== Number(log.logIndex)))
  )
    fail("settlement transaction does not match the signed swap");
  return { mined, sender, digest };
}

async function verifyLedger(receipt, reserve, { mined, digest }) {
  const { after, txHash, postRoot } = receipt;
  const { balances } = receipt.proofs.execution.settlement;
  const block = atBlock(mined);
  const read = (target, field, arg = "") => call(target, SELECTOR[field] + arg, field, block);
  const expected = {
    usdc: after.usdc,
    btc: after.btc,
    epoch: after.epoch,
    actionNonce: after.actionNonce,
    spent: BigInt(after.used) * 1_000_000n,
    lastPostRoot: postRoot,
    pendingPreRoot: 0,
    reserve: reserve.reserve,
  };
  for (const field of ["usdc", "btc", "epoch", "actionNonce", "used"])
    if (balances[field] !== after[field]) fail("settled balances differ from Move");
  const checks = [
    ...Object.entries(expected).map(([field, value]) => [reserve.execution, field, value]),
    [reserve.execution, "settled", 1, digest.slice(2)],
    [reserve.execution, "settledTransactions", 1, txHash.slice(2)],
    [reserve.reserve, "ownerFunded", 1],
    [reserve.reserve, "makerFunded", 1],
    [reserve.usdc, "balanceOf", 20_000_000_000n, paddedAddress(reserve.reserve)],
    [reserve.btc, "balanceOf", 36_000_000n, paddedAddress(reserve.reserve)],
  ];
  await Promise.all(
    checks.map(async ([target, field, value, arg]) => {
      const result = await read(target, field, arg);
      if (result !== "0x" + word(value)) fail("unexpected settlement state: " + field);
    }),
  );
}

// When the engine is offline the owner supplies a saved reserve address.
// Never use an address from a file as the trusted reserve.
async function savedReserve(contract, receipt) {
  const target = address(contract, "saved reserve");
  const { owner, vault, instance, agent } = receipt.before;
  await requireAnvil(owner);
  const record = receipt.proofs.execution.settlement;
  const mined = await rpc("eth_getTransactionReceipt", [record.txHash]);
  if (!HASH.test(mined?.blockHash) || mined.transactionHash !== record.txHash)
    fail("missing settlement receipt");
  const reserve = { reserve: target, chainId: Number(CHAIN_ID) };
  await Promise.all(
    ["execution", "usdc", "btc", "maker"].map(async (name) => {
      reserve[name] = wordAddress(await call(target, SELECTOR[name], name, atBlock(mined)), name);
    }),
  );
  return { owner, vault, instance, agent, reserve };
}

// Only offered after the browser worker has verified SP1. No signature or send.
export async function verifyReserveSettlement(expected, receipt) {
  const source = provider();
  const state = typeof expected === "string" ? await savedReserve(expected, receipt) : expected;
  const { owner, reserve } = normalized(state);
  const { before, after } = receipt;
  const { agent, vault, instance } = state;
  if (
    !receipt.ok ||
    receipt.type !== "swap" ||
    ["agent", "vault", "instance", "owner"].some((k) => state[k] !== before[k] || before[k] !== after[k])
  )
    fail("receipt belongs to another vault");
  await requireAnvil(owner);
  const fill = await checkFill(receipt, reserve);
  const { mined, sender } = fill;
  const { authorization, verifier } = receipt.proofs.execution.settlement;
  const { verifyReserveCode } = await import("./reserve-code.js");
  const readCode = (target) => rpc("eth_getCode", [target, atBlock(mined)]);
  await verifyReserveCode({
    readCode,
    owner,
    reserve,
    operator: sender,
    verifier: address(verifier, "verifier"),
    agent,
    vault,
    programKey: EXECUTION_KEY,
    instance,
    mandated: Boolean(authorization),
  });
  await verifyLedger(receipt, reserve, fill);
  if (authorization) {
    await verifyRegistration(before, reserve.execution, authorization, mined);
  }
  await requireAnvil(owner);
  if (source !== provider()) fail("wallet changed while checking the receipt");
  return { block: Number(mined.blockNumber), blockHash: mined.blockHash, mandate: Boolean(authorization) };
}

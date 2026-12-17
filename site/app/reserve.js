/** Local Anvil-only transaction boundary for the optional Autopilot test reserve. */
const CHAIN_ID = 31337n;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const HASH = /^0x[0-9a-fA-F]{64}$/;
const HEX = /^0x[0-9a-fA-F]*$/;
const ACTIONS = new Set(["approveUsdc", "approveBtc", "deposit", "freeze", "withdraw", "cancelOwner"]);
const ALLOWANCE = Object.freeze({ approveUsdc: 20_000_000_000n, approveBtc: 6_000_000n });
// Fixed selectors generated with `cast sig`.
const SELECTOR = Object.freeze({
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

async function call(to, data, label) {
  const result = await rpc("eth_call", [{ to, data }, "latest"]);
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
  const args = [state.budget, state.cap, state.slippageBps, state.expiresAt, state.epoch - 1];
  const fields = args.map((n) => BigInt(n).toString(16).padStart(64, "0")).join("");
  const [instance, agent, vault, epoch, recorded, expected, mined] = await Promise.all([
    ...["instance", "agent", "vault", "authorizedEpoch", "mandateDigest"].map((field) =>
      call(execution, SELECTOR[field], field),
    ),
    call(execution, SELECTOR.digestFor + fields, "signed limits"),
    rpc("eth_getTransactionReceipt", [authorization.txHash]),
  ]);
  if (
    instance !== state.instance ||
    agent !== state.agent ||
    vault !== state.vault ||
    wordUint(epoch, "authorized epoch") !== BigInt(state.epoch) ||
    recorded !== expected ||
    expected !== authorization.digest ||
    mined?.status !== "0x1" ||
    mined.to?.toLowerCase() !== execution ||
    mined.transactionHash !== authorization.txHash
  )
    fail("The registered grant does not match your Move vault and limits");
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
  if (key.toLowerCase() !== "0x00f8d064e9ea00246f46cb053e8a662eb640c71d23a083f734edd7a74d234ee8")
    fail("unrecognized Move execution program");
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

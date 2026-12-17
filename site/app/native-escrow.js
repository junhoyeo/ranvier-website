// SPDX-License-Identifier: AGPL-3.0-or-later
// Wallet transaction boundary for NativeStrategy.  It deliberately exposes only
// ABI calls that preserve the contract's fixed-owner custody rules.
import { verifyNativeCode } from "./native-code.js";
const CHAIN = 31337n;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const HASH = /^0x[0-9a-fA-F]{64}$/;
const SELECTOR = Object.freeze({
  instance: "0x022ec095",
  usdcToken: "0x11eac855",
  btcToken: "0x074bc101",
  approve: "0x095ea7b3",
  deposit: "0xd00b7833",
  claimWithdrawal: "0x71af55ee",
  claimFrozenBalance: "0x781ae23a",
  refundUnconsumed: "0x84d0ba9f",
  requestRecovery: "0x7682c3e3",
  freeze: "0x62a5af3b",
});
const EVENT = Object.freeze({
  deposit: "0xcc0e0a9a846509b236892bda015576b1d4fb7962c5c41457560afd4c09f3835b",
  withdrawal: "0x0cf557b35dc2c16d384f477cf32ec8653548e1854dd6e1904030740beb71192a",
  balanceClaimed: "0x46bb9369eea19886443267b9887dda415d38bb3a46fd1a07f112967c86e70f5c",
  refund: "0x55bad4e5bc80a9e042a385a60eefb80396e9965402f0a9e18b27450f028f5e19",
  recoveryRequested: "0xfa8c244a7c4de8d7e31700e135192a8aec1349b2cf0f43bdb495fbe678cc678e",
  frozen: "0x53bb89cd667e69bedb1289d33e6e8c1b9a39aa6a521e87eba75909388d61b5a8",
});
const fail = (message) => {
  throw new Error(`Ranvier Native Escrow: ${message}`);
};
const address = (value, name) => {
  if (typeof value !== "string" || !ADDRESS.test(value)) fail(`${name} must be an address`);
  return value.toLowerCase();
};
const hash = (value, name) => {
  if (typeof value !== "string" || !HASH.test(value)) fail(`${name} must be bytes32`);
  return value.toLowerCase();
};
const word = (value) => {
  const out = BigInt(value).toString(16);
  if (out.length > 64 || BigInt(value) < 0n) fail("uint64 amount is invalid");
  return out.padStart(64, "0");
};
const addrWord = (value) => address(value, "address").slice(2).padStart(64, "0");
const uint = (value, name) => {
  if (!Number.isSafeInteger(value) || value < 0) fail(`${name} must be a safe integer`);
  return value;
};
function wallet() {
  if (!window.ethereum?.request) fail("an EIP-1193 wallet is required");
  return window.ethereum;
}
async function account() {
  const value = (await wallet().request({ method: "eth_accounts" }))[0];
  return address(value, "selected wallet");
}
async function chain() {
  const value = await wallet().request({ method: "eth_chainId" });
  if (typeof value !== "string" || !/^0x[0-9a-f]+$/i.test(value) || BigInt(value) !== CHAIN)
    fail("select Anvil chain 31337 in your wallet");
}
async function rpc(method, params) {
  const value = await wallet().request({ method, params });
  return value;
}
async function call(to, data, name) {
  const value = await rpc("eth_call", [{ to, data }, "latest"]);
  if (typeof value !== "string" || !/^0x[0-9a-f]+$/i.test(value)) fail(`${name} returned invalid data`);
  return value.toLowerCase();
}
function wordAddress(value, name) {
  if (!/^0x[0-9a-f]{64}$/i.test(value)) fail(`${name} returned invalid word`);
  return address("0x" + value.slice(-40), name);
}
function wordBytes32(value, name) {
  return hash(value, name);
}
async function verify(state) {
  const market = state?.market;
  if ((await account()) !== address(state?.owner, "vault owner")) fail("select the original wallet");
  if (!market || market.mode !== "escrow" || market.chainId !== Number(CHAIN))
    fail("escrow market is not available on Anvil");
  const escrow = address(market.escrow, "escrow"),
    usdc = address(market.usdcToken, "USDC token"),
    btc = address(market.btcToken, "BTC token");
  const [code, instance, boundUsdc, boundBtc] = await Promise.all([
    rpc("eth_getCode", [escrow, "latest"]),
    call(escrow, SELECTOR.instance, "escrow.instance()"),
    call(escrow, SELECTOR.usdcToken, "escrow.usdcToken()"),
    call(escrow, SELECTOR.btcToken, "escrow.btcToken()"),
  ]);
  if (typeof code !== "string" || code === "0x") fail("escrow contract code is missing");
  if (
    wordBytes32(instance, "escrow.instance()") !== hash(state.instance, "state.instance") ||
    wordAddress(boundUsdc, "escrow.usdcToken()") !== usdc ||
    wordAddress(boundBtc, "escrow.btcToken()") !== btc
  )
    fail("escrow identity or token bindings do not match the signed market");
  const identity = {
    readCode: (contract) => rpc("eth_getCode", [address(contract, "contract"), "latest"]),
    operator: market.operator,
    verifier: market.verifier,
    strategy: escrow,
    usdc,
    btc,
    maker: market.maker,
    programKey: market.programKey,
    instance: state.instance,
    genesisRoot: market.genesisRoot,
    genesisVersion: market.genesisVersion,
    inactivityDelay: market.inactivityDelay,
    usdcSupply: market.usdcSupply,
    btcSupply: market.btcSupply,
  };
  try {
    await verifyNativeCode(identity);
  } catch (error) {
    fail(error.message.replace(/^Ranvier Native code: /, "trusted escrow code check failed: "));
  }
  return Object.freeze({ escrow, usdc, btc });
}
async function wait(hashValue, owner, destination) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const receipt = await rpc("eth_getTransactionReceipt", [hashValue]);
    if (receipt) {
      if (
        receipt.status !== "0x1" ||
        String(receipt.transactionHash).toLowerCase() !== hashValue ||
        address(receipt.from, "receipt sender") !== owner ||
        address(receipt.to, "receipt destination") !== destination
      )
        fail("Anvil transaction receipt is not the requested successful call");
      return receipt;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  fail("Anvil transaction was not mined in time");
}
async function send(owner, to, data) {
  await chain();
  if ((await account()) !== owner) fail("selected wallet changed before escrow transaction");
  const txHash = await rpc("eth_sendTransaction", [{ from: owner, to, data, value: "0x0" }]);
  if (!HASH.test(txHash)) fail("wallet returned an invalid transaction hash");
  const receipt = await wait(txHash.toLowerCase(), owner, to);
  if ((await account()) !== owner) fail("selected wallet changed during escrow transaction");
  return receipt;
}
function oneLog(receipt, escrow, topic, name) {
  const logs = receipt.logs?.filter(
    (log) => String(log.address).toLowerCase() === escrow && log.topics?.[0] === topic,
  );
  if (!Array.isArray(logs) || logs.length !== 1) fail(`${name} event was not emitted exactly once`);
  return logs[0];
}
export async function depositEscrow(state, usdc, btc) {
  usdc = uint(usdc, "USDC deposit");
  btc = uint(btc, "BTC deposit");
  if (usdc === 0 && btc === 0) fail("deposit at least one test asset");
  await chain();
  const owner = await account(),
    bound = await verify(state);
  if (state.owner && address(state.owner, "state.owner") !== owner)
    fail("escrow deposit must use the market owner");
  if (usdc) await send(owner, bound.usdc, SELECTOR.approve + addrWord(bound.escrow) + word(usdc));
  if (btc) await send(owner, bound.btc, SELECTOR.approve + addrWord(bound.escrow) + word(btc));
  const receipt = await send(owner, bound.escrow, SELECTOR.deposit + word(usdc) + word(btc));
  const log = oneLog(receipt, bound.escrow, EVENT.deposit, "Deposited");
  if (
    log.topics.length !== 3 ||
    address("0x" + log.topics[2].slice(-40), "deposit owner") !== owner ||
    !/^0x[0-9a-f]{128}$/i.test(log.data) ||
    BigInt("0x" + log.data.slice(2, 66)) !== BigInt(usdc) ||
    BigInt("0x" + log.data.slice(66)) !== BigInt(btc)
  )
    fail("deposit event does not match the approved test assets");
  return receipt.transactionHash;
}
export async function claimWithdrawal(state, claim) {
  if (!claim || !Number.isSafeInteger(claim.nonce) || claim.nonce < 0 || claim.paid)
    fail("select an unpaid withdrawal claim");
  await chain();
  const owner = await account(),
    bound = await verify(state);
  const receipt = await send(owner, bound.escrow, SELECTOR.claimWithdrawal + word(claim.nonce));
  oneLog(receipt, bound.escrow, EVENT.withdrawal, "WithdrawalClaimed");
  return receipt.transactionHash;
}
export async function claimFrozenBalance(state) {
  await chain();
  const owner = await account(),
    bound = await verify(state);
  const receipt = await send(owner, bound.escrow, SELECTOR.claimFrozenBalance);
  oneLog(receipt, bound.escrow, EVENT.balanceClaimed, "FrozenBalanceClaimed");
  return receipt.transactionHash;
}
export async function refundUnconsumed(state, depositId) {
  if (!Number.isSafeInteger(depositId) || depositId < 1) fail("invalid deposit ID");
  await chain();
  const owner = await account(),
    bound = await verify(state);
  const receipt = await send(owner, bound.escrow, SELECTOR.refundUnconsumed + word(depositId));
  oneLog(receipt, bound.escrow, EVENT.refund, "DepositRefunded");
  return receipt.transactionHash;
}
/** A registered owner with outstanding assets can request recovery. */
export async function requestRecovery(state) {
  await chain();
  const owner = await account(),
    bound = await verify(state);
  const receipt = await send(owner, bound.escrow, SELECTOR.requestRecovery);
  oneLog(receipt, bound.escrow, EVENT.recoveryRequested, "RecoveryRequested");
  return receipt.transactionHash;
}
/** Permissionless NativeStrategy terminal freeze after its on-chain delay. */
export async function freezeEscrow(state) {
  await chain();
  const owner = await account(),
    bound = await verify(state);
  const receipt = await send(owner, bound.escrow, SELECTOR.freeze);
  oneLog(receipt, bound.escrow, EVENT.frozen, "Frozen");
  return receipt.transactionHash;
}

// A card identifies the deployment only. Rebuild rights at a single current block,
// including claims or refunds issued after the card was saved.
export async function inspectRecovery(state) {
  await chain();
  const { escrow } = await verify(state);
  const owner = address(state.owner, "owner");
  const block = await rpc("eth_getBlockByNumber", ["latest", false]);
  const read = async (selector, args = "", words = 1) => {
    const value = await rpc("eth_call", [{ to: escrow, data: "0x" + selector + args }, block.number]);
    if (!/^0x[0-9a-f]+$/i.test(value) || value.length !== 2 + 64 * words) fail("bad recovery response");
    return value.slice(2).match(/.{64}/g);
  };
  const num = (x) => uint(Number(BigInt("0x" + x)), "amount");
  const single = async (selector, args) => num((await read(selector, args))[0]);
  const who = addrWord(owner);
  if ((await single("c3c5a547", who)) !== 1) fail("account is not registered");
  const [locked, requested, last, count, free, consumed, total] = await Promise.all([
    single("054f7d9c"),
    single("872eaf49"),
    single("0c9204b8"),
    single("a45f4edc", who),
    read("27e235e3", who, 3),
    single("befd565d"),
    single("2dfdf0b5"),
  ]);
  const claims = [],
    refunds = [];
  for (let i = 0; i < count; i++) {
    const nonce = await single("d69b9c75", who + word(i));
    const [id] = await read("f4ccfe13", who + word(nonce));
    const [usdc, btc, paid] = await read("f845fe19", id, 3);
    if (!num(paid)) claims.push({ nonce, usdc: num(usdc), btc: num(btc), paid: false });
  }
  for (let i = consumed + 1; i <= total; i++) {
    const [user, usdc, btc, paid] = await read("8c32a2b1", word(i), 4);
    if (user.toLowerCase() === who && !num(paid)) refunds.push({ id: i, usdc: num(usdc), btc: num(btc) });
  }
  if ((await rpc("eth_getBlockByNumber", [block.number, false]))?.hash !== block.hash)
    fail("chain changed, retry");
  const due = Math.min(last, requested || last) + state.market.inactivityDelay;
  return {
    claims,
    refunds,
    requested,
    due,
    frozen: !!locked,
    canFreeze: BigInt(block.timestamp) >= BigInt(due),
    balance: { usdc: num(free[0]), btc: num(free[1]) },
    block: Number(BigInt(block.number)),
  };
}

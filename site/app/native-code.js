// SPDX-License-Identifier: AGPL-3.0-or-later
// Read-only bytecode authentication for the optional Native Market escrow.
import { NATIVE_CODE_PINS } from "./native-code-pins.js";

const ADDRESS = /^0x[0-9a-f]{40}$/i;
const WORD = /^0x[0-9a-f]{64}$/i;
const HEX = /^0x[0-9a-f]*$/i;
const PROGRAM_KEY = "0x00851406273fdc93ca000efec792d59fbc20cd1c6dadde825dfed0df00004b5b";

const fail = (message) => {
  throw new Error(`Ranvier Native code: ${message}`);
};
const address = (value, name) => {
  if (typeof value !== "string" || !ADDRESS.test(value)) fail(`${name} must be an EVM address`);
  return value.toLowerCase();
};
const bytes32 = (value, name) => {
  if (typeof value !== "string" || !WORD.test(value)) fail(`${name} must be bytes32`);
  return value.toLowerCase();
};
const uint = (value, name) => {
  if (typeof value !== "bigint" || value < 0n) fail(`${name} must be an unsigned integer`);
  const result = new Uint8Array(32);
  let pending = value;
  for (let index = 31; index >= 0; index -= 1) {
    result[index] = Number(pending & 0xffn);
    pending >>= 8n;
  }
  if (pending) fail(`${name} exceeds uint256`);
  return result;
};
const wordAddress = (value, name) => {
  const valueAddress = address(value, name);
  return Uint8Array.from(("0".repeat(24) + valueAddress.slice(2)).match(/../g), (pair) => Number.parseInt(pair, 16));
};
const wordBytes32 = (value, name) =>
  Uint8Array.from(bytes32(value, name).slice(2).match(/../g), (pair) => Number.parseInt(pair, 16));
const wordHash = wordBytes32;

async function sha256(value) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", value)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

async function check(readCode, contract, role, values) {
  const pin = NATIVE_CODE_PINS[role];
  const code = await readCode(contract);
  if (typeof code !== "string" || !HEX.test(code) || code.length !== pin.size * 2 + 2)
    fail(`${role} runtime length does not match`);
  const runtime = Uint8Array.from(code.slice(2).match(/../g), (pair) => Number.parseInt(pair, 16));
  const required = Object.keys(pin.immutables).sort();
  const supplied = Object.keys(values).sort();
  if (required.length !== supplied.length || required.some((name, index) => name !== supplied[index]))
    fail(`${role} immutable declarations differ from the trusted contract`);
  for (const [name, offsets] of Object.entries(pin.immutables)) {
    const expected = values[name];
    if (!(expected instanceof Uint8Array) || expected.length !== 32) fail(`${role}.${name} is invalid`);
    for (const offset of offsets) {
      const actual = runtime.slice(offset, offset + 32);
      if (actual.length !== 32 || actual.some((byte, index) => byte !== expected[index]))
        fail(`${role}.${name} does not match`);
      runtime.fill(0, offset, offset + 32);
    }
  }
  if ((await sha256(runtime)) !== pin.sha256) fail(`${role} runtime hash does not match`);
}

/**
 * Verify the exact deployed RVNM strategy, both test tokens, and SP1 verifier.
 * `readCode` is intentionally the only network boundary and must only issue a
 * read-only `eth_getCode` request on an already selected development chain.
 */
export async function verifyNativeCode({
  readCode,
  operator,
  verifier,
  strategy,
  usdc,
  btc,
  maker,
  programKey,
  instance,
  genesisRoot,
  genesisVersion,
  inactivityDelay,
  usdcSupply,
  btcSupply,
}) {
  if (typeof readCode !== "function") fail("readCode is required");
  const contracts = {
    operator: address(operator, "operator"),
    verifier: address(verifier, "verifier"),
    strategy: address(strategy, "strategy"),
    usdc: address(usdc, "USDC"),
    btc: address(btc, "BTC"),
    maker: address(maker, "maker"),
    programKey: bytes32(programKey, "program key"),
    instance: bytes32(instance, "instance"),
    genesisRoot: bytes32(genesisRoot, "genesis root"),
  };
  if (contracts.programKey !== PROGRAM_KEY) fail("unrecognized RVNM program key");
  const version = BigInt(genesisVersion);
  const delay = BigInt(inactivityDelay);
  const totalUsdc = BigInt(usdcSupply);
  const totalBtc = BigInt(btcSupply);
  if (version < 0n || delay <= 0n || totalUsdc <= 0n || totalBtc <= 0n)
    fail("invalid Native Market numeric identity");
  const verifierHash = NATIVE_CODE_PINS.verifier.keccak256;
  await Promise.all([
    check(readCode, contracts.strategy, "strategy", {
      btcToken: wordAddress(contracts.btc, "BTC"),
      genesisRoot: wordBytes32(contracts.genesisRoot, "genesis root"),
      genesisVersion: uint(version, "genesis version"),
      inactivityDelay: uint(delay, "inactivity delay"),
      instance: wordBytes32(contracts.instance, "instance"),
      maker: wordAddress(contracts.maker, "maker"),
      operator: wordAddress(contracts.operator, "operator"),
      programKey: wordBytes32(contracts.programKey, "program key"),
      usdcToken: wordAddress(contracts.usdc, "USDC"),
      verifier: wordAddress(contracts.verifier, "verifier"),
      verifierCodehash: wordHash(verifierHash, "verifier code hash"),
    }),
    check(readCode, contracts.usdc, "token", {
      decimals: uint(6n, "USDC decimals"),
      totalSupply: uint(totalUsdc, "USDC supply"),
    }),
    check(readCode, contracts.btc, "token", {
      decimals: uint(8n, "BTC decimals"),
      totalSupply: uint(totalBtc, "BTC supply"),
    }),
    check(readCode, contracts.verifier, "verifier", {}),
  ]);
  return { verified: true, contracts };
}

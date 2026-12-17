// SPDX-License-Identifier: AGPL-3.0-or-later
// Authenticate the optional loopback Anvil reserve contracts before a wallet
// trusts a settlement. This is a read-only check over code returned by a
// caller-provided EIP-1193 transport.
import { RESERVE_CODE_PINS } from "./reserve-code-pins.js";

const ADDRESS = /^0x[0-9a-f]{40}$/i;
const WORD = /^0x[0-9a-f]{64}$/i;
const HEX = /^0x[0-9a-f]*$/i;
const PROGRAM_KEY = "0x00f8d064e9ea00246f46cb053e8a662eb640c71d23a083f734edd7a74d234ee8";
const USDC_SUPPLY = 20_000_000_000n;
const BTC_SUPPLY = 36_000_000n;
const MAKER_BTC = 30_000_000n;

const fail = (message) => {
  throw new Error(`Ranvier reserve code: ${message}`);
};
const lowerAddress = (value, name) => {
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
const addressWord = (value, name) => {
  const address = lowerAddress(value, name);
  return Uint8Array.from(("0".repeat(24) + address.slice(2)).match(/../g), (pair) =>
    Number.parseInt(pair, 16),
  );
};
const bytes32Word = (value, name) =>
  Uint8Array.from(bytes32(value, name).slice(2).match(/../g), (pair) => Number.parseInt(pair, 16));

async function digest(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");
}

async function checkCode(readCode, address, pin, role, values) {
  if (!pin) fail(`unknown pinned contract ${role}`);
  const code = await readCode(address);
  if (typeof code !== "string" || !HEX.test(code) || code.length !== pin.size * 2 + 2)
    fail(`${role} runtime length does not match`);
  const runtime = Uint8Array.from(code.slice(2).match(/../g), (pair) => Number.parseInt(pair, 16));
  const immutableNames = Object.keys(pin.immutables).sort();
  const supplied = Object.keys(values).sort();
  if (
    immutableNames.length !== supplied.length ||
    immutableNames.some((name, index) => name !== supplied[index])
  )
    fail(`${role} immutable declarations differ from the trusted contract`);
  for (const [name, offsets] of Object.entries(pin.immutables)) {
    const expected = values[name];
    if (!(expected instanceof Uint8Array) || expected.length !== 32)
      fail(`invalid ${role}.${name} immutable`);
    for (const offset of offsets) {
      const actual = runtime.slice(offset, offset + 32);
      if (actual.length !== 32 || actual.some((value, index) => value !== expected[index]))
        fail(`${role}.${name} does not match`);
      runtime.fill(0, offset, offset + 32);
    }
  }
  if ((await digest(runtime)) !== pin.sha256) fail(`${role} runtime hash does not match`);
}

/**
 * Verify the complete bytecode identity of an Anvil reserve. The caller must
 * supply a read-only `eth_getCode` function; this module never sends a transaction.
 */
export async function verifyReserveCode({
  readCode,
  owner,
  reserve,
  operator,
  verifier,
  agent,
  vault,
  programKey,
  instance,
  mandated,
}) {
  if (typeof readCode !== "function") fail("readCode is required");
  if (typeof mandated !== "boolean") fail("mandated must be boolean");
  const normalized = {
    owner: lowerAddress(owner, "owner"),
    operator: lowerAddress(operator, "operator"),
    verifier: lowerAddress(verifier, "verifier"),
    agent: bytes32(agent, "agent"),
    vault: bytes32(vault, "vault"),
    programKey: bytes32(programKey, "program key"),
    instance: bytes32(instance, "instance"),
    execution: lowerAddress(reserve?.execution, "reserve.execution"),
    reserve: lowerAddress(reserve?.reserve, "reserve.reserve"),
    usdc: lowerAddress(reserve?.usdc, "reserve.usdc"),
    btc: lowerAddress(reserve?.btc, "reserve.btc"),
    maker: lowerAddress(reserve?.maker, "reserve.maker"),
  };
  if (normalized.programKey !== PROGRAM_KEY) fail("unrecognized Move execution program");
  if (!mandated && normalized.instance === "0x" + "00".repeat(32))
    fail("legacy execution requires its instance");
  const executionValues = {
    agent: bytes32Word(normalized.agent, "agent"),
    moveChainId: uint(4n, "Move chain ID"),
    operator: addressWord(normalized.operator, "operator"),
    owner: addressWord(normalized.owner, "owner"),
    programKey: bytes32Word(normalized.programKey, "program key"),
    vaultId: bytes32Word(normalized.vault, "vault"),
    verifier: addressWord(normalized.verifier, "verifier"),
  };
  const mandatedValues = {
    ...executionValues,
    instance: bytes32Word(normalized.instance, "instance"),
  };
  await Promise.all([
    checkCode(
      readCode,
      normalized.execution,
      mandated ? RESERVE_CODE_PINS.current.mandated : RESERVE_CODE_PINS.legacy.execution,
      mandated ? "mandated" : "legacy execution",
      mandated ? mandatedValues : executionValues,
    ),
    checkCode(readCode, normalized.reserve, RESERVE_CODE_PINS.current.reserve, "reserve", {
      btc: addressWord(normalized.btc, "BTC"),
      execution: addressWord(normalized.execution, "execution"),
      maker: addressWord(normalized.maker, "maker"),
      makerBtcLiquidity: uint(MAKER_BTC, "maker BTC liquidity"),
      owner: addressWord(normalized.owner, "owner"),
      usdc: addressWord(normalized.usdc, "USDC"),
    }),
    checkCode(readCode, normalized.usdc, RESERVE_CODE_PINS.current.usdc, "USDC", {
      decimals: uint(6n, "USDC decimals"),
      totalSupply: uint(USDC_SUPPLY, "USDC supply"),
    }),
    checkCode(readCode, normalized.btc, RESERVE_CODE_PINS.current.btc, "BTC", {
      decimals: uint(8n, "BTC decimals"),
      totalSupply: uint(BTC_SUPPLY, "BTC supply"),
    }),
    checkCode(readCode, normalized.verifier, RESERVE_CODE_PINS.current.verifier, "verifier", {}),
  ]);
  return { verified: true, mandated, contracts: normalized };
}

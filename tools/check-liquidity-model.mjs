// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { liquidityFor, priceRange, tokenRates, validateQuote } from "../site/app/liquidity-model.js";

// Depositing 1,000 tUSDC at ±10% in the Move genesis pool. The range and
// exact wallet debits are from the VM; signer and identifiers are synthetic.
const word = digit => "0x" + digit.repeat(64);
const origin = "https://ranvier.test";
const state = {
  profile: "ranvier-liquidity-v1", evmOwner: "0x" + "a".repeat(40), owner: word("1"),
  instance: word("2"), pool: word("3"), assetX: word("4"), assetY: word("5"), head: word("6"),
  version: 12, nonce: 0, nextPositionId: 2, feeRate: 3000, tickSpacing: 60, usdcIsX: true,
  sqrtPriceX64: "652190891266639110", currentTick: -66850, price: "80000", liquidity: "60000000000",
  reserveX: "492104803684", reserveY: "622723774", balanceX: "100000000000", balanceY: "200000000",
  ranges: [{ lower: -73800, upper: -60000, liquidity: "60000000000" }], positions: [], events: [],
};
const input = { op: "add", lower: -67800, upper: -65820, liquidity: "704735513" };
const preview = {
  ...input, positionId: 2, newPosition: true, amount: "0", debitX: "1000000000", debitY: "1156435",
  creditX: "0", creditY: "0", principalX: "1000000000", principalY: "1156435", feesX: "0", feesY: "0", feeX: "0",
};
const fields = spec => spec.split(/\s+/).map(field => {
  const [name, type] = field.split(":");
  return { name, type };
});

function quote() {
  const expiresAt = Math.floor(Date.now() / 1000) + 300;
  const { op, ...terms } = preview;
  const { instance, pool, assetX, assetY, nonce, version, head } = state;
  const typedData = {
    domain: { name: "Ranvier Liquidity", version: "1", chainId: 1, salt: instance },
    primaryType: "LiquidityAction",
    types: {
      EIP712Domain: fields("name:string version:string chainId:uint256 salt:bytes32"),
      LiquidityAction: fields("owner:address origin:string instance:bytes32 network:string moveOwner:bytes32 " +
        "pool:bytes32 assetX:bytes32 assetY:bytes32 operation:string positionId:uint64 newPosition:bool " +
        "lower:int32 upper:int32 liquidity:uint64 amount:uint64 debitX:uint64 debitY:uint64 creditX:uint64 " +
        "creditY:uint64 principalX:uint64 principalY:uint64 feesX:uint64 feesY:uint64 feeX:uint64 " +
        "expiresAt:uint64 nonce:uint64 version:uint64 head:bytes32"),
    },
    message: { owner: state.evmOwner, origin, instance, network: "local-test-only", moveOwner: state.owner,
      pool, assetX, assetY, operation: op, ...terms, expiresAt, nonce, version, head },
  };
  return { state, typedData, preview: { ...preview }, expiresAt };
}

test("the reviewed range and exact debits agree with the native Move quote", () => {
  const range = priceRange(72000, 88000);
  assert.deepEqual(range, { lower: input.lower, upper: input.upper });
  assert.equal(String(liquidityFor(tokenRates(range, state.sqrtPriceX64).x, preview.debitX)), input.liquidity);
  assert.doesNotThrow(() => validateQuote(quote(), state, input, origin));
});

test("reject schema, account, domain, checkpoint and amount changes before signing", () => {
  const changes = {
    "wrong network": q => q.typedData.domain.chainId++,
    "changed origin": q => { q.typedData.message.origin = "https://other.test"; },
    "different signer": q => { q.typedData.message.owner = "0x" + "b".repeat(40); },
    "different pool": q => { q.typedData.message.pool = word("7"); },
    "stale checkpoint": q => q.typedData.message.version--,
    "expired quote": q => { q.expiresAt = q.typedData.message.expiresAt = 1; },
    "unexpected field": q => { q.typedData.message.delegate = true; },
    "extra type": q => { q.typedData.types.Other = []; },
    "noncanonical order": q => q.typedData.types.LiquidityAction.reverse(),
    "wrong integer width": q => { q.typedData.types.LiquidityAction[9].type = "uint256"; },
    "changed range": q => { q.typedData.message.lower = q.preview.lower -= 60; },
    "changed debit": q => { q.typedData.message.debitY = q.preview.debitY = "1156436"; },
  };
  for (const [reason, change] of Object.entries(changes)) {
    const value = quote();
    change(value);
    assert.throws(() => validateQuote(value, state, input, origin), /Invalid liquidity/, reason);
  }
});

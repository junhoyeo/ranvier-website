// SPDX-License-Identifier: AGPL-3.0-or-later
// The pool quotes raw Y/X. The editor displays tUSDC (6 dp) per tBTC (8 dp).
export const BOUND = 443580;
export const MAX_AMOUNT = (1n << 64n) - 1n;
const Q64 = 1n << 64n;
const SPACING = 60;
export const priceAt = tick => 100 / 1.0001 ** tick;
export const inRange = (range, tick) => range.lower <= tick && tick < range.upper;
export const fullRange = range => range.lower === -BOUND && range.upper === BOUND;

export function priceRange(min, max) {
  const tick = price => Math.round(Math.log(100 / price) / Math.log(1.0001) / SPACING) * SPACING;
  const lower = tick(max), upper = tick(min);
  return min > 0 && min < max && lower < upper && lower >= -BOUND && upper <= BOUND
    ? { lower, upper } : null;
}

// Spacing is even, so the sqrt price has an integral exponent. Keep 128 guard
// bits during exponentiation, then floor to Q64.64 like Move's tick_math.
function sqrtAt(tick) {
  const unit = 1n << 192n;
  let price = unit;
  let base = tick < 0 ? unit * 10000n / 10001n : unit * 10001n / 10000n;
  for (let n = Math.abs(tick) / 2; n; n >>= 1) {
    if (n & 1) price = price * base / unit;
    base = base * base / unit;
  }
  return price >> 128n;
}

export function tokenRates(range, sqrtPriceX64) {
  const lo = sqrtAt(range.lower), hi = sqrtAt(range.upper);
  const current = BigInt(sqrtPriceX64);
  const mid = current < lo ? lo : current > hi ? hi : current;
  return { x: [(hi - mid) * Q64, hi * mid], y: [mid - lo, Q64] };
}

export function liquidityFor([numerator, denominator], amount) {
  return numerator ? BigInt(amount) * denominator / numerator : MAX_AMOUNT;
}

export function tokenAmounts(rates, liquidity, roundUp) {
  const amount = ([n, d]) => (BigInt(liquidity) * n + (roundUp ? d - 1n : 0n)) / d;
  return { x: amount(rates.x), y: amount(rates.y) };
}

export function parseAmount(value, decimals) {
  if (!/^\d{0,20}(?:\.\d*)?$/.test(value) || !/\d/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > decimals) return null;
  const result = BigInt(whole + fraction.padEnd(decimals, "0"));
  return result <= MAX_AMOUNT ? result : null;
}

export function decimal(value, decimals, group = false) {
  const digits = String(value).padStart(decimals + 1, "0");
  const whole = digits.slice(0, -decimals);
  const fraction = digits.slice(-decimals).replace(/0+$/, "");
  return (group ? BigInt(whole).toLocaleString("en-US") : whole) + (fraction ? "." + fraction : "");
}

const IDENTITY = ["instance", "owner", "pool", "assetX", "assetY"];
const MONEY = ["liquidity", "amount", "debitX", "debitY", "creditX", "creditY", "principalX", "principalY", "feesX", "feesY", "feeX"];
const TERMS = ["op", "positionId", "newPosition", "lower", "upper", ...MONEY];
const DOMAIN = { name: "string", version: "string", chainId: "uint256", salt: "bytes32" };
const ACTION = {
  owner: "address", origin: "string", instance: "bytes32", network: "string",
  moveOwner: "bytes32", pool: "bytes32", assetX: "bytes32", assetY: "bytes32", operation: "string",
  positionId: "uint64", newPosition: "bool", lower: "int32", upper: "int32",
  ...Object.fromEntries(MONEY.map(key => [key, "uint64"])),
  expiresAt: "uint64", nonce: "uint64", version: "uint64", head: "bytes32",
};
const uint = n => Number.isSafeInteger(n) && n >= 0;
const address = v => typeof v === "string" && /^0x[\da-f]{64}$/i.test(v);
const raw = (v, bits = 64) => typeof v === "string" && /^(0|[1-9]\d{0,38})$/.test(v) && BigInt(v) < (1n << BigInt(bits));
const matches = (a, b, keys) => keys.every(key => a[key] === b[key]);
const exact = (value, keys) => value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const rangeValid = r => r && [r.lower, r.upper].every(t => Number.isInteger(t) && Math.abs(t) <= BOUND && t % SPACING === 0) && r.lower < r.upper;
const schema = (fields, spec) => Array.isArray(fields) && fields.length === Object.keys(spec).length &&
  Object.entries(spec).every(([name, type], i) => exact(fields[i], ["name", "type"]) && fields[i].name === name && fields[i].type === type);

function check(valid) {
  if (!valid) throw new Error("Invalid liquidity review or state");
}

function validateTerms(p) {
  check(p && ["add", "remove", "collect", "swap"].includes(p.op) && uint(p.positionId) &&
    typeof p.newPosition === "boolean" && (!p.newPosition || p.op === "add") && MONEY.every(key => raw(p[key])));
  check(p.op === "swap" ? !p.positionId && p.lower === 0 && p.upper === 0 :
    p.positionId > 0 && rangeValid(p) && p.amount === "0" && p.feeX === "0");
}

export function validateLiquidity(s, evmOwner) {
  check(s?.profile === "ranvier-liquidity-v1" && typeof s.evmOwner === "string" && /^0x[\da-f]{40}$/i.test(s.evmOwner) &&
    s.evmOwner.toLowerCase() === evmOwner?.toLowerCase() && [...IDENTITY, "head"].every(key => address(s[key])));
  check(s.assetX !== s.assetY && s.usdcIsX === true && s.feeRate === 3000 && s.tickSpacing === SPACING &&
    ["version", "nonce", "nextPositionId"].every(key => uint(s[key])) && s.nextPositionId > 0 &&
    ["reserveX", "reserveY", "balanceX", "balanceY"].every(key => raw(s[key])) &&
    raw(s.liquidity, 128) && raw(s.sqrtPriceX64, 128) && s.sqrtPriceX64 !== "0" &&
    Number.isInteger(s.currentTick) && Math.abs(s.currentTick) <= 443636 && Number.isFinite(Number(s.price)) && Number(s.price) > 0);
  check(Array.isArray(s.ranges) && s.ranges.every(r => rangeValid(r) && raw(r.liquidity, 128)));
  check(Array.isArray(s.positions) && s.positions.every(p =>
    rangeValid(p) && uint(p.positionId) && p.positionId > 0 && address(p.position) && raw(p.liquidity, 128) &&
    ["principalX", "principalY", "owedX", "owedY", "feesX", "feesY"].every(key => raw(p[key])) &&
    BigInt(p.feesX) <= BigInt(p.owedX) && BigInt(p.feesY) <= BigInt(p.owedY)));
  check(Array.isArray(s.events));
  for (const event of s.events) {
    validateTerms(event);
    check(uint(event.id) && event.id > 0 && uint(event.time) && uint(event.version) && address(event.txHash));
  }
  return s;
}

export function samePool(next, state) {
  return matches(next, state, IDENTITY) && next.version >= state.version && next.nonce >= state.nonce;
}

// Bind every signed field to the account, the requested operation and the exact
// wallet deltas in the review. Never infer an authorization from a login.
export function validateQuote(quote, state, input, origin) {
  const { preview: p, typedData, expiresAt } = quote;
  const snapshot = validateLiquidity(quote.state, state.evmOwner);
  check(samePool(snapshot, state) && matches(snapshot, state, ["nonce", "version", "head", "sqrtPriceX64", "balanceX", "balanceY"]));
  validateTerms(p);
  const position = input.positionId ? state.positions.find(item => item.positionId === input.positionId) : null;
  const create = input.op === "add" && !input.positionId;
  check(p.op === input.op && p.newPosition === create &&
    p.positionId === (create ? state.nextPositionId : input.positionId ?? 0) &&
    p.liquidity === (input.liquidity ?? "0") && p.amount === (input.amount ?? "0") &&
    (p.op === "swap" || matches(p, create ? input : position, ["lower", "upper"])));
  const expected = { debitX: "0", debitY: "0", creditX: "0", creditY: "0",
    principalX: "0", principalY: "0", feesX: "0", feesY: "0", feeX: "0" };
  if (p.op === "swap") {
    check(p.creditY !== "0" && p.feeX !== "0" && BigInt(p.feeX) < BigInt(p.amount) && BigInt(p.creditY) <= BigInt(state.reserveY));
    Object.assign(expected, { debitX: input.amount, creditY: p.creditY, feeX: p.feeX });
  } else if (p.op === "collect") {
    for (const asset of ["X", "Y"]) {
      expected["credit" + asset] = position["owed" + asset];
      expected["fees" + asset] = position["fees" + asset];
      expected["principal" + asset] = String(BigInt(position["owed" + asset]) - BigInt(position["fees" + asset]));
    }
  } else {
    check(p.liquidity !== "0" && (p.op !== "remove" || BigInt(p.liquidity) <= BigInt(position.liquidity)));
    const amounts = tokenAmounts(tokenRates(p, state.sqrtPriceX64), p.liquidity, p.op === "add");
    expected.principalX = String(amounts.x);
    expected.principalY = String(amounts.y);
    if (p.op === "add") Object.assign(expected, { debitX: expected.principalX, debitY: expected.principalY });
  }
  check(matches(p, expected, Object.keys(expected)) && BigInt(p.debitX) <= BigInt(state.balanceX) &&
    BigInt(p.debitY) <= BigInt(state.balanceY));
  check(exact(typedData, ["domain", "primaryType", "types", "message"]));
  const { domain, primaryType, types, message } = typedData;
  check(primaryType === "LiquidityAction" && exact(types, ["EIP712Domain", "LiquidityAction"]) &&
    schema(types.EIP712Domain, DOMAIN) && schema(types.LiquidityAction, ACTION) &&
    exact(domain, Object.keys(DOMAIN)) && domain.name === "Ranvier Liquidity" &&
    domain.version === "1" && domain.chainId === 1 && domain.salt === state.instance);
  check(exact(message, Object.keys(ACTION)) && typeof message.owner === "string" &&
    message.owner.toLowerCase() === state.evmOwner.toLowerCase() && message.origin === origin &&
    message.network === "local-test-only" && message.moveOwner === state.owner &&
    matches(message, state, ["instance", "pool", "assetX", "assetY", "nonce", "version", "head"]) &&
    message.operation === input.op && matches(message, p, TERMS.slice(1)));
  const now = Math.floor(Date.now() / 1000);
  check(uint(expiresAt) && message.expiresAt === expiresAt && expiresAt > now && expiresAt <= now + 305);
  return quote;
}

export function validateResult(rawState, state, preview) {
  const next = validateLiquidity(rawState, state.evmOwner);
  const event = next.events[0];
  check(samePool(next, state) && next.head !== state.head && next.version > state.version && next.nonce === state.nonce + 1 &&
    event?.version === next.version && matches(event, preview, TERMS));
  for (const asset of ["X", "Y"]) {
    const net = BigInt(preview["credit" + asset]) - BigInt(preview["debit" + asset]);
    check(BigInt(next["balance" + asset]) === BigInt(state["balance" + asset]) + net &&
      BigInt(next["reserve" + asset]) === BigInt(state["reserve" + asset]) - net);
  }
  return next;
}

// SPDX-License-Identifier: AGPL-3.0-or-later
// Strict browser boundary for the separate Ranvier Native Market (RVNM) profile.
import { testMarket } from "./environment.js";

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const BYTES32 = /^0x[0-9a-fA-F]{64}$/;
const ACTIONS = new Set(["Grant", "Revoke"]);
const EXECUTIONS = new Set(["swap", "limit", "slip", "transfer"]);
const MARKET = "Ranvier tUSDC/tBTC 0.05%";
const VAULT_MODULE = `0x${"0".repeat(60)}5a17`;
const MAX_DURATION_HOURS = 168;

const fail = (message) => {
  throw new Error(`Ranvier Native Market: ${message}`);
};
const object = (value, name) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(`${name} must be an object`);
  return value;
};
const integer = (value, name, minimum = 0) => {
  if (!Number.isSafeInteger(value) || value < minimum) fail(`${name} must be a safe integer`);
  return value;
};
const address = (value, name) => {
  if (typeof value !== "string" || !ADDRESS.test(value)) fail(`${name} must be an EVM address`);
  return value.toLowerCase();
};
const bytes32 = (value, name) => {
  if (typeof value !== "string" || !BYTES32.test(value)) fail(`${name} must be bytes32`);
  return value.toLowerCase();
};
const keys = (value, expected, name) => {
  const actual = Object.keys(object(value, name)).sort();
  const wanted = [...expected].sort();
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index]))
    fail(`${name} has unexpected fields`);
};
const epoch = (value, name) => {
  if (typeof value === "string" && /^\d+$/.test(value)) value = Number(value);
  return integer(value, name);
};

export function baseOrigin(base) {
  if (testMarket) {
    if (base !== location.origin) fail("Use this test market’s own origin");
    return location.origin;
  }
  let url;
  try {
    url = new URL(base);
  } catch {
    fail("runtime base must be a valid URL");
  }
  if (
    ![url.origin, url.origin + "/"].includes(base) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    !(url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname))
  )
    fail("Native Market must use a loopback URL with no path");
  return url.origin;
}

function terms(value) {
  object(value, "terms");
  const out = {
    budget: integer(value.budget, "budget", 1),
    cap: integer(value.cap, "per trade", 1),
    daily: integer(value.daily, "daily", 1),
    slippageBps: integer(value.slippageBps, "slippage"),
    duration: integer(value.duration, "duration", 1),
  };
  if (
    out.cap > out.budget ||
    out.daily > out.budget ||
    out.slippageBps > 500 ||
    out.duration > MAX_DURATION_HOURS
  )
    fail("invalid mandate limits");
  return out;
}

function nativeTypes() {
  return {
    EIP712Domain: [
      { name: "name", type: "string" },
      { name: "version", type: "string" },
      { name: "chainId", type: "uint256" },
      { name: "salt", type: "bytes32" },
    ],
    Mandate: [
      { name: "owner", type: "address" },
      { name: "agent", type: "bytes32" },
      { name: "vaultModule", type: "bytes32" },
      { name: "action", type: "string" },
      { name: "market", type: "string" },
      { name: "budgetUSDC", type: "uint64" },
      { name: "perTradeUSDC", type: "uint64" },
      { name: "dailyUSDC", type: "uint64" },
      { name: "slippageBps", type: "uint64" },
      { name: "expiresAt", type: "uint64" },
      { name: "nonce", type: "uint64" },
    ],
  };
}
function sameTypes(actual) {
  const expected = nativeTypes();
  return (
    object(actual, "typed data types") &&
    Object.keys(actual).length === 2 &&
    Object.entries(expected).every(
      ([name, fields]) =>
        Array.isArray(actual[name]) &&
        actual[name].length === fields.length &&
        actual[name].every(
          (field, index) => field?.name === fields[index].name && field?.type === fields[index].type,
        ),
    )
  );
}
function validateState(value) {
  object(value, "state");
  if (value.profile !== "native-market-v1") fail("incompatible execution profile");
  for (const field of ["agent", "instance", "vault", "head"]) bytes32(value[field], `state.${field}`);
  if (value.owner !== null) address(value.owner, "state.owner");
  for (const field of [
    "usdc",
    "btc",
    "used",
    "budget",
    "cap",
    "daily",
    "dayUsed",
    "slippageBps",
    "expiresAt",
    "nonce",
    "actionNonce",
    "withdrawNonce",
    "intervalSeconds",
    "orderUSDC",
  ])
    integer(value[field], `state.${field}`);
  if (value.cap > value.budget || value.daily > value.budget || value.used > value.budget)
    fail("state violates signed budget limits");
  if (typeof value.enabled !== "boolean" || typeof value.automatic !== "boolean") fail("invalid state flags");
  if (value.nextRun !== null) integer(value.nextRun, "state.nextRun", 1);
  if (value.targetBtc !== null) integer(value.targetBtc, "state.targetBtc", 1);
  const market = object(value.market, "market");
  bytes32(market.pool, "market.pool");
  for (const field of ["usdc", "btc", "round", "price", "revision", "pending"])
    integer(market[field], `market.${field}`);
  if (market.price < 1 || !["local", "escrow"].includes(market.mode) || typeof market.frozen !== "boolean")
    fail("invalid native market state");
  if (market.mode === "local") {
    if (
      market.chainId !== null ||
      market.escrow !== null ||
      market.usdcToken !== null ||
      market.btcToken !== null
    )
      fail("local market must not claim an escrow deployment");
  } else {
    if (![31337, 42].includes(market.chainId)) fail("invalid escrow network");
    for (const field of ["escrow", "usdcToken", "btcToken"]) address(market[field], `market.${field}`);
  }
  for (const bucket of ["claimable", "settled"]) {
    object(market[bucket], `market.${bucket}`);
    integer(market[bucket].usdc, `market.${bucket}.usdc`);
    integer(market[bucket].btc, `market.${bucket}.btc`);
  }
  if (market.claims !== undefined) {
    if (!Array.isArray(market.claims)) fail("market.claims must be an array");
    market.claims.forEach((claim) => {
      object(claim, "market claim");
      for (const key of ["nonce", "usdc", "btc"]) integer(claim[key], `claim.${key}`);
      if (typeof claim.paid !== "boolean") fail("claim.paid must be boolean");
    });
  }
  if (!Array.isArray(value.events)) fail("events must be an array");
  value.events.forEach((event) => {
    object(event, "event");
    if (!["deposit", "grant", "revoke", "swap", "limit", "slip", "transfer", "withdraw"].includes(event.type))
      fail("unknown native event");
    if (typeof event.ok !== "boolean" || typeof event.code !== "string") fail("invalid event outcome");
    integer(event.id, "event.id", 1);
    integer(event.time, "event.time");
    object(event.before, "event.before");
    object(event.after, "event.after");
    if (testMarket && event.localChain != null) {
      const record = object(event.localChain, "local chain record");
      address(record.contract, "local contract");
      bytes32(record.txHash, "local transaction");
      bytes32(record.blockHash, "local block");
      integer(record.block, "local block number", 1);
      if (record.chainId !== 31337 || bytes32(record.moveHash, "recorded Move hash") !== bytes32(event.txHash, "Move hash")
        || integer(record.usdc, "recorded tUSDC") !== event.after.usdc
        || integer(record.btc, "recorded tBTC") !== event.after.btc) fail("local ledger does not match the Move receipt");
    }
    const proof = object(event.proof, "event.proof");
    if (
      proof.kind !== "native" ||
      !["executed", "queued", "proving", "proven", "included", "settled", "failed", "held"].includes(
        proof.status,
      )
    )
      fail("invalid native proof status");
    if (proof.txHash !== undefined) bytes32(proof.txHash, "proof.txHash");
  });
  return value;
}

export class NativeRuntime {
  #session;
  #api;
  #generation = 0;
  constructor(base, _key = "", session = "", expiresAt = 0) {
    if (!/^[a-f0-9]{64}$/.test(session) || !Number.isSafeInteger(expiresAt)) fail("invalid session");
    this.base = baseOrigin(base);
    this.#api = this.base + "/api/v1";
    this.#session = session;
    this.owner = null;
    this.current = null;
  }
  async #request(path, method = "GET", body) {
    let response;
    try {
      response = await fetch(this.#api + path, {
        method,
        headers: {
          Accept: "application/json",
          Authorization: "Bearer " + this.#session,
          ...(body ? { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() } : {}),
        },
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(60000),
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      fail("Native Market runtime is unreachable");
    }
    const json = await response.json().catch(() => null);
    if (!response.ok) fail(typeof json?.error === "string" ? json.error : `HTTP ${response.status}`);
    return object(json, "API response");
  }
  #accept(value) {
    const state = validateState(value);
    if (testMarket && state.market.mode !== "local") fail("The hosted market accepts test credits only");
    if (this.current && ["agent", "instance", "vault"].some((key) => this.current[key] !== state[key]))
      fail("market identity changed; reconnect the wallet");
    if (this.owner && state.owner !== this.owner) fail("market owner changed; reconnect the wallet");
    const revision = state.market.revision;
    if (this.current && revision < this.current.market.revision) fail("market revision moved backwards");
    this.current = state;
    return state;
  }
  #wallet() {
    if (!window.ethereum?.request) fail("an EIP-1193 wallet is required");
    return window.ethereum;
  }
  async #assertOwner() {
    await this.state();
    const account = (await this.#wallet().request({ method: "eth_accounts" }))[0];
    if (address(account, "selected wallet") !== this.owner) fail("wallet account changed");
    if (BigInt(await this.#wallet().request({ method: "eth_chainId" })) !== 1n)
      fail("wallet must be on Ethereum chain 1");
  }
  async state() {
    const generation = ++this.#generation;
    const value = await this.#request("/state");
    if (generation !== this.#generation) return this.current;
    return this.#accept(value);
  }
  async connect() {
    const owner = address(
      (await this.#wallet().request({ method: "eth_requestAccounts" }))[0],
      "wallet account",
    );
    if (BigInt(await this.#wallet().request({ method: "eth_chainId" })) !== 1n)
      fail("wallet must be on Ethereum chain 1");
    const state = await this.state();
    if (state.owner !== null && address(state.owner, "state.owner") !== owner)
      fail("native vault belongs to another wallet");
    this.owner = owner;
    return owner;
  }
  #typed(typedData, policy, action) {
    if (
      !object(typedData, "typed data") ||
      typedData.primaryType !== "Mandate" ||
      !sameTypes(typedData.types)
    )
      fail("invalid native mandate schema");
    const domain = object(typedData.domain, "domain"),
      message = object(typedData.message, "message");
    keys(domain, ["name", "version", "chainId", "salt"], "domain");
    keys(
      message,
      [
        "owner",
        "agent",
        "vaultModule",
        "action",
        "market",
        "budgetUSDC",
        "perTradeUSDC",
        "dailyUSDC",
        "slippageBps",
        "expiresAt",
        "nonce",
      ],
      "message",
    );
    if (
      domain.name !== "Ranvier Native Market" ||
      domain.version !== "1" ||
      epoch(domain.chainId, "domain.chainId") !== 1
    )
      fail("invalid native domain");
    if (
      bytes32(domain.salt, "domain.salt") !== this.current.instance ||
      address(message.owner, "message.owner") !== this.owner ||
      bytes32(message.agent, "message.agent") !== this.current.agent ||
      bytes32(message.vaultModule, "message.vaultModule") !== VAULT_MODULE ||
      message.market !== MARKET ||
      message.action !== action
    )
      fail("typed mandate identity mismatch");
    if (
      epoch(message.budgetUSDC, "budget") !== policy.budget ||
      epoch(message.perTradeUSDC, "cap") !== policy.cap ||
      epoch(message.dailyUSDC, "daily") !== policy.daily ||
      epoch(message.slippageBps, "slippage") !== policy.slippageBps ||
      epoch(message.nonce, "nonce") !== this.current.nonce
    )
      fail("typed mandate policy mismatch");
    const now = Math.floor(Date.now() / 1000),
      expires = epoch(message.expiresAt, "expiresAt");
    if (
      expires <= now ||
      expires > now + policy.duration * 3600 + 10 ||
      expires < now + policy.duration * 3600 - 300
    )
      fail("typed mandate expiry mismatch");
  }
  #withdrawal(typedData, usdc, btc) {
    if (!object(typedData, "withdraw typed data") || typedData.primaryType !== "Withdraw")
      fail("invalid withdrawal schema");
    const domain = object(typedData.domain, "withdraw domain"),
      message = object(typedData.message, "withdraw message");
    keys(domain, ["name", "version", "chainId", "salt"], "withdraw domain");
    keys(message, ["owner", "vaultModule", "usdc", "btc", "nonce", "expiresAt"], "withdraw message");
    const types = typedData.types;
    const expected = [
      ["owner", "address"],
      ["vaultModule", "bytes32"],
      ["usdc", "uint64"],
      ["btc", "uint64"],
      ["nonce", "uint64"],
      ["expiresAt", "uint64"],
    ];
    if (
      domain.name !== "Ranvier Native Market" ||
      domain.version !== "1" ||
      epoch(domain.chainId, "withdraw chainId") !== 1 ||
      bytes32(domain.salt, "withdraw salt") !== this.current.instance ||
      !Array.isArray(types?.Withdraw) ||
      types.Withdraw.length !== expected.length ||
      types.Withdraw.some(
        (field, index) => field?.name !== expected[index][0] || field?.type !== expected[index][1],
      )
    )
      fail("invalid withdrawal typed data");
    if (
      address(message.owner, "withdraw owner") !== this.owner ||
      bytes32(message.vaultModule, "withdraw vault") !== VAULT_MODULE ||
      epoch(message.usdc, "withdraw usdc") !== usdc ||
      epoch(message.btc, "withdraw btc") !== btc ||
      epoch(message.nonce, "withdraw nonce") !== this.current.withdrawNonce
    )
      fail("withdrawal does not match current state");
    const now = Math.floor(Date.now() / 1000),
      expires = epoch(message.expiresAt, "withdraw expiry");
    if (expires <= now || expires > now + 300) fail("invalid withdrawal expiry");
  }
  async prepare(input, action = "Grant") {
    const policy = terms(input);
    if (!ACTIONS.has(action)) fail("invalid mandate action");
    await this.#assertOwner();
    const result = await this.#request("/mandates/prepare", "POST", { owner: this.owner, action, ...policy });
    keys(result, ["typedData"], "mandate preparation");
    this.#typed(result.typedData, policy, action);
    return result.typedData;
  }
  async sign(typedData, input) {
    const policy = terms(input);
    await this.#assertOwner();
    const action = typedData?.message?.action;
    this.#typed(typedData, policy, action);
    const signature = await this.#wallet().request({
      method: "eth_signTypedData_v4",
      params: [this.owner, JSON.stringify(typedData)],
    });
    if (typeof signature !== "string" || !/^0x[0-9a-fA-F]{130}$/.test(signature))
      fail("wallet returned an invalid signature");
    await this.#assertOwner();
    const next = this.#accept(await this.#request("/mandates", "POST", { typedData, signature }));
    if (next.nonce !== Number(typedData.message.nonce) + 1 || next.enabled !== (action === "Grant"))
      fail("mandate result mismatches signed permission");
    return next;
  }
  async quote(amount) {
    integer(amount, "quote amount", 1);
    await this.#assertOwner();
    const s = this.current;
    if (!s.enabled || s.expiresAt <= Date.now() / 1000) fail("mandate is not active");
    if (
      amount > Math.min(s.cap, s.budget - s.used, Math.max(0, s.daily - s.dayUsed), Math.floor(s.usdc / 1e6))
    )
      fail("quote exceeds signed limits");
    const quote = await this.#request("/quotes", "POST", {
      type: "swap",
      nonce: s.nonce,
      actionNonce: s.actionNonce,
      head: s.head,
      amount,
    });
    for (const key of [
      "owner",
      "instance",
      "agent",
      "head",
      "nonce",
      "actionNonce",
      "amount",
      "output",
      "minOutput",
      "expiresAt",
      "round",
      "price",
    ])
      if (!(key in quote)) fail("incomplete native quote");
    const price = integer(quote.price, "quote price", 1),
      slippage = BigInt(10_000 - s.slippageBps);
    const divisor = 100n * BigInt(price);
    const minimum = (BigInt(amount) * 1_000_000n * slippage + divisor - 1n) / divisor;
    if (
      minimum > BigInt(Number.MAX_SAFE_INTEGER) ||
      address(quote.owner, "quote owner") !== this.owner ||
      bytes32(quote.instance, "quote instance") !== s.instance ||
      bytes32(quote.agent, "quote agent") !== s.agent ||
      bytes32(quote.head, "quote head") !== s.head ||
      epoch(quote.nonce, "quote nonce") !== s.nonce ||
      epoch(quote.actionNonce, "quote action nonce") !== s.actionNonce ||
      integer(quote.amount, "quote amount") !== amount ||
      integer(quote.round, "quote round") <= s.market.round ||
      price !== s.market.price ||
      integer(quote.minOutput, "quote minimum") !== Number(minimum) ||
      integer(quote.output, "quote output") < Number(minimum) ||
      epoch(quote.expiresAt, "quote expiry") <= Date.now() / 1000
    )
      fail("native quote does not match current market");
    return Object.freeze(quote);
  }
  async execute(type, quote = null) {
    if (!EXECUTIONS.has(type)) fail("unsupported native action");
    await this.#assertOwner();
    const s = this.current;
    let body = { type, nonce: s.nonce, actionNonce: s.actionNonce };
    if (quote) {
      if (
        type !== "swap" ||
        quote.nonce !== s.nonce ||
        quote.actionNonce !== s.actionNonce ||
        quote.head !== s.head ||
        quote.expiresAt <= Date.now() / 1000
      )
        fail("stale native quote");
      body = {
        ...body,
        head: quote.head,
        amount: quote.amount,
        quoteExpiresAt: quote.expiresAt,
        expectedOutput: quote.output,
        round: quote.round,
      };
    }
    return this.#accept(await this.#request("/actions", "POST", body));
  }
  async schedule(automatic, intervalSeconds, preferences) {
    if (typeof automatic !== "boolean") fail("automatic must be boolean");
    integer(intervalSeconds, "interval", 5);
    await this.#assertOwner();
    const body = { automatic, intervalSeconds, nonce: this.current.nonce, ...(preferences || {}) };
    if (
      preferences &&
      (integer(preferences.orderUSDC, "order", 1) > this.current.cap ||
        (preferences.targetBtc !== null && integer(preferences.targetBtc, "target", 1) < this.current.btc))
    )
      fail("invalid schedule");
    return this.#accept(await this.#request("/agent", "POST", body));
  }
  async deposit(usdc, btc, txHash = null) {
    if (txHash) await this.state();
    else await this.#assertOwner();
    const body = txHash
      ? { txHash }
      : { usdc: integer(usdc, "deposit usdc"), btc: integer(btc, "deposit btc") };
    return this.#accept(await this.#request("/deposits", "POST", body));
  }
  async prepareWithdrawal(usdc, btc) {
    await this.#assertOwner();
    const result = await this.#request("/withdrawals/prepare", "POST", {
      usdc: integer(usdc, "withdraw usdc"),
      btc: integer(btc, "withdraw btc"),
    });
    this.#withdrawal(result.typedData, usdc, btc);
    return result.typedData;
  }
  async withdraw(typedData, usdc, btc) {
    await this.#assertOwner();
    this.#withdrawal(typedData, usdc, btc);
    const signature = await this.#wallet().request({
      method: "eth_signTypedData_v4",
      params: [this.owner, JSON.stringify(typedData)],
    });
    if (typeof signature !== "string" || !/^0x[0-9a-fA-F]{130}$/.test(signature))
      fail("wallet returned an invalid signature");
    await this.#assertOwner();
    this.#withdrawal(typedData, usdc, btc);
    return this.#accept(await this.#request("/withdrawals", "POST", { typedData, signature }));
  }
  async proof(id) {
    return this.#request("/receipts/" + integer(id, "receipt", 1) + "/chain");
  }
  async logout() {
    try {
      await this.#request("/session/logout", "POST", {});
    } finally {
      this.owner = null;
      this.current = null;
      this.#session = "";
    }
  }
}

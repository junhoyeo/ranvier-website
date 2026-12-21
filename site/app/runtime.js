/**
 * Strict browser boundary for a private Ranvier runtime.
 * The UI owns presentation; this module owns local-API and EIP-1193 trust checks.
 */
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const BYTES32 = /^0x[0-9a-fA-F]{64}$/;
const ACTIONS = new Set(["Grant", "Revoke"]);
const EXECUTIONS = new Set(["swap", "slip", "limit", "transfer"]);
const MARKET = "FlowX tUSDC/tBTC 0.05%";
const VAULT_MODULE = `0x${"0".repeat(60)}5a17`;
const MAX_DURATION_HOURS = 168;

const fail = (message) => {
  throw new Error(`Ranvier runtime: ${message}`);
};
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const integer = (value, name, min = 0) => {
  if (!Number.isSafeInteger(value) || value < min)
    fail(`${name} must be a safe integer${min ? ` greater than or equal to ${min}` : ""}`);
  return value;
};
const string = (value, name) => {
  if (typeof value !== "string" || !value) fail(`${name} must be a non-empty string`);
  return value;
};
const address = (value, name) => {
  string(value, name);
  if (!ADDRESS.test(value)) fail(`${name} must be an EVM address`);
  return value.toLowerCase();
};
const bytes32 = (value, name) => {
  string(value, name);
  if (!BYTES32.test(value)) fail(`${name} must be bytes32`);
  return value.toLowerCase();
};
const equalAddress = (left, right, name) => {
  if (address(left, name) !== address(right, name)) fail(`${name} does not match the connected wallet`);
};

function runtimeBase(base, paired) {
  if (typeof base !== "string" || !base) fail("a runtime base URL is required");
  let url;
  try {
    url = new URL(base);
  } catch {
    fail("runtime base must be a valid URL");
  }
  if (
    !(
      (url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname)) ||
      (paired && url.protocol === "https:")
    ) ||
    ![url.origin, url.origin + "/"].includes(base) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  ) {
    fail("use a loopback URL or a paired HTTPS origin with no path");
  }
  return url.origin;
}

function validateTerms(terms) {
  if (!isObject(terms)) fail("terms must be an object");
  const result = {
    budget: integer(terms.budget, "terms.budget", 1),
    cap: integer(terms.cap, "terms.cap", 1),
    slippageBps: integer(terms.slippageBps, "terms.slippageBps"),
    duration: integer(terms.duration, "terms.duration", 1),
  };
  if (result.cap > result.budget) fail("terms.cap cannot exceed terms.budget");
  if (result.slippageBps > 500) fail("terms.slippageBps cannot exceed 500");
  if (result.duration > MAX_DURATION_HOURS) fail(`terms.duration cannot exceed ${MAX_DURATION_HOURS} hours`);
  return result;
}

function validateAuthorization(authorization, epoch) {
  if (!isObject(authorization) || integer(authorization.epoch, "mandate epoch", 1) !== epoch)
    fail("wrong settlement mandate");
  for (const key of ["digest", "txHash", "moveTxHash"]) bytes32(authorization[key], "authorization." + key);
}

export function validateMarketProof(verified, market) {
  if (!isObject(verified) || !isObject(verified.codeSha256)) fail("missing contract proof metadata");
  for (const role of ["registry", "verifier", "market"]) {
    if (!/^[a-f0-9]{64}$/.test(verified.codeSha256[role])) fail("invalid contract hash");
  }
  bytes32(verified.registryStateRoot, "registry state root");
  bytes32(verified.marketStateRoot, "market state root");
  for (const side of ["balances", "makerBalances"]) {
    for (const asset of ["usdc", "btc"]) {
      if (verified[side]?.[asset] !== market[side][asset]) fail("private market proof balance mismatch");
    }
  }
}

function validateEvent(event) {
  if (!isObject(event)) fail("event must be an object");
  integer(event.id, "event.id", 1);
  if (!["grant", "swap", "limit", "slip", "transfer", "revoke"].includes(event.type))
    fail("unknown receipt type");
  bytes32(event.txHash, "receipt transaction");
  bytes32(event.postRoot, "post root");
  bytes32(event.preRoot, "pre root");
  if (typeof event.ok !== "boolean") fail("event.ok must be boolean");
  string(event.code, "event.code");
  integer(event.time, "event.time");
  integer(event.amount, "event.amount");
  integer(event.output, "event.output");

  for (const side of [event.before, event.after]) {
    if (!isObject(side)) fail("missing vault snapshot");
    for (const field of ["usdc", "btc", "used", "budget", "cap", "actionNonce"]) integer(side[field], field);
  }
  if (!isObject(event.proof) || typeof event.proof.status !== "string") fail("event.proof is invalid");
  if (event.proofs !== undefined && !isObject(event.proofs)) fail("invalid proof collection");
  if (event.type === "swap" && event.ok) {
    const primary = event.proofs?.execution || event.proofs?.policy;
    if (!primary) fail("missing swap proof status");
    // Render the same proof object that is checked below.
    event.proof = primary;
  }
  for (const [kind, proof] of Object.entries(event.proofs || {})) {
    if (
      !["policy", "execution"].includes(kind) ||
      proof?.kind !== kind ||
      !["queued", "proving", "recording", "proven", "failed"].includes(proof.status)
    )
      fail("unknown proof state");
    if (
      (proof.privateDelivery || proof.privateSettlement || proof.privateReceipt || proof.privateFinality) &&
      proof.status !== "proven"
    )
      fail("unproven private receipt");
    if (proof.settlement?.status === "settled-local" && proof.status !== "proven")
      fail("settlement requires a completed proof");
    if (proof.privateDelivery !== undefined) {
      const delivery = proof.privateDelivery;
      if (
        !isObject(delivery) ||
        !["pending-private", "needs-review"].includes(delivery.status) ||
        !["registration", "settlement"].includes(delivery.stage)
      )
        fail("invalid private delivery status");
    }
    if (proof.status === "proven" || proof.status === "recording") {
      bytes32(proof.programKey, "program key");
      const publicValues = proof.publicValues;
      if (
        !/^0x[0-9a-f]{712}$/i.test(proof.proofBytes) ||
        !/^0x[0-9a-f]+$/i.test(publicValues) ||
        publicValues.length !== (kind === "execution" ? 566 : 306)
      )
        fail("invalid Groth16 bundle");
      if (
        kind === "execution" &&
        (!publicValues.startsWith("0x5256414501") ||
          publicValues.slice(30, 222) !==
            [event.preRoot, event.postRoot, event.txHash].map((x) => x.slice(2)).join(""))
      )
        fail("execution proof does not match this trade");
      if (proof.privateReceipt) {
        const record = proof.privateReceipt;
        if (
          record.status !== "included-private" ||
          record.chainId !== 42 ||
          record.runtime !== 498 ||
          record.kind !== kind ||
          record.transaction !== event.txHash ||
          record.programKey !== proof.programKey
        )
          fail("private chain receipt does not match this trade");
        integer(record.block, "private block", 1);
        bytes32(record.txHash, "private transaction");
        bytes32(record.blockHash, "private block hash");
      }
      if (proof.privateSettlement) {
        const market = proof.privateSettlement;
        if (
          !proof.privateReceipt ||
          market.chainId !== 42 ||
          market.runtime !== 498 ||
          market.block <= proof.privateReceipt.block ||
          market.status !== "settled-private" ||
          market.kind !== kind ||
          market.transaction !== event.txHash ||
          market.registry !== proof.privateReceipt.registry ||
          market.statementSha256 !== proof.privateReceipt.statementSha256
        )
          fail("private settlement does not match the registered proof");
        integer(market.block, "settlement block", 1);
        bytes32(market.txHash, "private settlement hash");
        for (const field of ["usdc", "btc", "used", "actionNonce", "epoch"])
          if (market.balances?.[field] !== event.after[field]) fail("private balance mismatch");
        if (
          market.balances.usdc + market.makerBalances?.usdc !== 20_000_000_000 ||
          market.balances.btc + market.makerBalances?.btc !== 36_000_000
        )
          fail("private asset supply mismatch");
      }
      if (proof.privateFinality !== undefined) {
        const finality = proof.privateFinality;
        if (
          !proof.privateReceipt ||
          !proof.privateSettlement ||
          !isObject(finality) ||
          finality.status !== "finalized-private" ||
          finality.kind !== kind ||
          finality.transaction !== event.txHash ||
          finality.statementSha256 !== proof.privateReceipt.statementSha256 ||
          finality.registryTxHash !== proof.privateReceipt.txHash ||
          finality.marketTxHash !== proof.privateSettlement.txHash ||
          finality.number < proof.privateSettlement.block
        )
          fail("private finality does not match the registered settlement");
        bytes32(finality.checkpoint, "private checkpoint");
        integer(finality.number, "private checkpoint height", 1);
        bytes32(finality.registryBlockHash, "private registry block hash");
        bytes32(finality.marketBlockHash, "private market block hash");
        if (
          finality.browserEvidence !== undefined &&
          (!finality.marketProof || !/^[a-f0-9]{64}$/.test(finality.browserEvidence))
        )
          fail("invalid chain evidence reference");
        if (finality.marketProof !== undefined)
          validateMarketProof(finality.marketProof, proof.privateSettlement);
      }
      if (proof.settlement?.status === "settled-local") {
        if (proof.settlement.chainId !== 31337) fail("unexpected settlement network");
        const record = proof.settlement;
        if (kind === "execution") {
          address(record.market, "settlement ledger");
          if (record.reserve !== undefined) address(record.reserve, "settlement reserve");
          address(record.verifier, "settlement verifier");
          bytes32(proof.evidenceDigest, "execution digest");
          if (
            record.block !== undefined ||
            record.blockHash !== undefined ||
            record.executionEvent !== undefined
          ) {
            integer(record.block, "settlement block", 1);
            bytes32(record.blockHash, "settlement block hash");
            integer(record.executionEvent?.logIndex, "execution log index");
            if (record.executionEvent.receiptDigest !== proof.evidenceDigest)
              fail("settled statement does not match this trade");
          }
        }
        if (record.authorization !== undefined)
          validateAuthorization(record.authorization, event.before.epoch);
        bytes32(proof.settlement.txHash, "settlement hash");
        for (const k of ["usdc", "btc", "used", "actionNonce", "epoch"]) {
          if (proof.settlement.balances?.[k] !== event.after[k]) fail("settled balance mismatch");
        }
      }
    }
  }
}

export function validateChainEvidence(receipt, data) {
  const pin = receipt.proof.privateFinality;
  if (!pin?.marketProof) fail("missing settlement state proof");
  if (
    !isObject(data) ||
    data.version !== 1 ||
    data.kind !== receipt.proof.kind ||
    data.transaction !== receipt.txHash ||
    data.checkpoint !== pin.checkpoint ||
    typeof data.export !== "string" ||
    data.export.length > 2796204 ||
    !Array.isArray(data.captures) ||
    data.captures.length !== 2 ||
    !isObject(data.witness)
  )
    fail("unrelated private settlement evidence");
  return data;
}

// Accept the application's live download and the standalone published SP1 archive.
// Convert both to a live receipt before rendering or sending a copy to the worker.
export function importReceipt(file) {
  if (!isObject(file) || !isObject(file.artifacts)) fail("not a receipt");
  let receipt = file;
  if (Object.hasOwn(file, "event")) {
    const { event, artifacts, profile, kind = "policy" } = file;
    if (
      !isObject(event) ||
      profile !== "lab-native-batch-v1" ||
      !["execution", "policy"].includes(kind) ||
      ["preRoot", "postRoot", "txHash"].some((key) => event[key] !== file[key]) ||
      Object.hasOwn(event, "event")
    )
      fail("invalid archive");
    const { programKey, publicValues, proofBytes, settlement, evidenceDigest } = file;
    const proof = {
      kind,
      status: "proven",
      programKey,
      publicValues,
      proofBytes,
      settlement,
      evidenceDigest,
    };
    receipt = { ...event, artifacts, id: 1, proof, proofs: { [kind]: proof } };
  }
  validateEvent(receipt);
  if (receipt.type !== "swap" || !receipt.ok || receipt.proof.status !== "proven")
    fail("a completed swap proof is required");
  return receipt;
}

function validateState(value) {
  if (!isObject(value)) fail("state response must be an object");
  if (value.profile !== "lab-native-batch-v1") fail("incompatible execution profile");
  bytes32(value.agent, "state.agent");
  bytes32(value.instance, "state.instance");
  if (value.owner !== null) address(value.owner, "state.owner");
  integer(value.usdc, "state.usdc");
  integer(value.btc, "state.btc");
  integer(value.budget, "state.budget");
  integer(value.cap, "state.cap");
  integer(value.used, "state.used");
  integer(value.slippageBps, "state.slippageBps");
  integer(value.expiresAt, "state.expiresAt");
  integer(value.nonce, "state.nonce");
  integer(value.actionNonce, "state.actionNonce");
  bytes32(value.head, "state.head");
  integer(value.intervalSeconds, "state.intervalSeconds", 1);
  if (value.orderUSDC !== undefined) integer(value.orderUSDC, "order size", 1);
  if (value.targetBtc != null) integer(value.targetBtc, "target balance", 1);
  if (value.nextRun != null) integer(value.nextRun, "next scheduled trade", 1);
  if (value.automatic && value.orderUSDC > value.cap) fail("scheduled order exceeds the mandate");
  if (value.cap > value.budget) fail("state.cap exceeds state.budget");
  if (value.used > value.budget) fail("state.used exceeds state.budget");
  if (typeof value.enabled !== "boolean" || typeof value.automatic !== "boolean")
    fail("state enabled/automatic flags are invalid");
  if (value.proofQueue !== undefined) {
    const queue = value.proofQueue;
    if (!isObject(queue)) fail("missing proof queue");
    const pending = integer(queue.unfinished, "pending proofs");
    const limit = integer(queue.limit, "proof capacity", 1);
    if (queue.saturated !== pending >= limit) fail("inconsistent proof capacity");
  }
  const reserve = value.reserve;
  if (reserve != null) {
    if (
      !isObject(reserve) ||
      reserve.chainId !== 31337 ||
      ![
        "awaiting-mandate",
        "deploying",
        "approveUsdc",
        "approveBtc",
        "deposit",
        "active",
        "withdraw",
        "closed",
        "unavailable",
      ].includes(reserve.stage)
    )
      fail("invalid reserve profile");
    if (!["awaiting-mandate", "deploying"].includes(reserve.stage)) {
      if (!value.owner) fail("reserve owner missing");
      bytes32(value.vault, "vault");
      if (reserve.authorization !== undefined) {
        validateAuthorization(reserve.authorization, value.epoch);
        const grant = value.events?.find?.((e) => e.type === "grant" && e.after?.epoch === value.epoch);
        if (grant && reserve.authorization.moveTxHash !== grant.txHash)
          fail("reserve refers to another Move grant");
      }
      for (const key of ["reserve", "usdc", "btc", "maker", "execution"])
        address(reserve[key], "reserve." + key);
      for (const key of ["ownerFunded", "makerFunded", "ownerExited", "frozen", "pending"])
        if (typeof reserve[key] !== "boolean") fail("missing reserve flag");
      for (const asset of ["usdc", "btc"]) integer(reserve.balances?.[asset], "settled " + asset);
    }
  }
  if (!Array.isArray(value.events)) fail("state.events must be an array");
  value.events.forEach(validateEvent);
  return value;
}

function expectedTypes() {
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
      { name: "slippageBps", type: "uint64" },
      { name: "expiresAt", type: "uint64" },
      { name: "nonce", type: "uint64" },
    ],
  };
}

function sameTypes(actual) {
  const expected = expectedTypes();
  if (!isObject(actual) || Object.keys(actual).length !== 2) return false;
  return Object.keys(expected).every(
    (key) =>
      Array.isArray(actual[key]) &&
      actual[key].length === expected[key].length &&
      actual[key].every(
        (field, index) =>
          isObject(field) &&
          field.name === expected[key][index].name &&
          field.type === expected[key][index].type,
      ),
  );
}

function epoch(value, name) {
  if (typeof value === "number") return integer(value, name);
  if (typeof value === "string" && /^\d+$/.test(value)) return integer(Number(value), name);
  fail(`${name} must be an epoch integer`);
}

function quoteMinimum(amount, slippageBps) {
  const numerator = BigInt(amount) * 1_000_000n * BigInt(10_000 - slippageBps);
  const minimum = (numerator + 7_999_999n) / 8_000_000n;
  if (minimum > BigInt(Number.MAX_SAFE_INTEGER)) fail("quote minimum exceeds JavaScript safe integer range");
  return Number(minimum);
}

function exactKeys(value, expected, name) {
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index]))
    fail(`${name} contains unexpected fields`);
}

/** Never persist the pairing secret or derive it from a link. */
export class Runtime {
  #key;
  #session;
  #api;

  constructor(base, key = "", session = "", sessionExpiresAt = 0) {
    if (key && !/^[a-f0-9]{64}$/.test(key)) fail("invalid pairing key");
    if (session && !/^[a-f0-9]{64}$/.test(session)) fail("invalid session token");
    if (
      session &&
      (!Number.isSafeInteger(sessionExpiresAt) || sessionExpiresAt <= Math.floor(Date.now() / 1000))
    )
      fail("invalid session expiry");
    if (!key && !session && !["127.0.0.1", "localhost"].includes(location.hostname))
      fail("pair this app with your engine first");
    this.#key = key;
    this.#session = session;
    this.base = runtimeBase(base, Boolean(key || session));
    this.#api = `${this.base}/api/v1`;
    this.owner = null;
    this.current = null;
    this.sessionExpiresAt = session ? sessionExpiresAt : null;
    this.sessionExpired = false;
  }

  async #request(path, { method = "GET", body } = {}) {
    const headers = { Accept: "application/json" };
    if (this.#key || this.#session) headers.Authorization = "Bearer " + (this.#key || this.#session);
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      headers["Idempotency-Key"] = crypto.randomUUID();
    }
    let response;
    try {
      response = await fetch(`${this.#api}${path}`, {
        redirect: "error",
        credentials: this.base === location.origin ? "same-origin" : "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(60000),
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      fail("engine unreachable. Check the address, allowed app origin and browser network access.");
    }
    if (response.status === 401) {
      if (this.#session) {
        this.#session = "";
        this.sessionExpiresAt = null;
        this.sessionExpired = true;
        this.owner = null;
        this.current = null;
        fail("session expired or rejected; sign in again");
      }
      fail("pairing key rejected");
    }
    const json = await response.json().catch(() => null);
    if (!response.ok)
      fail(isObject(json) && typeof json.error === "string" ? json.error : `HTTP ${response.status}`);
    if (!isObject(json)) fail("runtime returned non-object JSON");
    return json;
  }

  #requireWallet() {
    if (!window.ethereum || typeof window.ethereum.request !== "function")
      fail("an EIP-1193 wallet is required");
    return window.ethereum;
  }

  async #walletOwner() {
    const wallet = this.#requireWallet();
    const accounts = await wallet.request({ method: "eth_accounts" });
    if (!Array.isArray(accounts) || !accounts[0]) fail("wallet has no selected account");
    return address(accounts[0], "wallet account");
  }

  async #requireChain(expectedChainId) {
    const chain = await this.#requireWallet().request({ method: "eth_chainId" });
    if (typeof chain !== "string" || !/^0x[0-9a-fA-F]+$/.test(chain))
      fail("wallet returned an invalid chain id");
    if (BigInt(chain) !== BigInt(expectedChainId))
      fail(`wallet is on chain ${BigInt(chain)}, expected ${expectedChainId}`);
  }

  #assertConnectedOwner() {
    if (!this.owner) fail("connect a wallet before mutating the runtime");
    if (!this.current) fail("refresh state before mutating the runtime");
    if (this.current.owner !== null && address(this.current.owner, "state.owner") !== this.owner)
      fail("local vault owner does not match the connected wallet");
  }

  async #assertAuthenticatedOwner() {
    await this.state();
    this.#assertConnectedOwner();
    equalAddress(await this.#walletOwner(), this.owner, "selected wallet");
    await this.#requireChain(1);
  }

  async #assertReadyOwner() {
    await this.#assertAuthenticatedOwner();
    if (!this.current.enabled || this.current.expiresAt <= Math.floor(Date.now() / 1000))
      fail("mandate is not active");
  }

  #validateQuote(value, amount, snapshot, requestedAt) {
    if (!isObject(value)) fail("quote response must be an object");
    exactKeys(
      value,
      [
        "owner",
        "instance",
        "agent",
        "head",
        "nonce",
        "actionNonce",
        "amount",
        "output",
        "minOutput",
        "gasUsed",
        "budgetLeft",
        "expiresAt",
      ],
      "quote response",
    );
    const current = Math.floor(Date.now() / 1000);
    if (!snapshot.enabled || snapshot.expiresAt <= current) fail("mandate is not active");
    equalAddress(value.owner, this.owner, "quote owner");
    for (const field of ["instance", "agent", "head"]) {
      if (bytes32(value[field], `quote.${field}`) !== bytes32(snapshot[field], `state.${field}`))
        fail(`quote ${field} does not match current state`);
    }
    for (const field of ["nonce", "actionNonce"]) {
      if (integer(value[field], `quote.${field}`) !== snapshot[field])
        fail(`quote ${field} does not match current state`);
    }
    if (integer(value.amount, "quote.amount", 1) !== amount)
      fail("quote amount does not match requested amount");
    const output = integer(value.output, "quote.output");
    const minOutput = integer(value.minOutput, "quote.minOutput");
    if (minOutput !== quoteMinimum(amount, snapshot.slippageBps))
      fail("quote minimum output does not match mandate slippage");
    if (output < minOutput) fail("quote output is below its minimum output");
    integer(value.gasUsed, "quote.gasUsed");
    const budgetLeft = integer(value.budgetLeft, "quote.budgetLeft");
    if (budgetLeft !== snapshot.budget - snapshot.used - amount)
      fail("quote budget left does not match current mandate");
    const expiresAt = integer(value.expiresAt, "quote.expiresAt", 1);
    const earliestExpiresAt = Math.min(snapshot.expiresAt, requestedAt + 50);
    const latestExpiresAt = Math.min(snapshot.expiresAt, current + 70);
    if (expiresAt <= current || expiresAt < earliestExpiresAt || expiresAt > latestExpiresAt)
      fail("quote expiry is invalid or already expired");
    return Object.freeze({ ...value });
  }

  #validateExecutionQuote(quote) {
    if (!isObject(quote)) fail("quote must be an object returned by Runtime.quote()");
    const snapshot = this.current;
    const now = Math.floor(Date.now() / 1000);
    if (!snapshot.enabled || snapshot.expiresAt <= now) fail("mandate is not active");
    if (integer(quote.expiresAt, "quote.expiresAt", 1) <= now) fail("quote has expired");
    equalAddress(quote.owner, this.owner, "quote owner");
    for (const field of ["instance", "agent", "head"]) {
      if (bytes32(quote[field], `quote.${field}`) !== bytes32(snapshot[field], `state.${field}`))
        fail(`quote ${field} is stale`);
    }
    for (const field of ["nonce", "actionNonce"]) {
      if (integer(quote[field], `quote.${field}`) !== snapshot[field]) fail(`quote ${field} is stale`);
    }
    const amount = integer(quote.amount, "quote.amount", 1);
    const maximum = Math.min(snapshot.cap, snapshot.budget - snapshot.used, Math.floor(snapshot.usdc / 1e6));
    if (amount > maximum) fail("quote amount is outside the current execution limit");
    const output = integer(quote.output, "quote.output");
    const minOutput = integer(quote.minOutput, "quote.minOutput");
    if (minOutput !== quoteMinimum(amount, snapshot.slippageBps) || output < minOutput)
      fail("quote no longer satisfies current mandate limits");
    if (integer(quote.budgetLeft, "quote.budgetLeft") !== snapshot.budget - snapshot.used - amount)
      fail("quote budget left is stale");
    integer(quote.gasUsed, "quote.gasUsed");
  }

  #validateTypedData(typedData, terms, action) {
    if (!isObject(typedData) || typedData.primaryType !== "Mandate" || !sameTypes(typedData.types))
      fail("typed data schema does not exactly match Mandate");
    const domain = typedData.domain;
    const message = typedData.message;
    if (!isObject(domain) || !isObject(message)) fail("typed data domain/message is invalid");
    if (Object.keys(domain).length !== 4 || Object.keys(message).length !== 10)
      fail("unexpected typed data fields");
    if (domain.name !== "Ranvier Autopilot" || domain.version !== "1")
      fail("typed data domain name or version is invalid");
    const chainId = epoch(domain.chainId, "domain.chainId");
    if (chainId !== 1) fail("typed data must target EVM chain 1");
    if (!this.current) fail("state is required before typed-data validation");
    if (bytes32(domain.salt, "domain.salt") !== bytes32(this.current.instance, "state.instance"))
      fail("typed data salt does not match the runtime instance");
    if (address(message.owner, "message.owner") !== this.owner)
      fail("typed data owner does not match the connected wallet");
    if (bytes32(message.agent, "message.agent") !== bytes32(this.current.agent, "state.agent"))
      fail("typed data agent does not match state");
    if (bytes32(message.vaultModule, "message.vaultModule") !== VAULT_MODULE)
      fail("typed data vault module is invalid");
    if (!ACTIONS.has(message.action) || message.action !== action) fail("typed data action is invalid");
    if (message.market !== MARKET) fail("typed data market is invalid");
    if (
      epoch(message.budgetUSDC, "message.budgetUSDC") !== terms.budget ||
      epoch(message.perTradeUSDC, "message.perTradeUSDC") !== terms.cap ||
      epoch(message.slippageBps, "message.slippageBps") !== terms.slippageBps
    )
      fail("typed data limits do not match requested terms");
    if (epoch(message.nonce, "message.nonce") !== this.current.nonce) fail("typed data nonce is stale");
    const expiresAt = epoch(message.expiresAt, "message.expiresAt");
    const now = Math.floor(Date.now() / 1000);
    const expected = now + terms.duration * 3600;
    if (expiresAt <= now || expiresAt > expected + 10 || expiresAt < expected - 300)
      fail("typed data expiry does not match the requested duration");
    return chainId;
  }

  #accept(value, requireOwner = false) {
    const snapshot = validateState(value);
    if (
      this.current &&
      (this.current.instance !== snapshot.instance || this.current.agent !== snapshot.agent)
    )
      fail("engine identity changed, reconnect the app");
    if (this.current?.owner && this.current.owner !== snapshot.owner)
      fail("vault owner changed, reconnect the app");
    if (this.owner && (requireOwner || snapshot.owner !== null))
      equalAddress(snapshot.owner, this.owner, "vault owner");
    if (this.current && Boolean(this.current.reserve) !== Boolean(snapshot.reserve))
      fail("engine funding profile changed");
    if (
      this.current?.reserve?.execution &&
      ["execution", "reserve", "usdc", "btc", "maker"].some(
        (key) => this.current.reserve[key] !== snapshot.reserve[key],
      )
    )
      fail("reserve contract identity changed");
    this.current = snapshot;
    return snapshot;
  }

  async state() {
    return this.#accept(await this.#request("/state"));
  }

  async connect() {
    const wallet = this.#requireWallet();
    const accounts = await wallet.request({ method: "eth_requestAccounts" });
    if (!Array.isArray(accounts) || !accounts[0]) fail("wallet connection returned no account");
    const selected = address(accounts[0], "wallet account");
    await this.#requireChain(1);
    const state = await this.state();
    if (state.owner) equalAddress(state.owner, selected, "vault owner");
    this.owner = selected;
    return this.owner;
  }

  async prepare(terms, action = "Grant") {
    const normalized = validateTerms(terms);
    if (!ACTIONS.has(action)) fail("action must be Grant or Revoke");
    await this.state();
    this.#assertConnectedOwner();
    const response = await this.#request("/mandates/prepare", {
      method: "POST",
      body: { owner: this.owner, action, ...normalized },
    });
    this.#validateTypedData(response.typedData, normalized, action);
    return response.typedData;
  }

  async sign(typedData, terms) {
    const normalized = validateTerms(terms);
    await this.state();
    this.#assertConnectedOwner();
    const action = typedData?.message?.action;
    const chainId = this.#validateTypedData(typedData, normalized, action);
    await this.#requireChain(chainId);
    const actualOwner = await this.#walletOwner();
    if (actualOwner !== this.owner) fail("wallet account changed before signing");
    const signature = await this.#requireWallet().request({
      method: "eth_signTypedData_v4",
      params: [this.owner, JSON.stringify(typedData)],
    });
    if (typeof signature !== "string" || !/^0x[0-9a-fA-F]{130}$/.test(signature))
      fail("wallet returned an invalid signature");
    if ((await this.#walletOwner()) !== this.owner) fail("wallet account changed while signing");
    await this.#requireChain(chainId);
    const result = this.#accept(
      await this.#request("/mandates", { method: "POST", body: { typedData, signature } }),
      true,
    );
    if (result.nonce !== Number(typedData.message.nonce) + 1 || result.enabled !== (action === "Grant"))
      fail("mandate response does not match signed permission");
    return result;
  }

  async quote(amount) {
    integer(amount, "quote amount", 1);
    await this.#assertReadyOwner();
    const snapshot = this.current;
    const maximum = Math.min(snapshot.cap, snapshot.budget - snapshot.used, Math.floor(snapshot.usdc / 1e6));
    if (amount > maximum) fail("quote amount exceeds the current execution limit");
    const requestedAt = Math.floor(Date.now() / 1000);
    const quote = await this.#request("/quotes", {
      method: "POST",
      body: {
        type: "swap",
        nonce: snapshot.nonce,
        actionNonce: snapshot.actionNonce,
        head: snapshot.head,
        amount,
      },
    });
    return this.#validateQuote(quote, amount, snapshot, requestedAt);
  }

  async execute(type, quote = null) {
    if (!EXECUTIONS.has(type)) fail("unsupported execution type");
    await this.#assertAuthenticatedOwner();
    let body = { type, nonce: this.current.nonce, actionNonce: this.current.actionNonce };
    if (quote !== null) {
      if (type !== "swap") fail("quotes are supported only for swap execution");
      this.#validateExecutionQuote(quote);
      body = {
        type: "swap",
        nonce: this.current.nonce,
        actionNonce: this.current.actionNonce,
        head: quote.head,
        amount: quote.amount,
        quoteExpiresAt: quote.expiresAt,
        expectedOutput: quote.output,
      };
    }
    return this.#accept(
      await this.#request("/actions", {
        method: "POST",
        body,
      }),
      true,
    );
  }

  async schedule(automatic, intervalSeconds, preferences = null) {
    if (typeof automatic !== "boolean") fail("automatic must be boolean");
    integer(intervalSeconds, "intervalSeconds", 5);
    if (intervalSeconds > 86400) fail("invalid schedule interval");
    const nonce = this.current.nonce;
    await this.#assertAuthenticatedOwner();
    if (nonce !== this.current.nonce) fail("mandate changed; review the new schedule");
    if (preferences) {
      if (!automatic || this.current.orderUSDC === undefined)
        fail("engine does not support custom schedules");
      const { orderUSDC, targetBtc } = preferences;
      if (integer(orderUSDC, "order size", 1) > this.current.cap) fail("order exceeds the signed cap");
      if (targetBtc !== null) integer(targetBtc, "target tBTC", this.current.btc + 1);
    }
    const updated = this.#accept(
      await this.#request("/agent", {
        method: "POST",
        body: {
          automatic,
          intervalSeconds,
          nonce,
          ...(preferences ? { orderUSDC: preferences.orderUSDC, targetBtc: preferences.targetBtc } : {}),
        },
      }),
      true,
    );
    if (
      updated.automatic !== automatic ||
      (preferences &&
        (updated.orderUSDC !== preferences.orderUSDC || updated.targetBtc !== preferences.targetBtc))
    )
      fail("engine did not confirm the requested schedule");
    return updated;
  }

  async chainEvidence(receipt) {
    integer(receipt.id, "receipt id", 1);
    if (!receipt.proof.privateFinality?.browserEvidence) fail("missing witness reference");
    return validateChainEvidence(receipt, await this.#request(`/receipts/${receipt.id}/chain`));
  }

  async receipt(id) {
    integer(id, "receipt id", 1);
    const receipt = await this.#request(`/receipts/${id}`);
    validateEvent(receipt);
    const entry = this.current?.events.find((event) => event.id === id);
    if (
      receipt.id !== id ||
      !entry ||
      ["txHash", "preRoot", "postRoot"].some((field) => receipt[field] !== entry[field])
    )
      fail("receipt does not match the selected trade");
    const record = receipt.proofs?.execution?.settlement;
    const previous = entry.proofs?.execution?.settlement;
    if (
      previous?.status === "settled-local" &&
      (previous.txHash !== record?.txHash ||
        previous.market !== record?.market ||
        previous.blockHash !== record?.blockHash ||
        previous.authorization?.txHash !== record?.authorization?.txHash)
    )
      fail("settlement changed since the trade was selected");
    if (this.current.reserve && record?.status === "settled-local") {
      if (record.market !== this.current.reserve.execution) fail("settlement belongs to another reserve");
      const grant = this.current.events.find(
        (e) => e.type === "grant" && e.after.epoch === receipt.before.epoch,
      );
      if (grant && record.authorization && grant.txHash !== record.authorization.moveTxHash)
        fail("settlement refers to another Move grant");
    }
    return receipt;
  }

  /** Invalidate an ephemeral session token at the runtime; never persists it locally. */
  async logout() {
    if (!this.#session) {
      this.owner = null;
      this.current = null;
      return;
    }
    try {
      await this.#request("/session/logout", { method: "POST", body: {} });
    } finally {
      this.#session = "";
      this.sessionExpiresAt = null;
      this.sessionExpired = true;
      this.owner = null;
      this.current = null;
    }
  }
}

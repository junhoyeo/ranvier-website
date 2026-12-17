/**
 * Strict browser boundary for the local Ranvier runtime.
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
    fail(`${name} must be a safe integer${min ? ` ≥ ${min}` : ""}`);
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

function localBase(base) {
  if (typeof base !== "string" || !base) fail("a local runtime base URL is required");
  let url;
  try {
    url = new URL(base);
  } catch {
    fail("runtime base must be a valid URL");
  }
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  ) {
    fail("runtime base must be http://127.0.0.1:<port> or http://localhost:<port>");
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

  if (!isObject(event.proof) || typeof event.proof.status !== "string") fail("event.proof is invalid");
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
  if (value.cap > value.budget) fail("state.cap exceeds state.budget");
  if (value.used > value.budget) fail("state.used exceeds state.budget");
  if (typeof value.enabled !== "boolean" || typeof value.automatic !== "boolean")
    fail("state enabled/automatic flags are invalid");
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

/** Browser API for a local-only Ranvier runtime. */
export class Runtime {
  constructor(base) {
    this.base = localBase(base);
    this.api = `${this.base}/api/v1`;
    this.owner = null;
    this.current = null;
  }

  async #request(path, { method = "GET", body } = {}) {
    const headers = { Accept: "application/json" };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      headers["Idempotency-Key"] = crypto.randomUUID();
    }
    let response;
    try {
      response = await fetch(`${this.api}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      fail("local runtime is unreachable");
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

  async state() {
    const snapshot = validateState(await this.#request("/state"));
    if (this.current && this.current.instance !== snapshot.instance)
      fail("engine instance changed, reload the app");
    this.current = snapshot;
    if (
      this.owner &&
      this.current.owner !== null &&
      address(this.current.owner, "state.owner") !== this.owner
    )
      fail("local vault owner changed and no longer matches the connected wallet");
    return this.current;
  }

  async connect() {
    const wallet = this.#requireWallet();
    const accounts = await wallet.request({ method: "eth_requestAccounts" });
    if (!Array.isArray(accounts) || !accounts[0]) fail("wallet connection returned no account");
    this.owner = address(accounts[0], "wallet account");
    await this.#requireChain(1);
    await this.state();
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
    const result = validateState(
      await this.#request("/mandates", { method: "POST", body: { typedData, signature } }),
    );
    this.current = result;
    return result;
  }

  async execute(type) {
    if (!EXECUTIONS.has(type)) fail("unsupported execution type");
    await this.state();
    this.#assertConnectedOwner();
    equalAddress(await this.#walletOwner(), this.owner, "selected wallet");
    this.current = validateState(
      await this.#request("/actions", {
        method: "POST",
        body: { type, nonce: this.current.nonce, actionNonce: this.current.actionNonce },
      }),
    );
    return this.current;
  }

  async schedule(automatic, intervalSeconds) {
    if (typeof automatic !== "boolean") fail("automatic must be boolean");
    integer(intervalSeconds, "intervalSeconds", 1);
    await this.state();
    this.#assertConnectedOwner();
    equalAddress(await this.#walletOwner(), this.owner, "selected wallet");
    this.current = validateState(
      await this.#request("/agent", {
        method: "POST",
        body: { automatic, intervalSeconds, nonce: this.current.nonce },
      }),
    );
    return this.current;
  }

  async receipt(id) {
    integer(id, "receipt id", 1);
    const receipt = await this.#request(`/receipts/${id}`);
    validateEvent(receipt);
    return receipt;
  }
}

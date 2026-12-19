// SPDX-License-Identifier: AGPL-3.0-or-later
import { Runtime } from "./runtime.js";

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const BYTES32 = /^0x[0-9a-fA-F]{64}$/;
const TOKEN = /^[a-f0-9]{64}$/;
const now = () => Math.floor(Date.now() / 1000);
const fail = (message) => {
  throw new Error(`Ranvier sign-in: ${message}`);
};
const object = (value, name) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(`${name} must be an object`);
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
const integer = (value, name) => {
  if (!Number.isSafeInteger(value) || value < 0) fail(`${name} must be a non-negative integer`);
  return value;
};
const exactKeys = (value, keys, name) => {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index]))
    fail(`${name} contains unexpected fields`);
};

function baseOrigin(base) {
  if (typeof base !== "string" || !base) fail("a runtime base URL is required");
  let url;
  try {
    url = new URL(base);
  } catch {
    fail("runtime base must be a valid URL");
  }
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/")
    fail("runtime base must be an origin with no path");
  if (
    !(
      (url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname)) ||
      url.protocol === "https:"
    )
  )
    fail("runtime base must be loopback HTTP or HTTPS");
  return url.origin;
}

function exactTypes(actual) {
  const expected = {
    EIP712Domain: [
      { name: "name", type: "string" },
      { name: "version", type: "string" },
      { name: "chainId", type: "uint256" },
    ],
    SignIn: [
      { name: "owner", type: "address" },
      { name: "origin", type: "string" },
      { name: "audience", type: "string" },
      { name: "nonce", type: "bytes32" },
      { name: "issuedAt", type: "uint64" },
      { name: "expiresAt", type: "uint64" },
    ],
  };
  if (!actual || typeof actual !== "object" || Array.isArray(actual) || Object.keys(actual).length !== 2)
    return false;
  return Object.entries(expected).every(
    ([name, fields]) =>
      Array.isArray(actual[name]) &&
      actual[name].length === fields.length &&
      actual[name].every(
        (field, index) =>
          field &&
          typeof field === "object" &&
          field.name === fields[index].name &&
          field.type === fields[index].type,
      ),
  );
}

function validateChallenge(value, owner, audience) {
  const response = object(value, "challenge response");
  exactKeys(response, ["typedData"], "challenge response");
  const typed = object(response.typedData, "typedData");
  if (typed.primaryType !== "SignIn" || !exactTypes(typed.types))
    fail("challenge typed-data schema is invalid");
  const domain = object(typed.domain, "domain");
  const message = object(typed.message, "message");
  exactKeys(domain, ["name", "version", "chainId"], "challenge domain");
  exactKeys(message, ["owner", "origin", "audience", "nonce", "issuedAt", "expiresAt"], "challenge message");
  if (
    domain.name !== "Ranvier Sign In" ||
    domain.version !== "1" ||
    integer(domain.chainId, "domain.chainId") !== 1
  )
    fail("challenge domain is invalid");
  if (address(message.owner, "message.owner") !== owner)
    fail("challenge owner does not match connected wallet");
  if (message.origin !== location.origin) fail("challenge origin does not match this app origin");
  if (message.audience !== audience) fail("challenge audience does not match runtime origin");
  bytes32(message.nonce, "message.nonce");
  const issuedAt = integer(message.issuedAt, "message.issuedAt");
  const expiresAt = integer(message.expiresAt, "message.expiresAt");
  const current = now();
  if (
    expiresAt <= current ||
    expiresAt - issuedAt > 300 ||
    issuedAt > current + 10 ||
    current - issuedAt > 300
  )
    fail("challenge has an invalid lifetime");
  return typed;
}

async function request(url, path, body, token = "") {
  const headers = { Accept: "application/json", "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  let response;
  try {
    response = await fetch(`${url}/api/v1${path}`, {
      method: "POST",
      redirect: "error",
      credentials: url === location.origin ? "same-origin" : "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(60000),
      headers,
      body: JSON.stringify(body),
    });
  } catch {
    fail("runtime is unreachable");
  }
  const json = await response.json().catch(() => null);
  if (!response.ok)
    fail(json?.error && typeof json.error === "string" ? json.error : `HTTP ${response.status}`);
  return object(json, "API response");
}

async function selected(provider, method = "eth_accounts") {
  const accounts = await provider.request({ method });
  if (!Array.isArray(accounts) || !accounts[0]) fail("wallet has no selected account");
  return address(accounts[0], "wallet account");
}
export async function readNetwork(provider) {
  const value = await provider.request({ method: "eth_chainId" });
  if (typeof value !== "string" || !/^0x[\da-f]+$/i.test(value)) fail("invalid network");
  return BigInt(value);
}

const signInProblem = code => Object.assign(Error(code), { code });

// Bound the wait for an injected provider to update its network after a switch.
// A resolved wallet prompt alone is not a chain check.
async function ensureEthereum(provider, { allowSwitch, progress }, check) {
  const current = await readNetwork(provider);
  check();
  if (current === 1n) return;
  if (!allowSwitch) throw signInProblem("switch-required");
  progress("switching");
  await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x1" }] });
  for (const delay of [0, 125, 250, 500]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    check();
    const id = await readNetwork(provider);
    check();
    if (id === 1n) return;
  }
  throw signInProblem("switch-unconfirmed");
}

// Check a user-selected loopback gateway before requesting any account access.
// A wallet gateway rejects anonymous state reads; the standalone lab serves a different API.
async function checkLocalGateway(origin, ko) {
  let response;
  try {
    response = await fetch(origin + "/api/v1/state", {
      headers: { Accept: "application/json" },
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw Error(ko
      ? "로컬 엔진에 연결할 수 없습니다. 엔진을 실행하고 이 사이트의 로컬 네트워크 접근을 허용하거나 데모를 사용하세요."
      : "Cannot reach the local engine. Start it and allow local network access for this site, or use the demo.");
  }
  if (response.status !== 401 || (await response.json().catch(() => null))?.error !== "Sign in with your wallet")
    throw Error(ko
      ? "이 주소는 해당 사이트의 지갑 게이트웨이가 아닙니다. 엔진 주소를 확인하세요."
      : "This is not the wallet gateway for this site. Check the engine address.");
}

/** Open a session only for the account and chain that reviewed the challenge. */
export async function signIn(base, options = {}) {
  const audience = baseOrigin(base);
  const ko = document.documentElement.lang === "ko";
  const provider = window.ethereum;
  const progress = options.progress ?? (() => {});
  if (!provider?.request) throw signInProblem("missing-wallet");
  if (audience.startsWith("http:")) {
    progress("gateway");
    try {
      await checkLocalGateway(audience, ko);
    } catch (error) {
      throw Object.assign(error, { code: "local-gateway" });
    }
  }
  let changed = false;
  function check() {
    if (options.cancelled?.()) throw signInProblem("closed");
    if (changed || provider !== window.ethereum) throw signInProblem("wallet-changed");
  }
  check();
  progress("connecting");
  const owner = await selected(provider, "eth_requestAccounts");
  check();
  const accountsChanged = accounts => {
    if (accounts?.[0]?.toLowerCase() !== owner) changed = true;
  };
  const chainChanged = value => {
    if (typeof value !== "string" || !/^0x0*1$/i.test(value)) changed = true;
  };
  const disconnected = () => { changed = true; };
  async function checkWallet() {
    check();
    if (await readNetwork(provider) !== 1n || await selected(provider) !== owner)
      throw signInProblem("wallet-changed");
    check();
  }
  provider.on?.("accountsChanged", accountsChanged);
  provider.on?.("disconnect", disconnected);
  let runtime;
  try {
    await ensureEthereum(provider, { allowSwitch: options.allowSwitch, progress }, check);
    provider.on?.("chainChanged", chainChanged);
    await checkWallet();
    progress("challenge");
    const typedData = validateChallenge(
      await request(audience, "/session/challenge", { owner }), owner, audience,
    );
    await checkWallet();
    progress("signing");
    const signature = await provider.request({
      method: "eth_signTypedData_v4",
      params: [owner, JSON.stringify(typedData)],
    });
    if (typeof signature !== "string" || !/^0x[0-9a-fA-F]{130}$/.test(signature))
      fail("wallet returned an invalid signature");
    await checkWallet();
    progress("opening");
    const login = await request(audience, "/session/login", { owner, nonce: typedData.message.nonce, signature });
    exactKeys(login, ["token", "owner", "expiresAt"], "login response");
    if (!TOKEN.test(login.token) || address(login.owner, "session owner") !== owner)
      fail("login response is invalid");
    const expiresAt = integer(login.expiresAt, "session expiry");
    if (expiresAt <= now() || expiresAt - now() > 3600) fail("session lifetime is invalid");
    const RuntimeClass = options.RuntimeClass || Runtime;
    runtime = new RuntimeClass(audience, "", login.token, expiresAt);
    runtime.owner = owner;
    check();
    const state = await runtime.state();
    if (state.owner && state.owner.toLowerCase() !== owner) throw signInProblem("wallet-changed");
    await checkWallet();
    return runtime;
  } catch (error) {
    runtime?.logout().catch(() => {});
    throw error;
  } finally {
    provider.removeListener?.("accountsChanged", accountsChanged);
    provider.removeListener?.("chainChanged", chainChanged);
    provider.removeListener?.("disconnect", disconnected);
  }
}

// Keep session callbacks in the module, never in DOM events or browser storage.
let presentLogin;
export function registerSignIn(present) {
  presentLogin = present;
  return () => { if (presentLogin === present) presentLogin = null; };
}

export function bindSignIn(form, options) {
  presentLogin({ form, ...options });
}

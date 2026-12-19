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
    await checkLocalGateway(audience, ko);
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

// The two wallet profiles share one login flow. Do not request account access
// or a network switch until the user chooses the corresponding action.
const networks = new Map([
  [1n, "Ethereum Mainnet"], [10n, "Optimism"], [56n, "BNB Smart Chain"], [137n, "Polygon"],
  [8453n, "Base"], [42161n, "Arbitrum One"], [43114n, "Avalanche"], [11155111n, "Sepolia"],
  [31337n, "Anvil"], [84532n, "Base Sepolia"], [421614n, "Arbitrum Sepolia"],
]);

export function walletControls(ko) {
  const L = (en, kr) => ko ? kr : en;
  return `<div id="wallet-network" aria-live="polite">
    <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="16" fill="#566cd6"/>
      <path fill="#fff" d="M16 4 9 16l7 4 7-4ZM9 17.5 16 28l7-10.5-7 4Z"/>
      <path fill="#273880" opacity=".4" d="M16 4v16l7-4Zm0 17.5V28l7-10.5Z"/>
    </svg>
    <div><small>${L("Signing network", "서명 네트워크")}</small><strong>Ethereum Mainnet</strong></div>
    <span data-network-state></span>
  </div>
  <div id="login-status" role="status" aria-live="polite"></div>
  <button class="button primary" type="submit" aria-describedby="wallet-network login-status"></button>
  <details id="wallet-help" hidden>
    <summary>${L("Switch manually in MetaMask", "메타마스크에서 직접 전환하는 방법")}</summary>
    <p>${L("Open MetaMask and select this site’s icon at the top right. Choose the current network, then Ethereum Mainnet. Return here to sign in.",
      "메타마스크 오른쪽 위에서 이 사이트 아이콘을 누르세요. 현재 네트워크를 누르고 Ethereum Mainnet을 선택한 뒤 여기서 로그인하세요.")}</p>
  </details>`;
}

export function bindSignIn(form, { ko, endpoint, RuntimeClass, hosted, onSession }) {
  const L = (en, kr) => ko ? kr : en;
  const dialog = form.closest("dialog");
  const button = form.querySelector("[type=submit]");
  const info = form.querySelector("#wallet-network");
  const status = form.querySelector("#login-status");
  const help = form.querySelector("#wallet-help");
  const input = form.elements.endpoint;
  let provider, network, stage, stopped = false, revision = 0, manual = false, pending = false;
  const cancelled = () => stopped || !form.isConnected || !dialog.open;
  const mismatch = () => network != null && network !== 1n;
  const steps = {
    gateway: L("Checking the local engine…", "로컬 엔진 확인 중…"),
    connecting: L("Connect your account in the wallet.", "지갑에서 계정 연결을 승인하세요."),
    switching: L("Approve the switch to Ethereum in your wallet.", "지갑에서 이더리움 전환을 승인하세요."),
    challenge: L("Preparing the sign-in message…", "로그인 메시지 준비 중…"),
    signing: L("Confirm the sign-in message in your wallet.", "지갑에서 로그인 메시지를 확인하세요."),
    opening: L("Opening your account…", "계좌를 여는 중입니다…"),
  };
  function render() {
    if (cancelled()) return;
    const wrong = mismatch();
    const name = networks.get(network) ?? L("Network ", "네트워크 ") + network;
    info.querySelector("strong").textContent = wrong ? name + " → Ethereum Mainnet" : "Ethereum Mainnet";
    info.dataset.ready = String(network === 1n);
    info.querySelector("[data-network-state]").textContent = network === 1n ? L("Ready", "준비 완료") : "";
    help.hidden = !wrong;
    button.disabled = !!stage;
    button.textContent = stage ? L("Waiting for wallet…", "지갑 응답 대기 중…")
      : (pending || (wrong && manual)) ? L("Check network", "네트워크 다시 확인")
      : wrong ? L("Switch to Ethereum and sign in", "이더리움으로 전환하고 로그인")
      : !window.ethereum?.request && hosted ? L("Check for wallet", "지갑 다시 확인")
      : L("Sign in with wallet", "지갑으로 로그인");
  }

  function describe(error) {
    const code = error?.code;
    if (code === "missing-wallet") return L(
      "No wallet detected. Open this link in MetaMask’s mobile browser or enable a browser wallet.",
      "지갑을 찾지 못했습니다. 메타마스크 앱의 브라우저에서 이 링크를 열거나 브라우저 지갑을 활성화하세요.");
    if (code === "wallet-changed") return L("Your account or network changed. Sign in again.",
      "계정이나 네트워크가 바뀌었습니다. 다시 로그인하세요.");
    if (code === "switch-required") return L("Switch to Ethereum to sign in.", "로그인하려면 이더리움으로 전환하세요.");
    if (code === "switch-unconfirmed") return L("Your wallet is still on another network. Select Ethereum Mainnet and try again.",
      "아직 다른 네트워크에 연결되어 있습니다. 지갑에서 Ethereum Mainnet을 선택하고 다시 시도하세요.");
    if (code === 4001) return stage === "switching"
      ? L("Network switch cancelled. You can retry or use the demo.", "네트워크 전환을 취소했습니다. 다시 시도하거나 데모를 이용하세요.")
      : L("Sign-in cancelled. Try again when you’re ready.", "로그인을 취소했습니다. 준비되면 다시 시도하세요.");
    if (code === -32002) return L("A request is already pending. Open your wallet and respond to it first.",
      "지갑에 대기 중인 요청이 있습니다. 지갑을 열어 먼저 응답하세요.");
    if (stage === "switching") return L("Select Ethereum Mainnet manually in your wallet, then return here.",
      "지갑에서 Ethereum Mainnet을 직접 선택한 뒤 돌아오세요.");
    if (stage === "gateway" && /^(?:Cannot reach the local engine|This is not the wallet gateway|로컬 엔진에|이 주소는)/.test(error.message))
      return error.message;
    if (code === 4900 || code === 4901) return L("Wallet disconnected. Reconnect and try again.", "지갑 연결이 끊겼습니다. 다시 연결하세요.");
    if (code === 4200 || code === -32601) return L("Use a wallet that supports Ethereum message signing.",
      "이더리움 메시지 서명을 지원하는 지갑을 사용하세요.");
    if (stage === "opening" || stage === "challenge") return L("Couldn’t open your account. Check the connection and try again.",
      "계좌를 열 수 없습니다. 연결 상태를 확인하고 다시 시도하세요.");
    return L("Couldn’t connect. Unlock your wallet and try again.", "연결하지 못했습니다. 지갑 잠금을 풀고 다시 시도하세요.");
  }

  async function refresh(event, keepMessage = false) {
    if (cancelled() || stage) return;
    if (provider !== window.ethereum) {
      provider?.removeListener?.("chainChanged", refresh);
      provider = window.ethereum;
      provider?.on?.("chainChanged", refresh);
    }
    const ticket = ++revision;
    const id = provider?.request ? await readNetwork(provider).catch(() => null) : null;
    if (cancelled() || stage || ticket !== revision) return;
    if (id !== network) {
      if (!keepMessage) status.textContent = "";
      pending = manual = false;
      network = id;
    }
    if (!provider?.request && hosted) status.textContent = describe({ code: "missing-wallet" });
    render();
  }
  function watch(keepMessage = false) {
    window.addEventListener("focus", refresh);
    window.addEventListener("ethereum#initialized", refresh);
    return refresh(null, keepMessage);
  }
  dialog.addEventListener("close", () => {
    stopped = true;
    provider?.removeListener?.("chainChanged", refresh);
    window.removeEventListener("focus", refresh);
    window.removeEventListener("ethereum#initialized", refresh);
  }, { once: true });

  function progress(step) {
    if (cancelled()) return;
    stage = step;
    status.textContent = steps[step];
    render();
  }
  form.onsubmit = async event => {
    event.preventDefault();
    event.stopPropagation();
    if (stage || cancelled()) return;
    if (pending || (mismatch() && manual)) {
      await refresh();
      if (pending && !mismatch()) {
        pending = false;
        status.textContent = "";
        render();
      }
      return;
    }
    const allowSwitch = mismatch();
    revision++;
    if (input) input.readOnly = true;
    try {
      progress("gateway");
      const session = await signIn(endpoint(), { RuntimeClass, cancelled, progress, allowSwitch });
      if (cancelled()) return void session.logout().catch(() => {});
      onSession(session);
    } catch (error) {
      if (cancelled()) return;
      const message = describe(error);
      manual = stage === "switching" && [4200, 4902, -32601].includes(error.code);
      pending = error.code === -32002;
      const checkNetwork = stage !== "gateway" || hosted;
      stage = null;
      if (checkNetwork) await watch(true);
      if (cancelled()) return;
      status.textContent = message;
      if (manual) help.open = true;
    } finally {
      stage = null;
      if (input) input.readOnly = false;
      render();
    }
  };
  render();
  if (hosted) watch();
}

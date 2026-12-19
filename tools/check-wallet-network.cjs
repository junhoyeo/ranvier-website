// SPDX-License-Identifier: AGPL-3.0-or-later
// After building public/: node --test tools/check-wallet-network.cjs
// The hosted test market is simulated in Chrome. No extension, RPC or backend is needed.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { chromium } = require("playwright");

const origin = "https://ranvier.test";
const owner = "0x" + "a".repeat(40);
const signature = "0x" + "1".repeat(130);
const nonce = "0x" + "2".repeat(64);
let browser, server;

before(async () => {
  const { createSiteServer } = await import("./serve.mjs");
  server = createSiteServer({ live: false });
  await new Promise((ok, fail) => server.once("error", fail).listen(0, "127.0.0.1", ok));
  browser = await chromium.launch({ channel: "chrome" });
});
after(async () => {
  await browser?.close();
  server?.close();
});

function challenge() {
  const issuedAt = Math.floor(Date.now() / 1000);
  return {
    primaryType: "SignIn",
    domain: { name: "Ranvier Sign In", version: "1", chainId: 1 },
    types: {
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
    },
    message: { owner, origin, audience: origin, nonce, issuedAt, expiresAt: issuedAt + 120 },
  };
}

function installWallet({ owner, signature, mode, duringSignature }) {
  const listeners = new Map();
  window.ethereum = {
    isMetaMask: true,
    chain: mode === "ready" ? "0x1" : "0x89",
    account: owner,
    calls: [],
    on(event, listener) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(listener);
    },
    removeListener(event, listener) {
      listeners.get(event)?.delete(listener);
    },
    change(field, value) {
      this[field] = value;
      const account = field === "account";
      for (const listener of listeners.get(account ? "accountsChanged" : "chainChanged") || [])
        listener(account ? [value] : value);
    },
    async request({ method, params }) {
      this.calls.push({ method, params, chain: this.chain });
      if (method === "eth_chainId") return this.chain;
      if (method === "eth_requestAccounts" || method === "eth_accounts") return [this.account];
      if (method === "wallet_switchEthereumChain") {
        if (typeof mode === "number") throw Object.assign(Error("Provider detail"), { code: mode });
        if (mode === "delay") await new Promise(resolve => { this.release = resolve; });
        if (mode !== "unchanged") this.change("chain", "0x1");
        return null;
      }
      if (method === "eth_signTypedData_v4") {
        if (duringSignature) this.change(...duringSignature);
        return signature;
      }
      throw Error("Unexpected wallet request: " + method);
    },
  };
}

async function open(t, { mode, ko = false, duringChallenge, duringSignature } = {}) {
  const page = await browser.newPage({
    viewport: { width: ko ? 320 : 375, height: 720 },
    colorScheme: ko ? "dark" : "light", reducedMotion: "reduce",
  });
  page.setDefaultTimeout(6000);
  const errors = [], requests = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  const typedData = challenge();
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) {
      errors.push("Unexpected off-site request");
      return route.abort();
    }
    if (url.pathname.startsWith("/api/")) {
      requests.push({ path: url.pathname, method: request.method(), body: request.postDataJSON() });
      if (url.pathname === "/api/v1/session/challenge") {
        const verified = await page.evaluate(() =>
          ethereum.chain === "0x1" && ethereum.calls.some(c => c.method === "eth_chainId" && c.chain === "0x1"));
        if (!verified) errors.push("Challenge requested before confirming Ethereum");
        if (duringChallenge) await page.evaluate(args => ethereum.change(...args), duringChallenge);
        return route.fulfill({ json: { typedData } });
      }
      // Stop at the login boundary. Full session behavior belongs to check-native-wallet.cjs.
      return route.fulfill({ status: 401, json: { error: "Test login complete" } });
    }
    const response = await page.request.get("http://127.0.0.1:" + server.address().port + url.pathname);
    if (url.pathname !== "/app/") return route.fulfill({ response });
    const body = (await response.text()).replace("</head>", '<meta name="ranvier-test-market" content="self" /></head>');
    return route.fulfill({ response, body });
  });
  await page.addInitScript(installWallet, { owner, signature, mode, duringSignature });
  await page.goto(origin + "/app/?wallet&native" + (ko ? "&lang=ko" : ""));
  const form = page.locator("#wallet-login");
  const network = form.locator("#wallet-network");
  const status = form.locator("#login-status");
  const button = form.locator("[type=submit]");
  const calls = method => page.evaluate(name => ethereum.calls.filter(c => c.method === name), method);
  const fits = async () => {
    await page.evaluate(() => document.fonts.ready);
    const overflow = await page.evaluate(() =>
      [...document.querySelectorAll("html, #sheet, #wallet-login, #wallet-network, #wallet-login button")]
        .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.id || el.tagName));
    assert.deepEqual(overflow, [], "Wallet guidance must fit the mobile viewport");
  };
  const ready = mode === "ready";
  await button.filter({ hasText: ready ? /sign in/i : ko ? /전환|변경/ : /switch/i }).waitFor();
  if (!ready) await network.filter({ hasText: /Ethereum|이더리움/i }).waitFor();
  assert.equal(await form.locator("[name=endpoint]").count(), 0);
  assert.deepEqual(await page.evaluate(() => ethereum.calls.map(c => c.method)
    .filter(m => !["eth_chainId", "eth_accounts"].includes(m))), [], "No wallet prompt before consent");
  assert.deepEqual(requests, []);
  await fits();

  async function checkSwitch() {
    const switches = await calls("wallet_switchEthereumChain");
    assert.deepEqual(switches.map(c => c.params), ready ? [] : [[{ chainId: "0x1" }]]);
    assert.deepEqual(await calls("wallet_addEthereumChain"), []);
  }
  async function noSignIn() {
    await checkSwitch();
    assert.deepEqual(requests, []);
    assert.deepEqual(await calls("eth_signTypedData_v4"), []);
  }
  async function signIn(trigger) {
    await Promise.all([page.waitForResponse(origin + "/api/v1/session/login"), trigger()]);
    await checkSwitch();
    assert((await calls("eth_requestAccounts")).length > 0);
    const signatures = await calls("eth_signTypedData_v4");
    assert.equal(signatures.length, 1);
    assert.equal(signatures[0].chain, "0x1");
    assert.equal(signatures[0].params[0], owner);
    assert.deepEqual(JSON.parse(signatures[0].params[1]), typedData);
    assert.deepEqual(requests, [
      { path: "/api/v1/session/challenge", method: "POST", body: { owner } },
      { path: "/api/v1/session/login", method: "POST", body: { owner, nonce, signature } },
    ]);
  }
  return { page, button, status, calls, requests, fits, noSignIn, signIn };
}

test("a wallet already on Ethereum signs in without a switch prompt", async t => {
  const { button, signIn } = await open(t, { mode: "ready" });
  await signIn(() => button.click());
});

test("a double click requests Ethereum once and continues to one sign-in", async t => {
  const { page, button, noSignIn, signIn } = await open(t, { mode: "delay" });
  await button.dblclick();
  await page.waitForFunction(() => ethereum.release);
  await noSignIn();
  await signIn(() => page.evaluate(() => ethereum.release()));
});

for (const [mode, guidance, ko] of [
  [4001, /cancel|reject|declin/i],
  [-32002, /pending|already|open.*wallet/i],
  [4200, /수동|직접|지갑에서/, true],
  [4902, /manually|select|choose/i],
  ["unchanged", /Ethereum/i],
]) {
  test(`switch ${mode} gives actionable guidance; manual change allows retry`, async t => {
    const { page, button, status, fits, noSignIn, signIn } = await open(t, { mode, ko });
    await button.click();
    await status.filter({ hasText: guidance }).waitFor();
    await page.locator("#wallet-login [type=submit]:enabled").waitFor();
    assert.doesNotMatch(await status.innerText(), /Provider detail|no chain switch was attempted/i);
    await fits();
    await noSignIn();
    await page.evaluate(() => ethereum.change("chain", "0x1"));
    await button.filter({ hasText: ko ? /로그인/ : /sign in/i }).waitFor();
    await noSignIn();
    await signIn(() => button.click());
  });
}

for (const dismissal of ["Escape", "close button"]) {
  test(`${dismissal} cancels a delayed switch; reconnect starts a fresh sign-in`, async t => {
    const { page, button, noSignIn, signIn } = await open(t, { mode: "delay" });
    await button.click();
    await page.waitForFunction(() => ethereum.release);
    if (dismissal === "Escape") await page.keyboard.press("Escape");
    else await page.locator("#sheet .close").click();
    await page.locator("#dialog").waitFor({ state: "hidden" });
    await page.evaluate(() => ethereum.release());
    await page.locator("#wallet").click();
    await button.filter({ hasText: /sign in/i }).waitFor();
    await noSignIn();
    await signIn(() => button.click());
  });
}

for (const change of [["chain", "0x89"], ["account", "0x" + "b".repeat(40)]]) {
  for (const stage of ["duringChallenge", "duringSignature"]) {
    test(`${change[0]} change ${stage} invalidates the sign-in`, async t => {
      const { button, status, calls, requests } = await open(t, { [stage]: change });
      await button.click();
      await status.filter({ hasText: /changed|again|mismatch|cancel|switch back/i }).waitFor();
      assert.deepEqual(requests.map(r => r.path), ["/api/v1/session/challenge"]);
      assert.equal((await calls("eth_signTypedData_v4")).length, stage === "duringChallenge" ? 0 : 1);
    });
  }
}

// SPDX-License-Identifier: AGPL-3.0-or-later
// Two fresh wallets against a disposable, credit-only testnet_app.py.
// Set RANVIER_TEST_MARKET_ORIGIN for HTTPS, or RANVIER_TEST_MARKET_PORT for its
// loopback backend started with --origin https://ranvier.test.
const assert = require("node:assert/strict");
const { createRequire } = require("node:module");
const { resolve } = require("node:path");
const { chromium } = require("playwright");

const hosted = process.env.RANVIER_TEST_MARKET_ORIGIN;
const port = process.env.RANVIER_TEST_MARKET_PORT;
if (Boolean(hosted) === Boolean(port) || process.env.RANVIER_TEST_NATIVE_API)
  throw Error("Set only RANVIER_TEST_MARKET_ORIGIN or RANVIER_TEST_MARKET_PORT");
if (hosted && (!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/.test(hosted) || new URL(hosted).origin !== hosted))
  throw Error("Use a canonical dedicated HTTPS test-credit origin");
if (port && (!/^\d{4,5}$/.test(port) || Number(port) < 1024 || Number(port) > 65535))
  throw Error("Use the loopback test market's unprivileged port");
const site = hosted || "https://ranvier.test";

async function apiResult(page, path, trigger) {
  const [response] = await Promise.all([
    page.waitForResponse((response) => response.url() === site + "/api/v1/" + path),
    trigger(),
  ]);
  const body = await response.json();
  assert(response.ok(), `${path}: HTTP ${response.status()} ${body.error || ""}`);
  return body;
}

async function fresh(browser, Wallet, width, errors) {
  let wallet = Wallet.createRandom();
  const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(45000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== site) {
      errors.push("Unexpected off-site request: " + url.origin);
      return route.abort();
    }
    if (hosted) return route.continue();
    const headers = await request.allHeaders();
    headers.host = "127.0.0.1:" + port;
    if (url.pathname.startsWith("/api/") && request.method() === "GET") headers.origin ??= site;
    try {
      const response = await route.fetch({
        url: "http://" + headers.host + url.pathname + url.search,
        headers,
        maxRedirects: 0,
        timeout: 60000,
      });
      await route.fulfill({ response });
    } catch {
      // Avoid logging request headers or an in-memory session on transport errors.
      if (!page.isClosed()) {
        errors.push("Loopback connection failed: " + url.pathname);
        await route.abort().catch(() => {});
      }
    }
  });

  // Only the disposable address and EIP-712 signatures cross into the page.
  const signed = [];
  await page.exposeFunction("testAccount", () => wallet.address);
  await page.exposeFunction("testSign", async (account, raw) => {
    const { primaryType, message, types, domain } = JSON.parse(raw);
    assert.equal(account.toLowerCase(), wallet.address.toLowerCase());
    assert.equal(message.owner.toLowerCase(), wallet.address.toLowerCase());
    assert.equal(Number(domain.chainId), 1);
    if (primaryType === "SignIn") {
      assert.equal(domain.name, "Ranvier Sign In");
      assert.equal(message.origin, site);
      assert.equal(message.audience, site);
    } else if (primaryType === "Mandate") {
      assert.equal(domain.name, "Ranvier Native Market");
      assert.equal(message.action, "Grant");
    } else if (primaryType === "LiquidityAction") {
      assert.equal(domain.name, "Ranvier Liquidity");
      assert.equal(message.origin, site);
      assert.equal(message.instance, domain.salt);
      assert(["add", "remove", "collect", "swap"].includes(message.operation));
    } else {
      assert.equal(primaryType, "LendingAction");
      assert.equal(domain.name, "Ranvier Native Lending");
    }
    signed.push({ primaryType, domain, message });
    return wallet.signTypedData(domain, { [primaryType]: types[primaryType] }, message);
  });
  await page.addInitScript(() => {
    const listeners = new Map();
    window.ethereum = {
      on(name, listener) {
        if (!listeners.has(name)) listeners.set(name, new Set());
        listeners.get(name).add(listener);
      },
      removeListener(name, listener) {
        listeners.get(name)?.delete(listener);
      },
      async changeAccount() {
        const accounts = [await window.testAccount()];
        for (const listener of listeners.get("accountsChanged") || []) listener(accounts);
      },
      async request({ method, params }) {
        if (["eth_accounts", "eth_requestAccounts"].includes(method)) return [await window.testAccount()];
        if (method === "eth_chainId") return "0x1";
        if (method === "eth_signTypedData_v4") {
          if (this.rejectNext) {
            this.rejectNext = false;
            throw Object.assign(Error("User rejected signature"), { code: 4001 });
          }
          return window.testSign(...params);
        }
        throw Error("Unexpected wallet request: " + method);
      },
    };
  });

  const click = (selector) => page.locator(selector).click();
  const fill = (selector, value) => page.locator(selector).fill(String(value));
  const wait = (selector, hasText) => page.locator(selector).filter({ hasText }).waitFor();
  const ownerVisible = () => wait("#wallet", wallet.address.toLowerCase().slice(0, 6));
  const login = async () => {
    await page.locator("#wallet-login").waitFor();
    assert.equal(await page.locator("#wallet-login [name=endpoint]").count(), 0);
    await click("#wallet-login [type=submit]");
    await ownerVisible();
  };
  const atTab = async (name) => {
    await page.waitForURL((url) => url.searchParams.get("tab") === name);
    await ownerVisible();
    assert.equal(await page.locator("#wallet-login:visible").count(), 0);
  };
  const tab = async (name) => {
    if (await page.locator("#sidebar").evaluate((sidebar) => sidebar.inert)) await click("#nav-toggle");
    await click(`#sidebar a[data-tab="${name}"]`);
    await atTab(name);
  };
  const changeAccount = async (next) => {
    wallet = next;
    await page.evaluate(() => window.ethereum.changeAccount());
    await page.locator("#welcome").waitFor();
    await page.locator("#hero").waitFor({ state: "hidden" });
    await click("#wallet");
    await login();
  };
  await page.goto(site + "/app/?wallet&native");
  assert.equal(await page.locator('meta[name="ranvier-test-market"]').getAttribute("content"), "self");
  await login();
  assert.deepEqual(signed.map((item) => item.primaryType), ["SignIn"]);
  return { page, wallet, signed, click, fill, wait, tab, atTab, changeAccount, login };
}

async function withWallets(mobileWidth, check) {
  const { Wallet } = createRequire(
    resolve(process.env.RANVIER_CORE || "../ranvier", "examples/typed-actions/package.json"),
  )("ethers");
  const browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  try {
    const [a, b] = await Promise.all([fresh(browser, Wallet, 1440, errors), fresh(browser, Wallet, mobileWidth, errors)]);
    await check(a, b);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

module.exports = { apiResult, site, withWallets };

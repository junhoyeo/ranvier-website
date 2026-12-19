// SPDX-License-Identifier: AGPL-3.0-or-later
// Two fresh wallets against a disposable, credit-only testnet_app.py with Lending.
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

async function authorize({ page, signed, click, fill, tab, atTab, wait }) {
  await tab("overview");
  await click("#reserve-panel [data-action=deposit]");
  await fill("#deposit [name=usdc]", 1000);
  await fill("#deposit [name=btc]", 0);
  const funded = await apiResult(page, "deposits", () => click("#deposit [type=submit]"));
  assert.equal(funded.market.mode, "local");
  assert.equal(funded.usdc, 1_000_000_000);
  assert.equal(funded.btc, 0);
  await click("#edit");
  await fill("#settings [name=budget]", 500);
  await fill("#settings [name=cap]", 100);
  await fill("#settings [name=daily]", 200);
  await click("#settings [type=submit]");
  const grant = await apiResult(page, "mandates", () => click("#sheet [data-action=sign]"));
  assert(grant.enabled);
  assert.equal(grant.budget, 500);
  assert.equal(grant.cap, 100);
  assert.equal(grant.daily, 200);
  assert.deepEqual(signed.map((item) => item.primaryType), ["SignIn", "Mandate"]);
  assert.equal(signed[1].domain.salt, grant.instance);
  await tab("autopilot");
  await click("#plan");
  await fill("#native-plan [name=order]", 25);
  await wait("#projection", "200 tUSDC");
  const download = page.waitForEvent("download");
  await click("#export-plan");
  assert.equal((await download).suggestedFilename(), "ranvier-plan.csv");
  await click("#sheet .close");
  await tab("clmm");
  await page.goBack();
  await atTab("autopilot");
  await page.goForward();
  await atTab("clmm");
  await click("[data-clmm=tab-pool]");
  await wait(".clmm-pool", "0.05%");
  await click("[data-clmm=tab-swap]");
  await click("[data-clmm=max]");
  assert.equal(await page.locator("[data-clmm-amount]").inputValue(), "100");
}

async function quote({ page, wallet, fill, click }) {
  await fill("[data-clmm-amount]", 50);
  const order = await apiResult(page, "quotes", () => click(".clmm-quote-button"));
  assert.equal(order.owner, wallet.address.toLowerCase());
  assert.equal(order.amount, 50);
  assert(order.output >= order.minOutput && order.minOutput > 0);
  await page.locator('.clmm-quote[data-quote-state="ready"]').waitFor();
  return order;
}

async function swap({ page, wallet, signed, click }, quote) {
  const result = await apiResult(page, "actions", () => click("[data-clmm=confirm]"));
  const event = result.events.find((row) => row.id === result.submittedId);
  assert(event.ok && event.type === "swap" && !event.automatic);
  assert.equal(event.owner, wallet.address.toLowerCase());
  assert.equal(event.after.usdc, 950_000_000);
  assert.equal(event.before.usdc - event.after.usdc, 50_000_000);
  assert.equal(event.after.btc - event.before.btc, quote.output);
  assert.equal(event.after.used, 50);
  assert.equal(event.after.dayUsed, 50);
  assert.equal(result.market.round, quote.round);
  assert.equal(signed.length, 2, "An authorized swap must not request a new signature");
  await page.locator(".clmm-message.good").waitFor();
  return event;
}

async function sharedMarket(a, b) {
  for (const user of [a, b]) await authorize(user);
  const first = await quote(a);
  const other = await quote(b);
  assert.equal(first.head, other.head);
  assert.equal(first.round, other.round);
  const bSwap = await swap(b, other);
  // A poll may have already invalidated the old quote before the click.
  await a.page.locator(".clmm-quote").evaluate((panel) => panel.querySelector("[data-clmm=confirm]")?.click());
  await a.wait(".clmm-quote-empty", /market changed/i);
  assert.equal(await a.page.locator("[data-clmm=confirm]").count(), 0);
  const fresh = await quote(a);
  assert.notEqual(fresh.head, first.head);
  assert(fresh.round > first.round);
  assert.equal(fresh.actionNonce, first.actionNonce);
  const aSwap = await swap(a, fresh);
  assert.notEqual(aSwap.txHash, bSwap.txHash);
  return { aSwap, bSwap };
}

async function lend({ page, wallet, signed, click, fill }, op, input = {}) {
  const count = signed.length;
  await click(`[data-lending-action="${op}"]`);
  const form = `#sheet [data-lending-form="${op}"]`;
  for (const [name, value] of Object.entries(input)) await fill(`${form} [name="${name}"]`, value);
  const review = await apiResult(page, "lending/prepare", () => click(form + " [type=submit]"));
  const { message, domain } = review.typedData;
  assert.equal(message.operation, op);
  assert.equal(message.origin, site);
  assert.equal(message.owner, wallet.address.toLowerCase());
  assert.equal(message.instance, domain.salt);
  assert.notEqual(domain.salt, signed[1].domain.salt);
  assert.equal(Number(message.feeLimit), ["supply", "withdraw", "emergency"].includes(op) ? 3 : 0);
  for (const name of ["amount", "feeBuffer", "cap"]) assert.equal(String(message[name]), String(input[name] || 0));
  assert.equal(signed.length, count, "Preview must not request a signature");
  const confirm = () => click("#sheet [data-lending-confirm]");
  if (op === "create") {
    let submissions = 0;
    const countRequests = (request) => {
      if (request.url() === site + "/api/v1/lending/actions") submissions++;
    };
    page.on("request", countRequests);
    await page.evaluate(() => { window.ethereum.rejectNext = true; });
    await confirm();
    await page.locator("#sheet p").filter({ hasText: /reject|denied|cancel/i }).waitFor();
    page.off("request", countRequests);
    assert.equal(submissions, 0, "A declined signature must never reach the action endpoint");
    assert.equal(signed.length, count);
  }
  const state = await apiResult(page, "lending/actions", confirm);
  await page.locator("#dialog").waitFor({ state: "hidden" });
  assert.equal(signed.length, count + 1);
  assert.equal(signed.at(-1).primaryType, "LendingAction");
  assert.deepEqual(signed.at(-1).message, message);
  assert.equal(state.evmOwner, wallet.address.toLowerCase());
  assert.equal(state.instance, domain.salt);
  assert.equal(state.owner, message.moveOwner);
  const event = state.events[0];
  assert.equal(event.op, op);
  assert.equal(event.amount, String(input.amount || 0));
  assert.match(event.txHash, /^0x[a-f0-9]{64}$/i);
  return state;
}

function balances(state, available, receipts, supplied, feeBalance) {
  assert.deepEqual(
    [state.available, state.receipts, state.supplied, state.feeBalance, state.feePerAction, state.cap],
    [available, receipts, supplied, feeBalance, 3, 400].map(String),
  );
}

async function lifecycle(user) {
  const { page, tab } = user;
  await tab("lending");
  const created = await lend(user, "create", { cap: 400, duration: 24 });
  assert(created.created && created.active);
  const funded = await lend(user, "fund", { amount: 500, feeBuffer: 9 });
  balances(funded, 500, 0, 0, 9);
  assert.equal(BigInt(created.ownerBalance) - BigInt(funded.ownerBalance), 500n);
  const supplied = await lend(user, "supply", { amount: 400 });
  balances(supplied, 100, 400, 400, 6);
  const partial = await lend(user, "withdraw", { amount: 250 });
  balances(partial, 350, 150, 400, 3);
  assert(await page.locator("[data-lending-action=supply]").isDisabled(), "Withdrawal must not restore capacity");
  assert.equal(await page.locator(".lending-meter").getAttribute("aria-valuenow"), "100");
  const revoked = await lend(user, "revoke");
  assert.equal(revoked.active, false);
  assert(await page.locator("[data-lending-action=withdraw]").isDisabled(), "Revoked agent can still withdraw");
  const recovered = await lend(user, "emergency", { amount: 150, feeBuffer: 0 });
  balances(recovered, 500, 0, 400, 0);
  const redeemed = await lend(user, "redeem", { amount: 500 });
  balances(redeemed, 0, 0, 400, 0);
  assert.equal(redeemed.ownerBalance, created.ownerBalance);
  return partial.events[0];
}

const row = (product, event) => `.activity-row[data-product="${product}"][data-id="${event.id}"]`;

async function activity(a, b, { aSwap, bSwap }, withdrawal) {
  await a.tab("activity");
  await a.click(row("clmm", aSwap));
  await a.wait("#sheet", "Match the Move receipt");
  const receipt = JSON.parse(await a.page.locator("#sheet pre").textContent());
  assert.equal(receipt.txHash, aSwap.txHash);
  assert.equal(receipt.localChain.chainId, 31337);
  assert.equal(receipt.localChain.moveHash, receipt.txHash);
  assert.equal(receipt.localChain.usdc, receipt.after.usdc);
  assert.equal(receipt.localChain.btc, receipt.after.btc);
  await a.click("#sheet .close");
  await a.page.locator("#activity-product").selectOption("lending");
  const partial = row("lending", withdrawal);
  await a.page.locator(partial).waitFor();
  assert.equal(await a.page.locator(".activity-row:visible").count(), 7);
  assert.equal(await a.page.locator(row("clmm", aSwap)).isVisible(), false);
  await a.page.locator("#activity-type").selectOption("withdraw");
  assert.equal(await a.page.locator(".activity-row:visible").count(), 1);
  await a.click(partial);
  await a.wait("#sheet", withdrawal.txHash);
  assert.doesNotMatch(await a.page.locator("#sheet").innerText(), /Anvil|\b31337\b/);
  assert.equal(a.signed.filter((item) => item.primaryType === "SignIn").length, 1);

  // Reload drops the bearer, preserves the route, and restores only the signed-in wallet's history.
  await a.page.reload();
  await a.page.locator("#welcome").waitFor();
  await a.login();
  await a.atTab("activity");
  await a.click(partial);
  await a.wait("#sheet", withdrawal.txHash);

  // B has a native swap of its own, but has never created a lending vault.
  // Repeat in A's page with the old receipt open to exercise accountsChanged.
  for (const user of [b, a]) {
    if (user === a) {
      await a.changeAccount(b.wallet);
      assert.equal(a.signed.at(-1).primaryType, "SignIn");
      assert.equal(a.signed.at(-1).message.owner, b.wallet.address.toLowerCase());
    }
    await user.tab("lending");
    await user.page.locator("[data-lending-action=create]:enabled").waitFor();
    assert.equal(await user.page.locator("[data-lending-receipt]").count(), 0);
    await user.tab("activity");
    await user.page.locator(row("clmm", bSwap)).waitFor();
    assert.equal(await user.page.locator(row("clmm", aSwap)).count(), 0);
    assert.equal(await user.page.locator(".activity-row[data-product=lending]").count(), 0);
    assert(!(await user.page.locator("body").innerText()).includes(withdrawal.txHash));
    assert(await user.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
}

async function main() {
  const { Wallet } = createRequire(
    resolve(process.env.RANVIER_CORE || "../ranvier", "examples/typed-actions/package.json"),
  )("ethers");
  const browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  try {
    const [a, b] = await Promise.all([fresh(browser, Wallet, 1440, errors), fresh(browser, Wallet, 390, errors)]);
    const swaps = await sharedMarket(a, b);
    const partial = await lifecycle(a);
    await activity(a, b, swaps, partial);
    await b.click("#wallet");
    await b.click("#sheet .close");
    assert(await b.page.locator("#wallet").isEnabled());
    await b.click("#welcome button");
    await b.login();
    await b.page.locator(row("clmm", swaps.bSwap)).waitFor();
    assert.deepEqual(errors, []);
    console.log("DeFi tabs: two owners, stale quote and fresh fills, supply-only recovery, receipts and account change passed.");
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

// SPDX-License-Identifier: AGPL-3.0-or-later
// Two disposable signing wallets against a real, isolated test-asset engine.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { createRequire } = require("node:module");
const { resolve } = require("node:path");
const { createPreviewFetcher, deploymentPattern } = require("./preview-request.cjs");

async function main() {
  const { createSiteServer } = await import("./serve.mjs");
  const { Wallet } = createRequire(
    resolve(process.env.RANVIER_CORE || "../ranvier", "examples/typed-actions/package.json"),
  )("ethers");
  const base = process.env.RANVIER_TEST_WALLET_API;
  const deployment = process.env.RANVIER_TEST_DEPLOYMENT;
  if (deployment) assert.match(deployment, deploymentPattern);
  else assert.match(base || "", /^http:\/\/127\.0\.0\.1:\d{1,5}$/);
  const publicSite = process.env.RANVIER_TEST_PUBLIC_SITE === "1";
  assert(!(publicSite && deployment));
  const origin = deployment || (publicSite ? "https://ranvier-network.vercel.app" : "https://ranvier.test");
  const server = deployment || publicSite ? null : createSiteServer({ live: false });
  const previewFetch = deployment ? createPreviewFetcher(deployment, 4) : null;
  if (server) await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  async function freshWallet(width) {
    const wallet = Wallet.createRandom();
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    if (deployment) {
      page.on("request", (request) => {
        const url = new URL(request.url());
        if (url.pathname.startsWith("/api/v1/") && url.origin !== deployment)
          errors.push("wallet API request escaped the deployed origin");
      });
    }
    if (!deployment) await page.context().grantPermissions(["local-network-access"], { origin });
    if (!publicSite)
      await page.route(origin + "/**", async (route) => {
        const url = new URL(route.request().url());
        if (deployment) {
          const request = route.request();
          const response = await previewFetch({
            path: url.pathname + url.search,
            method: request.method(),
            headers: await request.allHeaders(),
            body: request.postDataBuffer(),
          });
          await route.fulfill({ status: response.status, headers: response.headers, body: response.body });
        } else {
          const response = await page.request.get("http://127.0.0.1:" + server.address().port + url.pathname);
          await route.fulfill({ response });
        }
      });
    const signed = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.exposeFunction("signForTest", async (raw) => {
      const data = JSON.parse(raw);
      const name = data.primaryType;
      assert.equal(data.message.owner, wallet.address.toLowerCase());
      if (name === "SignIn") {
        assert.equal(data.message.origin, origin);
        assert.equal(data.message.audience, deployment || base);
      } else assert.equal(name, "Mandate");
      signed.push(name);
      return wallet.signTypedData(data.domain, { [name]: data.types[name] }, data.message);
    });
    await page.addInitScript((owner) => {
      window.ethereum = {
        request: async ({ method, params }) => {
          if (["eth_accounts", "eth_requestAccounts"].includes(method)) return [owner];
          if (method === "eth_chainId") return "0x1";
          if (method === "eth_signTypedData_v4") return window.signForTest(params[1]);
          throw Error("Unexpected request: " + method);
        },
      };
    }, wallet.address);
    const wait = async (selector, expected) => {
      try {
        await page.locator(selector).filter({ hasText: expected }).first().waitFor({ timeout: 45000 });
      } catch {
        throw Error("Missing " + expected + ": " + (await page.locator("body").innerText()).slice(-550));
      }
    };
    const click = (selector) => page.locator(selector).first().click({ timeout: 10000 });
    const login = async () => {
      await page.goto(origin + "/app/?wallet", { timeout: deployment ? 90000 : 30000 });
      if (deployment) {
        const endpoint = page.locator('#wallet-login input[name="endpoint"]');
        await endpoint.waitFor({ state: "attached" });
        assert.equal(await endpoint.inputValue(), origin);
        assert.equal(await page.locator('#wallet-login input[type="url"]').count(), 0);
      } else await page.locator('#wallet-login input[name="endpoint"]').fill(base);
      await click("#wallet-login [type=submit]");
      await wait("#wallet", wallet.address.slice(0, 6).toLowerCase());
      assert(
        !(await page.evaluate(() => Object.keys(localStorage).length || Object.keys(sessionStorage).length)),
      );
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    };
    await login();
    await wait("#live", "Ready to sign");
    assert.deepEqual(signed, ["SignIn"]);
    const grant = async (budget) => {
      await click("#run");
      await page.locator("#settings [name=budget]").fill(String(budget));
      await click("#settings button");
      await wait("dialog", "Sign in wallet");
      await click('[data-action="sign"]');
      await wait("#result", "Mandate signed");
      assert.deepEqual(signed, ["SignIn", "Mandate"]);
    };
    return { page, login, click, wait, signed, grant };
  }
  try {
    const [a, b] = await Promise.all([freshWallet(1200), freshWallet(375)]);
    await Promise.all([a.grant(200), b.grant(500)]);
    await a.click("#run");
    await a.page.locator("#swap-order [name=amount]").fill("37");
    await a.click("#swap-order [type=submit]");
    await a.wait("dialog", "0.00046019 tBTC");
    await a.wait("dialog", "163 tUSDC");
    assert.match(await a.page.locator("#budget").innerText(), /200 \/ 200/);
    await a.click('[data-action="confirmSwap"]');
    await a.wait("dialog", "Swap complete");
    await a.click(".close");
    await a.wait("#budget", "163 / 200");
    await a.click('[data-action="agent"]');
    await a.page.locator("[name=delay]").fill("5");
    const custom = process.env.RANVIER_TEST_TARGET === "1";
    if (custom) {
      await a.page.locator("#cadence [name=order]").fill("25");
      await a.page.locator("#cadence [name=target]").fill("0.0607");
    }
    await a.click("#cadence button");
    await a.wait("#live", "Agent running");
    await a.click("#reset");
    await a.click('[data-action="logout"]');
    await a.wait("#wallet-login", "Sign in with wallet");
    await b.click("#attack");
    await b.click('[data-action="fire"]');
    await b.wait("dialog", "E_TRADE_CAP");
    await b.click(".close");
    await b.wait("#budget", "500 / 500");
    await b.click('[data-action="revoke"]');
    await b.click('[data-action="sign"]');
    await b.wait("#live", "Revoked");
    await a.login();
    await a.wait("#live", custom ? "Target reached" : "Budget spent");
    await a.wait("#feed", "Agent swap");
    await a.wait("#budget", custom ? "138 / 200" : "0 / 200");
    await a.wait("#proof-panel", custom ? "2 pending" : "3 pending");
    if (custom) await a.wait("#facts", "0.0607 tBTC");
    await a.click("#proof-panel");
    await a.wait("dialog", "Native receipt #2");
    await a.wait("dialog", "0.00046226 tBTC");
    await a.click(".close");
    assert.deepEqual(a.signed, ["SignIn", "Mandate", "SignIn"]);
    assert.deepEqual(b.signed, ["SignIn", "Mandate", "Mandate"]);
    assert(!/Agent swap|Swap executed/.test(await b.page.locator("#feed").innerText()));
    assert.deepEqual(errors, []);
    console.log(
      "Two-wallet HTTPS sign-in, separate mandates, autonomous fill after logout, cap rejection and isolated revocation passed.",
    );
  } finally {
    await browser.close();
    server?.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

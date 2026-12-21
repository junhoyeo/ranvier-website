// SPDX-License-Identifier: AGPL-3.0-or-later
// Requires a fresh Native Market local-mode runtime. It deliberately exercises
// two owners against one shared market: a quote from A must become stale after
// B fills, and no UI state is trusted in place of the signed API responses.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { createRequire } = require("node:module");
const { resolve } = require("node:path");

const api = process.env.RANVIER_TEST_NATIVE_API;
const hosted = process.env.RANVIER_TEST_MARKET_ORIGIN;
if (hosted) {
  if (api || !/^https:\/\/[a-z0-9.-]+$/.test(hosted) || new URL(hosted).origin !== hosted)
    throw Error("Supply only a dedicated HTTPS test-credit origin");
} else if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(api || ""))
  throw Error("RANVIER_TEST_NATIVE_API must be http://127.0.0.1:<port>");

async function main() {
  const { createSiteServer } = await import("./serve.mjs");
  const { Wallet } = createRequire(
    resolve(process.env.RANVIER_CORE || "../ranvier", "examples/typed-actions/package.json"),
  )("ethers");
  const server = hosted ? null : createSiteServer({ live: false });
  if (server) await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const site = hosted || "https://ranvier.test";
  const browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  async function fresh(width) {
    const wallet = Wallet.createRandom();
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    if (!hosted) await page.context().grantPermissions(["local-network-access"], { origin: site });
    if (hosted) page.on("request", request => {
      if (new URL(request.url()).origin !== hosted) errors.push("Unexpected off-site request");
    });
    else await page.route(site + "/**", async (route) => {
      const url = new URL(route.request().url());
      const response = await page.request.get("http://127.0.0.1:" + server.address().port + url.pathname);
      await route.fulfill({ response });
    });
    page.on("pageerror", (error) => errors.push(error.message));
    const signed = [];
    await page.exposeFunction("nativeSign", async (raw) => {
      const data = JSON.parse(raw);
      assert.equal(data.message.owner.toLowerCase(), wallet.address.toLowerCase());
      assert(["SignIn", "Mandate", "Withdraw"].includes(data.primaryType));
      signed.push(data.primaryType);
      return wallet.signTypedData(
        data.domain,
        { [data.primaryType]: data.types[data.primaryType] },
        data.message,
      );
    });
    await page.addInitScript((owner) => {
      window.ethereum = {
        request: async ({ method, params }) => {
          if (["eth_accounts", "eth_requestAccounts"].includes(method)) return [owner];
          if (method === "eth_chainId") return "0x1";
          if (method === "eth_signTypedData_v4") return window.nativeSign(params[1]);
          throw Error("unexpected wallet request: " + method);
        },
      };
    }, wallet.address);
    const wait = async (selector, text, timeout = 45000) => {
      try {
        await page.locator(selector).filter({ hasText: text }).first().waitFor({ timeout });
      } catch {
        throw Error(
          `Missing ${text} in ${selector}: ${(await page.locator("body").innerText()).slice(-900)}`,
        );
      }
    };
    const click = (selector) => page.locator(selector).first().click({ timeout: 10000 });
    const login = async (fresh = false) => {
      await page.goto(site + "/app/?wallet&native").catch((error) => {
        if (!/ERR_ABORTED/.test(error.message)) throw error;
      });
      if (hosted) {
        await page.locator("#wallet-login").waitFor();
        assert.equal(await page.locator("#wallet-login [name=endpoint]").count(), 0);
      } else await page.locator("#wallet-login [name=endpoint]").fill(api);
      await click("#wallet-login [type=submit]");
      await wait("#wallet", wallet.address.slice(0, 6).toLowerCase());
      if (fresh) await wait("#live", hosted ? "Get credits to begin" : "Deposit to begin");
    };
    await login(true);
    return { page, wallet, signed, wait, click, login };
  }
  try {
    const [a, b] = await Promise.all([fresh(1200), fresh(375)]);
    for (const user of [a, b]) {
      await user.click("#reserve-panel [data-action=deposit]");
      await user.page.locator("#deposit [name=usdc]").fill("1000");
      await user.page.locator("#deposit [name=btc]").fill("0");
      await user.click("#deposit [type=submit]");
      await user.wait("#feed", hosted ? "Test credits added" : "Test assets deposited");
      await user.click("#edit");
      await user.page.locator("#settings [name=budget]").fill("500");
      await user.page.locator("#settings [name=cap]").fill("100");
      await user.page.locator("#settings [name=daily]").fill("200");
      await user.click("#settings [type=submit]");
      await user.wait("dialog", "Sign native mandate");
      await user.click("[data-action=sign]");
      await user.wait("#live", "Authorized");
      assert.deepEqual(user.signed, ["SignIn", "Mandate"]);
    }
    // A receives a valid quote, but leaves it open. B advances shared market round.
    const quoteResponses = [];
    for (const user of [a, b])
      user.page.on("response", async (response) => {
        if (response.url() === (hosted || api) + "/api/v1/quotes")
          quoteResponses.push(await response.json().catch(() => null));
      });
    await a.click("#run");
    await a.page.locator("#swap-order [name=amount]").fill("50");
    await a.click("#swap-order [type=submit]");
    await a.wait("dialog", "Review native swap");
    assert(
      quoteResponses[0] && Number.isSafeInteger(quoteResponses[0].round),
      "quote response must include a public round",
    );
    await b.click("#run");
    await b.page.locator("#swap-order [name=amount]").fill("50");
    await b.click("#swap-order [type=submit]");
    await b.wait("dialog", "Review native swap");
    await b.click("[data-action=confirmSwap]");
    await b.wait("#feed", "Swap executed");
    await b.wait("dialog", "Swap complete");
    await b.click(".close");
    await a.click("[data-action=confirmSwap]");
    await a.wait("dialog .warning", "stale");
    await a.click(".close");
    // A re-quotes against the new round and is accepted.
    await a.click("#run");
    await a.page.locator("#swap-order [name=amount]").fill("50");
    await a.click("#swap-order [type=submit]");
    await a.wait("dialog", "Review native swap");
    await a.click("[data-action=confirmSwap]");
    await a.wait("#feed", "Swap executed");
    await a.wait("dialog", "Swap complete");
    await a.click(".close");
    // Guardrails are runtime calls; they must be held with no accidental transfer.
    await a.click("#attack");
    await a.click('[data-action="fire:transfer"]');
    await a.wait("#result", "E_OUTBOUND_TRANSFER");
    if (hosted) {
      await a.click('#result [data-action^="receipt:"]');
      await a.wait("#sheet", "Match the Move receipt");
      const download = a.page.waitForEvent("download");
      await a.click("#sheet a[download]");
      const file = JSON.parse(require("node:fs").readFileSync(await (await download).path(), "utf8"));
      assert.equal(file.event.ok, false);
      assert.equal(file.event.localChain.chainId, 31337);
      assert.equal(file.event.localChain.moveHash, file.event.txHash);
      for (const asset of ["usdc", "btc"]) {
        assert.equal(file.event.after[asset], file.event.before[asset]);
        assert.equal(file.event.localChain[asset], file.event.after[asset]);
      }
      await a.click(".close");
    }
    // Scheduling survives a tab/session logout and emits an autonomous receipt.
    await a.click("[data-action=agent]");
    await a.page.locator("#native-plan [name=order]").fill("25");
    await a.page.locator("#native-plan [name=delay]").fill("10");
    await a.page.locator("#native-plan [name=target]").fill("0.0012");
    await a.click("#native-plan [type=submit]");
    await a.wait("#live", "Agent running");
    await a.click("#reset");
    await a.login();
    await a.page.bringToFront();
    await a.wait("#feed", "Agent swap", 145000);
    if (hosted) {
      await a.click("#feed .event");
      await a.wait("#sheet", "Anvil 31337");
      await a.wait("#sheet", "Match the Move receipt");
      await a.click(".close");
    }
    // Withdrawal uses a separate typed message, never an arbitrary recipient.
    await a.click("#reserve-panel [data-action=withdraw]");
    await a.page.locator("#withdraw [name=usdc]").fill("0");
    await a.page.locator("#withdraw [name=btc]").fill("0.0001");
    await a.click("#withdraw [type=submit]");
    await a.click("[data-action=withdrawSign]");
    await a.wait("#feed", hosted ? "Credits returned" : "Withdrawal requested");
    assert(a.signed.includes("Withdraw"));
    for (const user of [a, b])
      assert.equal(await user.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(errors, []);
    console.log(
      "Shared test market: two owners, stale quote, fill, scheduled buy after logout, withdrawal and guardrail passed.",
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

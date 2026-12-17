// SPDX-License-Identifier: AGPL-3.0-or-later
// Built-site workflow checks. Optionally run against a *fresh, disposable* Move lab.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { createRequire } = require("node:module");
const { resolve } = require("node:path");

async function run() {
  const { createSiteServer } = await import("./serve.mjs");
  const runtime = process.env.RANVIER_TEST_ENGINE;
  const origin = "http://127.0.0.1";
  const server = createSiteServer({ live: false });
  await new Promise((ok, fail) => {
    server.on("error", fail);
    server.listen(runtime ? 4321 : 0, "127.0.0.1", ok);
  });
  const base = origin + ":" + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({ channel: "chrome" });
    const page = await browser.newPage({ viewport: { width: 1200, height: 880 }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const click = (selector) => page.locator(selector).first().click({ timeout: 5000 });
    const wait = async (selector, text, timeout = 12000) => {
      try {
        await page.locator(selector).filter({ hasText: text }).first().waitFor({ timeout });
      } catch {
        throw new Error(
          `Expected ${text} in ${selector}. ${errors.join(" ")}\n${(await page.locator("body").innerText()).slice(-1000)}`,
        );
      }
    };
    await page.goto(base);
    await page.locator("#size").fill("100");
    await wait("#decision", "Within your limit");
    await page.locator("#size").fill("125");
    await wait("#decision", "Order blocked");
    await click(".nav-end .button");
    await wait("#budget", "900");
    await click("#sample");
    await wait("dialog", "0.00124937 tBTC");
    assert.equal(await page.locator("dialog a[download]").getAttribute("href"), "/app/verified-swap.json");
    await click(".close");
    await click("#run");
    await wait("#budget", "800");
    for (const [type, code] of [
      ["limit", "E_TRADE_CAP"],
      ["slip", "E_SLIPPAGE"],
      ["transfer", "E_OUTBOUND_TRANSFER"],
    ]) {
      await click("#attack");
      await click('[data-action="select:' + type + '"]');
      await click('[data-action="fire"]');
      await wait("dialog", code);
      await click('dialog [data-action^="receipt:"]');
      await click('dialog [data-action^="verify:"]');
      await wait("#verified", "Local check passed");
      await click(".close");
      await wait("#budget", "800");
    }
    await click('[data-action="revoke"]');
    await click('[data-action="sign"]');
    await click("#run");
    await wait("dialog", "E_CAPABILITY_REVOKED");
    await click(".close");
    await click("#edit");
    await page.locator('[name="budget"]').fill("555");
    await click("#settings button");
    await click('[data-action="sign"]');
    await wait("#budget", "555");
    await click("#language");
    await wait("#run", "스왑 실행");
    for (const width of [320, 375, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 860 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert(overflow <= 0, `app overflows at ${width} by ${overflow}px`);
    }
    console.log("Landing, demo, attacks, revocation, regrant, language and responsive app passed");
    if (runtime) {
      assert.match(runtime, /^http:\/\/127\.0\.0\.1:\d{1,5}$/);
      const initial = await (await fetch(runtime + "/api/v1/state")).json();
      assert(
        initial.profile === "lab-native-batch-v1" && !initial.owner,
        "Expected a fresh lab without an owner",
      );
      const pkg = resolve(process.env.RANVIER_CORE || "../ranvier", "examples/typed-actions/package.json");
      const { Wallet } = createRequire(pkg)("ethers");
      const wallet = Wallet.createRandom();
      let count = 0;
      await page.exposeFunction("testSign", async (raw) => {
        const t = JSON.parse(raw);
        assert.equal(t.domain.salt, initial.instance);
        assert.equal(t.message.owner, wallet.address.toLowerCase());
        count++;
        return wallet.signTypedData(t.domain, { Mandate: t.types.Mandate }, t.message);
      });
      await page.addInitScript((address) => {
        Object.defineProperty(window, "ethereum", {
          value: {
            request: async ({ method, params }) => {
              if (method === "eth_accounts" || method === "eth_requestAccounts") return [address];
              if (method === "eth_chainId") return "0x1";
              if (method === "eth_signTypedData_v4") return window.testSign(params[1]);
              throw Error(method);
            },
          },
        });
      }, wallet.address);
      await page.goto(base + "/app/?runtime=" + encodeURIComponent(runtime));
      await wait("#live", "Ready to sign");
      await click("#wallet");
      await click("#settings button");
      await wait("dialog", "Sign in wallet");
      await click('[data-action="sign"]');
      await wait("#result", "Mandate signed", 30000);
      await click("#run");
      await wait("#result", "Swap executed");
      await wait("#budget", "900");
      await click("#sample");
      await wait("dialog", "0.00124937 tBTC");
      assert.equal(await page.locator("dialog a[download]").getAttribute("href"), "/app/verified-swap.json");
      await click(".close");
      await click("#attack");
      await click('[data-action="fire"]');
      await wait("dialog", "E_TRADE_CAP");
      await click(".close");
      await click('[data-action="agent"]');
      await page.locator('[name="delay"]').fill("5");
      await click("#cadence button");
      await wait("#live", "Agent running");
      await wait("#result", "Agent swap", 20000);
      await click('[data-action="agent"]');
      await click('[data-action="stop"]');
      await wait("#live", "Authorized");
      await click('[data-action="revoke"]');
      await click('[data-action="sign"]');
      await wait("#result", "Access revoked");
      await click("#run");
      await wait("dialog", "E_CAPABILITY_REVOKED");
      assert.equal(count, 2);
      console.log(
        "EIP-1193 test wallet → signed Move grant → CLMM → cap abort → scheduled trade → revoke passed",
      );
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

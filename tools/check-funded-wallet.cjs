// SPDX-License-Identifier: AGPL-3.0-or-later
// Two disposable, funded-lab wallets. This intentionally never submits a successful Move swap or proof job.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { createRequire } = require("node:module");
const { resolve } = require("node:path");
const { spawn } = require("node:child_process");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { once } = require("node:events");

const LOCAL = /^http:\/\/127\.0\.0\.1:\d{1,5}$/;
const CHAIN_ONE = "0x1";
const ANVIL = "0x7a69";
const USDC_DEPOSIT = 20_000_000_000n;
const BTC_DEPOSIT = 6_000_000n;
const selector = { allowance: "0xdd62ed3e", balanceOf: "0x70a08231", exitOwner: "0x45287caf" };

const wordAddress = (value) => value.slice(2).padStart(64, "0");
const waitFor = async (page, selector, text, timeout = 45000) => {
  try {
    await page.locator(selector).filter({ hasText: text }).first().waitFor({ timeout });
  } catch {
    throw Error(
      `Expected ${JSON.stringify(text)} in ${selector}: ${(await page.locator("body").innerText()).slice(-800)}`,
    );
  }
};

async function main() {
  const api = process.env.RANVIER_TEST_WALLET_API;
  const anvil = process.env.RANVIER_TEST_ANVIL;
  assert.match(api || "", LOCAL, "RANVIER_TEST_WALLET_API must be loopback");
  assert.match(anvil || "", LOCAL, "RANVIER_TEST_ANVIL must be loopback");
  const { createSiteServer } = await import("./serve.mjs");
  const { Wallet, JsonRpcProvider } = createRequire(
    resolve(process.env.RANVIER_CORE || "../ranvier", "examples/typed-actions/package.json"),
  )("ethers");
  const provider = new JsonRpcProvider(anvil);
  assert.equal((await provider.getNetwork()).chainId, 31337n, "Expected Anvil chain 31337");
  const publicSite = process.env.RANVIER_TEST_PUBLIC_SITE === "1";
  const server = publicSite ? null : createSiteServer({ live: false });
  if (server)
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
  const siteOrigin = publicSite ? "https://ranvier-network.vercel.app" : "https://ranvier.test";
  const browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  const recovery = process.env.RANVIER_TEST_RECOVERY === "1";
  let gateway, privateData;
  const stopGateway = async () => {
    if (!gateway || gateway.exitCode !== null || gateway.signalCode) return;
    const done = once(gateway, "exit");
    gateway.kill("SIGINT");
    await done;
  };

  const erc20 = {
    balance: (token, account) => "0x" + selector.balanceOf.slice(2) + wordAddress(account),
    allowance: (token, account, spender) =>
      "0x" + selector.allowance.slice(2) + wordAddress(account) + wordAddress(spender),
  };
  const evmRead = async (to, data) => BigInt(await provider.send("eth_call", [{ to, data }, "latest"]));

  async function walletPage(width) {
    const wallet = Wallet.createRandom();
    const signer = wallet.connect(provider);
    const signed = [];
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    await page.context().grantPermissions(["local-network-access"], { origin: siteOrigin });
    if (!publicSite)
      await page.route(siteOrigin + "/**", async (route) => {
        const url = new URL(route.request().url());
        const response = await page.request.get(
          "http://127.0.0.1:" + server.address().port + url.pathname + url.search,
        );
        await route.fulfill({ response });
      });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.exposeFunction("fundedWalletRpc", async (method, params, chain) => {
      if (["eth_accounts", "eth_requestAccounts"].includes(method)) return [wallet.address];
      if (method === "eth_chainId") return chain;
      if (method === "eth_signTypedData_v4") {
        assert.equal(chain, CHAIN_ONE, "signatures must stay on chain 1");
        const typed = JSON.parse(params[1]);
        const type = typed.primaryType;
        assert.equal(typed.message.owner, wallet.address.toLowerCase());
        if (type === "SignIn") {
          assert.equal(typed.message.origin, siteOrigin);
          assert.equal(typed.message.audience, api);
        } else {
          assert.equal(type, "Mandate");
          assert.equal(typed.domain.name, "Ranvier Autopilot");
        }
        signed.push(type);
        return wallet.signTypedData(typed.domain, { [type]: typed.types[type] }, typed.message);
      }
      assert.equal(chain, ANVIL, `${method} must use Anvil 31337`);
      if (["eth_call", "eth_getTransactionReceipt"].includes(method)) return provider.send(method, params);
      if (method === "eth_sendTransaction") {
        const tx = params[0];
        assert.equal(String(tx.from).toLowerCase(), wallet.address.toLowerCase());
        assert.equal(String(tx.value || "0x0").toLowerCase(), "0x0", "reserve actions must not send ETH");
        return (await signer.sendTransaction({ to: tx.to, data: tx.data, value: 0n })).hash;
      }
      throw Error("Unexpected wallet RPC " + method);
    });
    await page.addInitScript((owner) => {
      let chain = "0x1";
      const listeners = new Map();
      const emit = (event, value) => (listeners.get(event) || []).forEach((fn) => fn(value));
      window.__fundedWalletChain = (next) => {
        chain = next;
        emit("chainChanged", next);
      };
      window.__fundedWalletAccount = (next) => emit("accountsChanged", next ? [next] : []);
      window.ethereum = {
        on(event, fn) {
          const current = listeners.get(event) || [];
          current.push(fn);
          listeners.set(event, current);
        },
        request: ({ method, params }) => window.fundedWalletRpc(method, params || [], chain),
      };
    }, wallet.address);
    const click = (locator) => page.locator(locator).first().click({ timeout: 15000 });
    const login = async () => {
      await page.goto(siteOrigin + "/app/?wallet");
      await page.locator('#wallet-login input[name="endpoint"]').fill(api);
      await click("#wallet-login [type=submit]");
      await waitFor(page, "#wallet", wallet.address.slice(0, 6).toLowerCase());
    };
    const grant = async (budget) => {
      await click("#run");
      await page.locator("#settings [name=budget]").fill(String(budget));
      await click("#settings button");
      await waitFor(page, "dialog", "Sign in wallet");
      const response = page.waitForResponse(
        (r) => r.url() === api + "/api/v1/mandates" && r.request().method() === "POST",
      );
      await click('[data-action="sign"]');
      await waitFor(page, "#result", "Mandate signed");
      await waitFor(page, "#reserve-panel", "Fund vault");
      return (await (await response).json()).reserve;
    };
    return { wallet, signer, page, click, login, grant, signed };
  }

  try {
    if (recovery) {
      const core = resolve(process.env.RANVIER_CORE || "../ranvier");
      privateData = await mkdtemp(resolve(tmpdir(), "ranvier-recovery-"));
      gateway = spawn(
        "python3",
        [
          "-u",
          "tools/autopilot/server.py",
          "--data",
          privateData,
          "--port",
          new URL(api).port,
          "--capacity",
          "2",
          "--wallet-origin",
          siteOrigin,
          "--reserve-rpc",
          anvil,
          ...(process.env.RANVIER_TEST_RUNNER ? ["--runner", process.env.RANVIER_TEST_RUNNER] : []),
        ],
        { cwd: core, stdio: ["ignore", "pipe", "inherit"] },
      );
      const ready = await Promise.race([
        once(gateway.stdout, "data").then(([line]) => line.toString().includes("Wallet sign-in:")),
        once(gateway, "exit").then(() => false),
      ]);
      assert(ready, "Unable to start the disposable recovery test gateway");
    }
    const [a, b] = await Promise.all([walletPage(1200), walletPage(390)]);
    await Promise.all([a.login(), b.login()]);
    const [reserveA, reserveB] = await Promise.all([a.grant(200), b.grant(500)]);
    assert(
      reserveA?.reserve && reserveA?.usdc && reserveA?.btc && reserveB?.reserve,
      "Expected two reserve deployments",
    );
    assert.notEqual(reserveA.reserve, reserveB.reserve, "Owners require isolated reserve contracts");
    assert.notEqual(reserveA.execution, reserveB.execution, "Owners require isolated execution contracts");
    const aUsdcBefore = await evmRead(reserveA.usdc, erc20.balance(reserveA.usdc, a.wallet.address));
    const aBtcBefore = await evmRead(reserveA.btc, erc20.balance(reserveA.btc, a.wallet.address));
    const bUsdcBefore = await evmRead(reserveB.usdc, erc20.balance(reserveB.usdc, b.wallet.address));
    await a.page.evaluate(() => window.__fundedWalletChain("0x7a69"));
    await waitFor(a.page, "#wallet", a.wallet.address.slice(0, 6).toLowerCase());
    await a.page.evaluate(() => window.__fundedWalletChain("0x1"));
    await waitFor(a.page, "#wallet", a.wallet.address.slice(0, 6).toLowerCase());
    await a.page.evaluate(() => window.__fundedWalletChain("0x7a69"));
    await a.click("#reserve-panel [data-action='reserve']");
    await waitFor(a.page, "dialog", "Approve 20,000 tUSDC");
    assert.equal(await a.page.locator(".recovery-address").textContent(), reserveA.reserve);
    await a.click("dialog [data-action='reserveTx:approveUsdc']");
    await waitFor(a.page, "dialog", "Approve 0.06 tBTC");
    assert.equal(
      await evmRead(reserveA.usdc, erc20.allowance(reserveA.usdc, a.wallet.address, reserveA.reserve)),
      USDC_DEPOSIT,
    );
    await a.click("dialog [data-action='reserveTx:approveBtc']");
    await waitFor(a.page, "dialog", "Deposit both tokens");
    assert.equal(
      await evmRead(reserveA.btc, erc20.allowance(reserveA.btc, a.wallet.address, reserveA.reserve)),
      BTC_DEPOSIT,
    );
    await a.click("dialog [data-action='reserveTx:deposit']");
    await a.page.locator("dialog").waitFor({ state: "hidden" });
    assert.equal(await evmRead(reserveA.usdc, erc20.balance(reserveA.usdc, reserveA.reserve)), USDC_DEPOSIT);
    assert((await evmRead(reserveA.btc, erc20.balance(reserveA.btc, reserveA.reserve))) >= BTC_DEPOSIT);
    assert.equal(
      await evmRead(reserveB.usdc, erc20.balance(reserveB.usdc, reserveB.reserve)),
      0n,
      "B reserve stays unfunded",
    );
    await a.page.evaluate(() => window.__fundedWalletChain("0x1"));
    await a.click("#attack");
    await a.click('[data-action="select:limit"]');
    await a.click('[data-action="fire"]');
    await waitFor(a.page, "dialog", "E_TRADE_CAP");
    await a.click(".close");
    if (recovery) {
      await b.page.evaluate(() => window.__fundedWalletAccount(null));
      await waitFor(b.page, "#wallet-login", "Sign in with wallet");
      await a.page.goto(siteOrigin + "/app/?recover");
      await stopGateway();
      await assert.rejects(fetch(api + "/api/v1/state"), (error) => error.cause?.code === "ECONNREFUSED");
      console.log("Gateway stopped. Reopening the recovery screen with only the wallet and Anvil.");
      for (const user of [b, a]) {
        await user.page.goto(siteOrigin + "/app/?recover");
        await user.page.evaluate(() => window.__fundedWalletChain("0x7a69"));
        await user.page.locator("#recover input").fill(reserveA.reserve);
        await user.click("#recover [type=submit]");
      }
      await waitFor(b.page, "dialog", "does not own");
      await waitFor(a.page, "dialog", "Settled balance");
      await a.click("[data-action=recoverTx]");
      await waitFor(a.page, "dialog", "Withdraw to wallet");
      await a.click("[data-action=recoverTx]");
      await waitFor(a.page, "dialog", "Already withdrawn");
    } else {
      await a.page.evaluate(() => window.__fundedWalletChain("0x7a69"));
      await a.click("#reserve-panel [data-action='reserve']");
      await waitFor(a.page, "dialog", "Close permanently");
      await a.click("dialog [data-action='reserveTx:freeze']");
      await waitFor(a.page, "dialog", "Withdraw to wallet");
      await a.click("dialog [data-action='reserveTx:withdraw']");
      await a.page.locator("dialog").waitFor({ state: "hidden" });
    }
    assert.equal(
      await evmRead(reserveA.usdc, erc20.balance(reserveA.usdc, a.wallet.address)),
      aUsdcBefore,
      "A USDC recovered",
    );
    assert.equal(
      await evmRead(reserveA.btc, erc20.balance(reserveA.btc, a.wallet.address)),
      aBtcBefore,
      "A BTC recovered",
    );
    assert.equal(
      await evmRead(reserveA.usdc, erc20.balance(reserveA.usdc, reserveA.reserve)),
      0n,
      "A reserve drained on exit",
    );
    assert.equal(
      await evmRead(reserveB.usdc, erc20.balance(reserveB.usdc, b.wallet.address)),
      bUsdcBefore,
      "B balances stay isolated",
    );
    await assert.rejects(
      () => b.signer.sendTransaction({ to: reserveA.reserve, data: selector.exitOwner, value: 0n }),
      /revert|call exception|execution reverted/i,
    );
    for (const user of [a, b]) assert.deepEqual(user.signed, ["SignIn", "Mandate"]);
    if (!recovery) {
      await b.page.evaluate(() => window.__fundedWalletAccount(null));
      await waitFor(b.page, "#wallet-login", "Sign in with wallet");
    }
    assert.deepEqual(errors, []);
    console.log(
      "Two-wallet funded reserve, wallet events, guarded cap abort, isolated close and exit passed.",
    );
  } finally {
    await browser.close();
    server?.close();
    provider.destroy();
    await stopGateway();
    if (privateData) await rm(privateData, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

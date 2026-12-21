// SPDX-License-Identifier: AGPL-3.0-or-later
// Isolated test-token wallets. Only the explicit fill mode starts a proof job.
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
const selector = {
  allowance: "0xdd62ed3e",
  balanceOf: "0x70a08231",
  btc: "0xa28d57d8",
  decimals: "0x313ce567",
  execution: "0x4918f569",
  exitMaker: "0xbee891d5",
  exitOwner: "0x45287caf",
  lastPostRoot: "0xd52c1c85",
  maker: "0x50655d8c",
  owner: "0x8da5cb5b",
  programKey: "0x93c8642a",
  reserve: "0xcd3293de",
  settledTransactions: "0xad51698a",
  totalSupply: "0x18160ddd",
  usdc: "0x3e413bee",
  verifier: "0x2b7ac3f3",
};

const wordAddress = (value) => value.slice(2).padStart(64, "0");
const resultAddress = (value, label) => {
  assert.match(value, /^0x[\da-f]{64}$/i, `${label} must return an ABI word`);
  assert.match(value.slice(2, 26), /^0+$/, `${label} must return an address`);
  return `0x${value.slice(-40)}`.toLowerCase();
};
const resultBytes32 = (value, label) => {
  assert.match(value, /^0x[\da-f]{64}$/i, `${label} must return bytes32`);
  return value.toLowerCase();
};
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
  const { Wallet, JsonRpcProvider, TypedDataEncoder } = createRequire(
    resolve(process.env.RANVIER_CORE || "../ranvier", "examples/typed-actions/package.json"),
  )("ethers");
  const provider = new JsonRpcProvider(anvil);
  assert.equal((await provider.getNetwork()).chainId, 31337n, "Expected Anvil chain 31337");
  assert.match(await provider.send("web3_clientVersion", []), /^anvil\//i);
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
  const fill = process.env.RANVIER_TEST_FILL;
  assert(
    !fill || (["submit", "pending", "claim"].includes(fill) && !recovery),
    "Use submit, pending or claim on a persistent local test ledger",
  );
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
  const contractRead = (to, data) => provider.send("eth_call", [{ to, data }, "latest"]);
  const tokenBalance = (token, account) => evmRead(token, erc20.balance(token, account));
  const tokenSupply = (token) => evmRead(token, selector.totalSupply);

  async function assertReserveBindings(reserve, owner, proof) {
    const expected = Object.fromEntries(
      ["reserve", "maker", "execution", "usdc", "btc"].map((field) => [field, reserve[field].toLowerCase()]),
    );
    const [
      reserveOwner,
      reserveMaker,
      reserveExecution,
      reserveUsdc,
      reserveBtc,
      executionOwner,
      executionReserve,
      executionVerifier,
      executionProgramKey,
      usdcDecimals,
      btcDecimals,
    ] = await Promise.all([
      contractRead(reserve.reserve, selector.owner),
      contractRead(reserve.reserve, selector.maker),
      contractRead(reserve.reserve, selector.execution),
      contractRead(reserve.reserve, selector.usdc),
      contractRead(reserve.reserve, selector.btc),
      contractRead(reserve.execution, selector.owner),
      contractRead(reserve.execution, selector.reserve),
      contractRead(reserve.execution, selector.verifier),
      contractRead(reserve.execution, selector.programKey),
      contractRead(reserve.usdc, selector.decimals),
      contractRead(reserve.btc, selector.decimals),
    ]);
    assert.equal(resultAddress(reserveOwner, "reserve.owner()"), owner.toLowerCase());
    assert.equal(resultAddress(reserveMaker, "reserve.maker()"), expected.maker);
    assert.equal(resultAddress(reserveExecution, "reserve.execution()"), expected.execution);
    assert.equal(resultAddress(reserveUsdc, "reserve.usdc()"), expected.usdc);
    assert.equal(resultAddress(reserveBtc, "reserve.btc()"), expected.btc);
    assert.equal(resultAddress(executionOwner, "execution.owner()"), owner.toLowerCase());
    assert.equal(resultAddress(executionReserve, "execution.reserve()"), expected.reserve);
    const verifier = resultAddress(executionVerifier, "execution.verifier()");
    assert.notEqual(verifier, "0x0000000000000000000000000000000000000000");
    assert.notEqual(await provider.getCode(verifier), "0x", "execution verifier must be deployed");
    assert.equal(BigInt(usdcDecimals), 6n, "tUSDC must use 6 decimals");
    assert.equal(BigInt(btcDecimals), 8n, "tBTC must use 8 decimals");
    assert.equal(
      executionProgramKey.toLowerCase(),
      "0x00f8d064e9ea00246f46cb053e8a662eb640c71d23a083f734edd7a74d234ee8",
    );
    if (proof) {
      assert.equal(
        resultBytes32(executionProgramKey, "execution.programKey()"),
        proof.programKey.toLowerCase(),
      );
    }
  }

  async function exitMaker(reserve, owner, ownerClaim) {
    const accounts = (await provider.send("eth_accounts", [])).map((account) => account.toLowerCase());
    const expectedMaker = accounts.slice(1).find((account) => account !== owner.toLowerCase());
    assert(expectedMaker && expectedMaker === reserve.maker, "expected the local Anvil maker");
    const maker = await provider.getSigner(expectedMaker);
    const tokens = [reserve.usdc, reserve.btc];
    const residual = [USDC_DEPOSIT - ownerClaim[0], 36_000_000n - ownerClaim[1]];
    for (const [i, token] of tokens.entries()) {
      assert.equal(await tokenBalance(token, owner), ownerClaim[i]);
      assert.equal(await tokenBalance(token, reserve.reserve), residual[i]);
      assert.equal(await tokenBalance(token, reserve.maker), 0n);
    }
    const tx = await maker.sendTransaction({ to: reserve.reserve, data: selector.exitMaker, value: 0n });
    assert.equal((await tx.wait()).status, 1);
    for (const [i, token] of tokens.entries()) {
      assert.equal(await tokenBalance(token, reserve.reserve), 0n);
      assert.equal(await tokenBalance(token, owner), ownerClaim[i]);
      assert.equal(await tokenBalance(token, reserve.maker), residual[i]);
      assert.equal(ownerClaim[i] + residual[i], await tokenSupply(token));
    }
    for (const [from, data] of [
      [owner, selector.exitOwner],
      [reserve.maker, selector.exitMaker],
    ]) {
      await assert.rejects(provider.call({ from, to: reserve.reserve, data }), /revert|call exception/i);
    }
    console.log("Maker withdrew the remainder; both tokens conserved; repeat claims rejected:", tx.hash);
  }

  async function walletPage(width, index) {
    // Public no-value fixture, also used by the core Move tests. A fresh
    // browser must be able to claim hours later without storing credentials.
    const wallet = fill ? new Wallet("0x" + String(index).padStart(64, "0")) : Wallet.createRandom();
    const signer = wallet.connect(provider);
    const signed = [];
    let signedGrant;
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
          if (typed.message.action === "Grant")
            signedGrant = TypedDataEncoder.hash(
              typed.domain,
              { Mandate: typed.types.Mandate },
              typed.message,
            );
        }
        signed.push(type);
        return wallet.signTypedData(typed.domain, { [type]: typed.types[type] }, typed.message);
      }
      assert.equal(chain, ANVIL, `${method} must use Anvil 31337`);
      if (
        ["eth_call", "eth_getCode", "eth_getTransactionReceipt", "eth_getTransactionByHash"].includes(method)
      )
        return provider.send(method, params);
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
      await page.goto(siteOrigin + "/app/?wallet&funded");
      const endpoint = page.locator('#wallet-login input[name="endpoint"]');
      assert.equal(await endpoint.inputValue(), "http://127.0.0.1:29816");
      await click(".wallet-profiles button:first-child");
      assert.equal(await endpoint.inputValue(), "http://127.0.0.1:29815");
      await click(".wallet-profiles button:nth-child(2)");
      assert.equal(await endpoint.inputValue(), "http://127.0.0.1:29816");
      await endpoint.fill(api);
      const response = page.waitForResponse(
        (r) => r.url() === api + "/api/v1/state" && r.request().method() === "GET" && r.ok(),
      );
      await click("#wallet-login [type=submit]");
      await waitFor(page, "#wallet", wallet.address.slice(0, 6).toLowerCase());
      return (await response).json();
    };
    let grantedState;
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
      const state = await (await response).json();
      grantedState = state;
      const { reserve } = state;
      const auth = reserve.authorization;
      assert.ok(auth && signedGrant, "Anvil should receive the same signed grant as the Move vault");
      assert.equal(auth.digest, signedGrant);
      assert.equal(auth.epoch, state.epoch);
      assert.equal(auth.moveTxHash, state.events[0].txHash);
      assert.equal(await contractRead(reserve.execution, "0x280c9b63"), signedGrant);
      assert.equal(await contractRead(reserve.execution, "0x022ec095"), state.instance);
      assert.equal(await evmRead(reserve.execution, "0xadb8961a"), BigInt(state.epoch));
      const registration = await provider.getTransactionReceipt(auth.txHash);
      assert(
        registration && registration.status === 1 && registration.to.toLowerCase() === reserve.execution,
      );
      return reserve;
    };
    return {
      wallet,
      signer,
      page,
      click,
      login,
      grant,
      signed,
      get grantState() {
        return grantedState;
      },
    };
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
          ...(process.env.RANVIER_TEST_BINARY ? ["--binary", process.env.RANVIER_TEST_BINARY] : []),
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
    const [a, b] = await Promise.all([walletPage(1200, 1), walletPage(390, 2)]);
    const [first, second] = await Promise.all([a.login(), b.login()]);
    if (fill === "submit") {
      for (const state of [first, second]) {
        assert.equal(state.owner, null, "submit fixture must be empty before its mandate is granted");
        assert.equal(state.used, 0, "submit fixture must have no consumed budget before a grant");
        assert.deepEqual(state.events, [], "submit fixture must not already contain a successful trade");
        assert.equal(
          state.reserve?.stage,
          "awaiting-mandate",
          "submit fixture must not deploy a reserve yet",
        );
      }
    }
    if (fill === "pending" || fill === "claim") {
      const trades = first.events.filter((e) => e.type === "swap" && e.ok);
      assert.equal(trades.length, 1);
      const [trade] = trades;
      assert(trade.automatic && !first.automatic && first.used === 100);
      assert.equal(trade.amount, 100_000_000);
      assert.equal(trade.output, 124_937);
      assert.equal(second.used, 0);
      assert(!second.reserve.ownerFunded);
      const reserve = first.reserve;
      assert.equal(reserve.ownerFunded, true);
      assert.notEqual(reserve.reserve, second.reserve.reserve);
      assert.equal(trade.proof.kind, "execution");
      await assertReserveBindings(reserve, a.wallet.address, fill === "claim" ? trade.proof : null);
      if (fill === "pending") {
        await waitFor(a.page, "#reserve-panel", "Settlement pending");
        assert(reserve.pending && (await a.page.locator("#run").isHidden()));
        assert.deepEqual(reserve.balances, { usdc: 20_000_000_000, btc: 6_000_000 });
        console.log(
          "Exactly one funded agent fill, settlement pending and second vault untouched:",
          trade.txHash,
        );
        return;
      }
      assert(
        !reserve.pending && !reserve.frozen && !reserve.ownerExited,
        "A funded and settled reserve is required",
      );
      assert.equal(trade.proof.status, "proven");
      const settlement = trade.proof.settlement;
      assert.equal(settlement?.status, "settled-local");
      assert.equal(settlement.market, reserve.execution);
      assert.equal(
        settlement.verifier?.toLowerCase(),
        resultAddress(await contractRead(reserve.execution, selector.verifier), "execution.verifier()"),
      );
      assert.equal(trade.after.owner, a.wallet.address.toLowerCase());
      assert.equal(trade.after.vault, first.vault);
      assert.deepEqual(reserve.balances, { usdc: 19_900_000_000, btc: 6_124_937 });
      const receipt = await provider.getTransactionReceipt(settlement.txHash);
      assert(receipt && receipt.status === 1 && receipt.to.toLowerCase() === reserve.execution);
      assert.equal(
        await evmRead(reserve.execution, selector.settledTransactions + trade.txHash.slice(2)),
        1n,
      );
      assert.equal(await evmRead(reserve.execution, selector.lastPostRoot), BigInt(trade.postRoot));
      assert.equal(await evmRead(reserve.execution, selector.usdc), BigInt(trade.after.usdc));
      assert.equal(await evmRead(reserve.execution, selector.btc), BigInt(trade.after.btc));
      await a.click("#proof-panel");
      await waitFor(a.page, "dialog", "Settled on Anvil");
      await a.click(".verify-device button");
      await waitFor(a.page, ".verify-device", "Move execution proof verified");
      await a.click(".verify-reserve button");
      await waitFor(a.page, ".verify-reserve", "Settlement not verified");
      await a.page.evaluate(() => window.__fundedWalletChain("0x7a69"));
      await a.click(".verify-reserve button");
      await waitFor(a.page, ".verify-reserve[data-status=verified]", "Anvil block #" + receipt.blockNumber);
      await waitFor(a.page, ".verify-reserve", settlement.authorization ? "Signed mandate" : "older vault");
      await a.click(".close");
      await a.page.goto(siteOrigin + "/app/?recover");
      await a.page.evaluate(() => window.__fundedWalletChain("0x7a69"));
      await a.page.locator("#recover input").fill(reserve.reserve);
      await a.click("#recover [type=submit]");
      await waitFor(a.page, "dialog", "0.06124937");
      await a.click("[data-action=recoverTx]");
      await waitFor(a.page, "dialog", "Withdraw to wallet");
      await a.click("[data-action=recoverTx]");
      await waitFor(a.page, "dialog", "Already withdrawn");
      await exitMaker(reserve, a.wallet.address, [19_900_000_000n, 6_124_937n]);
      assert.deepEqual(a.signed, ["SignIn"]);
      assert.deepEqual(errors, []);
      console.log(
        "Verified funded execution, both exits and supply conservation:",
        trade.txHash,
        settlement.txHash,
      );
      return;
    }
    const [reserveA, reserveB] = await Promise.all([a.grant(fill ? 100 : 200), b.grant(500)]);
    assert(
      reserveA?.reserve && reserveA?.usdc && reserveA?.btc && reserveB?.reserve,
      "Expected two reserve deployments",
    );
    assert.notEqual(reserveA.reserve, reserveB.reserve, "Owners require isolated reserve contracts");
    assert.notEqual(reserveA.execution, reserveB.execution, "Owners require isolated execution contracts");
    await assertReserveBindings(reserveA, a.wallet.address);
    await assertReserveBindings(reserveB, b.wallet.address);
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
    await waitFor(a.page, "dialog", "Registered mandate");
    const blocked = await a.page.evaluate(async (original) => {
      const { sendReserveTransaction } = await import("/app/reserve.js");
      let attempted = false;
      const request = window.ethereum.request;
      window.ethereum.request = async (payload) => {
        if (payload.method === "eth_sendTransaction") {
          attempted = true;
          throw Error("unexpected write");
        }
        return request(payload);
      };
      try {
        await sendReserveTransaction("approveUsdc", { ...original, cap: original.cap - 1 });
        return false;
      } catch (error) {
        return !attempted && error.message.includes("registered grant");
      } finally {
        window.ethereum.request = request;
      }
    }, a.grantState);
    assert(blocked, "substituted cap must be rejected before wallet approval");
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
    if (fill === "submit") {
      await a.click('[data-action="agent"]');
      await a.page.locator("#cadence [name=delay]").fill("5");
      await a.click("#cadence button");
      await waitFor(a.page, "#live", "Agent running");
      await a.click("#reset");
      await a.click('[data-action="logout"]');
      await waitFor(a.page, "#wallet-login", "Sign in with wallet");
      await a.login();
      await waitFor(a.page, "#feed", "Agent swap");
      await waitFor(a.page, "#reserve-panel", "Settlement pending");
      await waitFor(a.page, "#budget", "0 / 100");
      assert(await a.page.locator("#run").isHidden());
      assert.deepEqual(a.signed, ["SignIn", "Mandate", "SignIn"]);
      await waitFor(b.page, "#reserve-panel", "Fund vault");
      assert.deepEqual(errors, []);
      console.log(
        "Funded autonomous swap executed after logout. Waiting for execution proof and settlement.",
      );
      return;
    }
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
    await exitMaker(reserveA, a.wallet.address, [aUsdcBefore, aBtcBefore]);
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

// SPDX-License-Identifier: AGPL-3.0-or-later
// Built-site workflow checks. Optionally run against a *fresh, disposable* Move lab.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { createRequire } = require("node:module");
const { resolve } = require("node:path");

async function run() {
  const { createSiteServer } = await import("./serve.mjs");
  const runtime = process.env.RANVIER_TEST_ENGINE;
  const pairFile = process.env.RANVIER_TEST_PAIR_FILE;
  const anvil = process.env.RANVIER_TEST_ANVIL;
  const appOrigin = "https://ranvier.test";
  if (pairFile && !runtime) throw Error("Pairing test requires a fresh RANVIER_TEST_ENGINE");
  if (anvil && !runtime) throw Error("Reserve test requires a fresh RANVIER_TEST_ENGINE");
  if (anvil && !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(anvil))
    throw Error("RANVIER_TEST_ANVIL must be a local http://127.0.0.1:<port> URL");
  const origin = "http://127.0.0.1";
  const server = createSiteServer({ live: false });
  await new Promise((ok, fail) => {
    server.on("error", fail);
    server.listen(runtime && !pairFile ? 4321 : 0, "127.0.0.1", ok);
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
    await page.goto(base + "/classic/");
    await wait("#dial-verdict", "Blocked");
    await click("#more");
    await wait("#dial-verdict", "Allowed");
    await wait("#decision", "Within your limit");
    await page.locator("#dial-control").press("ArrowLeft");
    await wait("#decision", "Order blocked");
    await page.locator("#size").fill("100");
    await wait("#decision", "Within your limit");
    await page.locator('input[name="limit"][value="50"]').check();
    await wait("#decision", "Order blocked");
    await wait("#detail", "50 tUSDC over");
    await wait("#readout", "50");
    await wait("#dial-verdict", "Blocked");
    await page.locator('input[name="limit"][value="250"]').check();
    await wait("#decision", "Within your limit");
    await page.locator('input[name="limit"][value="100"]').check();
    await page.locator("#size").fill("125");
    await wait("#decision", "Order blocked");
    await click(".nav-end .button");
    await wait("#budget", "900");
    // Exploring the demo valuation and reading a receipt never triggers an order.
    await click('.trend-ranges button[value="7"]');
    await page.locator(".trend-input").press("Home");
    const start = await page.locator(".trend-input").getAttribute("aria-valuetext");
    await page.locator(".trend-input").press("End");
    const end = await page.locator(".trend-input").getAttribute("aria-valuetext");
    assert.notEqual(start, end);
    assert(end.endsWith(await page.locator("#total").textContent()));
    await click("#privacy");
    assert.notEqual(await page.locator("#total").evaluate((el) => getComputedStyle(el).filter), "none");
    await click("#privacy");
    await page.keyboard.press("Control+k");
    await page.locator("#find").fill("#2");
    await page.locator("#find").press("Enter");
    await wait("#sheet", "Demo receipt #2");
    await click(".close");
    await wait("#budget", "900");
    await click("#sample");
    await wait("dialog", "0.00124937 tBTC");
    await click(".close");
    await page.goto(base + "/app/#proof");
    await wait("dialog", "A proven swap");
    await wait("dialog", "Private Subtensor receipt");
    await wait("dialog", "#32");
    await wait("dialog", "#290");
    await wait("dialog", "#512");
    await click(".verify-device button");
    await wait(".verify-device[data-status=verified]", "Policy proof verified.", 30000);
    await wait(".verify-device", "match checkpoint #512");
    const exportProof = async () => {
      const saved = page.waitForEvent("download");
      await click("#export-settlement");
      const download = await saved;
      const contents = require("node:fs").readFileSync(await download.path(), "utf8");
      assert(!/signed_raw|artifactDir|privateKey|\/Users\/|\/tmp\/|Bearer /.test(contents));
      const data = JSON.parse(contents);
      assert.equal(data.format, "ranvier-private-settlement-v1");
      assert.equal(data.bundle.transaction, data.receipt.txHash);
      return data;
    };
    const policyFile = await exportProof();
    const outcomes = await page.evaluate(async () => {
      const trade = await (await fetch("/app/verified-swap.json")).json();
      const verify = (receipt, kind = "policy") =>
        new Promise((done) => {
          const worker = new Worker("/app/verify-worker.js", { type: "module" });
          worker.onmessage = ({ data }) => {
            worker.terminate();
            done(data);
          };
          worker.onerror = () => {
            worker.terminate();
            done("error");
          };
          worker.postMessage({ receipt, kind });
        });
      const altered = structuredClone(trade);
      altered.event.output++;
      const badProof = trade.proofBytes.slice(0, -2) + (trade.proofBytes.endsWith("00") ? "01" : "00");
      const live = {
        ...trade.event,
        id: 2,
        artifacts: trade.artifacts,
        proofs: { policy: { ...trade, kind: "policy", status: "proven" } },
      };
      const full = await (await fetch("/app/verified-execution.json")).json();
      const changed = structuredClone(full);
      changed.event.after.actionNonce++;
      return [
        await verify(altered),
        await verify({ ...trade, proofBytes: badProof }),
        await verify(live),
        await verify(changed, "execution"),
        await verify({ ...full, proofBytes: trade.proofBytes }, "execution"),
      ];
    });
    assert.deepEqual(outcomes, ["invalid", "invalid", "verified", "invalid", "invalid"]);
    assert.equal(
      await page.locator("dialog a[download]").last().getAttribute("href"),
      "/app/private-policy.json",
    );
    assert.equal(
      await page.locator("dialog a[download]").first().getAttribute("href"),
      "/app/verified-swap.json",
    );
    await click('[data-action="executionSample"]');
    await wait("dialog", "A proven Move swap");
    await wait("dialog", "#781");
    await wait("dialog", "#786");
    await wait("dialog", "#1024");
    await click(".market-details summary");
    await wait(".market-details", "19,900 tUSDC");
    await wait(".market-details", "0.29875063 tBTC");
    await click(".verify-device button");
    await wait(".verify-device[data-status=verified]", "Move execution proof verified", 30000);
    await wait(".verify-device", "match checkpoint #1024");
    const executionFile = await exportProof();
    const rejected = await page.evaluate(async () => {
      const { executionExample } = await import("/app/sample.js");
      const { verifyChain } = await import("/app/finality.js");
      const real = await executionExample();
      let rejected = 0;
      for (const mutate of [
        (r) => (r.privateFinality.checkpoint = "0x" + "00".repeat(32)),
        (r) => r.privateSettlement.block++,
        (r) => (r.privateFinality.marketProof.codeSha256.registry = "00".repeat(32)),
        (r) => r.event.after.usdc++,
        (r) => r.privateSettlement.makerBalances.btc--,
        (r) => r.event.output++,
      ]) {
        const altered = structuredClone(real);
        mutate(altered);
        try {
          await verifyChain(altered, "execution");
        } catch (error) {
          if (error.message !== "Receipt mismatch") throw error;
          rejected++;
        }
      }
      return rejected;
    });
    assert.equal(rejected, 6, "The signed trade must match the private registry and market");
    assert.equal(
      await page.locator("dialog a[download]").first().getAttribute("href"),
      "/app/verified-execution.json",
    );
    await click('[data-action="fundedSample"]');
    await wait("dialog", "Vault deposits, trades and withdrawals");
    await wait(".funded-steps", "500 tUSDC (E_TRADE_CAP)");
    await wait(".funded-steps", "19,900 tUSDC, 0.06124937 tBTC");
    await click(".market-details summary");
    await wait(".market-details", "100 tUSDC, 0.29875063 tBTC");
    await wait(".market-details", "0 tUSDC, 0 tBTC");
    await click(".verify-device button");
    await wait(".verify-device[data-status=verified]", "Move execution proof verified");
    assert.equal(await page.locator(".verify-reserve").count(), 0);
    await click('[data-action="executionSample"]');
    await wait("dialog", "A proven Move swap");
    await click('[data-action="import"]');
    const choose = async (data) =>
      page.locator("#saved-receipt").setInputFiles({
        name: "swap.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(data)),
      });
    const other = { ...executionFile, bundle: policyFile.bundle };
    await choose(other);
    await wait("#import-error", "matching settlement file");
    await choose({ status: "proven" });
    await wait("#import-error", "completed swap proof");
    const broken = structuredClone(executionFile);
    broken.bundle.witness.market.after.storage.proof = [];
    await choose(broken);
    await click(".verify-device button");
    await wait(".verify-device[data-status=invalid]", "Verification failed");
    await click('[data-action="import"]');
    const recorded = require("../site/app/verified-execution.json");
    const altered = structuredClone(recorded);
    altered.event.output += 1;
    await choose(altered);
    await click(".verify-device button");
    await wait(".verify-device[data-status=invalid]", "Verification failed");
    assert.equal(await page.locator(".verify-reserve").count(), 0);
    for (const [file, message] of [
      [executionFile, "match checkpoint #1024"],
      [policyFile, "match checkpoint #512"],
      [recorded, "Move execution proof verified"],
      [require("../site/app/verified-swap.json"), "Policy proof verified"],
    ]) {
      await click('[data-action="import"]');
      await choose(file);
      await click(".verify-device button");
      await wait(".verify-device[data-status=verified]", message);
    }
    await click(".close");
    await click("#run");
    await page.locator("#swap-order [name=amount]").fill("25");
    await click("#swap-order [type=submit]");
    await wait("dialog", "0.00055555 tBTC");
    await wait("dialog", "875 tUSDC");
    await wait("#budget", "900");
    await click('[data-action="reviseSwap"]');
    // An order above the mandate cannot be reviewed; the shortcuts stay inside it.
    await page.locator("#swap-order [name=amount]").fill("101");
    await wait(".swap-hint", "up to 100 tUSDC");
    assert(await page.locator("#swap-order [type=submit]").isDisabled());
    await click('#swap-order [data-share="50"]');
    await wait("#swap-order [data-estimate]", "0.00111111");
    await click('#swap-order [data-share="100"]');
    assert.equal(await page.locator("#swap-order [name=amount]").inputValue(), "100");
    await click("#swap-order [type=submit]");
    await wait(".swap-clock", "Quote valid for");
    await click('[data-action="confirmSwap"]');
    await wait("#budget", "800");
    await wait("dialog", "Swap complete");
    await wait(".swap-hero", "0.00222222 tBTC");
    await wait(".swap-details", "1 tBTC = 45,000 tUSDC");
    await wait(".swap-details", "19,900 → 19,800");
    await click('.swap-done [data-action^="receipt:"]');
    await wait("dialog", "Paid 100 tUSDC, received 0.00222222 tBTC");
    await click(".close");
    await page.reload();
    await wait("#budget", "800");
    await click("#plan");
    await page.locator("#cadence [name=order]").fill("25");
    await page.locator("#cadence [name=delay]").fill("3600");
    await wait("#projection", "575 tUSDC");
    const plannedCSV = page.waitForEvent("download");
    await click("#export-plan");
    const csv = require("node:fs").readFileSync(await (await plannedCSV).path(), "utf8").trim().split(/\r?\n/);
    assert.equal(csv.length, 24);
    assert(csv.at(-1).endsWith(",25,0.00055555,225"));
    await wait("#budget", "800");
    await click(".close");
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
    await click('[data-action="agent"]');
    await page.locator("#cadence [name=order]").fill("25");
    await page.locator("#cadence [name=delay]").fill("5");
    await page.locator("#cadence [name=target]").fill("0.062500000");
    await click("#cadence button");
    await wait("#schedule-error", "8 decimal places");
    await page.locator("#cadence [name=target]").fill("0.0648");
    await click("#cadence button");
    await wait("#live", "Agent running");
    await wait("#live", "Target reached");
    await wait("#budget", "530 / 555");
    await wait("#feed", "Agent swap");
    await wait("#holdings", "0.06499999 tBTC");
    await page.reload();
    await wait("#live", "Target reached");
    await wait("#budget", "530 / 555");
    await click("#plan");
    await page.locator("#cadence [name=delay]").fill("3600");
    await click("#cadence [type=submit]");
    await wait("#live", "Agent running");
    await page.reload();
    await wait("#plan-status", "paused");
    await wait("#budget", "530 / 555");
    await click("#language");
    await wait("#run", "스왑 실행");
    for (const width of [320, 375, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 860 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert(overflow <= 0, `app overflows at ${width} by ${overflow}px`);
    }
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ colorScheme: "dark" });
    await click("#nav-toggle");
    await click('#sidebar a[data-tab="autopilot"]');
    await wait("#strategy", "정기 매수");
    assert.equal(await page.locator("#nav-toggle").getAttribute("aria-expanded"), "false");
    await click("#nav-toggle");
    await click('#sidebar a[data-tab="activity"]');
    await wait("#page-title", "실행 기록");
    await page.locator(".activity-row").first().click();
    await page.locator("dialog[open]").waitFor();
    await click(".close");
    await page.setViewportSize({ width: 1440, height: 860 });
    console.log("Landing, demo, attacks, revocation, regrant, language and responsive app passed");
    if (runtime) {
      assert.match(runtime, /^http:\/\/127\.0\.0\.1:\d{1,5}$/);
      const pairKey = pairFile && require("node:fs").readFileSync(pairFile, "ascii").trim();
      const initial = await (
        await fetch(
          runtime + "/api/v1/state",
          pairKey
            ? { headers: { Authorization: "Bearer " + pairKey, Origin: appOrigin }, redirect: "error" }
            : {},
        )
      ).json();
      assert(
        initial.profile === "lab-native-batch-v1" && !initial.owner,
        "Expected a fresh lab without an owner",
      );
      const pkg = resolve(process.env.RANVIER_CORE || "../ranvier", "examples/typed-actions/package.json");
      const { Wallet, JsonRpcProvider } = createRequire(pkg)("ethers");
      const wallet = Wallet.createRandom();
      const anvilProvider = anvil && new JsonRpcProvider(anvil);
      const anvilWallet = anvil && wallet.connect(anvilProvider);
      if (anvil)
        assert.equal((await anvilProvider.getNetwork()).chainId, 31337n, "Expected Anvil chain 31337");
      const engineState = async () =>
        (
          await fetch(
            runtime + "/api/v1/state",
            pairKey
              ? { headers: { Authorization: "Bearer " + pairKey, Origin: appOrigin }, redirect: "error" }
              : {},
          )
        ).json();
      const wordAddress = (address) => address.slice(2).padStart(64, "0");
      const evmRead = async (to, data) =>
        BigInt(await anvilProvider.send("eth_call", [{ to, data }, "latest"]));
      const tokenBalance = (token, account) => evmRead(token, "0x70a08231" + wordAddress(account));
      const allowance = (token, account, spender) =>
        evmRead(token, "0xdd62ed3e" + wordAddress(account) + wordAddress(spender));
      let count = 0;
      await page.exposeFunction("testSign", async (raw) => {
        const t = JSON.parse(raw);
        assert.equal(t.domain.salt, initial.instance);
        assert.equal(t.message.owner, wallet.address.toLowerCase());
        count++;
        return wallet.signTypedData(t.domain, { Mandate: t.types.Mandate }, t.message);
      });
      if (anvil)
        await page.exposeFunction("testWalletRequest", async (method, params, selectedChain) => {
          if (method === "eth_accounts" || method === "eth_requestAccounts") return [wallet.address];
          if (method === "eth_chainId") return selectedChain;
          if (method === "eth_signTypedData_v4") {
            assert.equal(selectedChain, "0x1", "Mandates must be signed on Ethereum chain 1");
            count++;
            const typed = JSON.parse(params[1]);
            assert.equal(typed.domain.salt, initial.instance);
            assert.equal(typed.message.owner, wallet.address.toLowerCase());
            return wallet.signTypedData(typed.domain, { Mandate: typed.types.Mandate }, typed.message);
          }
          assert.equal(selectedChain, "0x7a69", `${method} must run on Anvil 31337`);
          if (method === "eth_call" || method === "eth_getTransactionReceipt")
            return anvilProvider.send(method, params);
          if (method === "eth_sendTransaction") {
            const tx = params?.[0];
            assert(tx && typeof tx === "object", "Missing browser transaction");
            assert.equal(
              String(tx.from).toLowerCase(),
              wallet.address.toLowerCase(),
              "Reserve transaction sender mismatch",
            );
            assert.equal(String(tx.value).toLowerCase(), "0x0", "Reserve transaction must not transfer ETH");
            const sent = await anvilWallet.sendTransaction({ to: tx.to, data: tx.data, value: 0n });
            return sent.hash;
          }
          throw Error("Unsupported injected wallet RPC " + method);
        });
      await page.addInitScript(
        ({ address, useAnvil }) => {
          window.__ranvierTestChain = "0x1";
          Object.defineProperty(window, "ethereum", {
            value: {
              request: async ({ method, params }) => {
                if (useAnvil)
                  return window.testWalletRequest(method, params || [], window.__ranvierTestChain);
                if (method === "eth_accounts" || method === "eth_requestAccounts") return [address];
                if (method === "eth_chainId") return "0x1";
                if (method === "eth_signTypedData_v4") return window.testSign(params[1]);
                throw Error(method);
              },
            },
          });
        },
        { address: wallet.address, useAnvil: Boolean(anvil) },
      );
      if (pairFile) {
        // Chrome asks the user before allowing HTTPS → loopback, independent of CORS.
        await page.context().grantPermissions(["local-network-access"], { origin: appOrigin });
        // Serve only the compiled website at the HTTPS origin. Never intercept engine traffic.
        await page.route(appOrigin + "/**", async (route) => {
          const url = new URL(route.request().url());
          const res = await page.request.get(base + url.pathname);
          await route.fulfill({ response: res });
        });
        let leaked = false,
          calls = 0;
        page.on("request", (request) => {
          if (request.url().includes(pairKey)) leaked = true;
          if (request.url().startsWith(runtime + "/")) calls++;
        });
        await page.goto(appOrigin + "/app/?connect&runtime=" + encodeURIComponent(runtime));
        await wait("dialog", "Connect your engine");
        assert.equal(calls, 0, "A link should never connect to an engine by itself");
        await page.locator('[name="endpoint"]').fill(runtime);
        await page.locator('[name="pairing"]').fill("0".repeat(64));
        await click("#pair button[type=submit]");
        await wait("#form-error", "pairing key rejected");
        assert.equal(await page.locator('[name="pairing"]').inputValue(), "");
        await page.locator('[name="pairing"]').fill(pairKey);
        await click("#pair button[type=submit]");
        await wait("#mode-button", "Move VM");
        assert(!leaked && calls >= 2, "Expected authenticated browser requests with no credentials in URLs");
        assert(
          !(await page.evaluate(
            (key) =>
              [
                location.href,
                JSON.stringify(localStorage),
                JSON.stringify(sessionStorage),
                document.body.innerHTML,
              ].some((s) => s.includes(key)),
            pairKey,
          )),
        );
      } else await page.goto(base + "/app/?runtime=" + encodeURIComponent(runtime));
      await wait("#live", "Ready to sign");
      await click("#wallet");
      await click("#settings button");
      await wait("dialog", "Sign in wallet");
      await click('[data-action="sign"]');
      await wait("#result", "Mandate signed", 30000);
      if (anvil) {
        await wait("#reserve-panel", "Fund vault", 30000);
        const reserveState = await engineState();
        const reserve = reserveState.reserve;
        assert(
          reserve && reserve.reserve && reserve.usdc && reserve.btc,
          "Expected fresh reserve metadata after grant",
        );
        const ownerUsdcBefore = await tokenBalance(reserve.usdc, wallet.address);
        const ownerBtcBefore = await tokenBalance(reserve.btc, wallet.address);
        await page.evaluate(() => {
          window.__ranvierTestChain = "0x7a69";
        });
        await click("#reserve-panel [data-action='reserve']");
        await wait("dialog", "Approve 20,000 tUSDC");
        await click("dialog [data-action='reserveTx:approveUsdc']");
        await wait("dialog", "Approve 0.06 tBTC");
        assert.equal(await allowance(reserve.usdc, wallet.address, reserve.reserve), 20_000_000_000n);
        await click("dialog [data-action='reserveTx:approveBtc']");
        await wait("dialog", "Deposit both tokens");
        assert.equal(await allowance(reserve.btc, wallet.address, reserve.reserve), 6_000_000n);
        await click("dialog [data-action='reserveTx:deposit']");
        await page.locator("dialog").waitFor({ state: "hidden" });
        assert.equal(
          await tokenBalance(reserve.usdc, reserve.reserve),
          20_000_000_000n,
          "reserve USDC funding",
        );
        assert((await tokenBalance(reserve.btc, reserve.reserve)) >= 6_000_000n, "reserve BTC funding");
        assert.equal(await tokenBalance(reserve.usdc, wallet.address), ownerUsdcBefore - 20_000_000_000n);
        assert.equal(await tokenBalance(reserve.btc, wallet.address), ownerBtcBefore - 6_000_000n);
        await page.evaluate(() => {
          window.__ranvierTestChain = "0x1";
        });
        await click("#attack");
        await click('[data-action="select:limit"]');
        await click('[data-action="fire"]');
        await wait("dialog", "E_TRADE_CAP");
        await click(".close");
        await page.evaluate(() => {
          window.__ranvierTestChain = "0x7a69";
        });
        await click("#reserve-panel [data-action='reserve']");
        await wait("dialog", "Close permanently");
        await click("dialog [data-action='reserveTx:freeze']");
        await wait("dialog", "Withdraw to wallet");
        await click("dialog [data-action='reserveTx:withdraw']");
        await page.locator("dialog").waitFor({ state: "hidden" });
        assert.equal(await tokenBalance(reserve.usdc, wallet.address), ownerUsdcBefore, "owner USDC exit");
        assert.equal(await tokenBalance(reserve.btc, wallet.address), ownerBtcBefore, "owner BTC exit");
        assert.equal(
          await tokenBalance(reserve.usdc, reserve.reserve),
          0n,
          "reserve USDC drained by owner exit",
        );
        await page.evaluate(() => {
          window.__ranvierTestChain = "0x1";
        });
        await wait("#reserve-panel", "Withdrawal complete");
        assert(await page.locator("#run").isHidden());
        const closed = await engineState();
        assert.equal(closed.reserve.stage, "closed");
        const res = await fetch(runtime + "/api/v1/actions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": "closed-vault-order",
            ...(pairKey ? { Authorization: "Bearer " + pairKey, Origin: appOrigin } : {}),
          },
          body: JSON.stringify({ type: "swap", nonce: closed.nonce, actionNonce: closed.actionNonce }),
          redirect: "error",
        });
        assert.equal(res.status, 400);
        assert.match((await res.json()).error, /reserve/i);
        assert.equal(count, 1);
        console.log("Anvil reserve approve → deposit → blocked guardrail → freeze → owner exit passed");
        assert.deepEqual(errors, []);
        return;
      }
      await click("#run");
      await click("#swap-order [type=submit]");
      await wait("dialog", "0.00124375 tBTC");
      await click('[data-action="confirmSwap"]');
      await wait("dialog", "Swap complete");
      await click(".close");
      await wait("#result", "Swap executed");
      await wait("#budget", "900");
      await wait("#proof-panel", /Policy proof|Move execution proof/);
      await click("#proof-panel");
      await wait("dialog", /SP1: (Move execution|Policy)/);
      const downloading = page.waitForEvent("download");
      await click('[data-action="download"]');
      const download = await downloading;
      const receipt = JSON.parse(require("node:fs").readFileSync(await download.path(), "utf8"));
      assert.equal(receipt.before.usdc - receipt.after.usdc, 100_000_000);
      assert.equal(receipt.output, receipt.after.btc - receipt.before.btc);
      assert.equal(receipt.after.owner, wallet.address.toLowerCase());
      assert.notEqual(receipt.preRoot, receipt.postRoot);
      if (pairFile) assert(!JSON.stringify(receipt).includes(pairKey));
      await click(".close");
      await click("#sample");
      await wait("dialog", "0.00124937 tBTC");
      assert.equal(
        await page.locator("dialog a[download]").first().getAttribute("href"),
        "/app/verified-swap.json",
      );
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
      if (pairFile) {
        await page.reload();
        await wait("dialog", "Connect your engine");
        assert.equal(await page.locator('[name="pairing"]').inputValue(), "");
        await wait("#mode-button", "Demo");
        console.log("HTTPS pairing, key rejection, CORS, no persistent credentials and disconnect passed");
      }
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

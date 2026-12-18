// SPDX-License-Identifier: AGPL-3.0-or-later
// Disposable Anvil only. This test advances time and freezes its own test market.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { createRequire } = require("node:module");
const { resolve } = require("node:path");
const { readFile } = require("node:fs/promises");
const { once } = require("node:events");
const { JsonRpcProvider, Interface } = createRequire(
  resolve(process.env.RANVIER_CORE || "../ranvier", "examples/typed-actions/package.json"),
)("ethers");
const owner = "0x70997970c51812dc3a010c7d01b50e0d17dc79c8";
async function run(api, anvil, site) {
  const provider = new JsonRpcProvider(anvil);
  assert.equal((await provider.getNetwork()).chainId, 31337n);
  assert.match(await provider.send("web3_clientVersion", []), /^anvil\//i);
  const signer = await provider.getSigner(owner);
  const token = new Interface(["function balanceOf(address) view returns(uint256)"]);
  const balance = async (t) =>
    BigInt(
      await provider.send("eth_call", [
        { to: t, data: token.encodeFunctionData("balanceOf", [owner]) },
        "latest",
      ]),
    );
  const { createSiteServer } = await import("./serve.mjs");
  const server = createSiteServer({ live: false });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 375, height: 880 }, reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let chain = 1;
  const sent = [];
  try {
    await page.context().grantPermissions(["local-network-access"], { origin: site });
    await page.route(site + "/**", async (route) => {
      const u = new URL(route.request().url());
      await route.fulfill({
        response: await page.request.get("http://127.0.0.1:" + server.address().port + u.pathname),
      });
    });
    await page.exposeFunction("walletRPC", async (method, params = []) => {
      if (["eth_requestAccounts", "eth_accounts"].includes(method)) return [owner];
      if (method === "eth_chainId") return "0x" + chain.toString(16);
      if (method === "eth_signTypedData_v4") {
        const typed = JSON.parse(params[1]);
        assert.equal(typed.message.owner.toLowerCase(), owner);
        assert.equal(chain, 1);
        assert(["SignIn", "Mandate", "Withdraw"].includes(typed.primaryType));
        return signer.signTypedData(
          typed.domain,
          { [typed.primaryType]: typed.types[typed.primaryType] },
          typed.message,
        );
      }
      assert.equal(chain, 31337);
      if (method === "eth_sendTransaction") {
        const [{ from, to, data, value }] = params;
        assert.equal(from, owner);
        assert.equal(value, "0x0");
        sent.push(data.slice(0, 10));
        const signed = await signer.sendTransaction({ to, data });
        await signed.wait();
        return signed.hash;
      }
      assert(
        ["eth_call", "eth_getCode", "eth_getBlockByNumber", "eth_getTransactionReceipt"].includes(method),
      );
      return provider.send(method, params);
    });
    await page.addInitScript(() => {
      window.ethereum = { request: ({ method, params }) => window.walletRPC(method, params) };
    });
    const click = (sel) => page.locator(sel).first().click({ timeout: 12000 });
    const wait = async (sel, text, timeout = 60000) => {
      try {
        await page.locator(sel).filter({ hasText: text }).first().waitFor({ timeout });
      } catch {
        throw Error((await page.locator("body").innerText()).slice(-800));
      }
    };
    await page.goto(site + "/app/?wallet&native");
    await page.locator("#wallet-login input").fill(api);
    await click("#wallet-login [type=submit]");
    await wait("#wallet", owner.slice(0, 6));
    const save = async () => {
      const download = page.waitForEvent("download");
      await click("[data-action=exportRecovery]");
      return readFile(await (await download).path());
    };
    const card = await save();
    const { market } = JSON.parse(card);
    const balances = () => Promise.all([balance(market.usdcToken), balance(market.btcToken)]);
    const before = await balances();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    chain = 31337;
    await click("[data-action=deposit]");
    await page.locator("#deposit [name=usdc]").fill("71.123456");
    await page.locator("#deposit [name=btc]").fill("0.00123456");
    await click("#deposit [type=submit]");
    await wait("#feed", "Test assets deposited");
    assert.deepEqual(await balances(), [before[0] - 71123456n, before[1] - 123456n]);
    assert.deepEqual(sent, ["0x095ea7b3", "0x095ea7b3", "0xd00b7833"]);
    chain = 1;
    await click("[data-action=withdraw]");
    assert.equal(await page.locator("#withdraw [name=usdc]").inputValue(), "71.123456");
    await click("#withdraw [type=submit]");
    await wait("dialog", "71.123456");
    await click("[data-action=withdrawSign]");
    await wait("#feed", "Withdrawal requested");
    await page.route(api + "/**", (route) => route.abort());
    chain = 31337;
    await page.goto(site + "/app/?recover&native");
    await page
      .locator("#native-recovery-file")
      .setInputFiles({ name: "prior-card.json", mimeType: "application/json", buffer: card });
    await wait("dialog", "Wallet recovery");
    await click("[data-action=recoverRequest]");
    await wait("dialog", "Recovery requested");
    await provider.send("evm_increaseTime", [259201]);
    await provider.send("evm_mine", []);
    await click("[data-action=recoverRefresh]");
    await wait("dialog", "Freeze this market");
    await click("[data-action=recoverFreeze]");
    await wait("dialog", "Refund 71.123456");
    await click('[data-action="recoverDeposit:2"]');
    await page.locator('[data-action="recoverDeposit:2"]').waitFor({ state: "detached" });
    assert.deepEqual(await balances(), before);
    assert.deepEqual(errors, []);
    console.log(
      "Exact approvals, decimal amounts, withdrawal and pre-deposit card recovery without gateway passed.",
    );
  } finally {
    await browser.close();
    server.close();
    provider.destroy();
  }
}
async function freshMarket() {
  const { spawn } = require("node:child_process");
  const { mkdtemp, rm } = require("node:fs/promises");
  const { tmpdir } = require("node:os");
  const { setTimeout: delay } = require("node:timers/promises");
  const cwd = resolve(process.env.RANVIER_CORE || "../ranvier");
  const dir = await mkdtemp(resolve(tmpdir(), "native-wallet-"));
  const server = require("node:net").createServer();
  async function port() {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const n = server.address().port;
    await new Promise((done) => server.close(done));
    return n;
  }
  const processes = [];
  const start = (cmd, args) => {
    const proc = spawn(cmd, args, { cwd, stdio: ["ignore", "ignore", "inherit"] });
    processes.push(proc);
    return proc;
  };
  async function ready(proc, url) {
    for (let n = 0; n < 360; n++) {
      if (proc.exitCode !== null) throw Error("Disposable test service stopped");
      try {
        await fetch(url, { signal: AbortSignal.timeout(2000) });
        return;
      } catch {
        await delay(500);
      }
    }
    throw Error("Disposable test service timed out");
  }
  try {
    const rpcPort = await port(),
      anvil = "http://127.0.0.1:" + rpcPort;
    await ready(
      start("anvil", [
        "--silent",
        "--host",
        "127.0.0.1",
        "--port",
        String(rpcPort),
        "--chain-id",
        "31337",
        "--no-cors",
      ]),
      anvil,
    );
    const apiPort = await port(),
      api = "http://127.0.0.1:" + apiPort,
      site = "https://ranvier.test";
    await ready(
      start("uv", [
        "run",
        "--offline",
        "tools/autopilot/native_server.py",
        "--data",
        dir,
        "--port",
        String(apiPort),
        "--rpc",
        anvil,
        "--deploy",
        "--wallet-origin",
        site,
        "--allow-wallet",
        owner,
        "--capacity",
        "1",
      ]),
      api,
    );
    await run(api, anvil, site);
  } finally {
    for (const p of processes.reverse())
      if (p.exitCode === null && p.signalCode === null) {
        const end = once(p, "exit");
        p.kill("SIGTERM");
        await end;
      }
    await rm(dir, { recursive: true, force: true });
  }
}
freshMarket().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

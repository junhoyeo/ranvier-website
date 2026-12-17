// SPDX-License-Identifier: AGPL-3.0-or-later
// Read-only replay against an already mined local fill. No wallet secrets or engine required.
const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const { chromium } = require("playwright");

async function run() {
  const rpc = process.env.RANVIER_TEST_ANVIL;
  const reserve = process.env.RANVIER_TEST_RESERVE;
  assert.match(rpc || "", /^http:\/\/127\.0\.0\.1:\d{1,5}$/);
  assert.match(reserve || "", /^0x[0-9a-f]{40}$/i);
  const file = await readFile(process.env.RANVIER_TEST_RECEIPT);
  const value = JSON.parse(file);
  const proof = value.event ? value : value.proofs.execution;
  const owner = (value.event || value).before.owner;
  const record = proof.settlement;
  const methods = new Set([
    "eth_getCode",
    "eth_call",
    "eth_getTransactionByHash",
    "eth_getTransactionReceipt",
  ]);
  let id = 0;
  const request = async (method, params = []) => {
    const response = await fetch(rpc, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
    });
    const data = await response.json();
    if (data.error) throw Error(data.error.message);
    return data.result;
  };
  assert.match(await request("web3_clientVersion"), /^anvil\//i);
  assert.equal(await request("eth_chainId"), "0x7a69");
  const mined = await request("eth_getTransactionReceipt", [record.txHash]);
  assert.equal(mined.status, "0x1");
  const { createSiteServer } = await import("./serve.mjs");
  const site = process.env.RANVIER_TEST_PUBLIC_SITE === "1" ? null : createSiteServer({ live: false });
  if (site) await new Promise((ok) => site.listen(0, "127.0.0.1", ok));
  const origin = site ? "http://127.0.0.1:" + site.address().port : "https://ranvier-network.vercel.app";
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 812 }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (req) => {
      if (req.method() !== "GET" || req.url().includes("/api/"))
        errors.push("unexpected upload or API request");
    });
    let chain = "0x1",
      fault = "",
      selections = 0,
      lastFault;
    const calls = [];
    await page.exposeFunction("reserveRpc", async ({ method, params }) => {
      calls.push(method);
      if (method === "eth_chainId") return chain;
      if (method === "eth_accounts") {
        selections++;
        if (fault === "owner" && selections > 2) {
          lastFault = fault;
          return [reserve];
        }
        return [owner];
      }
      if (chain !== "0x7a69" || !methods.has(method)) {
        errors.push(method);
        throw Error("unexpected wallet request");
      }
      if (method === "eth_call" || method === "eth_getCode")
        assert.deepEqual(params[1], { blockHash: mined.blockHash, requireCanonical: true });
      const data = await request(method, params);
      if (fault === "call" && method === "eth_getTransactionByHash") {
        data.input = data.input.slice(0, -2) + "ff";
      } else if (fault === "event" && method === "eth_getTransactionReceipt" && params[0] === record.txHash) {
        data.logs[0].topics[2] = data.blockHash;
      } else if (fault === "code" && method === "eth_getCode" && params[0] === record.market) {
        lastFault = fault;
        return "0x00" + data.slice(4);
      } else if (
        fault === "balance" &&
        method === "eth_call" &&
        params[0].data === "0x3e413bee" &&
        params[0].to === record.market
      ) {
        lastFault = fault;
        return "0x" + "0".repeat(64);
      } else if (
        fault === "grant" &&
        method === "eth_getTransactionReceipt" &&
        params[0] === record.authorization.txHash
      ) {
        data.logs[0].topics[2] = mined.blockHash;
      } else return data;
      lastFault = fault;
      return data;
    });
    await page.addInitScript(() => {
      window.ethereum = { request: (args) => window.reserveRpc(args) };
    });
    await page.goto(origin + "/app/#verify", { waitUntil: "networkidle" });
    await page
      .locator("#saved-receipt")
      .setInputFiles({ name: "saved.json", mimeType: "application/json", buffer: file });
    await page.locator(".verify-device button").click();
    await page.locator(".verify-device[data-status=verified]").waitFor({ timeout: 15000 });
    assert.deepEqual(calls, [], "SP1 only must be wallet-free");
    const check = page.locator(".verify-reserve");
    await check.locator("input").fill(reserve);
    const verify = async (outcome) => {
      await check.locator("button").click();
      await page.locator(".verify-reserve[data-status=" + outcome + "]").waitFor({ timeout: 7000 });
    };
    await verify("invalid");
    assert.deepEqual(calls, ["eth_chainId"]);
    chain = "0x7a69";
    for (const mode of [
      "call",
      "event",
      "code",
      "balance",
      "owner",
      ...(record.authorization ? ["grant"] : []),
    ]) {
      selections = 0;
      fault = mode;
      await verify("invalid");
      assert.equal(lastFault, mode);
    }
    fault = "";
    await verify("verified");
    const label = await check.innerText();
    assert(label.includes("Anvil block #" + Number(mined.blockNumber)));
    assert(label.includes(record.authorization ? "Signed mandate" : "older vault"));
    assert(
      await page.evaluate(
        () => document.querySelector("dialog").scrollWidth <= document.querySelector("dialog").clientWidth,
      ),
    );
    assert.deepEqual(errors, []);
    console.log(
      "Offline SP1 and historical settlement matched. Wrong network, changed owner, calldata, event, code and balances rejected.",
    );
    console.log(label);
  } finally {
    await browser.close();
    site?.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

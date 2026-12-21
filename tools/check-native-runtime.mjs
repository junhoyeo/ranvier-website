// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test tools/check-native-runtime.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

const origin = "https://ranvier.test";
const owner = "0x" + "a".repeat(40);
const token = "f".repeat(64);
const word = "0x" + "0".repeat(64);
const signature = "0x" + "1".repeat(130);
const profile = "ranvier-native-lending-v1";
const capabilities = { profile: "ranvier-test-market-v1", lending: { profile, enabled: true } };
globalThis.location = new URL(origin);
globalThis.document = { querySelector: () => ({ content: "self" }) };
const { NativeRuntime } = await import("../site/app/native-runtime.js");
const now = () => Math.floor(Date.now() / 1000);
const json = (value, status = 200) => Response.json(value, { status });
const typed = {
  primaryType: "LendingAction",
  domain: { name: "Ranvier Native Lending", version: "1", chainId: 1, salt: word },
  message: { owner, origin, version: 1, expiresAt: now() + 300 },
};

function market(revision = 1) {
  return {
    profile: "native-market-v1", owner, agent: word, instance: word, vault: word, head: word,
    usdc: 1e9, btc: 0, used: 0, budget: 100, cap: 100, daily: 100, dayUsed: 0, slippageBps: 50,
    expiresAt: now() + 600, nonce: 1, actionNonce: revision, withdrawNonce: 0, intervalSeconds: 5,
    orderUSDC: 10, enabled: true, automatic: false, nextRun: null, targetBtc: null, events: [],
    market: {
      mode: "local", pool: word, usdc: 1e10, btc: 1e8, round: 1, price: 80000, revision, pending: 0,
      frozen: false, chainId: null, escrow: null, usdcToken: null, btcToken: null,
      claimable: { usdc: 0, btc: 0 }, settled: { usdc: 0, btc: 0 },
    },
  };
}

function session(handler, expiresAt = now() + 600) {
  const runtime = new NativeRuntime(origin, "", token, expiresAt);
  runtime.owner = owner;
  const wallet = {
    owner, chain: "0x1", sign: () => signature,
    async request({ method, params }) {
      if (method === "eth_chainId") return this.chain;
      if (method === "eth_accounts") return [this.owner];
      if (method === "eth_signTypedData_v4") return this.sign(params);
      throw Error("Unexpected wallet call: " + method);
    },
  };
  globalThis.window = { ethereum: wallet };
  const requests = [];
  globalThis.fetch = async (url, options) => {
    const path = url.slice((origin + "/api/v1").length);
    requests.push({ path, ...options });
    assert.equal(url, origin + "/api/v1" + path);
    assert.equal(options.headers.Authorization, "Bearer " + token);
    if (path === "/capabilities") return json(capabilities);
    return handler(path, options);
  };
  return { runtime, wallet, requests };
}

test("logout clears the session immediately and cannot be undone by an in-flight poll", async () => {
  const poll = Promise.withResolvers(), logout = Promise.withResolvers();
  const { runtime, requests } = session(path => path === "/state" ? poll.promise : logout.promise);
  runtime.current = market();
  const pending = runtime.state();
  const done = runtime.logout();
  assert.equal(runtime.owner, null);
  assert.equal(runtime.current, null);
  assert.equal(runtime.expired, true);
  poll.resolve(json(market()));
  await assert.rejects(pending, /session expired/);
  assert.equal(runtime.current, null);
  await assert.rejects(runtime.state(), /session expired/);
  assert.deepEqual(requests.map(r => r.path), ["/state", "/session/logout"]);
  logout.resolve(json({ ok: true }));
  await done;
});

test("expiry in seconds and HTTP 401 invalidate every market", async () => {
  const expired = session(() => assert.fail(), now());
  await assert.rejects(expired.runtime.state(), /session expired/);
  assert.equal(expired.requests.length, 0);
  const { runtime } = session(() => json({ error: "Sign in" }, 401));
  await runtime.capabilities();
  runtime.current = market();
  await assert.rejects(runtime.lendingRequest("/lending/state"), /session expired/);
  assert.equal(runtime.expired, true);
  assert.equal(runtime.current, null);
  assert.equal(runtime.owner, null);
});

test("Lending routes are gated, and lost responses reuse the original signed request", async () => {
  let commits = 0;
  const { runtime, requests } = session(() => {
    if (++commits === 1) throw Error("Lost response");
    return json({ profile, evmOwner: owner, instance: word, version: 2 });
  });
  await assert.rejects(runtime.lendingRequest("/lending/state"), /unavailable/);
  await runtime.capabilities();
  for (const path of ["/lending/../state", "/lending/receipts/0", "/lending/receipts/12?q", "/actions"])
    await assert.rejects(runtime.lendingRequest(path), /unsupported/);
  await assert.rejects(runtime.lendingRequest("/lending/state", {}), /unexpected/);
  await assert.rejects(runtime.signLending({ ...typed, message: { ...typed.message, origin: "https://elsewhere.test" } }), /identity/);
  const body = { typedData: typed, signature: await runtime.signLending(typed) };
  const result = await runtime.lendingRequest("/lending/actions", body, "review-8");
  assert.equal(result.version, 2);
  assert.deepEqual(requests.map(r => r.path), ["/capabilities", "/lending/actions", "/lending/actions"]);
  for (const r of requests.slice(1)) {
    assert.equal(r.headers["Idempotency-Key"], "review-8");
    assert.equal(r.body, JSON.stringify(body));
  }
});

test("switching account or chain during a signature discards it and closes the session", async () => {
  for (const [field, value, error] of [["owner", "0x" + "b".repeat(40), /account changed/], ["chain", "0x7a69", /chain 1/]]) {
    const { runtime, wallet, requests } = session(() => assert.fail());
    await runtime.capabilities();
    wallet.sign = () => {
      wallet[field] = value;
      return signature;
    };
    await assert.rejects(runtime.signLending(typed), error);
    assert.equal(runtime.expired, true);
    assert.equal(requests.length, 1);
  }
});

test("a lost swap confirmation is looked up by the original key and never submitted twice", async () => {
  for (const found of [true, false]) {
    let posted = false;
    const { runtime, requests } = session(path => {
      if (path === "/state") return json(market(posted ? 2 : 1));
      if (path === "/actions") {
        posted = true;
        return json({ error: "Upstream timeout" }, 504);
      }
      return json({ found, submittedId: found ? 17 : null });
    });
    const result = runtime.execute("swap", {
      owner, agent: word, instance: word, nonce: 1, actionNonce: 1, head: word,
      expiresAt: now() + 60, amount: 10, output: 12500, round: 2,
    });
    if (found) {
      assert.equal((await result).submittedId, 17);
      assert.equal(runtime.current.market.revision, 2);
    } else await assert.rejects(result, /outcome unknown/);
    assert.equal(requests.filter(r => r.method === "POST").length, 1);
    assert.equal(requests[2].path, "/orders/" + requests[1].headers["Idempotency-Key"]);
  }
});

test("late Lending state and stale reviews cannot overwrite a newer vault version", async () => {
  const old = Promise.withResolvers();
  const state = { profile, evmOwner: owner, instance: word };
  let reads = 0;
  const { runtime } = session(() => ++reads === 1 ? old.promise : json({ ...state, version: 2 }));
  await runtime.capabilities();
  const pending = runtime.lendingRequest("/lending/state");
  await runtime.lendingRequest("/lending/state");
  old.resolve(json({ ...state, version: 1 }));
  await assert.rejects(pending, /stale lending state/);
  await assert.rejects(runtime.signLending(typed), /stale lending signature/);
});

test("concurrent confirmations of one reviewed quote use one request key", async () => {
  const seen = new Set();
  const { runtime, requests } = session((path, { headers }) => {
    if (path === "/state") return json(market());
    seen.add(headers["Idempotency-Key"]);
    return json({ ...market(2), submittedId: 17 });
  });
  await runtime.state();
  const quote = {
    owner, agent: word, instance: word, nonce: 1, actionNonce: 1, head: word,
    expiresAt: now() + 60, amount: 10, output: 12500, round: 2,
  };
  await Promise.all([runtime.execute("swap", quote), runtime.execute("swap", quote)]);
  assert.equal(seen.size, 1);
  assert.equal(requests.filter(r => r.path.startsWith("/orders/")).length, 0);
});

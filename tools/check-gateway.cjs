// SPDX-License-Identifier: AGPL-3.0-or-later
// Validate preview-only routing and separation of platform and wallet credentials.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const gateway = require("../api/gateway.js");
const origin = "https://wallet.example";
const upstream = "https://test-engine.example";
const token = "Bearer " + "b".repeat(64);

function request(fields = {}) {
  return {
    method: "POST",
    url: "/api/gateway?route=actions",
    query: { route: "actions" },
    body: { type: "swap" },
    headers: {
      host: "wallet.example",
      origin,
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
      "idempotency-key": "client-submit-1",
      authorization: token,
      cookie: "private-browser-cookie",
      "x-vercel-protection-bypass": "test-only",
      "x-ranvier-relay": "browser-input",
    },
    ...fields,
  };
}

async function send(req) {
  const response = {
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.code = code;
      return this;
    },
    json(value) {
      this.data = value;
    },
  };
  await gateway(req, response);
  assert.match(response.headers["Cache-Control"], /no-store/);
  return response;
}

test("only same-origin wallet calls use the preview engine", async (t) => {
  Object.assign(process.env, {
    VERCEL_ENV: "preview",
    VERCEL_URL: "wallet.example",
    RANVIER_RELAY_KEY: "a".repeat(64),
    RANVIER_RELAY_UPSTREAM: upstream,
  });
  const fetch = t.mock.method(global, "fetch", async () => Response.json({ ok: true }));
  const response = await send(request());
  assert.equal(response.code, 200);
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.equal(url, upstream + "/api/v1/actions");
  assert.equal(init.headers.Authorization, token);
  assert.equal(init.headers["Idempotency-Key"], "client-submit-1");
  assert.equal(init.headers.Origin, origin);
  assert.match(init.headers["X-Ranvier-Relay"], /^v1:\d+:[a-f0-9]{32}:[a-f0-9]{64}$/);
  assert.equal(init.redirect, "error");
  assert(!JSON.stringify(init).includes("private-browser-cookie"));
  assert(!JSON.stringify(init).includes("test-only"));
  const valid = "receipts/2/chain";
  const evidence = await send(request({ method: "GET", url: "/api/v1/" + valid, query: { route: valid } }));
  assert.equal(evidence.code, 200);
  assert.equal(fetch.mock.calls[1].arguments[0], upstream + "/api/v1/" + valid);
  assert.equal(fetch.mock.calls[1].arguments[1].headers.Authorization, token);
  const headers = request().headers;
  for (const [fields, status] of [
    [{ headers: { ...headers, host: "other.example" } }, 403],
    [{ headers: { ...headers, origin: "https://other.example" } }, 403],
    [{ headers: { ...headers, authorization: "" } }, 401],
    [{ headers: { ...headers, "sec-fetch-site": "cross-site" } }, 403],
    [{ method: "GET" }, 404],
    [
      {
        method: "GET",
        url: "/api/v1/" + valid,
        query: { route: valid },
        headers: { ...headers, authorization: "" },
      },
      401,
    ],
    [
      { method: "GET", url: "/api/v1/receipts/2/chain/extra", query: { route: "receipts/2/chain/extra" } },
      404,
    ],
    [{ url: "/api/v1/state", query: { route: "actions" } }, 404],
    [{ url: "/api/gateway?route=rpc", query: { route: "rpc" } }, 404],
    [{ query: { route: ["actions", "agent"] } }, 404],
    [{ body: [{}] }, 400],
    [{ body: { value: "x".repeat(16385) } }, 413],
  ])
    assert.equal((await send(request(fields))).code, status);
  process.env.VERCEL_ENV = "production";
  assert.equal((await send(request())).code, 503);
  assert.equal(fetch.mock.callCount(), 2);
});

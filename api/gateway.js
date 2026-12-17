// SPDX-License-Identifier: AGPL-3.0-or-later
// A deployment-scoped relay for a private test ledger. No arbitrary proxy targets,
// cookies, browser-supplied origin overrides, or persistent wallet credentials.
const { createHash, createHmac, randomBytes } = require("node:crypto");

const posts = new Set([
  "session/challenge",
  "session/login",
  "session/logout",
  "mandates/prepare",
  "mandates",
  "quotes",
  "actions",
  "agent",
]);
const readPath = /^(?:state|receipts\/[1-9][0-9]{0,14}(?:\/chain)?)$/;
const bearer = /^Bearer [a-f0-9]{64}$/;
const requestKey = /^[a-zA-Z0-9_-]{8,100}$/;

function endpoint(req) {
  // Vercel can expose the rewritten URL, including the route capture, to Node.
  const [path, query = ""] = req.url.split("?");
  const route = req.query?.route;
  if (typeof route !== "string" || Object.keys(req.query).length !== 1) return null;
  if (path !== "/api/gateway" && path !== "/api/v1/" + route) return null;
  if (query && query !== "route=" + route && query !== "route=" + encodeURIComponent(route)) return null;
  if (req.method === "GET" ? !readPath.test(route) : req.method !== "POST" || !posts.has(route)) return null;
  return "/api/v1/" + route;
}

function relaySignature(secret, method, path, origin, authorization, idempotency, body) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = randomBytes(16).toString("hex");
  const digest = createHash("sha256").update(body).digest("hex");
  const fields = ["v1", timestamp, nonce, method, path, origin, authorization, idempotency, digest];
  const signature = createHmac("sha256", Buffer.from(secret, "hex")).update(fields.join("\n")).digest("hex");
  return ["v1", timestamp, nonce, signature].join(":");
}

module.exports = async function gateway(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const fail = (status, error) => res.status(status).json({ error });
  const env = process.env;
  const secret = env.RANVIER_RELAY_KEY || "";
  const remote = env.RANVIER_RELAY_UPSTREAM || "";
  if (
    env.VERCEL_ENV !== "preview" ||
    !env.VERCEL_URL ||
    !/^[0-9a-f]{64}$/.test(secret) ||
    !/^https:\/\/[a-z0-9.-]+$/.test(remote)
  )
    return fail(503, "Wallet service is not configured on this deployment.");
  const origin = "https://" + env.VERCEL_URL;
  if (
    req.headers.host !== env.VERCEL_URL ||
    (req.headers.origin && req.headers.origin !== origin) ||
    (req.method !== "GET" && req.headers.origin !== origin) ||
    (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin")
  )
    return fail(403, "Use this deployment’s wallet app.");
  const path = endpoint(req);
  if (!path) return fail(404, "Unknown route");
  const authorization = req.headers.authorization || "";
  const idempotency = req.headers["idempotency-key"] || "";
  if (authorization && !bearer.test(authorization)) return fail(401, "Invalid wallet session");
  if (idempotency && !requestKey.test(idempotency)) return fail(400, "Invalid request key");
  if (!authorization && !["/api/v1/session/challenge", "/api/v1/session/login"].includes(path))
    return fail(401, "Sign in with your wallet");
  let body = "";
  if (req.method === "POST") {
    try {
      const data = req.body;
      if (
        !/^application\/json(?:;|$)/i.test(req.headers["content-type"] || "") ||
        !data ||
        typeof data !== "object" ||
        Array.isArray(data) ||
        Buffer.isBuffer(data)
      )
        return fail(400, "Expected a JSON object");
      body = JSON.stringify(data);
    } catch {
      return fail(400, "Invalid JSON");
    }
    if (Buffer.byteLength(body) > 16384) return fail(413, "Request too large");
  }
  const headers = {
    Accept: "application/json",
    Origin: origin,
    "X-Ranvier-Relay": relaySignature(secret, req.method, path, origin, authorization, idempotency, body),
  };
  if (authorization) headers.Authorization = authorization;
  if (idempotency) headers["Idempotency-Key"] = idempotency;
  if (body) headers["Content-Type"] = "application/json";
  try {
    const upstream = await fetch(remote + path, {
      method: req.method,
      headers,
      body: body || undefined,
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(50000),
    });
    if (!/^application\/json(?:;|$)/i.test(upstream.headers.get("content-type") || ""))
      return fail(503, "Wallet engine is offline. Try again shortly.");
    const json = await upstream.json();
    if (!json || typeof json !== "object" || Array.isArray(json)) return fail(502, "Invalid engine response");
    return res.status(upstream.status).json(json);
  } catch {
    return fail(503, "Wallet engine is offline. Check activity before retrying an order.");
  }
};

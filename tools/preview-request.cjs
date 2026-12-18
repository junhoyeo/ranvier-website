// SPDX-License-Identifier: AGPL-3.0-or-later
// Exercise a protected preview via Vercel CLI. Auth stays with the CLI; signed
// messages and session headers never appear in command lines or diagnostics.
const { mkdtemp, writeFile, readFile, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { execFile } = require("node:child_process");
const run = require("node:util").promisify(execFile);
const assert = require("node:assert/strict");
const deploymentPattern = /^https:\/\/ranvier-network-[a-z0-9]+-junhoyeo\.vercel\.app$/;

async function requestPreview(deployment, { path, method, headers, body }) {
  assert.match(path, /^\/(?:app\/|assets\/|api\/v1\/)[a-zA-Z0-9_./-]*(?:\?wallet)?$/);
  assert(["GET", "POST"].includes(method));
  const root = await mkdtemp(join(tmpdir(), "ranvier-preview-"));
  try {
    const input = [];
    for (const name of ["origin", "content-type", "authorization", "idempotency-key", "sec-fetch-site"]) {
      const value = headers[name];
      if (!value) continue;
      assert(!/[\r\n]/.test(value));
      input.push(name + ": " + value);
    }
    const file = join(root, "headers");
    await writeFile(file, input.join("\n") + "\n", { mode: 0o600 });
    const output = join(root, "data");
    const args = [
      "curl",
      path,
      "--deployment",
      deployment,
      "--",
      "-sS",
      "--max-time",
      "60",
      "-H",
      "@" + file,
      "-o",
      output,
      "-w",
      "%{http_code} %{content_type}",
    ];
    if (method === "POST") {
      const post = join(root, "post");
      await writeFile(post, body, { mode: 0o600 });
      args.push("--data-binary", "@" + post);
    }
    const { stdout } = await run("vercel", args, { timeout: 75000 }).catch(() => {
      throw Error("Preview request failed: " + path);
    });
    const [status, ...contentType] = stdout.trim().split(" ");
    assert.match(status, /^\d{3}$/);
    return {
      status: Number(status),
      headers: { "content-type": contentType.join(" ") },
      body: await readFile(output),
    };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

function createPreviewFetcher(deployment, concurrency = 4) {
  assert.match(deployment, deploymentPattern);
  const assets = new Map();
  const waiting = [];
  let active = 0;
  async function fetchOne(request) {
    if (active >= concurrency) await new Promise((resolve) => waiting.push(resolve));
    active++;
    try {
      return await requestPreview(deployment, request);
    } finally {
      active--;
      waiting.shift()?.();
    }
  }
  return (request) => {
    if (request.path.startsWith("/api/")) return fetchOne(request);
    if (!assets.has(request.path)) assets.set(request.path, fetchOne(request));
    return assets.get(request.path);
  };
}

module.exports = { createPreviewFetcher, deploymentPattern };

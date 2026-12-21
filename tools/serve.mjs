// SPDX-License-Identifier: AGPL-3.0-or-later
// Preview the Next static export with the same redirects and headers as Vercel.
import { createReadStream, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function within(base, pathname) {
  const decoded = decodeURIComponent(pathname);
  if (decoded.split("/").some((part) => part.startsWith("."))) return null;
  const path = normalize(join(base, decoded));
  if (path !== base && !path.startsWith(base + sep)) return null;
  return path;
}

export function createSiteServer() {
  const out = join(root, "out");
  return createServer((request, response) => {
    const config = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
    const url = new URL(request.url, "http://localhost");
    const redirect = config.redirects.find((rule) => rule.source === url.pathname);
    if (redirect) {
      response.writeHead(redirect.permanent ? 308 : 307, { Location: redirect.destination });
      response.end();
      return;
    }
    let path = within(out, url.pathname);
    try {
      if (!path) throw new Error("outside the served folder");
      if (statSync(path).isDirectory()) path = join(path, "index.html");
      statSync(path);
    } catch {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found");
      return;
    }
    for (const rule of config.headers)
      for (const { key, value } of rule.headers) response.setHeader(key, value);
    response.writeHead(200, {
      "Content-Type": TYPES[extname(path)] ?? "application/octet-stream",
      "Cache-Control": "no-store",
    });
    createReadStream(path).pipe(response);
  });
}

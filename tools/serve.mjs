// SPDX-License-Identifier: AGPL-3.0-or-later
// Static server shared by dev.mjs and check-site.cjs. It applies the redirects and headers in vercel.json
// the way Vercel does: a matching redirect answers first, and the custom headers go on file responses.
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

// live: serve site/ as it is on disk, with styles.css from the Tailwind watcher in public/ and the deck PDF
// from the repository root, so edits show on reload. Otherwise serve public/, the exact Vercel output.
export function createSiteServer({ live }) {
  const site = join(root, "site");
  const out = join(root, "public");
  return createServer((request, response) => {
    const config = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
    const url = new URL(request.url, "http://localhost");
    const redirect = config.redirects.find((rule) => rule.source === url.pathname);
    if (redirect) {
      response.writeHead(redirect.permanent ? 308 : 307, { Location: redirect.destination });
      response.end();
      return;
    }
    let path;
    if (!live) path = within(out, url.pathname);
    else if (url.pathname === "/styles.css" || url.pathname === "/network/styles.css")
      path = join(out, url.pathname.slice(1));
    else if (/^\/Ranvier_Track1_Deck_draft_v\d+\.pdf$/.test(url.pathname))
      path = join(root, url.pathname.slice(1));
    else path = within(site, url.pathname);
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

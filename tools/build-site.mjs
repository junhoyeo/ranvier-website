// SPDX-License-Identifier: AGPL-3.0-or-later
// Prepare only the public assets used by Next. Each page and its client
// components are built by the App Router, not copied as standalone HTML.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import "./wallet-api.mjs";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const assets = join(root, "public");
const site = join(root, "site");
export const styles = [
  ["src/input.css", "public/styles.css"],
  ["src/network.css", "public/network/styles.css"],
];

// The independently pinned verifier still runs in its own ES module worker.
// The other dashboard modules are bundled by Next and never copied here.
const standalone = new Set([
  "verify-worker.js", "finality.js", "contract-code.js", "runtime.js", "sample.js",
  "reserve.js", "reserve-code.js", "reserve-code-pins.js",
]);
export function copyAssets() {
  cpSync(join(site, "app"), join(assets, "app"), {
    recursive: true,
    filter: (path, dest) => !basename(path).startsWith(".") &&
      (basename(dest) === "app" || basename(dest) === "chain" || /\.(?:css|json|wasm)$/.test(path) || standalone.has(basename(path))),
  });
  cpSync(join(site, "assets"), join(assets, "assets"), {
    recursive: true, filter: path => !basename(path).startsWith("."),
  });
}

export function prepare() {
  const config = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
  const deck = config.redirects.find(rule => rule.source === "/checkpoint1").destination.slice(1);
  const decks = readdirSync(root).filter(name => /^Ranvier_Track1_Deck_draft_v\d+\.pdf$/.test(name));
  if (!decks.includes(deck) || !existsSync(join(root, deck))) throw Error("Missing /checkpoint1 deck PDF");
  rmSync(assets, { recursive: true, force: true });
  mkdirSync(join(assets, "network"), { recursive: true });
  copyAssets();
  for (const file of decks) cpSync(join(root, file), join(assets, file));
  for (const [input, output] of styles)
    execFileSync(join(root, "node_modules/.bin/tailwindcss"), ["-i", input, "-o", output, "--minify"], {
      cwd: root, stdio: "inherit",
    });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) prepare();

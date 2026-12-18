// SPDX-License-Identifier: AGPL-3.0-or-later
// Build the Vercel output in public/: the landing page, Autopilot, local assets, and the
// versioned deck PDFs, with the current one named in vercel.json. Nothing else in the repository is copied, so nothing else is served.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public");
const site = join(root, "site");

const config = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
const deck = config.redirects
  .find((redirect) => redirect.source === "/checkpoint1")
  .destination.replace(/^\//, "");
if (!/^Ranvier_Track1_Deck_draft_v\d+\.pdf$/.test(deck) || !existsSync(join(root, deck))) {
  throw new Error(`The /checkpoint1 redirect points at ${deck}, which is not a deck PDF in the repository`);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(site, "index.html"), join(out, "index.html"));
cpSync(join(site, "classic"), join(out, "classic"), { recursive: true });
cpSync(join(site, "app.js"), join(out, "app.js"));
cpSync(join(site, "app"), join(out, "app"), { recursive: true });
cpSync(join(site, "network"), join(out, "network"), { recursive: true });
const walletRelay = process.env.RANVIER_WALLET_RELAY;
const walletApi = process.env.RANVIER_WALLET_API;
if (process.env.VERCEL_ENV === "production" && (walletRelay || walletApi))
  throw Error("The public demo requires a local trading engine");
if (walletRelay && walletRelay !== "1") throw Error("RANVIER_WALLET_RELAY must be exactly 1 when enabled");
if (walletRelay && walletApi)
  throw Error("RANVIER_WALLET_RELAY and RANVIER_WALLET_API are mutually exclusive");
if (walletRelay || walletApi) {
  let gateway = "self";
  if (walletApi) {
    const url = new URL(walletApi);
    if (url.origin !== walletApi || url.protocol !== "https:")
      throw Error("RANVIER_WALLET_API must be a canonical HTTPS origin");
    gateway = url.origin;
  }
  const entry = join(out, "app", "index.html");
  const html = readFileSync(entry, "utf8");
  if (!html.includes('name="ranvier-wallet-api" content="http://127.0.0.1:29815"'))
    throw Error("Autopilot wallet gateway metadata is missing its build placeholder");
  writeFileSync(
    entry,
    html.replace(
      'name="ranvier-wallet-api" content="http://127.0.0.1:29815"',
      `name="ranvier-wallet-api" content="${gateway}"`,
    ),
  );
}
cpSync(join(site, "assets"), join(out, "assets"), {
  recursive: true,
  filter: (path) => !path.endsWith(".DS_Store"),
});
const decks = readdirSync(root).filter((name) => /^Ranvier_Track1_Deck_draft_v\d+\.pdf$/.test(name));
for (const name of decks) cpSync(join(root, name), join(out, name));
for (const [input, output] of [
  ["src/input.css", "public/styles.css"],
  ["src/network.css", "public/network/styles.css"],
]) {
  execFileSync(join(root, "node_modules", ".bin", "tailwindcss"), ["-i", input, "-o", output, "--minify"], {
    cwd: root,
    stdio: "inherit",
  });
}
console.log(
  `public/ holds the Network homepage, /classic/, /app/ and ${decks.length} deck PDFs; /checkpoint1 selects ${deck}`,
);

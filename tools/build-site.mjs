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
cpSync(join(site, "app.js"), join(out, "app.js"));
cpSync(join(site, "app"), join(out, "app"), { recursive: true });
if (process.env.RANVIER_WALLET_API) {
  const gateway = new URL(process.env.RANVIER_WALLET_API);
  if (gateway.origin !== process.env.RANVIER_WALLET_API || gateway.protocol !== "https:")
    throw Error("RANVIER_WALLET_API must be a canonical HTTPS origin");
  const entry = join(out,"app","index.html");
  writeFileSync(entry,readFileSync(entry,"utf8").replace("http://127.0.0.1:29815",gateway.origin));
}
cpSync(join(site, "assets"), join(out, "assets"), {
  recursive: true,
  filter: (path) => !path.endsWith(".DS_Store"),
});
const decks = readdirSync(root).filter((name) => /^Ranvier_Track1_Deck_draft_v\d+\.pdf$/.test(name));
for (const name of decks) cpSync(join(root, name), join(out, name));
execFileSync(
  join(root, "node_modules", ".bin", "tailwindcss"),
  ["-i", "src/input.css", "-o", "public/styles.css", "--minify"],
  {
    cwd: root,
    stdio: "inherit",
  },
);
console.log(`public/ holds the landing page, Autopilot and ${decks.length} deck PDFs; /checkpoint1 selects ${deck}`);

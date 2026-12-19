// SPDX-License-Identifier: AGPL-3.0-or-later
// Next owns all routes. Keep the two isolated Tailwind builds and the pinned
// browser verifier available at their existing public URLs during development.
import { spawn } from "node:child_process";
import { watch } from "node:fs";
import { join } from "node:path";
import { copyAssets, prepare, root, styles } from "./build-site.mjs";

prepare();
const args = process.argv.slice(2);
if (!args.includes("--port") && !args.includes("-p")) args.push("--port", "4321");
const children = [];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  watcher.close();
  for (const child of children) child.kill("SIGTERM");
}
function run(command, flags) {
  const child = spawn(join(root, "node_modules/.bin", command), flags, { cwd: root, stdio: "inherit" });
  children.push(child);
  child.once("error", error => { console.error(error.message); stop(1); });
  child.once("exit", code => stop(code ?? 1));
}

const watcher = watch(join(root, "site"), { recursive: true }, (_, file) => {
  // Next handles changes to the application modules via Fast Refresh.
  if (file && !file.endsWith(".html")) copyAssets();
});
for (const [input, output] of styles)
  run("tailwindcss", ["-i", input, "-o", output, "--watch=always"]);
run("next", ["dev", "--hostname", "127.0.0.1", ...args]);
process.once("SIGINT", () => stop());
process.once("SIGTERM", () => stop());

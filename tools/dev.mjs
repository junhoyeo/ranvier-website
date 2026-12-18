// SPDX-License-Identifier: AGPL-3.0-or-later
// Local preview. Serves site/ as it is on disk, keeps public/styles.css rebuilding with the Tailwind watcher,
// and applies the redirect and headers from vercel.json. Reload the page to see an edit.
// Usage: npm run dev [-- --port 4321]
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createSiteServer, root } from "./serve.mjs";

const portFlag = process.argv.indexOf("--port");
const port = portFlag > -1 ? Number(process.argv[portFlag + 1]) : 4321;

mkdirSync(join(root, "public", "network"), { recursive: true });
const watchers = [
  ["src/input.css", "public/styles.css"],
  ["src/network.css", "public/network/styles.css"],
].map(([input, output]) => {
  const watcher = spawn(join(root, "node_modules", ".bin", "tailwindcss"), ["-i", input, "-o", output, "--watch=always"], {
    cwd: root,
    stdio: ["ignore", "inherit", "inherit"],
  });
  watcher.on("exit", (code) => {
    console.error(`The Tailwind watcher for ${input} exited with code ${code}`);
    process.exit(code ?? 1);
  });
  return watcher;
});

const server = createSiteServer({ live: true });
server.listen(port, "127.0.0.1", () => console.log(`Serving site/ at http://localhost:${port}`));
const stop = () => {
  for (const watcher of watchers) {
    watcher.removeAllListeners("exit");
    watcher.kill();
  }
  server.close(() => process.exit(0));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

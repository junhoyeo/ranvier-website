// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

// Vercel applies these rules to the static export. Mirror them in next dev.
const { redirects, headers } = JSON.parse(readFileSync(new URL("./vercel.json", import.meta.url), "utf8"));

/** @returns {import("next").NextConfig} */
export default function config(phase) {
  const dev = phase === PHASE_DEVELOPMENT_SERVER;
  return {
    ...(dev ? {
      skipTrailingSlashRedirect: true,
      redirects: () => redirects,
      headers: () => headers,
    } : { output: "export" }),
    trailingSlash: true,
    devIndicators: false,
    agentRules: false,
    experimental: { agentUpgrade: false },
    turbopack: { root: fileURLToPath(new URL(".", import.meta.url)) },
  };
}

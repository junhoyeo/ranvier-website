// SPDX-License-Identifier: AGPL-3.0-or-later
// This value is public. Only a dedicated preview may override the local engine.
function gateway() {
  const { RANVIER_WALLET_RELAY: relay, RANVIER_WALLET_API: api, VERCEL_ENV } = process.env;
  if (VERCEL_ENV === "production" && (relay || api))
    throw Error("The public demo requires a local trading engine");
  if (relay && relay !== "1") throw Error("RANVIER_WALLET_RELAY must be exactly 1 when enabled");
  if (relay && api) throw Error("RANVIER_WALLET_RELAY and RANVIER_WALLET_API are mutually exclusive");
  if (relay) return "self";
  if (!api) return "http://127.0.0.1:29815";
  const url = new URL(api);
  if (url.origin !== api || url.protocol !== "https:") throw Error("RANVIER_WALLET_API must be a canonical HTTPS origin");
  return url.origin;
}

export const walletApi = gateway();

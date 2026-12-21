// SPDX-License-Identifier: AGPL-3.0-or-later
// Only the dedicated, same-origin test-credit service supplies this marker.
// The regular website and local development retain their loopback-only Native Market.
export const testMarket = globalThis.location?.protocol === "https:" &&
  globalThis.document?.querySelector('meta[name="ranvier-test-market"]')?.content === "self";

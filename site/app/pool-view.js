// SPDX-License-Identifier: AGPL-3.0-or-later
// The dashboard and React share one route, independently of the wallet profile.
let render;
export function registerPoolView(present) {
  render = present;
  return () => { if (render === present) render = null; };
}
export function showPoolView(options) {
  render?.(options);
}

export function poolRoute() {
  const params = new URL(location.href).searchParams;
  const pool = params.get("pool");
  const action = params.get("lp");
  const receiptId = params.get("receipt");
  if (pool !== "lp") return { selected: "protected", swap: pool !== "protected" };
  if (action === "receipt" && /^[1-9]\d{0,14}$/.test(receiptId)) return { selected: pool, action, receiptId };
  return { selected: pool, action: ["add", "positions", "swap"].includes(action) ? action : null };
}

export function poolUrl(selected, action, receiptId) {
  const url = new URL(location.href);
  url.hash = "";
  url.searchParams.set("tab", "clmm");
  for (const key of ["pool", "lp", "receipt"]) url.searchParams.delete(key);
  if (selected) url.searchParams.set("pool", selected);
  if (action) url.searchParams.set("lp", action);
  if (action === "receipt") url.searchParams.set("receipt", receiptId);
  return url;
}

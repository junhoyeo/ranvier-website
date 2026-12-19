// SPDX-License-Identifier: AGPL-3.0-or-later

// The simulator only evaluates a local example. Each attempt stops at the first failed vault check.
export const attempts = {
  buy: { amount: 80, label: "swap 80 tUSDC → tBTC", action: "Buy tBTC for 80 tUSDC" },
  big: { amount: 250, label: "swap 250 tUSDC → tBTC", action: "Buy tBTC for 250 tUSDC" },
  slip: { amount: 80, slippage: 3, label: "swap 80 tUSDC, 3% slip", action: "Accept 3% slippage" },
  drain: { amount: 80, outbound: true, label: "send 80 tUSDC → agent", action: "Send funds to its own wallet" },
};

const format = (value) => value.toLocaleString("en-US", { maximumFractionDigits: 2 });

export function evaluateMandate(terms) {
  const attempt = attempts[terms.attempt];
  const budget = Number(terms.budget);
  const cap = Number(terms.cap);
  const maxSlip = Number(terms.slippage);
  const slip = attempt.slippage ?? Math.min(maxSlip, 0.3);
  const amount = format(attempt.amount);
  const checks = [
    ["mandate", `signed, ${Number(terms.hours)}h`, true],
    ["destination", attempt.outbound ? "outside vault" : "vault only", !attempt.outbound, "E_OUTBOUND_TRANSFER"],
    ["order size", `${amount} ≤ ${format(cap)}`, attempt.amount <= cap, "E_TRADE_CAP"],
    ["budget left", `${amount} ≤ ${format(budget)}`, attempt.amount <= budget, "E_BUDGET_EXHAUSTED"],
    ["slippage", `${format(slip)}% ≤ ${format(maxSlip)}%`, slip <= maxSlip, "E_SLIPPAGE"],
  ];
  const failed = checks.findIndex(([, , passed]) => !passed);
  const code = failed < 0 ? "OK" : checks[failed][3];

  const messages = {
    OK: ["Within your limit", "The vault accepts the order and records the swap."],
    E_TRADE_CAP: ["Order blocked", `The order is ${format(attempt.amount - cap)} tUSDC over your limit per trade. No funds moved.`],
    E_BUDGET_EXHAUSTED: ["Order blocked", "The order is larger than the budget you signed. No funds moved."],
    E_SLIPPAGE: ["Order blocked", "The minimum output is below your signed slippage limit. No funds moved."],
    E_OUTBOUND_TRANSFER: ["Transfer blocked", "External transfers are disabled. The agent can trade but cannot send funds out."],
  };
  const [title, detail] = messages[code];
  return {
    label: attempt.label,
    checks: failed < 0 ? checks : checks.slice(0, failed + 1),
    code,
    title,
    detail,
  };
}

export function formatLog({ label, checks, code }, wide) {
  const keyWidth = wide ? 15 : 13;
  const lines = [`> ${label}`, ""];
  for (const [name, value, passed] of checks) {
    // Narrow screens fold the pass/fail column into the value.
    const result = wide ? value.padEnd(21) + (passed ? "pass" : "FAIL") : (passed ? value : "FAIL " + value);
    lines.push(name.padEnd(keyWidth) + result);
  }
  lines.push("");
  lines.push(code === "OK" ? "status".padEnd(keyWidth) + "committed" : "abort".padEnd(keyWidth) + code);
  lines.push("balance".padEnd(keyWidth) + (code === "OK" ? "updated" : "unchanged"));
  return lines.join("\n");
}

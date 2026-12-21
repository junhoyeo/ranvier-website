// SPDX-License-Identifier: AGPL-3.0-or-later
const day = seconds => Math.floor(seconds / 86400);
const fmt = value => value.toLocaleString("en-US", { maximumFractionDigits: 8 });

// Estimate from the wallet snapshot. Only exporting allocates rows, bounded by
// the native mandate maximum (20,000 tUSDC) and the 1 tUSDC order minimum.
export function projectNativeBuys(s, { order, interval, target, now }, includeCsv = false) {
  const budget = s.budget - s.used, funds = Math.floor(s.usdc / 1e6);
  const price = s.market.price;
  let currentDay = day(s.dayStartsAt ?? now), daily = s.daily - s.dayUsed;
  if (day(now) > currentDay) daily = s.daily;
  if (!s.enabled || s.budget > 20_000 || !s.market.priceValid || !Number.isSafeInteger(price) || price < 1 ||
      Math.min(budget, funds, daily) < 1) return { error: "unavailable" };
  if (!Number.isSafeInteger(order) || order < 1 || order > s.cap) return { error: "order" };
  if (!Number.isSafeInteger(interval) || interval < 5 || interval > 86400) return { error: "interval" };
  if (target !== null && (!Number.isSafeInteger(target) || target <= s.btc)) return { error: "target" };

  const lines = includeCsv ? [
    "order,planned_time_utc,pay_tUSDC,estimated_tBTC,remaining_budget_tUSDC,estimated_balance_tBTC,reference_price_tUSDC_per_tBTC",
  ] : null;
  const first = now + interval;
  let count = 0, spend = 0, balance = s.btc, finalOrder = 0, reason = "expiry";
  for (let due = first; due < s.expiresAt; due += interval) {
    if (day(due) > currentDay) {
      daily = s.daily;
      currentDay = day(due);
    }
    const amount = Math.min(order, budget - spend, funds - spend, daily);
    const output = Math.floor(amount * 1e8 / price);
    balance += output;
    spend += amount;
    daily -= amount;
    count++;
    finalOrder = amount;
    lines?.push([count, new Date(due * 1000).toISOString(), amount, (output / 1e8).toFixed(8),
      budget - spend, (balance / 1e8).toFixed(8), price].join(","));

    // Native execution stops as soon as a limit is exhausted. It does not
    // wait until tomorrow, or shrink a buy to avoid overshooting the target.
    if (target !== null && balance >= target) reason = "target";
    else if (spend === budget) reason = "budget";
    else if (spend === funds) reason = "funds";
    else if (!daily) reason = "daily";
    else continue;
    break;
  }
  if (!count) return { error: "expiry" };
  return { count, spend, balance, finalOrder, first, last: first + (count - 1) * interval,
    reason, csv: lines?.join("\r\n") };
}

export function attachPlan(form, s, ko) {
  const L = (en, kr) => ko ? kr : en;
  const time = new Intl.DateTimeFormat(ko ? "ko-KR" : "en-US", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit",
  });
  const limits = form.querySelector("dl"), start = form.querySelector('[type="submit"]');
  limits.insertAdjacentHTML("beforebegin",
    `<details class="market-details"><summary>${L("Mandate limits", "위임 한도")}</summary></details>`);
  limits.previousElementSibling.append(limits);
  start.insertAdjacentHTML("beforebegin", `
    <div id="projection" aria-live="polite"></div>
    <div class="warning" id="schedule-error" role="alert"></div>
    <div class="sheet-actions">
      <button type="button" class="button secondary" id="export-plan">${L("Download plan CSV", "계획 CSV 저장")}</button>
    </div>`);
  const projection = form.querySelector("#projection"), message = form.querySelector("#schedule-error");
  const download = form.querySelector("#export-plan");
  download.before(start);

  function preview(includeCsv = false) {
    const { order, delay, target } = form.elements;
    const value = target.value.trim();
    const plan = projectNativeBuys(s, {
      order: order.validity.valid ? order.valueAsNumber : NaN,
      interval: delay.valueAsNumber,
      target: !value ? null : /^(?:\d+\.?\d{0,8}|\.\d{1,8})$/.test(value) ? Math.round(Number(value) * 1e8) : NaN,
      now: Math.floor(Date.now() / 1000),
    }, includeCsv);
    start.disabled = download.disabled = Boolean(plan.error);
    if (plan.error) {
      projection.replaceChildren();
      message.textContent = {
        order: L(`Enter a whole amount from 1 to ${order.max} tUSDC.`, `1~${order.max} tUSDC 사이의 정수를 입력하세요.`),
        interval: L("Enter a whole interval from 5 to 86,400 seconds.", "5~86,400초 사이의 정수를 입력하세요."),
        target: L("Set a target above your balance, with up to 8 decimal places.", "현재 잔액보다 큰 목표를 소수점 8자리까지 입력하세요."),
        expiry: L("Shorten the interval so a buy fits before expiry.", "만료 전에 매수할 수 있도록 간격을 줄이세요."),
        unavailable: L("Check your balance, limits and market price.", "잔액, 한도와 시장 가격을 확인하세요."),
      }[plan.error];
      return;
    }
    const reason = {
      target: L("Target reached", "목표 달성"), budget: L("Budget spent", "예산 소진"),
      funds: L("Insufficient tUSDC", "tUSDC 잔액 부족"), daily: L("Daily limit reached", "일일 한도 도달"),
      expiry: L("Mandate expires", "위임 만료"),
    }[plan.reason];
    const rows = [
      [L("Planned buys", "예정 횟수"), fmt(plan.count)],
      [L("Total spend", "총 지출"), fmt(plan.spend) + " tUSDC"],
      [L("Final order", "마지막 주문"), fmt(plan.finalOrder) + " tUSDC"],
      [L("Projected balance", "예상 보유량"), fmt(plan.balance / 1e8) + " tBTC"],
      [L("First buy", "첫 매수"), time.format(plan.first * 1000)],
      [L("Last buy", "마지막 매수"), time.format(plan.last * 1000)],
      [L("Stops when", "종료 조건"), reason],
    ];
    const price = fmt(s.market.price);
    projection.innerHTML = `<dl>${rows.map(([label, v]) => `<div><dt>${label}</dt><dd>${v}</dd></div>`).join("")}</dl>
      <p>${L(`Estimate at ${price} tUSDC per tBTC before fees and slippage. Actual fills and timing may vary.`,
        `1 tBTC당 ${price} tUSDC 기준으로 수수료와 슬리피지를 제외한 예상치입니다. 실제 체결 수량과 시점은 달라질 수 있습니다.`)}</p>`;
    message.textContent = value && plan.reason !== "target"
      ? L("This plan stops before reaching your target.", "목표 보유량에 도달하기 전에 계획이 종료됩니다.") : "";
    return plan;
  }
  form.addEventListener("input", () => preview());
  download.addEventListener("click", event => {
    event.stopPropagation();
    const plan = preview(true);
    if (!plan) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([plan.csv], { type: "text/csv;charset=utf-8" }));
    link.download = "ranvier-plan.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  });
  preview();
}

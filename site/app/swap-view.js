// SPDX-License-Identifier: AGPL-3.0-or-later
// One swap card for the demo, the wallet vault, Native Market and the CLMM tab.
// Presentation only: callers supply quotes and handle every data-action.
import { icon } from "./icons.js";
import { btcUnits } from "./plan.js";

const quantity = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 });
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const amountText = (n) => quantity.format(n);
export const usdText = (n) => usd.format(n);
const escape = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const TOKENS = { usdc: ["coin", "tUSDC"], btc: ["btc", "tBTC"] };
const token = (name) => `<span class="swap-token">${icon(TOKENS[name][0])}<b>${TOKENS[name][1]}</b></span>`;

export const SHARES = [25, 50, 75, 100];
export const shareOf = (maximum, share) => (maximum < 1 ? "" : String(Math.max(1, Math.floor((maximum * share) / 100))));

function side(name, { label, aside = "", main, value = "", balance = "" }) {
  return `<div class="swap-field" data-side="${name}">
    <div class="swap-row">${label}<span class="swap-aside">${aside}</span></div>
    <div class="swap-row swap-main">${main} ${token(name)}</div>
    <div class="swap-row swap-sub"><span data-value="${name}" class="sensitive">${value}</span>${balance}</div>
  </div>`;
}

/** Two stacked token fields. Every value in `pay` and `receive` is trusted markup. */
export const swapStack = (pay, receive) => `<div class="swap-stack">${side("usdc", pay)}
  <span class="swap-arrow" aria-hidden="true">${icon("arrow-down")}</span>${side("btc", receive)}</div>`;

export const swapRows = (list) => `<dl class="swap-details">${list
  .map(([name, value]) => `<div><dt>${escape(name)}</dt><dd>${escape(value)}</dd></div>`).join("")}</dl>`;

/** How far a quote sits from the reference price, fee included. */
export function priceGap(amount, output, price) {
  const gap = (output * price / amount - 1) * 100;
  return `${gap > 0 ? "+" : ""}${(Math.abs(gap) < .005 ? 0 : gap).toFixed(2)}%`;
}

/** Say what a rejected quote means; other messages pass through unchanged. */
export const quoteError = (message, L) => (/E_POOL_PRICE/.test(message)
  ? L("The pool price is outside your slippage limit. Try a smaller amount or wait for the price to update.", "풀 가격이 슬리피지 한도를 벗어났습니다. 금액을 줄이거나 가격이 갱신될 때까지 기다리세요.")
  : message);

export function swapForm({ L, maximum, amount, price, balance, received, rows, note = "" }) {
  const start = maximum < 1 ? "" : Math.min(amount ?? maximum, maximum);
  return `<form id="swap-order" class="swap-card" novalidate>
    ${swapStack({
      label: `<label for="swap-amount">${L("You pay", "지불")}</label>`,
      aside: SHARES.map((share) => `<button type="button" class="swap-chip" data-share="${share}">${share === 100 ? L("Max", "최대") : share + "%"}</button>`).join(""),
      main: `<input id="swap-amount" type="number" name="amount" inputmode="numeric" autocomplete="off" placeholder="0"
        required min="1" max="${maximum}" step="1" value="${start}" aria-describedby="swap-hint">`,
      balance: `<span>${L("Balance", "잔액")} <span class="sensitive">${amountText(balance)}</span></span>`,
    }, {
      label: `<span>${L("You receive (estimate)", "예상 수령량")}</span>`,
      main: '<output class="swap-number" for="swap-amount" data-estimate>0</output>',
      balance: `<span>${L("Balance", "잔액")} <span class="sensitive">${amountText(received)}</span></span>`,
    })}
    <p id="swap-hint" class="swap-hint" role="status"></p>
    <button class="button primary swap-cta" type="submit"></button>
    ${swapRows([[L("Reference price", "기준 가격"), `1 tBTC = ${amountText(price)} tUSDC`], ...rows])}
    ${note ? `<p class="swap-note">${note}</p>` : ""}
  </form>`;
}

export function bindSwapForm(form, { L, maximum, price }) {
  const input = form.elements.amount;
  const submit = form.querySelector(".swap-cta");
  const hint = form.querySelector(".swap-hint");
  const update = () => {
    const amount = input.valueAsNumber;
    const entered = amount > 0;
    const whole = Number.isSafeInteger(amount);
    const over = entered && amount > maximum;
    const problem = !entered ? "" : over
      ? L(`You can swap up to ${amountText(maximum)} tUSDC right now.`, `지금은 최대 ${amountText(maximum)} tUSDC까지 스왑할 수 있습니다.`)
      : whole ? "" : L("Enter a whole tUSDC amount.", "tUSDC 금액을 정수로 입력하세요.");
    form.querySelector("[data-estimate]").textContent = entered ? amountText(btcUnits(amount, price) / 1e8) : "0";
    form.querySelector("[data-estimate]").classList.toggle("empty", !entered);
    for (const name of ["usdc", "btc"])
      form.querySelector(`[data-value="${name}"]`).textContent = usdText(entered ? amount : 0);
    for (const chip of form.querySelectorAll("[data-share]")) {
      chip.disabled = maximum < 1;
      chip.setAttribute("aria-pressed", String(entered && input.value === shareOf(maximum, Number(chip.dataset.share))));
    }
    input.setAttribute("aria-invalid", String(Boolean(problem)));
    hint.textContent = problem;
    submit.disabled = !entered || Boolean(problem);
    submit.textContent = maximum < 1 ? L("No limit left", "남은 한도 없음")
      : entered ? L("Review swap", "스왑 검토") : L("Enter an amount", "금액을 입력하세요");
  };
  form.addEventListener("input", update);
  form.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-share]");
    if (!chip) return;
    input.value = shareOf(maximum, Number(chip.dataset.share));
    update();
  });
  update();
  // Do not raise the on-screen keyboard over the card on touch devices.
  if (!matchMedia("(pointer: fine)").matches) return;
  input.focus({ preventScroll: true });
  input.select();
}

export function swapReview({ L, paid, received, price, rows, note, expiresAt }) {
  const main = (n) => `<strong class="swap-number">${amountText(n)}</strong>`;
  return `<div class="swap-card swap-review">
    ${swapStack(
      { label: `<span>${L("You pay", "지불")}</span>`, main: main(paid), value: usdText(paid) },
      { label: `<span>${L("You receive", "수령")}</span>`, main: main(received), value: usdText(received * price) },
    )}
    ${swapRows(rows)}
    <div class="swap-clock" data-expires="${Number(expiresAt)}"><span></span><i></i></div>
    <p class="swap-note">${note}</p>
    <div class="sheet-actions">
      <button type="button" class="button primary swap-cta" data-action="confirmSwap">${L("Confirm swap", "스왑 확정")}</button>
      <button type="button" class="text-button" data-action="reviseSwap">${L("Change amount", "수량 수정")}</button>
    </div>
  </div>`;
}

function askForQuote(root, L) {
  const cta = root.querySelector(".swap-cta");
  cta.disabled = false;
  cta.removeAttribute("aria-busy");
  cta.dataset.action = "refreshSwap";
  cta.textContent = L("Get a new quote", "새 견적 받기");
}

/** Count down to expiry, then offer a new quote in place of the stale one. */
export function bindSwapReview(root, L) {
  const clock = root.querySelector(".swap-clock");
  const end = Number(clock.dataset.expires) * 1000;
  const total = Math.max(1000, end - Date.now());
  const tick = () => {
    if (!clock.isConnected || root.querySelector(".swap-cta").dataset.action !== "confirmSwap") return clearInterval(timer);
    if (root.querySelector(".swap-cta").hasAttribute("aria-busy")) return;
    const left = Math.max(0, end - Date.now());
    clock.style.setProperty("--left", left / total);
    clock.firstElementChild.textContent = left
      ? L(`Quote valid for ${Math.ceil(left / 1000)}s`, `견적 유효 시간 ${Math.ceil(left / 1000)}초`)
      : L("Quote expired", "견적 만료");
    if (left) return;
    clearInterval(timer);
    askForQuote(root, L);
  };
  const timer = setInterval(tick, 250);
  tick();
  root.querySelector(".swap-cta").focus({ preventScroll: true });
}

export function swapPending(root, L) {
  const cta = root.querySelector('.swap-review [data-action="confirmSwap"]');
  if (!cta) return;
  cta.disabled = true;
  cta.setAttribute("aria-busy", "true");
  cta.innerHTML = `<span class="swap-spinner"></span>${L("Swapping...", "스왑 실행 중...")}`;
}

/** After a rejected order, the old quote cannot be submitted again. */
export function swapFailed(root, L) {
  const review = root.querySelector(".swap-review");
  if (review?.querySelector('.swap-cta[aria-busy="true"]')) askForQuote(review, L);
}

const waves = Array.from({ length: 26 }, (_, i) => {
  const y = i * 9 - 16, lift = Math.sin(i / 4) * 34;
  return `<path d="M-4 ${y} C120 ${y} 150 ${y + lift} 230 ${y - 14} S360 ${y - 52 + lift} 464 ${y - 18}"/>`;
}).join("");

/** Pass `again` only where a swap form is not already on the page behind the dialog. */
export function swapDone({ L, id, paid, received, rows, again = "" }) {
  return `<div class="swap-card swap-done">
    <div class="swap-hero">
      <svg class="swap-waves" viewBox="0 0 460 200" preserveAspectRatio="none" aria-hidden="true">${waves}</svg>
      <div class="swap-path" aria-hidden="true">${icon("coin")}<i></i>
        <svg class="swap-check" viewBox="0 0 52 52"><circle cx="26" cy="26" r="24"/><path d="m16 27 7 7 14-15"/></svg>
        <i></i>${icon("btc")}</div>
      <p>${L("You received", "수령한 금액")}</p>
      <strong class="sensitive">${amountText(received)} <span>tBTC</span></strong>
      <p class="sensitive">${L(`for ${amountText(paid)} tUSDC`, `${amountText(paid)} tUSDC 지불`)}</p>
    </div>
    ${swapRows(rows)}
    <div class="sheet-actions">
      <button type="button" class="button primary swap-cta" data-action="close">${L("Done", "완료")}</button>
      <button type="button" class="button secondary" data-action="receipt:${Number(id)}">${icon("receipt")}${L("View receipt", "영수증 보기")}</button>
      ${again ? `<button type="button" class="button secondary" data-action="${again}">${icon("swap")}${L("Swap again", "다시 스왑")}</button>` : ""}
    </div>
  </div>`;
}

// SPDX-License-Identifier: AGPL-3.0-or-later
// Only NativeRuntime supplies quotes and executes swaps.
import { icon } from "./icons.js";
import { btcUnits } from "./plan.js";
import { amountText, priceGap, quoteError, SHARES, shareOf, swapStack, usdText } from "./swap-view.js";
import { swapSummary } from "./workspace.js";

const views = new WeakMap();
const number = (value, digits = 0) => Number(value).toLocaleString("en-US", { maximumFractionDigits: digits });
const btc = (value) => `${number(value / 1e8, 8)} tBTC`;
const usdc = (value) => `${number(value / 1e6, 6)} tUSDC`;
const now = () => Date.now() / 1000;
const active = (s) => s.enabled && s.expiresAt > now();
const maximum = (s) => Math.max(0, Math.min(s.cap, s.budget - s.used, s.daily - s.dayUsed, Math.floor(s.usdc / 1e6)));
const validPrice = (s) => s.market.priceValid && s.market.price > 0;

function availability(s, L) {
  if (s.market.frozen) return { tone: "bad", label: L("Market frozen", "시장 동결") };
  if (s.market.settlementPending) return { label: L("Waiting for settlement", "정산을 기다리는 중") };
  if (!s.owner) return { label: L("Connect your wallet", "지갑을 연결하세요") };
  if (s.usdc < 1e6) {
    const canFund = s.market.mode === "local" || s.market.chainId === 31337;
    return {
      label: L("At least 1 tUSDC needed", "최소 1 tUSDC 필요"),
      action: canFund ? "deposit" : null,
      button: s.market.mode === "local" ? L("Get test credits", "테스트 크레딧 받기") : L("Deposit test assets", "테스트 자산 입금"),
    };
  }
  if (!active(s)) return { label: L("Mandate required", "위임 설정 필요"), action: "edit", button: L("Set mandate", "위임 설정") };
  if (!maximum(s)) return { label: L("Limit reached", "한도 소진"), action: "edit", button: L("Edit mandate", "위임 수정") };
  if (!validPrice(s)) return { label: L("Waiting for a price", "가격 갱신 대기 중") };
  return { ready: true, tone: "good", label: L("Ready to quote", "견적 요청 가능") };
}

function validAmount(v) {
  return /^[1-9]\d*$/.test(v.amount) && Number.isSafeInteger(Number(v.amount)) && Number(v.amount) <= maximum(v.state);
}

function validQuote(v, q) {
  const s = v.state;
  return q && availability(s, v.L).ready && validAmount(v) && q.amount === Number(v.amount) &&
    q.owner === s.owner && q.instance === s.instance && q.head === s.head && q.agent === s.agent &&
    q.nonce === s.nonce && q.actionNonce === s.actionNonce && q.price === s.market.price &&
    q.round > s.market.round && q.expiresAt > now();
}

function clearQuote(v, stale = false) {
  clearTimeout(v.expiry);
  v.request = null;
  v.quote = null;
  v.stale = stale;
}

function mount(v) {
  const { root, L } = v;
  root.innerHTML = `<div class="clmm-view">
    <header class="clmm-heading">
      <div>
        <h2>tUSDC / tBTC <small>0.05%</small></h2>
        <p>${L("Swap within your Autopilot limits.", "자동 운용 위임 한도 안에서 스왑합니다.")}</p>
      </div>
      <span class="clmm-live" role="status"></span>
    </header>
    <div class="clmm-message" role="status" hidden>
      <div><b></b><p class="sensitive"></p></div>
      <button type="button" class="text-button" data-clmm="receipt">${icon("receipt")}${L("View receipt", "영수증 보기")}</button>
    </div>
    <div class="clmm-grid">
      <section class="panel clmm-order">
        <h2>${L("Swap", "스왑")}</h2>
        <form data-clmm-form class="swap-card" novalidate>
          ${swapStack({
            label: `<label for="clmm-amount">${L("You pay", "지불")}</label>`,
            aside: SHARES.map((share) => `<button type="button" class="swap-chip" data-clmm="${share === 100 ? "max" : "share"}" data-share="${share}">${share === 100 ? L("Max", "최대") : share + "%"}</button>`).join(""),
            main: '<input id="clmm-amount" class="sensitive" data-clmm-amount type="text" inputmode="numeric" pattern="[1-9][0-9]*" autocomplete="off" required placeholder="0" aria-describedby="clmm-hint">',
            balance: `<span>${L("Balance", "잔액")} <span class="sensitive" data-balance></span></span>`,
          }, {
            label: "<span data-output-label></span>",
            main: '<strong data-output class="swap-number sensitive"></strong>',
            balance: `<span>${L("Balance", "잔액")} <span class="sensitive" data-btc-balance></span></span>`,
          })}
          <p id="clmm-hint" class="clmm-hint" aria-live="polite"></p>
          <section class="clmm-quote" aria-live="polite">
            <p class="clmm-quote-note"></p>
            <dl class="swap-details">
              <div><dt>${L("Price", "체결 단가")}</dt><dd class="sensitive" data-quoted-price></dd></div>
              <div><dt>${L("Difference from reference", "기준 가격과의 차이")}</dt><dd data-gap></dd></div>
              <div data-minimum><dt>${L("Minimum received", "최소 수령량")}</dt><dd class="sensitive"></dd></div>
              <div><dt>${L("Quote expires", "견적 만료 시각")}</dt><dd data-expires></dd></div>
            </dl>
            <div class="clmm-actions"></div>
          </section>
        </form>
      </section>
      <aside class="panel clmm-details">
        <h2>${L("Execution details", "체결 정보")}</h2>
        <dl>
          <div><dt>${L("Reference price", "기준 가격")}</dt><dd data-price></dd></div>
          <div><dt>${L("Price source", "가격 출처")}</dt><dd data-source></dd></div>
          <div><dt>${L("Fee tier", "수수료율")}</dt><dd>0.05%</dd></div>
          <div><dt>${L("Max slippage", "최대 슬리피지")}</dt><dd data-slippage class="sensitive"></dd></div>
          <div><dt>${L("Market round", "시장 라운드")}</dt><dd data-round></dd></div>
        </dl>
        <div class="clmm-limits">
          <h3>${L("Remaining limits (tUSDC)", "잔여 한도(tUSDC)")}</h3>
          <div>
            <div><b class="sensitive" data-trade></b><span>${L("Per trade", "거래당")}</span></div>
            <div><b class="sensitive" data-daily></b><span>${L("Today", "오늘")}</span></div>
            <div><b class="sensitive" data-budget></b><span>${L("Total", "전체")}</span></div>
          </div>
        </div>
      </aside>
    </div>
    <p class="clmm-disclaimer">${icon("shield")}<span></span></p>
  </div>`;
}

function updateOrder(v) {
  const { state: s, L, find, quote: q } = v;
  const status = availability(s, L);
  const valid = validAmount(v);
  const invalid = status.ready && v.amount !== "" && !valid;
  const input = find("[data-clmm-amount]");
  if (input.value !== v.amount) input.value = v.amount;
  input.disabled = v.confirming || !status.ready;
  input.setAttribute("aria-invalid", String(Boolean(invalid)));
  const limit = maximum(s), entered = /^[1-9]\d*$/.test(v.amount) ? Number(v.amount) : 0;
  for (const chip of v.root.querySelectorAll("[data-share]")) {
    chip.disabled = input.disabled;
    chip.setAttribute("aria-pressed", String(entered > 0 && v.amount === shareOf(limit, Number(chip.dataset.share))));
  }
  const hint = find(".clmm-hint");
  hint.classList.toggle("bad", Boolean(invalid));
  hint.classList.toggle("sensitive", Boolean(status.ready));
  hint.textContent = status.ready
    ? L(`Enter a whole amount up to ${number(maximum(s))} tUSDC.`, `최대 ${number(maximum(s))} tUSDC까지 정수로 입력하세요.`)
    : status.label;

  hint.hidden = Boolean(q);

  const panel = find(".clmm-quote");
  panel.classList.toggle("clmm-quote-empty", !q);
  panel.dataset.quoteState = q ? "ready" : v.request ? "loading" : v.stale ? "stale" : "empty";
  // Until the pool quotes, the reference price gives a labeled estimate.
  const output = q ? q.output / 1e8 : entered && validPrice(s) ? btcUnits(entered, s.market.price) / 1e8 : 0;
  find("[data-output-label]").textContent = q ? L("You receive", "수령") : L("You receive (estimate)", "예상 수령량");
  find("[data-output]").textContent = amountText(output);
  find("[data-output]").classList.toggle("empty", !output);
  find('[data-value="usdc"]').textContent = usdText(entered);
  find('[data-value="btc"]').textContent = usdText(output * (validPrice(s) ? s.market.price : 0));
  find(".clmm-quote dl").hidden = !q;
  const note = find(".clmm-quote-note");
  note.hidden = Boolean(q);
  if (q) {
    find("[data-minimum] dd").textContent = btc(q.minOutput);
    find("[data-quoted-price]").textContent = `${number(q.amount / (q.output / 1e8), 2)} tUSDC / tBTC`;
    find("[data-gap]").textContent = priceGap(q.amount, q.output / 1e8, q.price);
    find("[data-expires]").textContent = new Date(q.expiresAt * 1000).toLocaleTimeString(v.ko ? "ko-KR" : "en-US");
  } else {
    note.textContent = v.request ? L("Getting a quote...", "견적을 요청하고 있습니다...")
      : v.stale ? L("Market changed or quote expired. Request a fresh quote.", "시장이 변경되었거나 견적이 만료되었습니다. 새 견적을 요청하세요.")
      : L("Request a quote for the exact amount from the shared pool.", "견적을 요청하면 공유 풀에서 정확한 수령량을 확인할 수 있습니다.");
  }

  const actions = find(".clmm-actions");
  const action = q ? "confirm" : status.action ? "next" : "quote";
  if (actions.dataset.step !== action) {
    actions.dataset.step = action;
    actions.innerHTML = action === "next"
      ? '<button type="button" class="button primary swap-cta clmm-next" data-clmm="next"></button>'
      : action === "confirm"
        ? '<button type="button" class="button primary swap-cta clmm-confirm" data-clmm="confirm"></button>'
        : '<button type="submit" class="button primary swap-cta clmm-quote-button"></button>';
  }
  const button = actions.firstElementChild;
  if (action === "next") {
    button.disabled = false;
    button.textContent = status.button;
  } else if (action === "confirm") {
    button.disabled = v.confirming;
    button.textContent = v.confirming ? L("Confirming...", "스왑 확정 중...") : L("Confirm swap", "스왑 확정");
  } else {
    button.disabled = !status.ready || !valid || Boolean(v.request) || v.confirming;
    button.textContent = v.request ? L("Getting quote...", "견적 요청 중...")
      : v.stale ? L("Get fresh quote", "새 견적 받기") : L("Review quote", "견적 확인");
  }
}

function draw(v) {
  const { state: s, L, find, result, errorText } = v;
  if (v.quote && !v.confirming && !validQuote(v, v.quote)) clearQuote(v, true);
  const status = availability(s, L);
  const live = find(".clmm-live");
  live.className = "clmm-live " + (status.tone || "");
  live.textContent = status.label;

  const message = find(".clmm-message");
  message.hidden = !result && !errorText;
  message.className = "clmm-message " + (result?.ok && !errorText ? "good" : "bad");
  find(".clmm-message b").textContent = errorText || (result?.ok
    ? L("Swap executed", "스왑 체결 완료") : L("Swap blocked", "스왑 차단"));
  find(".clmm-message p").textContent = result?.ok
    ? swapSummary(usdc(result.amount), btc(result.output), v.ko) : result?.code || "";
  find('[data-clmm="receipt"]').hidden = !result;

  const price = validPrice(s) ? `${number(s.market.price)} tUSDC / tBTC` : "-";
  const source = s.market.priceSource === "signed" ? L("Signed report", "서명된 가격 보고서")
    : s.market.priceSource === "fixture" ? L("Test price", "테스트 가격") : "-";
  find("[data-balance]").textContent = amountText(s.usdc / 1e6);
  find("[data-btc-balance]").textContent = amountText(s.btc / 1e8);
  find("[data-price]").textContent = price;
  find("[data-source]").textContent = validPrice(s) ? source : "-";
  find("[data-slippage]").textContent = active(s) ? `${number(s.slippageBps / 100, 2)}%` : "-";
  find("[data-round]").textContent = number(s.market.round);
  find("[data-trade]").textContent = active(s) ? number(s.cap) : "-";
  find("[data-daily]").textContent = active(s) ? number(Math.max(0, s.daily - s.dayUsed)) : "-";
  find("[data-budget]").textContent = active(s) ? number(Math.max(0, s.budget - s.used)) : "-";
  find(".clmm-disclaimer span").textContent = s.market.mode === "local"
    ? L("Test credits only. Swaps execute in the shared Move pool.", "테스트 크레딧 전용입니다. 스왑은 공유 Move 풀에서 체결됩니다.")
    : L("Test assets only. Your signed mandate limits each swap.", "테스트 자산 전용입니다. 서명한 위임 한도 안에서만 스왑할 수 있습니다.");
  updateOrder(v);
}

function current(v) {
  return views.get(v.root) === v && v.current();
}

async function getQuote(v) {
  if (!current(v) || v.request || v.confirming || v.quote || !availability(v.state, v.L).ready || !validAmount(v)) return;
  // Editing the amount invalidates this request, even if the user types the same number again.
  const request = {};
  v.request = request;
  v.result = v.errorText = null;
  draw(v);
  try {
    const q = await v.quoteFn(Number(v.amount));
    if (!current(v) || v.request !== request) return;
    if (!validQuote(v, q)) {
      v.stale = true;
      return;
    }
    v.quote = q;
    v.stale = false;
    v.expiry = setTimeout(() => {
      if (current(v) && v.quote === q && !v.confirming) {
        clearQuote(v, true);
        draw(v);
      }
    }, Math.max(0, q.expiresAt * 1000 - Date.now()));
  } catch (error) {
    if (!current(v) || v.request !== request) return;
    v.stale = /stale|expired|changed|does not match/i.test(error.message);
    if (!v.stale) v.errorText = quoteError(error.message, v.L);
  } finally {
    if (v.request === request) {
      v.request = null;
      if (current(v)) draw(v);
    }
  }
}

async function confirm(v) {
  if (!current(v) || v.confirming || v.request || !v.quote) return;
  if (!validQuote(v, v.quote)) {
    clearQuote(v, true);
    draw(v);
    return;
  }
  const quote = v.quote;
  v.confirming = true;
  v.errorText = null;
  v.busy(true);
  draw(v);
  try {
    const event = await v.action("confirmSwap", quote);
    if (!current(v)) return;
    if (!event || event.owner !== v.state.owner || event.type !== "swap" || event.automatic)
      throw Error(v.L("Check Activity for the swap result.", "실행 기록에서 스왑 결과를 확인하세요."));
    v.result = event;
    if (event.ok) v.amount = "";
    clearQuote(v);
  } catch (error) {
    if (!current(v)) return;
    clearQuote(v, true);
    if (!/stale|expired|changed|does not match/i.test(error.message)) v.errorText = error.message;
  } finally {
    v.confirming = false;
    v.busy(false);
    if (current(v)) draw(v);
  }
}

function edit(v, amount) {
  if (v.confirming) return;
  v.amount = amount;
  clearQuote(v);
  v.errorText = null;
  v.result = null;
  v.find(".clmm-message").hidden = true;
  updateOrder(v);
}

function listen(v) {
  const { root, abort } = v;
  const options = { signal: abort.signal };
  root.addEventListener("click", async (event) => {
    const target = event.target.closest("[data-clmm]");
    if (!target || !root.contains(target)) return;
    event.preventDefault();
    event.stopPropagation();
    if (target.disabled || !current(v)) return;
    const key = target.dataset.clmm;
    if (key === "max" || key === "share") {
      edit(v, shareOf(maximum(v.state), Number(target.dataset.share)));
      v.find("[data-clmm-amount]").focus();
    } else if (key === "confirm") {
      await confirm(v);
    } else {
      try {
        const next = availability(v.state, v.L).action;
        if (key === "next" && next) await v.action(next);
        if (key === "receipt" && v.result) await v.action("receipt", v.result.id);
      } catch (error) {
        if (!current(v)) return;
        v.errorText = error.message;
        draw(v);
      }
    }
  }, options);
  root.addEventListener("input", (event) => {
    if (!event.target.matches("[data-clmm-amount]")) return;
    event.stopPropagation();
    edit(v, event.target.value);
  }, options);
  root.addEventListener("submit", (event) => {
    if (!event.target.matches("[data-clmm-form]")) return;
    event.preventDefault();
    event.stopPropagation();
    getQuote(v);
  }, options);
}

/** Preserve the live input and focus across market polls. */
export function renderClmm(root, options) {
  const { state, ko, quote, action, busy, current } = options;
  let v = views.get(root);
  if (!state || (v && (v.state.owner !== state.owner || v.state.instance !== state.instance))) {
    cleanClmm(root);
    v = null;
    if (!state) return;
  }
  if (!v) {
    v = { root, amount: "", confirming: false, abort: new AbortController(), find: selector => root.querySelector(selector) };
    views.set(root, v);
    listen(v);
  }
  const remount = v.ko !== ko || !v.find(".clmm-view");
  Object.assign(v, { state, ko, quoteFn: quote, action, busy, current, L: (en, kr) => ko ? kr : en });
  if (remount) mount(v);
  draw(v);
}

export function cleanClmm(root) {
  const v = views.get(root);
  if (!v) return;
  clearQuote(v);
  v.abort.abort();
  views.delete(root);
  root.replaceChildren();
}

// SPDX-License-Identifier: AGPL-3.0-or-later
// Shared presentation for the demo, Move vault and Native Market.
import { icon } from "./icons.js";
import { drawTrend } from "./trend.js";

const $ = (id) => document.getElementById(id);
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const quantity = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 });
const mobile = matchMedia("(max-width: 880px)");
const strings = [...document.querySelectorAll("[data-ko]")].map(node => {
  const label = document.createElement("span");
  label.textContent = node.textContent;
  node.replaceChildren(label);
  return { label, en: label.textContent, ko: node.dataset.ko };
});
for (const node of document.querySelectorAll("[data-icon]")) {
  node.insertAdjacentHTML("afterbegin", icon(node.dataset.icon));
}

// The fine curves of the mandate card are decoration, separate from the balance plot.
$("engraving").innerHTML = Array.from({ length: 48 }, (_, i) => {
  const y = i * 3.55 - 6;
  const lift = Math.sin(i / 9) * 26;
  return `<path d="M-2 ${y} C68 ${y} 84 ${y + lift} 126 ${y - 11} S193 ${y - 44 + lift} 242 ${y - 15}"/>`;
}).join("");

function navigation(open) {
  $("sidebar").classList.toggle("open", open);
  $("sidebar").inert = mobile.matches && !open;
  $("overview").inert = open;
  $("scrim").hidden = !open;
  $("nav-toggle").setAttribute("aria-expanded", String(open));
  if (open) $("hide-nav").focus();
}
navigation(false);
mobile.addEventListener("change", () => navigation(false));
$("nav-toggle").onclick = () => navigation(true);
$("scrim").onclick = () => navigation(false);
$("sidebar").addEventListener("click", (event) => {
  if (!mobile.matches || !event.target.closest("a,button")) return;
  navigation(false);
  $("nav-toggle").focus({ preventScroll: true });
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("scrim").hidden) {
    navigation(false);
    $("nav-toggle").focus();
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && !$("dialog").open) {
    e.preventDefault();
    navigation(false);
    $("search").click();
  }
});
for (const button of document.querySelectorAll("[data-target]")) {
  button.onclick = () => $(button.dataset.target).click();
}
const korean = () => document.documentElement.lang === "ko";
function describe(id, label) {
  $(id).setAttribute("aria-label", label);
  $(id).title = label;
}
function displayOptions() {
  const ko = korean();
  const privateMode = $("app").classList.contains("masked");
  const percent = $("holdings-card").classList.contains("percent");
  $("privacy").innerHTML = icon(privateMode ? "eye-off" : "eye");
  $("privacy").setAttribute("aria-pressed", String(privateMode));
  describe("privacy", privateMode ? (ko ? "잔액 표시" : "Show balances") : (ko ? "잔액 숨기기" : "Hide balances"));
  $("allocation-toggle").innerHTML = icon(percent ? "table" : "pie");
  $("allocation-toggle").setAttribute("aria-pressed", String(percent));
  describe("allocation-toggle", percent ? (ko ? "평가 금액 표시" : "Show values") : (ko ? "비중 표시" : "Show allocation"));
}
$("privacy").onclick = () => {
  $("app").classList.toggle("masked");
  displayOptions();
};
$("allocation-toggle").onclick = () => {
  $("holdings-card").classList.toggle("percent");
  displayOptions();
};

export function workspace({ ko, active, native = false }) {
  document.documentElement.lang = ko ? "ko" : "en";
  for (const t of strings) t.label.textContent = ko ? t.ko : t.en;
  $("language").textContent = ko ? "EN" : "한국어";
  $("other-market").hidden = native;
  $("proof-nav").hidden = native;
  $("welcome").hidden = active;
  $("mobile-demo").hidden = true;
  for (const id of ["live", "hero", "privacy"]) $(id).hidden = !active;
  document.querySelector(".dashboard").hidden = !active;
  if (!active) {
    $("reserve-panel").hidden = $("result").hidden = true;
  }
  describe("nav-toggle", ko ? "메뉴 열기" : "Open menu");
  describe("hide-nav", ko ? "메뉴 닫기" : "Close menu");
  describe("search", ko ? "작업 및 영수증 검색" : "Search actions and receipts");
  displayOptions();
}

export function balancesView({ usdc, btc, price, simulated = false }) {
  const ko = korean();
  const total = usdc + btc * price;
  const [major, cents] = usd.format(total).split(".");
  $("total").innerHTML = `${major}<span>.${cents}</span>`;
  const share = total ? (usdc / total) * 100 : 0;
  const allocation = `<div class="split-meter" style="--share:${share}%" ${total ? "" : "hidden"}><i></i></div>`;
  const row = (symbol, name, balance, value) => `
    <div class="asset-row">
      ${icon(symbol)}
      <div><strong>${name}</strong><small class="sensitive">${quantity.format(balance)} ${symbol === "btc" ? "tBTC" : "tUSDC"}</small></div>
      <div class="asset-value sensitive"><strong>${usd.format(value)}</strong><small>${(total ? value / total * 100 : 0).toFixed(1)}%</small></div>
    </div>`;
  $("holdings").innerHTML =
    row("coin", ko ? "USD 코인" : "USD Coin", usdc, usdc) +
    row("btc", ko ? "비트코인" : "Bitcoin", btc, btc * price) + allocation;
  $("reference-price").textContent = usd.format(price);
  $("mobile-demo").hidden = !simulated;
  $("trend").hidden = !simulated;
  $("allocation").hidden = simulated;
  if (simulated) drawTrend($("trend"), { usdc, btc, ko });
  else {
    $("allocation").innerHTML = `
      <div class="donut" style="--share:${share}%" ${total ? "" : "hidden"}></div>
      <div class="weights">${total ? `<p>tUSDC <b>${share.toFixed(1)}%</b></p><p>tBTC <b>${(100 - share).toFixed(1)}%</b></p>`
        : (ko ? "보유 자산이 없습니다." : "No assets in this vault.")}</div>`;
  }
}

export function budgetView(left, total, label) {
  const remaining = total ? Math.max(0, Math.min(100, left / total * 100)) : 0;
  $("budget").innerHTML = `${quantity.format(left)} <small>/ ${quantity.format(total)} tUSDC</small>`;
  $("budget-label").textContent = label;
  $("meter").setAttribute("aria-label", label);
  $("meter").setAttribute("aria-valuenow", String(Math.round(remaining)));
  $("meter").style.setProperty("--remaining", remaining + "%");
}

export function showSheet(title, html, context = "") {
  $("sheet").innerHTML =
    `<div class="sheet-header"><div><h2 id="modal-title">${title}</h2>${context ? `<p class="sheet-context">${context}</p>` : ""}</div>
      <button class="text-button close" data-action="close" aria-label="${korean() ? "닫기" : "Close"}">${icon("x")}</button></div>${html}`;
  if (!$("dialog").open) $("dialog").showModal();
  $("sheet").scrollTop = 0;
}

export function swapSummary(paid, received, ko) {
  return ko ? `${paid} 지불, ${received} 수령` : `Paid ${paid}, received ${received}`;
}

export function activityRow(event, symbol, title, detail, action = "receipt") {
  const ko = korean();
  const date = new Date(event.time);
  const time = date.toLocaleString(ko ? "ko-KR" : "en-US", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
  const status = event.ok ? (ko ? "완료" : "Completed") : (ko ? "차단됨" : "Blocked");
  return `<button class="event" data-action="${action}:${event.id}">
    <span class="event-icon">${symbol}</span>
    <span class="event-body"><b>${title}</b><small>${detail}</small></span>
    <span class="event-time">${time}</span>
    <span class="event-status${event.ok ? "" : " denied"}">${status}</span>
    ${icon("chevron-right")}
  </button>`;
}

// Only show actions already available in this workspace. The search never executes a trade.
export function searchWorkspace(show, receipts) {
  const ko = korean();
  const title = ko ? "작업 및 영수증 검색" : "Search actions and receipts";
  const actions = [
    ...$("vault-nav").querySelectorAll("a"),
    ...["plan", "edit", "attack", "sample", "import", "fundedSample", "wallet", "mode-button"]
      .map($).filter(node => !node.disabled && !node.closest("[hidden]")),
  ];
  show(title, `<input id="find" type="search" autocomplete="off" aria-label="${title}"
    placeholder="${ko ? "작업 이름 또는 영수증 번호" : "Action or receipt number"}">
    <div id="matches"></div><p class="empty" hidden>${ko ? "검색 결과가 없습니다." : "No matching actions or receipts."}</p>`);
  const input = $("find"), results = $("matches");
  for (const target of actions) {
    const item = document.createElement("button");
    item.className = "find-item";
    item.textContent = target.id === "mode-button" ? (ko ? "작업 공간 전환" : "Switch workspace")
      : target.textContent.trim();
    item.onclick = (event) => {
      event.stopPropagation();
      $("dialog").close();
      target.click();
    };
    results.append(item);
  }
  if (receipts) results.insertAdjacentHTML("beforeend", receipts);
  input.oninput = () => {
    const query = input.value.trim().toLowerCase();
    for (const item of results.children) {
      const id = item.dataset.action?.split(":")[1];
      item.hidden = !(item.textContent + (id ? " #" + id : "")).toLowerCase().includes(query);
    }
    results.nextElementSibling.hidden = Boolean(results.querySelector(":scope > button:not([hidden])"));
  };
  input.onkeydown = (event) => {
    if (event.key === "Enter" && !event.isComposing) results.querySelector(":scope > button:not([hidden])")?.click();
  };
  input.focus();
}

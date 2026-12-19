// SPDX-License-Identifier: AGPL-3.0-or-later
import { renderActivity } from "./activity.js";
import { testMarket } from "./environment.js";
import { icon } from "./icons.js";

const $ = id => document.getElementById(id);
const links = [...$("vault-nav").querySelectorAll("a[data-tab]")];
const readTab = () => {
  const name = new URL(location.href).searchParams.get("tab");
  return links.find(link => link.dataset.tab === name)?.dataset.tab || "overview";
};
export let tab = readTab();

function address(name) {
  const url = new URL(location.href);
  url.hash = "";
  url.searchParams.set("tab", name);
  return url;
}

export function marketLink() {
  const url = new URL("/app/?wallet&native", location.origin);
  url.searchParams.set("tab", tab);
  if (document.documentElement.lang === "ko") url.searchParams.set("lang", "ko");
  return url.href;
}

// Only the active renderer binds navigation. Preserve its wallet and pending work.
export function bindTabs(draw, busy) {
  function visit(name, back = false) {
    if (busy()) {
      if (back && name !== tab) history.pushState(null, "", address(tab));
      return;
    }
    if ($("dialog").open) $("dialog").close();
    if (!back && (name !== tab || !location.search.includes("tab="))) history.pushState(null, "", address(name));
    tab = name;
    draw();
    $("page-title").focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  for (const link of links) {
    link.onclick = event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button) return;
      event.preventDefault();
      visit(link.dataset.tab);
    };
  }
  window.addEventListener("popstate", () => {
    const next = readTab();
    if (next !== tab) visit(next, true);
  });
  $("all").onclick = event => {
    event.stopPropagation();
    visit("activity");
  };
  $("lending-summary").onclick = event => {
    if (event.target.closest("button")) visit("lending");
  };
}

function scheduleView(state, ko, eventRow) {
  const L = (en, kr) => ko ? kr : en;
  const fmt = n => Number(n).toLocaleString("en-US", { maximumFractionDigits: 8 });
  const time = t => t ? new Date(t * 1000).toLocaleString(ko ? "ko-KR" : "en-US", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit",
  }) : "—";
  const running = state.automatic;
  const fills = state.events.filter(e => e.automatic);
  const interval = state.intervalSeconds;
  const cadence = interval % 3600 === 0 ? interval / 3600 + L("h", "시간")
    : interval % 60 === 0 ? interval / 60 + L("m", "분") : interval + L("s", "초");
  const cells = [
    [L("Buy amount", "매수 금액"), running ? fmt(state.orderUSDC ?? state.cap) + " tUSDC" : "—"],
    [L("Interval", "매수 간격"), running ? cadence : "—"],
    [L("Next buy", "다음 매수"), running ? time(state.nextRun) : L("Not scheduled", "예약 없음")],
    [L("Target balance", "목표 보유량"), state.targetBtc ? fmt(state.targetBtc / 1e8) + " tBTC" : "—"],
  ];
  $("strategy").innerHTML = `<div class="strategy-heading"><span class="event-icon">${icon("agent")}</span>
    <div><h2>${L("Recurring tBTC buys", "tBTC 정기 매수")}</h2><p>${running
      ? L("Orders stop when the target or a limit is reached.", "목표나 한도에 도달하면 매수를 멈춥니다.")
      : L("Choose an amount and interval within your spending limits.", "위임 한도 안에서 매수 금액과 간격을 설정하세요.")}</p></div></div>
    <dl>${cells.map(([key, value]) => `<div><dt>${key}</dt><dd class="sensitive">${value}</dd></div>`).join("")}</dl>`;
  $("activity-title").textContent = L("Automated orders", "자동 주문 내역");
  $("feed").innerHTML = fills.slice(0, 5).map(eventRow).join("") ||
    `<p class="empty">${L("Your first scheduled order will appear here.", "첫 정기 매수가 실행되면 여기에 표시됩니다.")}</p>`;
  $("proof-panel").hidden = true;
  $("audit").hidden = true;
}

function preview(ko) {
  const L = (en, kr) => ko ? kr : en;
  const swap = tab === "clmm";
  const available = testMarket || swap;
  const title = swap ? L("Swap tUSDC for tBTC", "tUSDC로 tBTC 매수") : L("Supply to Aave Move", "Aave Move에 예치");
  const detail = swap
    ? L("Get a quote from the 0.05% pool and review the minimum tBTC you’ll receive. Swaps share your Autopilot limits.",
        "0.05% 풀의 견적과 최소 tBTC 수령량을 확인하세요. 스왑은 자동 운용과 한도를 공유합니다.")
    : L("Supply test assets from a separate vault. Withdraw to that vault, then return the balance to its owner.",
        "별도 금고에서 테스트 자산을 예치하고, 같은 금고로 회수한 뒤 소유자에게 반환합니다.");
  $("market-preview").innerHTML = `<div class="market-symbol">${swap
    ? icon("coin") + icon("arrow-right") + icon("btc") : icon("vault")}</div>
    <h2>${title}</h2><p>${detail}</p>${available
      ? `<a class="button primary" href="${marketLink()}">${icon("wallet")}${testMarket
        ? L("Open test market", "테스트 마켓 열기") : L("Connect to Native Market", "Native Market 연결")}</a>`
      : `<p>${L("Lending requires a test market with an Aave Move reserve. It’s unavailable in this workspace.",
        "Aave Move 준비금이 설정된 테스트 마켓에서만 예치할 수 있습니다. 이 작업 공간에서는 지원하지 않습니다.")}</p>`}`;
}

export function presentTabs({ ko, state, native = false, entries, onOpen, eventRow }) {
  const L = (en, kr) => ko ? kr : en;
  const overview = tab === "overview", autopilot = tab === "autopilot";
  const market = tab === "clmm" || tab === "lending";
  for (const link of links) {
    link.href = address(link.dataset.tab);
    if (link.dataset.tab === tab) {
      link.setAttribute("aria-current", "page");
      $("page-title").textContent = link.textContent;
      document.title = link.textContent + " · Ranvier";
    } else link.removeAttribute("aria-current");
  }
  $("other-market").href = marketLink();
  document.body.dataset.tab = tab;
  $("hero").hidden = document.querySelector(".dashboard").hidden = !state || !(overview || autopilot);
  $("live").hidden = !state || !(overview || autopilot);
  $("strategy").hidden = !autopilot || !state;
  $("audit").hidden = false;
  $("lending-summary").hidden = true;
  $("clmm-view").hidden = !(native && state && tab === "clmm");
  $("lending-view").hidden = !(native && state && tab === "lending");
  $("activity-view").hidden = !(state && tab === "activity");
  $("market-preview").hidden = native || !market;
  if (!native && market) {
    $("welcome").hidden = true;
    $("mode-detail").hidden = true;
    $("mobile-demo").hidden = true;
    preview(ko);
  } else if (!state) {
    $("welcome").querySelector("h2 span").textContent = ({
      clmm: L("Connect your wallet to quote a swap", "지갑을 연결해 스왑 견적을 확인하세요"),
      lending: L("Connect your wallet to open your lending vault", "지갑을 연결해 예치 금고를 여세요"),
      activity: L("Sign in to see your receipts", "로그인해 영수증을 확인하세요"),
      autopilot: L("Connect your wallet to manage recurring buys", "지갑을 연결해 정기 매수를 관리하세요"),
    })[tab] || L("Connect a wallet to open your vault", "지갑을 연결해 금고를 여세요");
  } else if (autopilot) {
    scheduleView(state, ko, eventRow);
  } else if (tab === "activity") {
    renderActivity($("activity-view"), { ko, entries, onOpen });
  }
  if (state && !overview) $("mode-detail").hidden = true;
}

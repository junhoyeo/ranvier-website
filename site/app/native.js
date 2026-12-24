// SPDX-License-Identifier: AGPL-3.0-or-later
import { NativeRuntime, baseOrigin } from "./native-runtime.js";
import { testMarket } from "./environment.js";
import { attachPlan } from "./native-plan.js";
import { bindTabs, presentTabs, tab, visitPool } from "./tabs.js";
import { poolRoute, showPoolView } from "./pool-view.js";
import { decimal, samePool, validateLiquidity } from "./liquidity-model.js";
import { renderClmm, cleanClmm } from "./clmm.js";
import { lendingAmount, lendingName, lendingReceipt, renderLending, validateLending } from "./lending.js";
import {
  claimFrozenBalance,
  claimWithdrawal,
  depositEscrow,
  freezeEscrow,
  refundUnconsumed,
  requestRecovery,
  inspectRecovery,
} from "./native-escrow.js";
import { bindSignIn } from "./sign-in.js";
import { icon } from "./icons.js";
import { bindSwapForm, bindSwapReview, priceGap, quoteError, swapDone, swapFailed, swapForm as swapFormView, swapPending, swapReview } from "./swap-view.js";
import { activityRow, balancesView, budgetView, searchWorkspace, showSheet as show, swapSummary, workspace } from "./workspace.js";

const $ = (id) => document.getElementById(id);
const query = new URL(location.href).searchParams;
const DEFAULT_GATEWAY = "http://127.0.0.1:29817";
let runtime,
  draft,
  quote,
  recovery,
  busy = false,
  ko = query.get("lang") === "ko",
  last;
const L = (en, kr) => (ko ? kr : en);
const fmt = (n) => Number(n).toLocaleString("en-US", { maximumFractionDigits: 8 });
const short = (x) => (x ? x.slice(0, 6) + "..." + x.slice(-4) : "-");
const button = (key, label, style = "secondary") =>
  `<button type="button" class="button ${style}" data-action="${key}">${label}</button>`;
const escape = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (x) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[x],
  );
const rows = (pairs) =>
  pairs.map(([name, value]) => `<div><dt>${name}</dt><dd>${escape(value)}</dd></div>`).join("");
const close = () => $("dialog").close();
function state() {
  return runtime?.current;
}
function active(s) {
  return Boolean(s?.enabled && s.expiresAt > Date.now() / 1000);
}
function eventName(e) {
  if (!e.ok) return L("Guardrail held", "정책으로 차단");
  return (
    {
      deposit: testMarket ? L("Test credits added", "테스트 크레딧 추가") : L("Test assets deposited", "테스트 자산 입금"),
      grant: L("Mandate signed", "위임 서명 완료"),
      revoke: L("Access revoked", "권한 회수"),
      swap: e.automatic ? L("Agent swap", "자동 스왑") : L("Swap executed", "스왑 체결"),
      withdraw: testMarket ? L("Credits returned", "크레딧 반납") : L("Withdrawal requested", "출금 요청"),
    }[e.type] || L("Guardrail held", "정책 방어 완료")
  );
}
function proofLabel(proof) {
  const labels = {
    executed: L("Move recorded", "Move 기록 완료"),
    queued: L("Proof queued", "증명 대기"),
    proving: L("Generating proof", "증명 생성 중"),
    proven: L("RVNM proof ready", "RVNM 증명 준비 완료"),
    included: L("Included, awaiting confirmation", "블록에 포함됨, 확정 대기 중"),
    settled: L("Settled", "정산 완료"),
    failed: L("Proof failed", "증명 실패"),
    held: L("Proof paused", "증명 일시 중지"),
  };
  return labels[proof.status] || proof.status;
}
function eventRow(e) {
  const symbol = icon(e.ok ? (e.type === "swap" ? "swap" : "wallet") : "shield");
  return activityRow(e, symbol, eventName(e), escape(e.code) + " / " + proofLabel(e.proof));
}
// Product state is scoped to a single in-memory wallet session. A delayed
// response from an old wallet must never repaint the next wallet's screen.
let generation = 0, expiryTimer, lending, lendingStatus = "off", lendingRender, fetching, polledAt = 0;
let liquidity, lpLoading, lpError, lpLastRead = 0, productsLoaded = false;
function commitLiquidity(session, raw) {
  if (session !== runtime || session.expired) return;
  const next = validateLiquidity(raw, session.owner);
  if (liquidity && !samePool(next, liquidity)) throw Error("Stale liquidity state");
  liquidity = next;
  lpLastRead = Date.now();
  lpError = null;
}

async function loadLiquidity(session) {
  if (!session || runtime !== session || lpLoading || !session.liquidityEnabled) return;
  lpLoading = session;
  try {
    commitLiquidity(session, await session.liquidityRequest("/liquidity/state"));
  } catch (error) {
    if (session !== runtime) return;
    if (session.expired) return endSession();
    if (lpLastRead === 0 || !/stale liquidity/i.test(error.message)) lpError = true;
  } finally {
    if (session === lpLoading) {
      lpLoading = null;
      draw();
    }
  }
}

function wantsLiquidity() {
  return tab === "activity" || (tab === "clmm" && poolRoute().selected === "lp");
}

function poolWorkspace(session, view, setBusy) {
  const signedIn = Boolean(session?.current);
  if (!signedIn && !testMarket) return showPoolView(null);
  if (signedIn && !busy && !document.querySelector("dialog[open]") && !lpError &&
      wantsLiquidity() && Date.now() - lpLastRead > 10000)
    loadLiquidity(session);
  if (view !== "clmm") return showPoolView(null);

  const route = poolRoute();
  const swap = signedIn && route.swap;
  $("clmm-swap").hidden = !swap;
  const routeKey = location.search;
  const current = () => runtime === session && tab === "clmm" && routeKey === location.search && !session?.expired;
  showPoolView({
    ko, route, signedIn, live: testMarket, swap, onSelect: visitPool,
    market: session?.current?.market, lpAvailable: !!session?.liquidityEnabled,
    discovering: signedIn && testMarket && !productsLoaded,
    owner: session?.owner, state: liquidity, loading: !!lpLoading, error: lpError,
    retry: () => loadLiquidity(session),
    connect(selected, action) { visitPool(selected, action); login(); },
    current, busy: setBusy,
    request: async (...args) => {
      if (!current()) throw Error("Session changed");
      try { return await session.liquidityRequest(...args); }
      finally { if (session === runtime && session.expired) endSession(); }
    },
    sign: typed => {
      if (!current()) throw Error("Session changed");
      return session.signLiquidity(typed);
    },
    commit: next => {
      if (current()) {
        commitLiquidity(session, next);
        draw();
      }
    },
  });
}

function lpActivity(event) {
  const labels = {
    add: event.newPosition ? L("Position opened", "포지션 개설") : L("Liquidity added", "유동성 추가"),
    remove: L("Liquidity removed", "유동성 회수"),
    collect: L("Tokens collected", "토큰 수령"),
    swap: L("LP pool swap", "LP 풀 스왑"),
  };
  const swap = event.op === "swap";
  const amount = token => event[(event.op === "collect" ? "credit" : "principal") + token];
  const detail = swap ? swapSummary(decimal(event.debitX, 6, true) + " tUSDC", decimal(event.creditY, 8, true) + " tBTC", ko)
    : [BigInt(amount("X")) && decimal(amount("X"), 6, true) + " tUSDC",
       BigInt(amount("Y")) && decimal(amount("Y"), 8, true) + " tBTC"].filter(Boolean).join(" + ");
  return {
    key: ["liquidity", liquidity.instance, liquidity.evmOwner, event.id].join(":"),
    product: "liquidity", type: event.op, time: event.time, id: event.id,
    title: labels[event.op], detail, automatic: false, status: "executed",
  };
}

function endSession() {
  const previous = runtime;
  generation++;
  clearTimeout(expiryTimer);
  runtime = draft = recovery = quote = last = lending = lendingRender = fetching = null;
  lendingStatus = "off";
  busy = false;
  close();
  liquidity = lpLoading = lpError = null;
  lpLastRead = 0;
  productsLoaded = false;
  $("clmm-swap").hidden = true;
  cleanClmm($("clmm-swap"));
  for (const id of ["sheet", "activity-view", "lending-view", "lending-summary", "strategy", "result",
    "reserve-panel", "feed", "facts", "budget", "mandate-actions", "holdings", "total", "allocation",
    "plan-status", "audit", "proof-panel"]) $(id).replaceChildren();
  previous?.logout().catch(() => {});
  draw();
}

function startSession(session) {
  if (session.sessionExpiresAt) expiryTimer = setTimeout(() => {
    if (session === runtime) endSession();
  }, Math.max(0, session.sessionExpiresAt * 1000 - Date.now()));
  if (testMarket) loadLending(session, true);
}
async function loadLending(session, check = false) {
  if (!session || session !== runtime || fetching) return;
  fetching = session;
  if (check) lendingStatus = "loading";
  try {
    if (check) {
      const capabilities = await session.capabilities();
      if (runtime !== session) return;
      productsLoaded = true;
      if (session.liquidityEnabled && wantsLiquidity()) loadLiquidity(session);
      if (!capabilities?.lending?.enabled) {
        lendingStatus = "off";
        return;
      }
      draw();
    }
    if (session !== runtime) return;
    const raw = await session.lendingRequest("/lending/state");
    if (session !== runtime) return;
    if (!lending || BigInt(raw.version) >= BigInt(lending.version)) {
      lending = validateLending(raw, session.owner);
      lendingStatus = "ready";
    }
  } catch {
    if (runtime !== session) return;
    if (session.expired) return endSession();
    productsLoaded = true;
    lendingStatus = "error";
  } finally {
    if (fetching === session) {
      fetching = null;
      polledAt = Date.now();
      if (!busy && !$("dialog").open) draw();
    }
  }
}

async function lendingRequest(...args) {
  const session = runtime;
  if (!session) throw Error(L("Sign in again.", "다시 로그인하세요."));
  try { return await session.lendingRequest(...args); }
  finally { if (runtime === session && session.expired) endSession(); }
}

function openLendingReceipt(id) {
  const session = runtime;
  const event = lending?.events.find(e => String(e.id) === String(id));
  if (!event || !session || session.expired) return;
  lendingReceipt(event, {
    show, ko, state: lending, request: lendingRequest,
    current: () => session === runtime && !session.expired,
  });
}

function activity(s) {
  if (!s) return [];
  const entries = s.events.map(e => {
    const product = e.automatic || ["grant", "revoke"].includes(e.type) ? "autopilot" : "clmm";
    const usdc = Math.abs(e.before.usdc - e.after.usdc) / 1e6;
    const btc = Math.abs(e.before.btc - e.after.btc) / 1e8;
    const changes = [usdc && fmt(usdc) + " tUSDC", btc && fmt(btc) + " tBTC"].filter(Boolean);
    return {
      key: [product, s.instance, s.owner, e.id].join(":"), product,
      id: e.id, time: e.time, automatic: !!e.automatic, type: e.type, title: eventName(e),
      detail: e.type === "swap" && changes.length === 2 ? swapSummary(changes[0], changes[1], ko) : changes.join(", ") || e.code,
      status: !e.ok ? "blocked" : testMarket ? e.localChain ? "recorded" : "pending"
        : e.proof.status === "settled" ? "settled" : "executed",
    };
  });
  for (const e of lending?.events ?? []) {
    entries.push({
      key: ["lending", lending.instance, lending.evmOwner, e.id].join(":"), product: "lending",
      id: e.id, time: e.time, automatic: false, type: e.op, title: lendingName(e.op, ko),
      detail: BigInt(e.amount) ? lendingAmount(e.amount, lending.decimals, lending.symbol)
        : L("Vault ", "금고 ") + short(lending.vault),
      status: "executed",
    });
  }
  if (liquidity) entries.push(...liquidity.events.map(lpActivity));
  return entries;
}

function draw() {
  const session = runtime;
  if (session?.expired) return endSession();
  const s = state();
  dashboard(s);
  const view = tab;
  const current = () => session && runtime === session && tab === view && !session.expired;
  const setBusy = value => {
    if (runtime !== session) return;
    busy = value;
    if (!value) draw();
  };
  const onOpen = entry => {
    if (busy || !current()) return;
    if (entry.product === "liquidity") return visitPool("lp", "receipt", entry.id);
    if (entry.product !== "lending") return submit(() => receipt(entry.id));
    openLendingReceipt(entry.id);
  };
  presentTabs({ ko, state: s, native: true, eventRow, onOpen, entries: view === "activity" ? activity(s) : [] });
  poolWorkspace(session, view, setBusy);
  if (!s) return;
  if (view === "clmm" && poolRoute().swap) {
    renderClmm($("clmm-swap"), {
      ko, state: s, current, busy: setBusy,
      quote: async amount => {
        try { return await session.quote(amount); }
        finally { if (runtime === session && (session.expired || tab === view)) draw(); }
      },
      action: async (name, value) => {
        if (!current()) throw Error(L("Sign in again.", "다시 로그인하세요."));
        if (name === "deposit") return depositDialog();
        if (name === "edit") return policyForm();
        if (name === "receipt") return receipt(value);
        if (name !== "confirmSwap") throw Error("Unknown action");
        const result = await session.execute("swap", value);
        if (!current()) return;
        last = result.events.find(e => e.id === result.submittedId);
        if (!last?.ok || last.type !== "swap" || last.automatic)
          throw Error(last?.code || L("Check the order in Activity.", "실행 기록에서 주문을 확인하세요."));
        showSwapDone(last);
        return last;
      },
    });
  }
  if (view === "autopilot") {
    if (last?.type === "swap" && !last.automatic && !s.agentError) $("result").hidden = true;
    if (s.usdc < 1e6 && !s.market.frozen && !s.market.settlementPending) {
      $("run").classList.add("fund-first");
      $("edit").hidden = true;
    }
  }
  if (view === "overview" && lending && lendingStatus === "ready") {
    const summary = $("lending-summary");
    summary.hidden = false;
    summary.innerHTML = `<span class="event-icon">${icon("vault")}</span><div>
      <h2>${L("Lending vault", "예치 금고")}</h2><p></p></div>
      <button class="button secondary">${L("Open lending", "예치 보기")}${icon("arrow-right")}</button>`;
    const line = summary.querySelector("p");
    line.className = "sensitive";
    line.textContent = lending.created
      ? lendingAmount(lending.available, lending.decimals, lending.symbol) + L(" available", " 사용 가능") +
        ", " + lendingAmount(lending.receipts, lending.decimals, "aToken")
      : L("Set individual limits for a separate Aave Move vault.", "별도 Aave Move 금고에서 예치 한도를 설정하세요.");
  }
  if (view !== "lending") return;
  const root = $("lending-view");
  if (lendingStatus !== "ready") {
    lendingRender = null;
    const loading = lendingStatus === "loading", failed = lendingStatus === "error";
    root.innerHTML = `<section class="panel product-unavailable" role="status">${icon("vault")}
      <div><h2>${L("Aave Move vault", "Aave Move 금고")}</h2><p>${loading
        ? L("Opening your lending account...", "예치 계좌를 불러오는 중입니다...")
        : failed ? L("Could not load your lending balance. Try again.", "예치 잔액을 불러오지 못했습니다. 다시 시도하세요.")
        : L("This market has no lending reserve. Only trading is available.", "이 마켓에는 예치 준비금이 없어 거래만 가능합니다.")}</p></div>
      ${failed ? `<button class="button secondary">${L("Retry", "다시 시도")}</button>` : ""}</section>`;
    if (failed) root.querySelector("button").onclick = () => {
      loadLending(session, true);
      draw();
    };
    return;
  }
  const key = [lending.instance, lending.version, lending.active, lending.expiresAt <= Date.now()/1000, ko].join(":");
  if (key === lendingRender) return;
  renderLending(root, {
    state: lending, ko, show, close, request: lendingRequest, current, busy: setBusy,
    sign: typed => session.signLending(typed),
    commit: next => {
      if (!current()) return;
      lending = validateLending(next, session.owner);
      polledAt = Date.now();
      draw();
    },
  });
  lendingRender = key;
}

function dashboard(s) {
  workspace({ ko, active: Boolean(s), native: true });
  $("mode-button").querySelector("b").textContent = testMarket ? L("Test market", "테스트 마켓") : "Native Market";
  $("mode-detail").hidden = false;
  $("mode-detail").textContent = testMarket
    ? L("The protected trading vault uses test credits. Trades are recorded on local Anvil.", "보호 풀의 거래 금고는 테스트 크레딧을 사용합니다. 거래는 로컬 Anvil에 기록됩니다.")
    : L(
      "The shared Move market uses private test assets and signed mandates.",
      "공유 Move 시장에서는 비공개 테스트 자산과 서명한 위임을 사용합니다.",
    );
  $("notice").textContent = testMarket
    ? L("Test credits only. Move receipts do not represent public-chain settlement.", "테스트 전용 크레딧입니다. Move 영수증은 공개 체인 정산을 의미하지 않습니다.")
    : L(
      "Native Market uses only test assets and relies on signed price reports.",
      "Native Market은 테스트 자산 전용이며 서명된 가격 보고서를 사용합니다.",
    );
  $("reset").textContent = runtime ? L("Sign out", "로그아웃") : L("Open wallet", "지갑 열기");
  $("wallet").disabled = busy;
  $("wallet").textContent = runtime?.owner ? short(runtime.owner) : L("Connect wallet", "지갑 연결");
  if (!s) return;
  const left = s.budget - s.used,
    daily = Math.max(0, s.daily - s.dayUsed),
    ready = active(s);
  const untouched = !s.nonce;
  const canFund = s.market.mode === "local" || s.market.chainId === 31337;
  const needsFunds = s.usdc < 1e6;
  const status = s.market.frozen
    ? L("Market frozen", "시장 동결")
    : untouched
      ? needsFunds
        ? testMarket ? L("Get credits to begin", "크레딧을 받아 시작하세요") : L("Deposit to begin", "입금 후 시작")
        : L("Set your mandate", "위임을 설정하세요")
      : !s.enabled
        ? L("Revoked", "권한 회수")
        : !ready
          ? L("Expired", "만료됨")
          : s.automatic
            ? L("Agent running", "자동 운용 중")
            : L("Authorized", "위임 완료");
  $("live").innerHTML = `<i></i>${status}`;
  $("live").className = "live" + (s.market.frozen || !ready ? " protected" : "");
  $("balance-label").textContent = L("Protected vault (0.05%)", "보호 풀 금고(0.05%)");
  balancesView({ usdc: s.usdc / 1e6, btc: s.btc / 1e8, price: s.market.price });
  $("run").classList.remove("fund-first");
  $("edit").hidden = false;
  $("run").innerHTML =
    icon(needsFunds ? "wallet" : ready ? "swap" : "agent") +
    (needsFunds
      ? testMarket ? L("Get test credits", "테스트 크레딧 받기") : L("Deposit test assets", "테스트 자산 입금")
      : ready
        ? L("Run swap", "스왑 실행")
        : L("Set mandate", "위임 설정"));
  $("attack").innerHTML = icon("shield") + L("Test guardrails", "정책 방어 테스트");
  $("attack").hidden = !ready;
  $("plan").hidden = !ready || s.automatic || !left || !daily || needsFunds || !s.market.priceValid ||
    s.market.frozen || s.market.settlementPending;
  $("plan").innerHTML = icon("clock") + L("Plan recurring buys", "정기 매수 계획");
  $("plan-status").hidden = !s.automatic;
  const nextBuy = s.nextRun ? new Date(s.nextRun * 1000).toLocaleString(ko ? "ko-KR" : "en-US") : "-";
  $("plan-status").textContent = s.automatic
    ? L(`Next buy: ${fmt(s.orderUSDC)} tUSDC at ${nextBuy}. Runs after sign-out.`,
        `다음 매수: ${nextBuy}, ${fmt(s.orderUSDC)} tUSDC. 로그아웃 후에도 계속됩니다.`)
    : "";

  $("mandate-title").textContent = L("Native agent mandate", "네이티브 에이전트 위임");
  $("activity-title").textContent = L("Trading activity", "거래 내역");
  $("edit").innerHTML = icon("sliders") + L("Edit mandate", "위임 수정");
  $("all").textContent = L("View all", "전체 보기");
  budgetView(left, s.budget, L("Budget left", "남은 예산"));
  $("facts").innerHTML = rows([
    [L("Market", "시장"), "Ranvier tUSDC/tBTC 0.05%"],
    [L("Shared depth", "공유 유동성"), `${fmt(s.market.usdc / 1e6)} tUSDC, ${fmt(s.market.btc / 1e8)} tBTC`],
    [L("Market round", "시장 라운드"), String(s.market.round)],
    [L("Per trade", "거래당 한도"), `${fmt(s.cap)} tUSDC`],
    [L("Daily left", "일일 한도 잔여"), `${fmt(daily)} tUSDC`],
    [L("Slippage", "최대 슬리피지"), `${s.slippageBps / 100}%`],
    ...(s.automatic && s.targetBtc ? [[L("Target", "목표"), fmt(s.targetBtc / 1e8) + " tBTC"]] : []),
    [L("Market ID", "시장 ID"), short(s.instance)],
  ]);
  $("mandate-actions").innerHTML =
    (ready ? button("review", L("Review mandate", "위임 검토")) : "") +
    (ready
      ? button("agent", s.automatic ? L("Stop agent", "운용 중지") : L("Start agent", "자동 운용"), "primary")
      : "") +
    (s.enabled
      ? button("revoke", L("Revoke", "권한 회수"))
      : s.owner
        ? button("edit", L("Set mandate", "위임 설정"), "primary")
        : "");
  const pending = s.market.pending > 0;
  $("proof-panel").hidden = !s.events.length;
  $("proof-panel").dataset.action = s.events[0] ? `receipt:${s.events[0].id}` : "";
  $("proof-panel").innerHTML =
    `<span>${icon("receipt")}<span class="proof-caption">RVNM <small>${pending ? L(`${s.market.pending} pending`, `${s.market.pending}건 대기`) : L("native receipts", "네이티브 영수증")}</small></span></span><b>${s.events[0] ? proofLabel(s.events[0].proof) : ""}</b>`;
  $("feed").innerHTML =
    s.events.slice(0, 3).map(eventRow).join("") ||
    `<p class="empty">${L("Deposit test assets, then sign a bounded mandate.", "테스트 자산을 입금한 뒤 제한된 위임에 서명하세요.")}</p>`;
  $("audit").innerHTML =
    `<span>${icon("shield")}${escape(s.agentError || (s.market.priceValid ? (s.market.mode === "local" ? L("Open any activity to inspect its Move receipt.", "기록을 선택하면 Move 영수증을 볼 수 있습니다.") : L("Verify completed proofs in your browser.", "완성된 증명은 브라우저에서 검증할 수 있습니다.")) : L("Waiting for a fresh price. Purchases are paused.", "새 가격을 기다리는 동안 매수를 중지합니다.")))}</span>`;
  if (last) last = s.events.find((item) => item.id === last.id);
  $("result").hidden = !last;
  if (last)
    $("result").innerHTML =
      `${icon(last.ok ? "receipt" : "shield")}<div><h3>${eventName(last)}</h3><p>${escape(last.code)}: ${proofLabel(last.proof)}</p></div>${button(`receipt:${last.id}`, L("Receipt", "영수증"))}`;
  const funded = s.market.mode === "escrow";
  const locked = s.market.frozen || s.market.settlementPending;
  const walletWrites = funded && s.market.chainId === 31337;
  const free = s.usdc > 0 || s.btc > 0;
  const claims = walletWrites ? s.market.claims.length : 0;
  const statusText = s.market.frozen
    ? L("Use wallet recovery to claim your balance.", "지갑 복구에서 자산을 회수할 수 있습니다.")
    : s.market.settlementPending
      ? L("Too many batches are waiting for a proof. New orders resume once one has settled.",
          "증명을 기다리는 묶음이 많습니다. 하나가 정산되면 다시 주문할 수 있습니다.")
      : funded
        ? L("Escrow ", "보관 계약 ") + short(s.market.escrow) + L(", chain ID: ", ", 체인 ID: ") + s.market.chainId
        : testMarket
          ? L("Credits are for this market only. They cannot be cashed out.", "이 마켓에서만 사용하는 크레딧입니다. 현금으로 교환할 수 없습니다.")
          : L("Test credits stay in this local market.", "테스트 잔액은 이 로컬 시장에서만 사용됩니다.");
  const buttons = [];
  if (!locked) {
    if (!funded || walletWrites)
      buttons.push(button("deposit", testMarket ? L("Get credits", "크레딧 받기") : L("Deposit", "입금"), free ? "secondary" : "primary"));
    if (free) buttons.push(button("withdraw", testMarket ? L("Return credits", "크레딧 반납") : L("Withdraw", "출금")));
  }
  if (walletWrites) {
    if (claims) buttons.push(button("claim", L("Claim withdrawal", "출금 수령"), "primary"));
    buttons.push(button("exportRecovery", L("Save recovery card", "복구 카드 저장")));
    buttons.push(button("openRecovery", L("Wallet recovery", "지갑 복구")));
  }
  $("reserve-panel").hidden = false;
  $("reserve-panel").classList.add("native-reserve");
  $("reserve-panel").innerHTML =
    `${icon("vault")}<div><h3>${funded ? L("Test asset custody", "테스트 자산 보관") : testMarket ? L("Test balance", "테스트 잔액") : L("Local test balance", "로컬 테스트 잔액")}</h3><p>${escape(statusText)}</p></div><div class="native-funds">${buttons.join("")}</div>`;
  for (const el of document.querySelectorAll("#hero button,.dashboard button")) el.disabled = busy;
  $("run").disabled =
    busy || (needsFunds && !canFund) || (!needsFunds && ready && (!s.market.priceValid || !daily || !left));
  if (locked) {
    for (const el of document.querySelectorAll("#edit,#attack,#run,#mandate-actions button"))
      el.disabled = true;
    if (s.automatic)
      $("mandate-actions").querySelector('[data-action="agent"]')?.toggleAttribute("disabled", busy);
  }
}
function login() {
  const title = testMarket ? L("Sign in to the test market", "테스트 마켓 로그인") : L("Open Native Market", "Native Market 열기");
  const detail = testMarket
    ? L("Use your wallet to sign a message on Ethereum Mainnet. No ETH, gas or trading permission is required.",
        "이더리움 메인넷에서 로그인 메시지만 서명합니다. ETH나 가스비가 필요 없고, 거래 권한도 부여되지 않습니다.")
    : L("Sign in with your test wallet. Deposits, mandates and withdrawals are separate actions.",
        "테스트 지갑으로 로그인하세요. 입금, 위임, 출금은 각각 별도로 진행합니다.");
  show(title, `<p>${detail}</p>
    <form id="wallet-login">
      ${testMarket ? "" : `<label>${L("Native Market gateway", "Native Market 게이트웨이")}
        <input name="endpoint" type="url" required value="${DEFAULT_GATEWAY}" spellcheck="false"></label>
        <p class="network">${icon("vault")}${L("Loopback engine: test assets only", "로컬 엔진: 테스트 자산 전용")}</p>`}
      <div data-wallet-controls></div>
      <a class="text-button" href="/app/${ko ? "?lang=ko" : ""}">${L("Practice without a wallet", "지갑 없이 연습하기")}</a>
    </form>`, testMarket ? L("This market uses Ranvier test credits.", "이 마켓에서는 Ranvier 테스트 크레딧을 사용합니다.") : "");
  const form = $("wallet-login");
  bindSignIn(form, {
    ko, hosted: testMarket, RuntimeClass: NativeRuntime,
    endpoint: () => baseOrigin(testMarket ? location.origin : form.elements.endpoint.value.trim()),
    onSession(session) {
      runtime = session;
      close();
      startSession(session);
      draw();
    },
  });
}
function policyForm() {
  const s = state(),
    d = {
      budget: s?.budget || 1000,
      cap: s?.cap || 100,
      daily: s?.daily || 500,
      slippageBps: s?.slippageBps ?? 50,
      duration: 24,
    };
  show(
    L("Set native mandate", "네이티브 위임 설정"),
    `<p>${L("The agent can only buy tBTC in the shared native pool within all signed limits.", "에이전트는 모든 서명 한도 안에서만 공유 네이티브 풀의 tBTC를 매수할 수 있습니다.")}</p><form id="settings"><div class="form-grid">
      <label>${L("Budget (tUSDC)", "총예산(tUSDC)")}<input name="budget" type="number" min="1" value="${d.budget}"></label>
      <label>${L("Per trade (tUSDC)", "거래당 한도(tUSDC)")}<input name="cap" type="number" min="1" value="${d.cap}"></label>
      <label>${L("Daily limit (tUSDC)", "일일 한도(tUSDC)")}<input name="daily" type="number" min="1" value="${d.daily}"></label>
      <label>${L("Max slippage (%)", "최대 슬리피지(%)")}<input name="slippage" type="number" min="0" max="5" step="0.01" value="${d.slippageBps / 100}"></label>
      <label>${L("Duration (hours)", "위임 기간(시간)")}<input name="duration" type="number" min="1" max="168" value="${d.duration}"></label>
    </div><p role="alert" class="warning" id="form-error"></p><button class="button primary" type="submit">${L("Review signature", "서명 내용 검토")}</button></form>`,
    L("Native Market uses EIP-712 signatures.", "Native Market은 EIP-712 서명을 사용합니다."),
  );
}
async function review(policy, action = "Grant") {
  const typed = await runtime.prepare(policy, action);
  draft = { policy, typed, action };
  show(
    action === "Revoke"
      ? L("Revoke trading access?", "거래 권한을 회수할까요?")
      : L("Sign native mandate", "네이티브 위임 서명"),
    `<p>${L("You are signing a change to trading permissions. No tokens will move.", "거래 권한 변경에 서명합니다. 토큰은 전송되지 않습니다.")}</p><dl>${rows(
      [
        [L("Owner", "소유자"), short(runtime.owner)],
        [L("Agent", "에이전트"), short(state().agent)],
        [L("Market", "시장"), "Ranvier tUSDC/tBTC 0.05%"],
        [L("Budget", "예산"), `${policy.budget} tUSDC`],
        [L("Per trade", "거래당"), `${policy.cap} tUSDC`],
        [L("Daily", "일일 한도"), `${policy.daily} tUSDC`],
        [L("Max slippage", "최대 슬리피지"), `${policy.slippageBps / 100}%`],
        [L("Expiry", "만료"), new Date(typed.message.expiresAt * 1000).toLocaleString()],
      ],
    )}</dl><details><summary>${L("Full signed fields", "전체 서명 필드")}</summary><pre>${escape(JSON.stringify(typed, null, 2))}</pre></details><div class="sheet-actions">${button("sign", action === "Revoke" ? L("Revoke access", "권한 회수") : L("Sign in wallet", "지갑에서 서명"), "primary")}${button("close", L("Cancel", "취소"))}</div>`,
  );
}
function depositDialog() {
  const s = state();
  show(
    testMarket ? L("Get test credits", "테스트 크레딧 받기") : L("Deposit test assets", "테스트 자산 입금"),
    `<p>${s.market.mode === "escrow" ? L("Approve only these exact test-asset amounts, then deposit them into the verified Anvil escrow.", "검증된 Anvil 에스크로에 이 정확한 테스트 자산 수량만 승인하고 입금합니다.") : testMarket ? L("Add free credits to practice a tUSDC to tBTC swap. This is not a wallet transfer.", "무료 크레딧으로 tUSDC를 tBTC로 교환해 보세요. 실제 지갑에서 송금하지 않습니다.") : L("Local mode records test credits only. It never asks your wallet for a transfer.", "로컬 모드는 테스트 크레딧만 기록합니다. 지갑 송금을 요청하지 않습니다.")}</p><form id="deposit"><div class="form-grid"><label>tUSDC<input name="usdc" type="number" min="0" max="20000" step="0.000001" value="1000"></label><label>tBTC<input name="btc" type="number" min="0" max="0.06" step="0.00000001" value="0"></label></div><button class="button primary" type="submit">${s.market.mode === "escrow" ? L("Approve & deposit", "승인 및 입금") : testMarket ? L("Add test credits", "테스트 크레딧 추가") : L("Record deposit", "입금 기록")}</button></form>`,
  );
}
function withdrawalDialog() {
  const s = state();
  show(
    testMarket ? L("Return test credits", "테스트 크레딧 반납") : L("Withdraw to original wallet", "원래 지갑으로 출금"),
    `<p>${testMarket ? L("This removes credits from your vault. Your wallet will sign a withdrawal, but no tokens will be sent.", "금고에서 테스트 크레딧을 제거합니다. 지갑에서 출금에 서명하더라도 실제 토큰을 전송하지 않습니다.") : L("Withdrawal requires its own EIP-712 signature and always pays the original owner. It cannot be redirected.", "출금에는 별도 EIP-712 서명이 필요하며 항상 원래 소유자에게 지급됩니다. 수취인을 바꿀 수 없습니다.")}</p><form id="withdraw"><div class="form-grid"><label>tUSDC<input name="usdc" type="number" min="0" max="${s.usdc / 1e6}" step="0.000001" value="${s.usdc / 1e6}"></label><label>tBTC<input name="btc" type="number" min="0" max="${s.btc / 1e8}" step="0.00000001" value="${s.btc / 1e8}"></label></div><button class="button primary" type="submit">${L("Review withdrawal", "출금 검토")}</button></form>`,
  );
}
function exportRecoveryCard() {
  const s = state();
  if (!s || s.market.mode !== "escrow") throw Error("Escrow state is required");
  const data = {
    format: "ranvier-native-market-recovery-v1",
    owner: s.owner,
    instance: s.instance,
    market: {
      mode: "escrow",
      chainId: s.market.chainId,
      escrow: s.market.escrow,
      usdcToken: s.market.usdcToken,
      btcToken: s.market.btcToken,
      operator: s.market.operator,
      verifier: s.market.verifier,
      maker: s.market.maker,
      programKey: s.market.programKey,
      genesisRoot: s.market.genesisRoot,
      genesisVersion: s.market.genesisVersion,
      inactivityDelay: s.market.inactivityDelay,
      usdcSupply: s.market.usdcSupply,
      btcSupply: s.market.btcSupply,
      frozen: s.market.frozen,
      claims: s.market.claims || [],
    },
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "ranvier-native-recovery.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
const perBtc = (paid, received) => `1 tBTC = ${fmt(Math.round(paid / received * 100) / 100)} tUSDC`;
function swapForm(amount) {
  const s = state(), price = s.market.price,
    maximum = Math.max(0, Math.min(s.cap, s.budget - s.used, s.daily - s.dayUsed, Math.floor(s.usdc / 1e6)));
  quote = null;
  show(
    L("Swap", "스왑"),
    swapFormView({
      L, maximum, amount, price, balance: s.usdc / 1e6, received: s.btc / 1e8,
      rows: [
        [L("Pool fee", "풀 수수료"), "0.05%"],
        [L("Max slippage", "최대 슬리피지"), s.slippageBps / 100 + "%"],
        [L("Daily left", "일일 한도 잔여"), `${fmt(Math.max(0, s.daily - s.dayUsed))} tUSDC`],
      ],
      note: L("Review the swap to get an exact quote from the shared pool.", "스왑 검토를 누르면 공유 풀에서 정확한 견적을 받습니다."),
    }),
    "Native Market",
  );
  bindSwapForm($("swap-order"), { L, maximum, price });
}
async function previewSwap(amount) {
  const cta = $("sheet").querySelector(".swap-cta");
  cta.disabled = true;
  cta.textContent = L("Getting a quote...", "견적을 받는 중...");
  try {
    quote = await runtime.quote(amount);
  } catch (error) {
    if ($("dialog").open && $("swap-order")) swapForm(amount);
    error.message = quoteError(error.message, L);
    throw error;
  }
  if (!$("dialog").open) return;
  const received = quote.output / 1e8, price = state().market.price;
  show(
    L("Review native swap", "스왑 검토"),
    swapReview({
      L, paid: quote.amount, received, price, expiresAt: quote.expiresAt,
      rows: [
        [L("Price", "체결 단가"), perBtc(quote.amount, received)],
        [L("Difference from reference", "기준 가격과의 차이"), priceGap(quote.amount, received, price)],
        [L("Minimum received", "최소 수령량"), `${fmt(quote.minOutput / 1e8)} tBTC`],
        [L("Market round", "시장 라운드"), String(quote.round)],
      ],
      note: L("Your agent submits this swap under the signed mandate. Both tokens stay in your vault.", "서명한 위임에 따라 에이전트가 거래를 실행합니다. 두 토큰 모두 금고에 보관됩니다."),
    }),
    "Ranvier CLMM (0.05%)",
  );
  bindSwapReview($("sheet"), L);
}
function showSwapDone(e) {
  const paid = e.amount / 1e6, received = e.output / 1e8;
  const change = (key, unit) => `${fmt(e.before[key] / unit)} → ${fmt(e.after[key] / unit)}`;
  show(
    L("Swap complete", "스왑 완료"),
    swapDone({
      L, id: e.id, paid, received, again: tab === "clmm" ? "" : "run",
      rows: [
        [L("Price", "체결 단가"), perBtc(paid, received)],
        ["tUSDC", change("usdc", 1e6)],
        ["tBTC", change("btc", 1e8)],
        [L("Proof", "증명"), proofLabel(e.proof)],
      ],
    }),
    L("Executed in Move VM", "Move VM에서 체결"),
  );
}
function scheduleForm() {
  const s = state();
  const maximum = Math.min(s.cap, s.budget - s.used, s.daily - s.dayUsed, Math.floor(s.usdc / 1e6));
  if (!active(s) || maximum < 1 || !s.market.priceValid || s.market.frozen || s.market.settlementPending)
    throw Error(L("Check your balance and remaining limits before starting.", "잔액과 남은 한도를 확인하세요."));
  show(
    L("Plan recurring buys", "정기 매수 계획"),
    `<p>${L("Buy tBTC until a limit or target is reached. The engine continues after sign-out. Stop it here at any time.",
      "한도 또는 목표에 도달할 때까지 tBTC를 매수합니다. 로그아웃 후에도 실행되며 여기서 중지할 수 있습니다.")}</p>
    <form id="native-plan">
      <div class="form-grid">
        <label>${L("Per buy (tUSDC)", "주문 금액 (tUSDC)")}<input type="number" required min="1" max="${maximum}" name="order" value="${Math.min(s.orderUSDC, maximum)}"></label>
        <label>${L("Every (seconds)", "간격 (초)")}<input type="number" required min="5" max="86400" name="delay" value="${s.intervalSeconds}"></label>
      </div>
      <label>${L("Stop at tBTC balance (optional)", "목표 보유량 (선택, tBTC)")}<input name="target" inputmode="decimal" placeholder="${L("Current", "현재")}: ${fmt(s.btc / 1e8)}"></label>
      <dl>${rows([
        [L("Per trade", "주문 한도"), fmt(s.cap) + " tUSDC"],
        [L("Daily limit left", "일일 한도 잔여"), fmt(s.daily - s.dayUsed) + " tUSDC"],
        [L("Budget left", "예산 잔여"), fmt(s.budget - s.used) + " tUSDC"],
        [L("Expires", "만료"), new Date(s.expiresAt * 1000).toLocaleString()],
      ])}</dl>
      <button class="button primary" type="submit">${L("Start agent", "자동 운용 시작")}</button>
    </form>`,
  );
  attachPlan($("native-plan"), s, ko);
}
function attack() {
  show(
    L("Test the guardrails", "정책 방어 테스트"),
    `<p>${L("These requests are submitted to the native runtime and should be held without moving your balances.", "이 요청은 네이티브 런타임에 제출되며 잔액 이동 없이 차단되어야 합니다.")}</p><div class="options">${[
      ["limit", L("Exceed trade cap", "거래 한도 초과")],
      ["slip", L("Ignore slippage", "슬리피지 무시")],
      ["transfer", L("External transfer", "외부 송금")],
    ]
      .map(([id, label]) => `<button class="option" data-action="fire:${id}"><b>${label}</b></button>`)
      .join("")}</div>`,
  );
}
async function receipt(id) {
  const current = state();
  const e = current.events.find((row) => row.id === id);
  if (!e) throw Error("Receipt not found");
  const available = ["proven", "included", "settled"].includes(e.proof.status);
  const chain = e.localChain;
  const balanceChange = (before, after) => ko
    ? `변경 전 ${fmt(before)}, 변경 후 ${fmt(after)}` : `${fmt(before)} to ${fmt(after)}`;
  show(
    L("Native execution receipt", "네이티브 실행 영수증"),
    `<p>${escape(eventName(e))}</p><dl>${rows([
      [L("Outcome", "결과"), e.code],
      [L("Move transaction", "Move 거래"), short(e.txHash)],
      [L("tUSDC balance", "tUSDC 잔액"), balanceChange(e.before.usdc / 1e6, e.after.usdc / 1e6)],
      [L("tBTC balance", "tBTC 잔액"), balanceChange(e.before.btc / 1e8, e.after.btc / 1e8)],
      ...(testMarket ? [
        [L("Local chain", "로컬 체인"), "Anvil 31337"],
        [L("Block", "블록"), chain ? "#" + chain.block : L("Pending", "기록 대기")],
        [L("Record transaction", "기록 거래"), chain ? short(chain.txHash) : "-"],
        [L("Credit balances", "크레딧 잔액"), chain ? L("Match the Move receipt", "Move 영수증과 일치") : L("Awaiting record", "기록 대기")],
      ] : [
        [L("Proof status", "증명 상태"), proofLabel(e.proof)],
        [L("Settlement transaction", "정산 거래"), e.proof.txHash ? short(e.proof.txHash) : "-"],
        [L("Proof format", "증명 형식"), "RVNM v1 (SP1 Groth16)"],
      ]),
    ])}</dl>${available ? `<button type="button" class="button primary" id="native-check">${L("Verify execution", "실행 증명 검증")}</button><p class="proof-note" role="status" id="native-check-result"></p>` : ""}<details><summary>${L("Raw receipt", "원본 영수증")}</summary><pre>${escape(JSON.stringify(e, null, 2))}</pre></details>`,
  );
  if (tab === "activity") {
    const product = e.automatic || ["grant", "revoke"].includes(e.type) ? "autopilot" : "clmm";
    const link = document.createElement("button");
    link.type = "button";
    link.className = "text-button";
    link.textContent = product === "clmm" ? L("Open CLMM", "CLMM 보기") : L("Open Autopilot", "자동 운용 보기");
    link.onclick = () => document.querySelector(`#vault-nav [data-tab="${product}"]`).click();
    $("sheet").append(link);
  }
  if (testMarket && !chain) {
    const refresh = document.createElement("button");
    refresh.type = "button";
    refresh.className = "button secondary";
    refresh.textContent = L("Refresh chain record", "체인 기록 새로고침");
    $("sheet").append(refresh);
    const open = () => refresh.isConnected && $("dialog").open;
    const update = async () => {
      if (!open() || refresh.disabled || busy) return;
      refresh.disabled = true;
      try {
        await runtime.state();
        const next = state().events.find(item => item.id === id);
        if (open() && next?.localChain && next.txHash === e.txHash) {
          draw();
          return receipt(id);
        }
      } catch {
        refresh.textContent = L("Retry chain check", "체인 확인 재시도");
      } finally {
        refresh.disabled = false;
      }
    };
    refresh.onclick = update;
    const timer = setInterval(() => {
      if (!open()) clearInterval(timer);
      else if (!document.hidden) update();
    }, 4000);
    return;
  }
  if (testMarket) {
    const note = document.createElement("p");
    note.className = "proof-note";
    note.textContent = L("The operator records test balances on a private chain. This is not a proof of settlement.",
      "운영자가 비공개 체인에 테스트 잔액을 기록합니다. 정산 증명은 아닙니다.");
    $("sheet").append(note);
    const download = document.createElement("a");
    download.className = "button secondary";
    download.textContent = L("Download record", "기록 다운로드");
    download.download = "ranvier-local-" + e.id + ".json";
    download.href = URL.createObjectURL(new Blob([JSON.stringify({ instance: current.instance, event: e }, null, 2)], {type:"application/json"}));
    $("sheet").append(download);
    $("dialog").addEventListener("close", () => URL.revokeObjectURL(download.href), {once:true});
  }
  if (!available) return;
  const verify = $("native-check"),
    note = $("native-check-result");
  verify.onclick = async () => {
    verify.disabled = true;
    note.textContent = L(
      "Checking the signed transaction and proof...",
      "서명된 거래와 증명을 확인하고 있습니다...",
    );
    try {
      const { verifyNativeProof } = await import("./native-proof.js");
      const bundle = await runtime.proof(id);
      await verifyNativeProof(bundle, e, current.instance, current.owner);
      note.textContent = L(
        "Verified from the initial state of the batch.",
        "거래 묶음의 시작 상태에서 실행을 검증했습니다.",
      );
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" }),
      );
      link.download = "ranvier-rvnm-" + e.txHash.slice(2, 14) + ".json";
      link.textContent = L("Save batch proof", "묶음 증명 저장");
      note.after(link);
      setTimeout(() => URL.revokeObjectURL(link.href), 120000);
    } catch {
      note.textContent = L("Could not verify the execution proof.", "실행 증명을 검증하지 못했습니다.");
      verify.disabled = false;
    }
  };
}
async function refreshRecovery() {
  const live = await inspectRecovery(recovery);
  const amount = (pair) => `${fmt(pair.usdc / 1e6)} tUSDC, ${fmt(pair.btc / 1e8)} tBTC`;
  recovery.market = { ...recovery.market, ...live };
  const actions = live.claims.map((claim) =>
    button("recoverClaim:" + claim.nonce, L("Claim ", "청구 ") + amount(claim)),
  );
  if (live.frozen) {
    if (live.balance.usdc || live.balance.btc)
      actions.push(button("recoverFrozen", L("Withdraw ", "회수 ") + amount(live.balance)));
    for (const item of live.refunds)
      actions.push(button("recoverDeposit:" + item.id, L("Refund ", "환불 ") + amount(item)));
  } else if (live.canFreeze) {
    actions.push(button("recoverFreeze", L("Freeze this market permanently", "이 시장을 영구 동결")));
  } else if (
    !live.requested &&
    (live.balance.usdc || live.balance.btc || live.claims.length || live.refunds.length)
  ) {
    actions.push(button("recoverRequest", L("Request recovery", "복구 요청")));
  }
  show(
    L("Wallet recovery", "지갑으로 복구"),
    `<p>${L("Read directly from Anvil. Payments go to ", "Anvil에서 직접 조회했습니다. 지급 지갑: ")}${short(recovery.owner)}</p>
    <dl>${rows([
      [L("Escrow", "보관 계약"), short(recovery.market.escrow)],
      [L("Block", "블록"), String(live.block)],
      [
        L("Settlement", "정산"),
        live.frozen
          ? L("Frozen", "동결")
          : live.requested
            ? L("Recovery requested", "복구 요청됨")
            : L("Open", "열림"),
      ],
      [L("Free balance", "확정 잔액"), amount(live.balance)],
      [L("Pending deposits", "미정산 입금"), String(live.refunds.length)],
      ...(!live.frozen
        ? [[L("Freeze available", "동결 가능 시각"), new Date(live.due * 1000).toLocaleString()]]
        : []),
    ])}</dl>
    ${!live.frozen ? `<p>${L("Recovery starts a deadline for the entire market. Freezing stops trading permanently and opens direct refunds.", "복구를 요청하면 시장 전체의 동결 기한이 정해집니다. 동결 시 모든 거래가 영구 중단되고 직접 환불이 가능합니다.")}</p>` : ""}
    <div class="sheet-actions">${actions.join("")}${button("recoverRefresh", L("Refresh", "새로 고침"))}</div>`,
  );
}

function recoveryCard(value) {
  if (
    !value ||
    value.format !== "ranvier-native-market-recovery-v1" ||
    !/^0x[0-9a-fA-F]{40}$/.test(value.owner) ||
    !/^0x[0-9a-fA-F]{64}$/.test(value.instance)
  )
    throw Error("Invalid Native Market recovery card");
  const market = value.market;
  if (
    !market ||
    market.mode !== "escrow" ||
    market.chainId !== 31337 ||
    ![market.escrow, market.usdcToken, market.btcToken, market.operator, market.verifier, market.maker].every(
      (item) => /^0x[0-9a-fA-F]{40}$/.test(item),
    ) ||
    ![market.programKey, market.genesisRoot].every((item) => /^0x[0-9a-fA-F]{64}$/.test(item)) ||
    ![market.genesisVersion, market.inactivityDelay, market.usdcSupply, market.btcSupply].every(
      (item) => Number.isSafeInteger(item) && item >= 0,
    ) ||
    !Array.isArray(market.claims) ||
    typeof market.frozen !== "boolean"
  )
    throw Error("Recovery card has invalid escrow identity");
  market.claims.forEach((claim) => {
    if (!Number.isSafeInteger(claim?.nonce) || claim.nonce < 0 || typeof claim.paid !== "boolean")
      throw Error("Recovery card has invalid claim");
  });
  return { owner: value.owner.toLowerCase(), instance: value.instance.toLowerCase(), market };
}
function recoveryDialog() {
  show(
    L("Recover Native Market escrow", "Native Market 에스크로 복구"),
    `<p>${L("Import a public recovery card. It has no wallet key or session token; every fixed-owner Anvil call rechecks immutable escrow bindings.", "공개 복구 카드를 가져오세요. 지갑 키나 세션 토큰은 포함하지 않으며, 모든 고정 소유자 Anvil 호출은 불변 에스크로 바인딩을 다시 확인합니다.")}</p><input id="native-recovery-file" type="file" accept="application/json,.json"><p id="native-recovery-status" role="status"></p>`,
  );
  $("native-recovery-file").onchange = async (event) => {
    try {
      const file = event.target.files[0];
      if (!file || file.size > 64 * 1024) throw Error("Invalid recovery file");
      recovery = recoveryCard(JSON.parse(await file.text()));
      const selected = (await window.ethereum.request({ method: "eth_requestAccounts" }))[0]?.toLowerCase();
      if (selected !== recovery.owner) throw Error("Use the recovery card owner's wallet");
      await refreshRecovery();
    } catch (error) {
      $("native-recovery-status").textContent = error.message;
    }
  };
}
async function submit(fn) {
  if (busy) return;
  const started = generation;
  busy = true;
  draw();
  try {
    await fn();
  } catch (error) {
    if (started !== generation) return;
    if (runtime?.expired) return endSession();
    swapFailed($("sheet"), L);
    $("sheet").querySelector(":scope > .warning")?.remove();
    if ($("dialog").open)
      $("sheet").insertAdjacentHTML(
        "beforeend",
        `<p class="warning" role="alert">${escape(error.message)}</p>`,
      );
    else
      show(L("Native Market error", "Native Market 오류"), `<p class="warning">${escape(error.message)}</p>`);
  } finally {
    if (started === generation) {
      busy = false;
      draw();
    }
  }
}
document.addEventListener("submit", (event) => {
  const form = event.target;
  if (!["settings", "native-plan", "deposit", "withdraw", "swap-order"].includes(form.id)) return;
  event.preventDefault();
  submit(async () => {
    if (form.id === "native-plan") {
      const raw = form.elements.target.value.trim();
      const targetBtc = raw ? Math.round(Number(raw) * 1e8) : null;
      if (raw && (!/^(?:\d+\.?\d{0,8}|\.\d{1,8})$/.test(raw) || !Number.isSafeInteger(targetBtc) || targetBtc <= state().btc))
        throw Error(L("Set a target above your current tBTC balance, up to 8 decimal places.", "현재 잔액보다 큰 목표를 소수점 8자리까지 입력하세요."));
      const interval = form.elements.delay.valueAsNumber;
      if (Math.floor(Date.now() / 1000) + interval >= state().expiresAt)
        throw Error(L("Shorten the interval so a buy fits before expiry.", "만료 전에 매수할 수 있도록 간격을 줄이세요."));
      await runtime.schedule(true, interval, {orderUSDC: form.elements.order.valueAsNumber, targetBtc});
      close();
      return;
    }
    if (form.id === "settings") {
      const p = {
        budget: form.budget.valueAsNumber,
        cap: form.cap.valueAsNumber,
        daily: form.daily.valueAsNumber,
        slippageBps: Math.round(form.slippage.valueAsNumber * 100),
        duration: form.duration.valueAsNumber,
      };
      await review(p);
    }
    if (form.id === "deposit") {
      const s = state();
      const usdc = Math.round(form.usdc.valueAsNumber * 1e6);
      const btc = Math.round(form.btc.valueAsNumber * 1e8);
      if (s.market.mode === "escrow") await runtime.deposit(0, 0, await depositEscrow(s, usdc, btc));
      else await runtime.deposit(usdc, btc);
      close();
      last = state().events[0];
    }
    if (form.id === "withdraw") {
      const usdc = Math.round(form.usdc.valueAsNumber * 1e6),
        btc = Math.round(form.btc.valueAsNumber * 1e8),
        typed = await runtime.prepareWithdrawal(usdc, btc);
      show(
        L("Sign withdrawal", "출금 서명"),
        `<p>${L("Confirm this fixed-owner withdrawal in your wallet.", "원래 소유자에게 지급되는 출금을 지갑에서 확인하세요.")}</p><dl>${rows(
          [
            ["tUSDC", fmt(Number(typed.message.usdc) / 1e6)],
            ["tBTC", fmt(Number(typed.message.btc) / 1e8)],
            [L("Nonce", "논스"), String(typed.message.nonce)],
          ],
        )}</dl>${button("withdrawSign", L("Sign withdrawal", "출금 서명"), "primary")}`,
      );
      draft = { withdraw: typed, usdc, btc };
    }
    if (form.id === "swap-order") await previewSwap(form.elements.amount.valueAsNumber);
  });
});
document.addEventListener("click", (event) => {
  const target = event.target.closest("button");
  if (!target || busy || target.closest("#clmm-view,#lending-view,#activity-view,#lending-summary") ||
      (target.form && target.type === "submit") || target.id === "native-check") return;
  const [action, arg] = (target.dataset.action || target.id).split(":");
  if (action === "search") {
    const events = state()?.events.map(eventRow) ?? [];
    for (const e of lending?.events ?? []) {
      events.push(activityRow({ ...e, ok: true }, icon("vault"), lendingName(e.op, ko),
        L("Lending", "예치") + " #" + e.id, "lendingReceipt"));
    }
    for (const e of liquidity?.events ?? []) {
      events.push(activityRow({ ...e, ok: true }, icon("swap"), lpActivity(e).title, "LP (0.30%) #" + e.id, "lpReceipt"));
    }
    return searchWorkspace(show, events.join(""));
  }
  if (action === "lendingReceipt") return openLendingReceipt(arg);
  if (action === "lpReceipt") return visitPool("lp", "receipt", Number(arg));
  if (!action || target.hasAttribute("data-target") || ["nav-toggle", "hide-nav", "privacy", "allocation-toggle"].includes(action)) return;
  submit(async () => {
    if (action === "close") return close();
    if (action === "mode-button") return location.assign("/app/");
    if (action === "language") {
      ko = !ko;
      return draw();
    }
    if (action === "wallet" || action === "reset") {
      if (runtime) endSession();
      return login();
    }
    if (action === "run")
      return state().usdc < 1e6 ? depositDialog() : active(state()) ? swapForm() : policyForm();
    if (action === "deposit") return depositDialog();
    if (action === "withdraw") return withdrawalDialog();
    if (action === "exportRecovery") return exportRecoveryCard();
    if (action === "openRecovery") {
      recovery = structuredClone(state());
      return refreshRecovery();
    }
    if (action === "recoverRefresh") return refreshRecovery();
    if (action === "recoverRequest") {
      await requestRecovery(recovery);
      return refreshRecovery();
    }
    if (action === "recoverFreeze") {
      await freezeEscrow(recovery);
      return refreshRecovery();
    }
    if (action === "recoverClaim") {
      await claimWithdrawal(
        recovery,
        recovery.market.claims.find((c) => c.nonce === Number(arg)),
      );
      return refreshRecovery();
    }
    if (action === "recoverDeposit") {
      if (!recovery.market.refunds.some((d) => d.id === Number(arg))) throw Error("Unknown deposit");
      await refundUnconsumed(recovery, Number(arg));
      return refreshRecovery();
    }
    if (action === "recoverFrozen") {
      await claimFrozenBalance(recovery);
      return refreshRecovery();
    }
    if (action === "claim") {
      const claim = state().market.claims?.find((item) => !item.paid);
      if (!claim) throw Error("No unpaid withdrawal claim");
      await claimWithdrawal(state(), claim);
      await runtime.state();
      return;
    }
    if (action === "edit") return policyForm();
    if (action === "review") {
      const s = state();
      return show(
        L("Active mandate", "현재 위임"),
        `<dl>${rows([
          [L("Owner", "소유자"), short(s.owner)],
          [L("Agent", "에이전트"), short(s.agent)],
          [L("Budget left", "남은 예산"), fmt(s.budget - s.used) + " tUSDC"],
          [L("Per trade", "거래당"), fmt(s.cap) + " tUSDC"],
          [L("Daily left", "일일 한도 잔여"), fmt(Math.max(0, s.daily - s.dayUsed)) + " tUSDC"],
          [L("Max slippage", "최대 슬리피지"), s.slippageBps / 100 + "%"],
          [L("Expiry", "만료"), new Date(s.expiresAt * 1000).toLocaleString()],
        ])}</dl>`,
      );
    }
    if (action === "revoke")
      return review(
        {
          budget: state().budget,
          cap: state().cap,
          daily: state().daily,
          slippageBps: state().slippageBps,
          duration: 1,
        },
        "Revoke",
      );
    if (action === "sign") {
      await runtime.sign(draft.typed, draft.policy);
      last = state().events[0];
      close();
    }
    if (action === "withdrawSign") {
      await runtime.withdraw(draft.withdraw, draft.usdc, draft.btc);
      last = state().events[0];
      close();
    }
    if (action === "reviseSwap") return swapForm(quote?.amount);
    if (action === "refreshSwap") return previewSwap(quote.amount);
    if (action === "confirmSwap") {
      swapPending($("sheet"), L);
      const result = await runtime.execute("swap", quote);
      last = result.events.find((e) => e.id === result.submittedId) ?? state().events[0];
      close();
      if (last.ok && last.type === "swap") showSwapDone(last);
    }
    if (action === "agent" || action === "plan") {
      const s = state();
      if (!s.automatic) return scheduleForm();
      await runtime.schedule(false, s.intervalSeconds);
    }
    if (action === "attack") return attack();
    if (action === "fire") {
      await runtime.execute(arg);
      last = state().events[0];
      close();
    }
    if (action === "receipt") return receipt(Number(arg));
  });
});
$("dialog").addEventListener("click", (e) => {
  if (e.target === $("dialog")) close();
});
bindTabs(draw, () => busy);
draw();
if (!testMarket && query.has("recover")) recoveryDialog();
else if (query.has("wallet")) login();
window.ethereum?.on?.("accountsChanged", accounts => {
  if (runtime && accounts?.[0]?.toLowerCase() !== runtime.owner) endSession();
});
window.ethereum?.on?.("disconnect", () => { if (runtime) endSession(); });
window.ethereum?.on?.("chainChanged", chain => {
  if (!runtime) return;
  // Only the legacy local escrow requires a switch between signing and funding.
  if (!testMarket && state()?.market.mode === "escrow" && /^0x(?:0*1|0*7a69)$/i.test(chain)) {
    draft = quote = null;
    cleanClmm($("clmm-swap"));
    if (!busy && !recovery) close();
    draw();
  } else endSession();
});

// One serial poll loop for every tab. Never replace an open wallet review.
async function poll() {
  const session = runtime;
  try {
    if (session?.expired) return endSession();
    if (!session || busy || document.hidden || document.querySelector("dialog[open]")) return;
    await session.state();
    if (runtime !== session || busy || document.querySelector("dialog[open]")) return;
    draw();
    if (lendingStatus === "ready" && Date.now() - polledAt > 30000 &&
        ["overview", "lending", "activity"].includes(tab)) await loadLending(session);
  } catch {
    if (runtime === session && session.expired) endSession();
  } finally {
    setTimeout(poll, 5000);
  }
}
setTimeout(poll, 5000);

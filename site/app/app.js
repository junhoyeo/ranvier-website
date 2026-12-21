// SPDX-License-Identifier: AGPL-3.0-or-later
import { bindTabs, marketLink, presentTabs, tab, visitPool } from "./tabs.js";
import { poolRoute, showPoolView } from "./pool-view.js";
import { createVault } from "./demo.js";
import { testMarket } from "./environment.js";
import { btcUnits, DEMO_PRICE, ENGINE_PRICE, projectBuys } from "./plan.js";
import { Runtime, importReceipt, validateChainEvidence } from "./runtime.js";
import { bindSignIn } from "./sign-in.js";
import { readRecovery, sendReserveTransaction, verifyReserveSettlement } from "./reserve.js";
import { icon } from "./icons.js";
import { activityRow, balancesView, budgetView, searchWorkspace, showSheet as show, swapSummary, workspace } from "./workspace.js";
import { bindSwapForm, bindSwapReview, swapDone, swapForm as swapFormView, swapPending, swapReview } from "./swap-view.js";
import { example, executionExample, fundedExample, sampleReceipt } from "./sample.js";

const $ = (id) => document.getElementById(id);
const demo = createVault();
const query = new URL(location.href).searchParams;
const isDev = ["localhost", "127.0.0.1"].includes(location.hostname);
const runtimeURL = isDev ? query.get("runtime") : null;
let local = runtimeURL !== null;
const engineURL = "http://127.0.0.1:29813";
const gatewayMeta =
  document.querySelector('meta[name="ranvier-wallet-api"]')?.content || "http://127.0.0.1:29815";
const gateway = gatewayMeta === "self" ? location.origin : gatewayMeta;
const hostedWalletRelay = gatewayMeta === "self";
let walletSession = false;
let engine,
  last,
  draft,
  selected = "limit",
  busy = false,
  unavailable = false;
let ko = query.get("lang") === "ko";
const L = (en, kr) => (ko ? kr : en);
const fmt = (n) => Number(n).toLocaleString("en-US", { maximumFractionDigits: 8 });
const short = (x) => (x ? x.slice(0, 6) + "..." + x.slice(-4) : "");
const clock = (n) => new Date(n).toLocaleTimeString("en-GB");
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

const button = (key, label, style = "secondary") =>
  `<button type="button" class="button ${style}" data-action="${key}">${label}</button>`;
const rows = (list) => list.map(([k, v]) => `<div><dt>${k}</dt><dd>${escape(v)}</dd></div>`).join("");
function state() {
  if (local) return engine?.current;
  const s = demo.state;
  return { ...s, slippageBps: Math.round(s.slippage * 100), expiresAt: s.expires / 1000, owner: null };
}
const price = () => (local ? ENGINE_PRICE : DEMO_PRICE);
// Rounding to tBTC base units would show 45,000.05 for a demo swap priced at 45,000.
const swapPrice = (paid, received) =>
  `1 tBTC = ${fmt(local ? Math.round(paid / received * 100) / 100 : DEMO_PRICE)} tUSDC`;
function balances(s) {
  return local ? { usdc: s.usdc / 1e6, btc: s.btc / 1e8 } : s;
}
function amount(e) {
  return e.amount / (local ? 1e6 : 1);
}
function terms() {
  const s = state();
  return {
    budget: s.budget,
    cap: s.cap,
    slippageBps: s.slippageBps,
    duration: s.expiresAt ? Math.max(1, Math.ceil((s.expiresAt - Date.now() / 1000) / 3600)) : 24,
  };
}
function label(e) {
  if (!e.ok) return e.type === "swap" ? L("Swap blocked", "스왑 차단") : L("Attack blocked", "공격 차단");
  return {
    grant: local ? L("Mandate signed", "위임 서명 완료") : L("Demo limits set", "데모 한도 설정"),
    revoke: L("Access revoked", "권한 회수"),
    swap: e.automatic ? L("Agent swap", "자동 스왑") : L("Swap executed", "스왑 체결"),
  }[e.type];
}
function summary(e) {
  if (e.ok) {
    if (e.type === "grant") return (local ? "EIP-712" : L("Demo budget", "데모 예산")) + ": " + fmt((e.policy || e.after).budget) + " tUSDC";
    if (e.type === "revoke") return L("Autopilot has stopped.", "자동 운용을 중지했습니다.");
    return swapSummary(fmt(amount(e)) + " tUSDC", fmt(e.output / (local ? 1e8 : 1)) + " tBTC", ko);
  }
  const p = e.policy || e.before;
  const limit = fmt(p.cap);
  const reasons = {
    E_TRADE_CAP: L(
      `${fmt(amount(e))} tUSDC exceeds the ${limit} tUSDC cap.`,
      `${fmt(amount(e))} tUSDC가 거래 한도 ${limit} tUSDC를 초과합니다.`,
    ),
    E_SLIPPAGE: L("Minimum output is below your signed limit.", "최소 수령량이 위임 조건보다 적습니다."),
    E_OUTBOUND_TRANSFER: L("External transfers are disabled.", "외부로 송금할 수 없습니다."),
    E_BUDGET_EXHAUSTED: L("Trading budget exhausted.", "거래 예산을 모두 사용했습니다."),
    E_CAPABILITY_REVOKED: L("You revoked this mandate.", "이 위임의 권한을 회수했습니다."),
    E_POOL_PRICE: L("This pool would return less than your minimum.", "최소 수령량보다 적은 스왑입니다."),
    E_MANDATE_EXPIRED: L("This mandate has expired.", "위임 기간이 끝났습니다."),
  };
  return reasons[e.code] || e.code;
}
function eventIcon(e) {
  return icon(!e.ok ? "shield" : e.type === "swap" ? "swap" : e.type === "grant" ? "wallet" : "lock");
}
function eventRow(e) {
  return activityRow(e, eventIcon(e), label(e), escape(summary(e)));
}
const close = () => $("dialog").close();
function draw() {
  const s = state();
  dashboard(s);
  const entries = tab === "activity" && s ? s.events.map(e => ({
    key: [local ? "move" : "demo", s.instance, s.owner, e.id].join(":"),
    id: e.id, time: e.time, product: local ? "autopilot" : "demo",
    type: e.type, automatic: !!e.automatic, title: label(e), detail: summary(e),
    status: !e.ok ? "blocked" : !local ? "simulated" : e.proof?.status === "settled" ? "settled" : "executed",
  })) : [];
  presentTabs({ ko, state: s, entries, eventRow, onOpen: entry => submit(() => receipt(entry.id)) });
  showPoolView(tab === "clmm" ? {
    ko, route: poolRoute(), live: testMarket,
    onSelect: visitPool,
    connect(selected, action) {
      const url = new URL(marketLink());
      if (selected) url.searchParams.set("pool", selected);
      else url.searchParams.delete("pool");
      if (action) url.searchParams.set("lp", action);
      else url.searchParams.delete("lp");
      location.assign(url);
    },
  } : null);
}
function dashboard(s) {
  workspace({ ko, active: Boolean(s) });
  const exploring = testMarket && tab === "clmm";
  $("mode-button").querySelector("b").textContent = local ? "Move VM" : exploring ? L("Test market", "테스트 마켓") : L("Demo", "데모");
  $("wallet").textContent = local
    ? short(engine?.owner) || L("Connect wallet", "지갑 연결")
    : testMarket && !exploring ? L("Open test market", "테스트 마켓 열기") : L("Connect wallet", "지갑 연결");
  $("mode-detail").hidden = false;
  $("mode-detail").textContent = !local
    ? L("Practice with test balances. Plan a recurring buy or preview one swap.", "테스트 잔액으로 정기 매수를 계획하거나 스왑을 미리 확인하세요.")
    : unavailable
      ? L("Engine offline. Agent status unknown.", "엔진 연결 끊김. 운용 상태를 확인할 수 없습니다.")
      : L("Move execution with test assets only.", "테스트 자산으로만 Move 거래가 실행됩니다.");
  $("reset").innerHTML = icon(walletSession || local ? "arrow-left" : "refresh") + (walletSession
    ? L("Sign out", "로그아웃")
    : local
      ? L("Return to demo", "데모로 돌아가기")
      : L("Reset demo", "초기화"));
  $("notice").textContent = local
    ? L(
        `This private lab uses test assets only. The reference price is ${fmt(ENGINE_PRICE)} tUSDC per tBTC.`,
        `로컬 테스트에서는 테스트 자산만 사용합니다. 기준 가격은 1 tBTC당 ${fmt(ENGINE_PRICE)} tUSDC입니다.`,
      )
    : L(
        "This simulation runs locally without wallet signatures or on-chain funds.",
        "로컬 시뮬레이션에는 지갑 서명이나 실제 자금이 필요 없습니다.",
      );
  if (!s) return;
  const left = s.budget - s.used;
  const funded = !local || Boolean(s.owner);
  const valid = s.enabled && s.expiresAt * 1000 > Date.now();
  const protectedNow = valid && !s.automatic && last && !last.ok;
  const reserve = s.reserve;
  const atCapacity = s.proofQueue?.saturated;
  const locked = reserve && funded && (reserve.stage !== "active" || reserve.pending);
  const status = reserve?.frozen
    ? L("Vault closed", "금고 종료")
    : reserve?.pending
      ? L("Settling", "정산 중")
      : locked
        ? L("Awaiting deposit", "입금 대기")
        : !funded
          ? L("Ready to sign", "위임 대기")
          : !s.enabled
            ? L("Revoked", "권한 회수")
            : !valid
              ? L("Expired", "만료됨")
              : !left
                ? L("Budget spent", "예산 소진")
                : protectedNow
                  ? L("Protected", "차단 완료")
                  : s.automatic
                    ? L("Agent running", "자동 운용 중")
                    : s.targetBtc && satoshis(s) >= s.targetBtc
                      ? L("Target reached", "목표 달성")
                      : local ? L("Authorized", "위임 완료") : L("Demo", "데모");
  $("live").className = "live" + (protectedNow ? " protected" : !valid ? " off" : "");
  $("live").innerHTML = "<i></i>" + status;

  $("balance-label").textContent = L("Vault balance", "금고 잔액");
  const { usdc, btc } =
    reserve && (!reserve.ownerFunded || reserve.ownerExited)
      ? { usdc: 0, btc: 0 }
      : balances(reserve?.frozen ? reserve.balances : s);
  if (reserve?.pending && !reserve.frozen)
    $("balance-label").textContent = L("Move balance (pending settlement)", "Move 잔액(정산 대기)");
  balancesView({ usdc, btc, price: price(), simulated: !local });
  if (!local && status === L("Demo", "데모")) $("mobile-demo").hidden = true;
  $("run").innerHTML =
    icon(funded ? "swap" : "wallet") + (funded ? L("Run swap", "스왑 실행") : L("Sign mandate", "위임 서명"));
  $("attack").innerHTML = icon("shield") + L("Simulate attack", "모의 공격");
  $("attack").hidden = !funded || Boolean(locked);
  $("run").hidden = Boolean(locked);
  $("edit").hidden = Boolean(reserve?.frozen || reserve?.pending);
  $("mandate-title").textContent = L("Agent mandate", "에이전트 위임");
  $("activity-title").textContent = L("Recent activity", "최근 실행 기록");
  $("plan").hidden = !valid || Boolean(locked || atCapacity) || !left || s.automatic;
  $("plan").innerHTML = icon("clock") + L("Plan recurring buys", "정기 매수 계획");
  $("plan-status").hidden = !s.automatic && (local || !demo.schedulePausedOnReload || !valid || !left);
  $("plan-status").textContent = s.automatic
    ? L("Next buy", "다음 매수") + ": " + (s.nextRun ? timeLabel(s.nextRun) : L("Pending", "대기 중")) +
      (local ? L(". Runs on the engine after sign-out.", ". 로그아웃 후에도 엔진에서 실행합니다.")
             : L(". Keep this tab visible. Reloading pauses the plan.", ". 이 탭이 보일 때만 실행하고 새로고침하면 일시 정지합니다."))
    : L("Your saved plan is paused. Open Plan recurring buys to restart it.", "저장된 계획이 일시 정지되었습니다. 정기 매수 계획에서 다시 시작하세요.");
  $("edit").innerHTML = icon("sliders") + L("Edit mandate", "위임 수정");
  $("all").textContent = L("View all", "전체 보기");
  budgetView(left, s.budget, funded ? L("Budget left", "남은 예산") : L("Proposed budget", "위임 예산"));
  const minutes = Math.max(0, Math.ceil((s.expiresAt - Date.now() / 1000) / 60));
  $("facts").innerHTML = rows([
    [L("Protocol", "프로토콜"), local ? "FlowX CLMM" : L("Simulation", "시뮬레이션")],
    [L("Per trade", "거래당 한도"), fmt(s.cap) + " tUSDC"],
    [L("Max slippage", "최대 슬리피지"), s.slippageBps / 100 + "%"],
    ...(s.automatic
      ? [
          [
            L("Recurring buy", "정기 매수"),
            fmt(s.orderUSDC ?? s.cap) + " tUSDC / " + fmt(s.intervalSeconds) + L("s", "초"),
          ],
        ]
      : []),
    ...(s.targetBtc && (s.automatic || satoshis(s) >= s.targetBtc)
      ? [[L("Target balance", "목표 보유량"), fmt(s.targetBtc / 1e8) + " tBTC"]]
      : []),
    [
      L("Expires in", "남은 시간"),
      !funded ? "-" : valid ? Math.floor(minutes / 60) + "h " + (minutes % 60) + "m" : status,
    ],
  ]);
  $("mandate-actions").innerHTML =
    button("review", L("Review", "위임 검토")) +
    (valid && ((!locked && !atCapacity && left) || s.automatic)
      ? button("agent", icon(s.automatic ? "pause" : "play") + (s.automatic ? L("Stop agent", "운용 중지") : L("Start agent", "자동 운용")))
      : "") +
    (s.enabled
      ? button("revoke", L("Revoke", "권한 회수"))
      : reserve?.pending
        ? ""
        : button("edit", funded ? L("Renew", "다시 위임") : L("Set up", "설정"), "primary"));
  $("mandate-actions").hidden = Boolean(reserve?.frozen);
  drawReserve(s);
  const fills = s.events.filter((e) => e.type === "swap" && e.ok);
  const fill =
    fills.find((e) => ["proving", "recording", "failed"].includes(e.proof?.status)) ||
    fills.findLast((e) => e.proof?.status === "queued") ||
    fills[0];
  const proofPanel = $("proof-panel");
  proofPanel.hidden = !local || !fill;
  if (local && fill) {
    const proof = fill.proof;
    const delivery = proofStatus(proof);
    const title =
      proof.kind === "execution"
        ? L("Move execution proof", "Move 실행 증명")
        : L("Policy proof", "정책 증명");
    const queue = s.proofQueue;
    const pending = queue?.unfinished ? L(`${queue.unfinished} pending`, `${queue.unfinished}건 대기`) : "";
    proofPanel.innerHTML = `<span>${icon("receipt")}<span class="proof-caption">${title} #${fill.id}${pending ? `<small>${pending}</small>` : ""}</span></span><b>${escape(delivery.label)}</b>`;
    proofPanel.dataset.action = "receipt:" + fill.id;
    proofPanel.dataset.result = delivery.result;
  }
  const events = s.events.slice(0, 3);
  $("feed").innerHTML =
    events.map(eventRow).join("") ||
    `<p class="empty">${L("Sign a mandate to open a vault with test assets.", "위임에 서명하면 테스트 자산이 담긴 금고가 열립니다.")}</p>`;
  $("audit").innerHTML =
    `<span>${icon("shield")}${local ? L("Native receipts", "Move 영수증") : L("Local receipts", "로컬 영수증")}</span>` +
    (events.length
      ? `<button class="text-button" data-action="receipt:${events[0].id}">${L("Inspect latest", "최근 기록 검증")}</button>`
      : "");
  const waiting = atCapacity && valid && left > 0;
  $("result").hidden = !last && !s.agentError && !waiting;
  $("result").classList.toggle("blocked", Boolean(last && !last.ok));
  if (waiting)
    $("result").textContent = L(
      "The proof queue is full. You can trade again once a proof finishes.",
      "증명 대기열이 가득 찼습니다. 증명이 하나 완료되면 다시 거래할 수 있습니다.",
    );
  else if (s.agentError?.startsWith("Automatic trades paused: proof queue"))
    $("result").textContent = L(
      "A proof slot is available. Start the agent to resume swaps.",
      "증명을 요청할 수 있습니다. 자동 운용을 다시 시작하세요.",
    );
  else if (s.agentError) $("result").textContent = s.agentError;
  else if (last)
    $("result").innerHTML =
      `${eventIcon(last)}<div><h3>${label(last)}${!last.ok ? L(" (balance unchanged)", "(잔액 변동 없음)") : ""}</h3><p>${escape(summary(last))}</p></div><button class="text-button receipt-button" data-action="receipt:${last.id}">${L("Receipt", "영수증")}</button>`;
  for (const b of document.querySelectorAll("#hero button,.dashboard button,#wallet,#reserve-panel button"))
    b.disabled = busy || unavailable;
  if (waiting) $("run").disabled = true;
}
function drawReserve(s) {
  const panel = $("reserve-panel"),
    r = s.reserve;
  panel.hidden = !r || !s.owner;
  if (panel.hidden) return;
  const active = r.stage === "active";
  const needsGrant = !r.ownerFunded && !r.frozen && !r.authorization && r.stage !== "deploying";
  const title = needsGrant
    ? L("Grant required before funding", "예치 전에 위임이 필요합니다")
    : r.ownerExited
      ? L("Withdrawal complete", "출금 완료")
      : r.frozen
        ? L("Vault closed", "금고 종료")
        : r.pending
          ? L("Settlement pending", "정산 대기")
          : active
            ? L("Reserve funded", "입금 완료")
            : L("Fund your vault", "금고에 입금");
  const action = r.frozen
    ? L("Withdraw", "출금")
    : active
      ? r.pending
        ? L("Review exit", "출금 검토")
        : L("Close vault", "금고 종료")
      : L("Fund vault", "금고 입금");
  const text = needsGrant
    ? L("Open a new vault with a registered mandate.", "위임을 등록한 새 금고를 여세요.")
    : r.pending && !r.frozen
      ? L("The agent waits for the proof before its next trade.", "증명이 완료되면 다음 거래를 실행합니다.")
      : r.stage === "closed"
        ? L("The reserve is closed to new trades.", "새 거래를 할 수 없는 금고입니다.")
        : r.balances
          ? fmt(r.balances.usdc / 1e6) + " tUSDC, " + fmt(r.balances.btc / 1e8) + " tBTC"
          : L("Preparing contracts...", "계약 준비 중...");
  panel.innerHTML =
    icon("vault") +
    `<div><h3>${title}</h3><p>Anvil 31337: ${text}</p></div>` +
    (needsGrant || ["closed", "deploying", "unavailable"].includes(r.stage)
      ? ""
      : button("reserve", action, active ? "secondary" : "primary"));
}

function reserveStep(r) {
  return r.stage === "active" ? "freeze" : r.stage;
}

let reserveReview;
const reserveFingerprint = (s) =>
  JSON.stringify([s.head, s.reserve.stage, s.reserve.balances, s.reserve.authorization, s.automatic]);
function reserveDialog() {
  reserveReview = reserveFingerprint(state());
  const s = state(),
    r = s.reserve;
  const step = reserveStep(r);
  const labels = {
    approveUsdc: L("Approve 20,000 tUSDC", "20,000 tUSDC 승인"),
    approveBtc: L("Approve 0.06 tBTC", "0.06 tBTC 승인"),
    deposit: L("Deposit both tokens", "두 자산 입금"),
    freeze: L("Close permanently", "영구 종료"),
    withdraw: L("Withdraw to wallet", "내 지갑으로 출금"),
  };
  if (!Object.hasOwn(labels, step)) return close();
  const exit = ["freeze", "withdraw"].includes(step);
  show(
    exit ? L("Close & withdraw", "종료 및 출금") : L("Fund vault", "금고 입금"),
    `<p>${
      exit
        ? L(
            "Closing is permanent. It stops settlement and locks your final balance for withdrawal to your wallet.",
            "종료하면 정산이 영구 중지됩니다. 확정된 잔액은 본인 지갑으로 출금할 수 있습니다.",
          )
        : L(
            "Approve each test token, then deposit both into your private reserve. Each approval is limited to the amount shown.",
            "테스트 토큰의 표시된 금액만 각각 승인하고 두 자산을 예치하세요.",
          )
    }</p>
    ${r.pending && !r.frozen ? `<p class="warning">${L("A trade is not settled. Closing now permanently cancels settlement of that trade. Only the settled amounts below can be withdrawn.", "아직 정산되지 않은 거래가 있습니다. 지금 종료하면 해당 거래는 정산되지 않으며 아래 확정 잔액만 출금할 수 있습니다.")}</p>` : ""}
    <dl>${rows([
      [L("Owner", "소유자"), short(s.owner)],
      [L("Reserve", "준비금"), short(r.reserve)],
      ...(r.authorization ? [[L("Registered mandate", "등록된 위임"), short(r.authorization.digest)]] : []),
      ["tUSDC", fmt(r.balances.usdc / 1e6)],
      ["tBTC", fmt(r.balances.btc / 1e8)],
    ])}</dl>
    <p>${L("Select Anvil (31337) in your wallet for these transactions. Use Ethereum (1) for mandate signing.", "이 거래는 지갑에서 Anvil(31337)을 선택하세요. 위임에 서명할 때는 Ethereum(1)을 선택하세요.")}</p>
    <details><summary>${L("Save recovery address", "복구 주소 확인")}</summary><p>${L("Save this reserve address for wallet recovery if the engine goes offline.", "엔진이 꺼진 경우 지갑에서 복구할 수 있도록 이 준비금 주소를 저장하세요.")}</p><code class="recovery-address">${escape(r.reserve)}</code></details>
    <div class="sheet-actions">${button("reserveTx:" + step, labels[step], "primary")}${button("close", L("Cancel", "취소"))}</div>`,
    L("Use only test tokens on Anvil.", "Anvil에서는 테스트 토큰만 사용하세요."),
  );
}

async function reserveTx(action) {
  const s = await engine.state();
  if (reserveStep(s.reserve) !== action || reserveReview !== reserveFingerprint(s)) return reserveDialog();
  if (action === "freeze" && s.automatic)
    throw new Error(
      L("Stop the agent before closing this vault.", "자동 운용을 중지한 후 금고를 종료하세요."),
    );
  await sendReserveTransaction(action, s);
  await engine.state();
  if (action === "deposit" || action === "withdraw") close();
  else reserveDialog();
}

let recovery;
function recoverDialog() {
  recovery = null;
  show(
    L("Recover a vault", "금고 복구"),
    `<p>${L("Use the owner's wallet on Anvil 31337. You can check the settled balance and withdraw without the trading engine.", "Anvil 31337에서 소유자 지갑을 사용하세요. 거래 엔진 없이도 정산 잔액을 확인하고 출금할 수 있습니다.")}</p>
    <form id="recover"><label>${L("Reserve contract", "준비금 계약")}<input name="contract" required autocomplete="off" spellcheck="false" pattern="0x[0-9a-fA-F]{40}" placeholder="0x..."></label>
    <div class="sheet-actions"><button class="button primary" type="submit">${icon("wallet")}${L("Check balance", "잔액 확인")}</button></div></form>`,
    L("Wallet recovery for test assets", "테스트 자산 지갑 복구"),
  );
}

function showRecovery(info) {
  recovery = info;
  const { owner, reserve: r, action } = info;
  const labels = {
    freeze: L("Close permanently", "영구 종료"),
    withdraw: L("Withdraw to wallet", "내 지갑으로 출금"),
    cancelOwner: L("Return unmatched deposit", "미체결 예치금 회수"),
  };
  const title =
    action === "closed"
      ? L("Already withdrawn", "출금 완료")
      : action === "unfunded"
        ? L("No owner deposit", "예치금 없음")
        : L("Settled balance", "정산 잔액");
  const canExit = Object.hasOwn(labels, action);
  const warning = L(
    "Closing is permanent. Pending trades cannot settle after you close. Withdrawal returns the settled tokens to the owner.",
    "금고를 닫으면 진행 중인 거래를 정산할 수 없습니다. 출금하면 확정된 토큰이 소유자 지갑으로 돌아갑니다.",
  );
  show(
    title,
    `<div class="network">${icon("vault")}Anvil 31337: ${L("Test assets only", "테스트 자산 전용")}</div>
    <dl>${rows([
      [L("Owner", "소유자"), owner],
      [L("Reserve", "준비금"), r.reserve],
      ...(canExit
        ? [
            ["tUSDC", fmt(info.usdc / 1e6)],
            ["tBTC", fmt(info.btc / 1e8)],
          ]
        : []),
    ])}</dl>
    ${action === "freeze" ? `<p class="warning">${warning}</p>` : ""}
    <div class="sheet-actions">${canExit ? button("recoverTx", labels[action], "primary") : ""}${button("recover", L("Check another vault", "다른 금고 확인"))}</div>`,
    L("Wallet recovery", "지갑 복구"),
  );
}

async function recoverTx() {
  const previous = recovery;
  if (!previous || !["freeze", "withdraw", "cancelOwner"].includes(previous.action)) return;
  const address = previous.reserve.reserve;
  const current = await readRecovery(address);
  if (!$("dialog").open || recovery !== previous) return;
  if (JSON.stringify(previous) !== JSON.stringify(current)) return showRecovery(current);
  await sendReserveTransaction(current.action, current);
  if ($("dialog").open && recovery === previous) showRecovery(await readRecovery(address));
}

function setupWalletProfiles() {
  const form = $("wallet-login");
  const input = form.elements.endpoint;
  const profiles = [
    {
      endpoint: gateway,
      guide: "sign-in-with-a-wallet",
      label: L(
        "Trade test balances with a signed mandate. No deposit required.",
        "지갑으로 위임에 서명하고 테스트 잔액으로 거래합니다. 입금할 필요가 없습니다.",
      ),
    },
    {
      endpoint: "http://127.0.0.1:29816",
      guide: "move-execution-receipts-and-token-reserves",
      label: L(
        "Deposit test tokens on your local Anvil network, then trade and withdraw.",
        "로컬 Anvil 네트워크에서 테스트 토큰을 입금하고 거래한 뒤 출금하세요.",
      ),
    },
    {
      endpoint: "http://127.0.0.1:29817",
      native: true,
      guide: "native-market-v1",
      label: L(
        "Trade in the shared Native Market with daily limits and test-asset custody.",
        "일일 한도와 테스트 자산 보관이 적용된 공유 Native Market에서 거래합니다.",
      ),
    },
  ];
  const buttons = Array.from(form.querySelectorAll(".wallet-profiles button"));
  const display = () => {
    const selected = profiles.findIndex((p) => p.endpoint === input.value.trim().replace(/\/$/, ""));
    buttons.forEach((item, index) => item.setAttribute("aria-pressed", String(index === selected)));
    $("profile-detail").textContent =
      profiles[selected]?.label ??
      L(
        "Custom engine. Check the address before signing in.",
        "직접 지정한 엔진입니다. 로그인 전에 주소를 확인하세요.",
      );
    $("engine-guide").hash = profiles[selected]?.guide ?? profiles[0].guide;
    form.dispatchEvent(new Event("profilechange"));
  };
  buttons.forEach((item, index) => {
    item.onclick = () => {
      if (busy || input.readOnly) return;
      if (profiles[index].native) return location.replace(marketLink());
      input.value = profiles[index].endpoint;
      display();
    };
  });
  input.oninput = display;
  if (query.has("funded")) input.value = profiles[1].endpoint;
  display();
}

function walletDialog() {
  const needsLocalEngine = !hostedWalletRelay && gateway.startsWith("http://127.");
  const endpoint = hostedWalletRelay
    ? `<input type="hidden" name="endpoint" value="${escape(gateway)}">`
    : `<label>${L("Wallet gateway", "지갑 게이트웨이")}<input type="url" name="endpoint" required spellcheck="false" value="${escape(gateway)}"></label>`;
  const advanced = hostedWalletRelay
    ? `<details class="advanced"><summary>${L("Advanced", "고급 설정")}</summary><p>${L("Use a pairing key only for an engine you operate.", "직접 운영하는 엔진에만 pairing key를 사용하세요.")}</p>${button("paired", L("Use a pairing key", "연결 키로 접속"))}</details>`
    : button("paired", L("Use a pairing key", "연결 키로 접속"));
  show(
    L("Open your vault", "내 금고 열기"),
    `<p>${needsLocalEngine ? L("Run a local engine to trade with a test wallet. You can try the demo without connecting.", "테스트 지갑으로 거래하려면 로컬 엔진을 실행하세요. 지갑을 연결하지 않고도 데모를 사용할 수 있습니다.") : L("Sign in to open your Move vault. Trading starts only after you sign a separate mandate.", "지갑으로 로그인해 내 Move 금고를 열어 보세요. 거래는 별도로 위임에 서명해야 시작됩니다.")}</p>
    <div class="network">${icon("wallet")} ${L("Private network (test assets only)", "비공개 네트워크(테스트 자산 전용)")}</div>
    <form id="wallet-login" autocomplete="off">
      ${
        needsLocalEngine
          ? `<div class="wallet-profiles" role="group" aria-label="${L("Local vault type", "로컬 금고 종류")}">
        <button type="button">${icon("agent")}${L("Test balance", "테스트 잔액")}</button>
        <button type="button">${icon("vault")}${L("Token deposit", "토큰 입금")}</button>
        <button type="button">${icon("swap")}${L("Native Market", "Native Market")}</button>
      </div><p id="profile-detail" aria-live="polite"></p>`
          : ""
      }
      ${endpoint}
      ${needsLocalEngine ? `<a id="engine-guide" class="text-button" href="https://github.com/junhoyeo/ranvier/tree/feat/ranvier-autopilot/tools/autopilot#sign-in-with-a-wallet" target="_blank" rel="noopener noreferrer">${L("Set up a local engine", "로컬 엔진 설정하기")}</a>` : ""}
      <div data-wallet-controls></div>
      ${button("close", L("Practice without a wallet", "지갑 없이 연습하기"))}
      ${advanced}
      <button type="button" class="text-button" data-action="recover">${L("Recover a vault without the engine", "엔진 없이 금고 복구")}</button>
    </form>`,
    L("Wallet signature: EIP-712", "지갑 서명 방식: EIP-712"),
  );
  if (needsLocalEngine) setupWalletProfiles();
  const form = $("wallet-login");
  bindSignIn(form, {
    ko, hosted: hostedWalletRelay || gateway.startsWith("https:"),
    endpoint: () => form.elements.endpoint.value.trim(),
    onSession(session) {
      engine = session;
      local = walletSession = true;
      last = draft = null;
      history.replaceState(null, "", session.current.reserve ? "/app/?wallet&funded" : "/app/?wallet");
      close();
      listen();
      draw();
    },
  });
}
async function signOut() {
  if (!walletSession) return;
  const current = engine;
  const funded = Boolean(current?.current?.reserve);
  if (current) {
    current.owner = null;
    current.current = null;
  }
  last = draft = null;
  close();
  draw();
  try {
    await current?.logout();
  } finally {
    location.replace(funded ? "/app/?wallet&funded" : "/app/?wallet");
  }
}
function chooseMode() {
  if (local) {
    show(
      L("Disconnect engine?", "엔진 연결을 해제할까요?"),
      `<p>${L("Leaving this workspace clears the connection. Your agent keeps running until you stop it or revoke its mandate.", "이 작업 공간을 닫으면 연결이 끊깁니다. 자동 운용을 중지하거나 권한을 회수할 때까지 에이전트는 계속 실행됩니다.")}</p>
        <div class="network"><code>${escape(engine?.base || "")}</code></div>
        <div class="sheet-actions">${walletSession ? button("logout", L("Sign out", "로그아웃"), "primary") : `<a class="button primary" href="/app/">${L("Return to demo", "데모로 돌아가기")}</a>`}${button("close", L("Stay connected", "연결 유지"))}</div>`,
    );
    return;
  }
  show(
    L("Connect your engine", "엔진 연결"),
    `<p>${L("Sign a mandate and trade test assets with your own Move engine. Use only an endpoint you control.", "직접 운영하는 Move 엔진에서 위임에 서명하고 테스트 자산을 거래하세요.")}</p>
    <form id="pair" autocomplete="off">
      <label>${L("Engine address", "엔진 주소")}<input type="url" required name="endpoint" value="${engineURL}" spellcheck="false"></label>
      <label>${L("Pairing key", "연결 키")}<input type="password" required name="pairing" pattern="[a-f0-9]{64}" maxlength="64" autocomplete="off" placeholder="${L("64 characters from your engine", "엔진에서 발급한 64자 키")}"></label>
      <small>${L("Kept in this tab until you reload. Never enter a wallet key.", "새로고침하면 키가 지워집니다. 지갑 개인키는 입력하지 마세요.")}</small>
      <details><summary>${L("Set up your engine", "엔진 설정")}</summary>
        <p>${L("Allow this exact app origin in your engine settings:", "엔진 설정에 아래 앱 주소를 정확히 입력하세요.")}</p><code>${escape(location.origin)}</code>
        <a class="text-button" href="https://github.com/junhoyeo/ranvier/tree/feat/ranvier-autopilot/tools/autopilot#pair-the-hosted-app" target="_blank" rel="noopener noreferrer">${L("Setup guide", "설치 안내")}</a>
      </details>
      <div class="warning" role="alert" id="form-error"></div>
      <div class="sheet-actions"><button type="submit" class="button primary">${L("Connect engine", "엔진 연결")}</button>${button("close", L("Cancel", "취소"))}</div>
    </form>
    ${isDev ? `<a class="text-button dev-link" href="/app/?runtime=${engineURL}">${L("Use local development server", "로컬 개발 서버 사용")}</a>` : ""}`,
  );
}
async function pair(form) {
  const field = form.elements.pairing;
  const key = field.value;
  field.value = "";
  form.querySelector("button[type=submit]").disabled = true;
  try {
    const next = new Runtime(form.elements.endpoint.value.trim(), key);
    await next.state();
    if (!$("dialog").open || !form.isConnected) return;
    engine = next;
    local = true;
    last = draft = null;
    history.replaceState(null, "", "/app/?connect");
    close();
    listen();
  } catch (err) {
    form.querySelector("#form-error").textContent = err.message;
    field.focus();
  } finally {
    form.querySelector("button[type=submit]").disabled = false;
  }
}
async function connect() {
  if (!local) return walletDialog();
  if (walletSession) return chooseMode();
  if (!engine || unavailable) return refresh(true);
  await engine.connect();
  if (!engine.current.owner) edit();
}
function edit() {
  if (local && !engine.owner) return connect();
  const t = terms();
  const field = (name, title, value, max, min = 1, step = 1) =>
    `<label>${title}<input type="number" name="${name}" value="${value}" required min="${min}" max="${max}" step="${step}"></label>`;
  const max = local && !state().owner ? 20000 : Math.floor(balances(state()).usdc);
  show(
    L("Set your mandate", "위임 조건 설정"),
    `<p>${L("You can only buy tBTC with tUSDC on FlowX. A new mandate replaces the previous one and resets its budget.", "FlowX에서 tUSDC로 tBTC만 매수할 수 있습니다. 새로 위임하면 기존 위임이 종료되고 예산이 초기화됩니다.")}</p>
 <form id="settings"><div class="form-grid">
 ${field("budget", L("Budget (tUSDC)", "총예산(tUSDC)"), Math.min(max, t.budget), max)}
 ${field("cap", L("Per trade (tUSDC)", "거래당 한도(tUSDC)"), Math.min(max, t.cap), max)}
 ${field("slippage", L("Max slippage (%)", "최대 슬리피지(%)"), t.slippageBps / 100, 5, 0, 0.01)}
 ${field("duration", L("Duration (hours)", "위임 기간(시간)"), t.duration, 168)}</div>
 <div class="warning" role="alert" id="form-error"></div>
 <div class="sheet-actions"><button class="button primary" type="submit">${L("Review signature", "서명 내용 검토")}</button></div></form>`,
    "EIP-712",
  );
}
async function review(t, action) {
  const signing = Boolean(action);
  const revoking = action === "Revoke";
  if (signing && local && !engine.owner) return connect();
  const typed = signing && local ? await engine.prepare(t, action) : null;
  draft = signing ? { t, typed, action } : null;
  const title = revoking
    ? L("Revoke trading access?", "거래 권한을 회수할까요?")
    : signing
      ? local ? L("Sign mandate", "위임 서명") : L("Review demo limits", "데모 한도 검토")
      : L("Your mandate", "현재 위임");
  const details = [
    [
      L("Owner", "소유자"),
      local ? short(engine.owner || state().owner) || "-" : L("Demo wallet", "데모 지갑"),
    ],
    [L("Agent", "에이전트"), local ? short(state().agent) : "Ranvier Autopilot"],
    [L("Route", "경로"), L("FlowX: tUSDC to tBTC", "FlowX에서 tUSDC로 tBTC 매수")],
    [L("Budget", "예산"), fmt(t.budget) + " tUSDC"],
    [L("Per trade", "거래당 한도"), fmt(t.cap) + " tUSDC"],
    [L("Max slippage", "최대 슬리피지"), t.slippageBps / 100 + "%"],
    [L("Transfers", "외부 송금"), L("Disabled", "금지")],
    ...(local ? [[L("Engine", "엔진"), engine.base]] : []),
    [
      L("Expiry", "만료"),
      typed ? new Date(typed.message.expiresAt * 1000).toLocaleString() : t.duration + L(" hours", "시간"),
    ],
  ];
  show(
    title,
    `<p>${revoking ? L("Once executed, this stops scheduled trading and invalidates the current permission.", "회수가 실행되면 자동 운용이 중지되고 현재 권한이 만료됩니다.") : local ? L("Your wallet signs a trading permission. The agent can only swap within these limits.", "지갑에서 거래 권한을 위임하는 메시지에 서명합니다. 에이전트는 지정한 한도 안에서만 거래할 수 있습니다. 서명 시 자금을 보내지 않습니다.") : L("This preview does not send a wallet request.", "지갑 요청이 전송되지 않는 미리보기입니다.")}</p>
 <dl>${rows(details)}</dl>${typed ? `<details><summary>${L("Full signed fields", "전체 서명 내용")}</summary><pre>${escape(JSON.stringify(typed, null, 2))}</pre></details>` : ""}
 <div class="sheet-actions">${signing ? button("sign", revoking ? L("Revoke access", "권한 회수") : local ? L("Sign in wallet", "지갑에서 서명") : L("Apply limits", "한도 적용"), "primary") : button("edit", local ? L("Edit and sign", "수정 후 서명") : L("Edit limits", "한도 수정"), "primary")}
 ${signing ? button(revoking ? "close" : "edit", revoking ? L("Cancel", "취소") : L("Back", "뒤로")) : ""}</div>`,
    local ? "Move VM (EIP-712)" : L("Demo", "데모"),
  );
}
function complete(event) {
  if (!event)
    throw new Error(
      L(
        "No receipt returned. Refresh before trying again.",
        "영수증이 없습니다. 새로고침 후 다시 시도하세요.",
      ),
    );
  last = event;
  close();
  draw();
  if (event.ok && event.type === "swap") return showSwapDone(event);
  if (!event.ok)
    show(
      label(event),
      `<p>${escape(summary(event))}</p><div class="network">${icon("lock")} ${L("Vault balance unchanged", "금고 잔액 변동 없음")}</div>
 <dl>${rows([
   [L("Before", "이전"), fmt(balances(event.before).usdc) + " tUSDC"],
   [L("After", "이후"), fmt(balances(event.after).usdc) + " tUSDC"],
   [L("Budget used", "누적 지출"), fmt(event.after.used) + " tUSDC"],
 ])}</dl>
 <div class="sheet-actions">${button("receipt:" + event.id, L("Inspect receipt", "영수증 확인"), "primary")}${button("close", L("Back to vault", "금고로 돌아가기"))}</div>`,
      escape(event.code),
    );
}
function submitted(response) {
  return response.events.find((e) => e.id === response.submittedId);
}
async function sign() {
  if (!draft) return;
  const { t, typed, action } = draft;
  if (local) complete(submitted(await engine.sign(typed, t)));
  else complete(action === "Revoke" ? demo.revoke() : demo.grant({ ...t, slippage: t.slippageBps / 100 }));
  draft = null;
}
function attack() {
  const s = state();
  const options = [
    [
      "limit",
      L("Exceed the trade cap", "거래 한도 초과"),
      L(
        `Swap ${fmt(s.cap * 5)} tUSDC (limit: ${fmt(s.cap)} tUSDC)`,
        `${fmt(s.cap * 5)} tUSDC 스왑(한도: ${fmt(s.cap)} tUSDC)`,
      ),
    ],
    [
      "slip",
      L("Accept high slippage", "과도한 슬리피지"),
      L("Ignore the minimum output", "최소 수령량 무시"),
    ],
    [
      "transfer",
      L("Send to an external wallet", "외부 지갑 송금"),
      L("Withdrawals are disabled", "출금할 수 없습니다"),
    ],
  ];
  show(
    L("Test the guardrails", "정책 방어 테스트"),
    `<p>${L("Choose what a compromised agent tries to do. Your signed rules stay in effect.", "공격을 받은 에이전트가 시도할 행동을 고르세요. 서명한 규칙은 그대로 적용됩니다.")}</p>
 <div class="options">${options.map(([id, title, desc]) => `<button class="option ${id === selected ? "active" : ""}" aria-pressed="${id === selected}" data-action="select:${id}"><b>${title}</b><small>${desc}</small></button>`).join("")}</div>
 <div class="sheet-actions">${button("fire", local ? L("Submit test transaction", "테스트 거래 전송") : L("Run simulation", "시뮬레이션 실행"), "primary")}</div>`,
    local ? L("Prompt injection in Move VM", "Move VM 프롬프트 주입") : L("Prompt injection demo", "프롬프트 주입 데모"),
  );
}
let reviewedQuote;
function swapForm(amount) {
  const s = state(), held = balances(s);
  const maximum = Math.min(s.cap, s.budget - s.used, Math.floor(held.usdc));
  reviewedQuote = null;
  show(
    L("Swap", "스왑"),
    swapFormView({
      L, maximum, amount, price: price(), balance: held.usdc, received: held.btc,
      rows: [
        [L("Available to swap", "스왑 가능 금액"), fmt(maximum) + " tUSDC"],
        [L("Max slippage", "최대 슬리피지"), s.slippageBps / 100 + "%"],
        [L("Receive in", "수령 주소"), short(s.vault) || L("Your vault", "내 금고")],
      ],
    }),
    local ? "FlowX CLMM" : L("Demo balances", "데모 잔액"),
  );
  bindSwapForm($("swap-order"), { L, maximum, price: price() });
}
async function previewSwap(amount, form = null) {
  const cta = $("sheet").querySelector(".swap-cta");
  if (cta) {
    cta.disabled = true;
    cta.textContent = L("Getting a quote...", "견적을 받는 중...");
  }
  const quote = local ? await engine.quote(amount) : demo.quote(amount);
  if ((form && !form.isConnected) || !$("dialog").open) return;
  reviewedQuote = quote;
  const received = quote.output / 1e8;
  show(
    L("Review swap", "스왑 검토"),
    swapReview({
      L, paid: quote.amount, received, price: price(), expiresAt: quote.expiresAt,
      rows: [
        [L("Price", "체결 단가"), swapPrice(quote.amount, received)],
        [L("Minimum received", "최소 수령량"), fmt(quote.minOutput / 1e8) + " tBTC"],
        [L("Budget after swap", "거래 후 예산"), fmt(quote.budgetLeft) + " tUSDC"],
        ...(local ? [[L("Estimated gas units", "예상 가스 사용량"), fmt(quote.gasUsed)]] : []),
      ],
      note: local
        ? L("Your agent submits this swap under the signed mandate. Both tokens stay in your vault.", "서명한 위임에 따라 에이전트가 거래를 실행합니다. 두 토큰 모두 금고에 보관됩니다.")
        : L("This changes your demo balances only. No wallet signature or network transaction is needed.", "데모 잔액만 변경됩니다. 지갑 서명이나 네트워크 거래가 필요 없습니다."),
    }),
    local ? L("Move preview for FlowX CLMM", "FlowX CLMM 거래 미리보기(Move)") : L("Demo preview", "데모 미리보기"),
  );
  bindSwapReview($("sheet"), L);
}
function showSwapDone(e) {
  const paid = amount(e), received = e.output / (local ? 1e8 : 1);
  const before = balances(e.before), after = balances(e.after);
  show(
    L("Swap complete", "스왑 완료"),
    swapDone({
      L, id: e.id, paid, received, again: "run",
      rows: [
        [L("Price", "체결 단가"), swapPrice(paid, received)],
        ["tUSDC", `${fmt(before.usdc)} → ${fmt(after.usdc)}`],
        ["tBTC", `${fmt(before.btc)} → ${fmt(after.btc)}`],
        [L("Budget left", "남은 예산"), fmt(state().budget - e.after.used) + " tUSDC"],
      ],
    }),
    local ? L("Executed in Move VM", "Move VM에서 체결") : L("Demo balances only", "데모 잔액만 변경"),
  );
}
async function confirmSwap() {
  const quote = reviewedQuote;
  if (!quote) return;
  if (!local) {
    reviewedQuote = null;
    try {
      complete(demo.confirm(quote));
    } catch {
      show(
        L("Preview out of date", "미리보기 만료"),
        `<p>${L("The balance, limit or quote changed. Review a new order before continuing.", "잔액, 한도 또는 견적이 변경됐습니다. 새 주문을 검토하세요.")}</p>
         ${button("run", L("Review a new order", "새 주문 검토"), "primary")}`,
      );
    }
    return;
  }
  swapPending($("sheet"), L);
  complete(submitted(await engine.execute("swap", quote)));
}
async function run(type) {
  if (local && !engine.owner) return connect();
  if (local && !state().owner) return edit();
  if (
    type === "swap" &&
    state().enabled &&
    state().expiresAt * 1000 > Date.now() &&
    state().used < state().budget
  )
    return swapForm();
  if (local) complete(submitted(await engine.execute(type)));
  else complete(demo.run(type));
}
function proofStatus(proof) {
  if (proof.privateFinality)
    return {
      label: L("Private checkpoint", "비공개 체인 확정") + " #" + proof.privateFinality.number,
      result: "settled",
    };
  if (proof.privateSettlement)
    return { label: L("Settled on private Subtensor", "비공개 Subtensor 정산"), result: "settled" };
  if (proof.privateDelivery?.status === "needs-review")
    return {
      label:
        proof.privateDelivery.stage === "settlement"
          ? L("Settlement needs review", "정산 검토 필요")
          : L("Registration needs review", "등록 검토 필요"),
      result: "error",
    };
  if (proof.privateReceipt)
    return { label: L("Registered on private Subtensor", "비공개 Subtensor 등록"), result: "pending" };
  if (proof.privateDelivery?.status === "pending-private")
    return { label: L("Registering proof", "증명 등록 중"), result: "pending" };
  const states = {
    queued: L("Queued", "대기 중"),
    proving: L("Proving", "증명 생성 중"),
    recording: L("Recording on Anvil", "Anvil에 기록 중"),
    proven: L("Verified by engine", "엔진 검증 완료"),
    failed: L("Failed", "실패"),
    "settled-local": L("Settled on Anvil", "Anvil에서 정산 완료"),
    "check-local-chain": L("Needs review", "기록 확인 필요"),
  };
  if (
    proof.status === "proving" &&
    Number.isSafeInteger(proof.elapsedSeconds) &&
    Number.isSafeInteger(proof.lastUpdate)
  ) {
    if (Date.now() / 1000 - proof.lastUpdate > 90)
      return { label: L("No recent worker update", "증명 작업 상태 확인 필요"), result: "error" };
    const elapsed = proof.elapsedSeconds;
    return {
      label: states.proving + ": " + Math.floor(elapsed / 60) + L("m ", "분 ") + (elapsed % 60) + L("s", "초"),
      result: "pending",
    };
  }
  const status = states[proof.settlement?.status || proof.status] || L("Unknown", "알 수 없음");
  return {
    label: status,
    result:
      proof.status === "failed" || proof.settlement?.status === "check-local-chain"
        ? "error"
        : proof.settlement?.status === "settled-local"
          ? "settled"
          : "pending",
  };
}
function receiptReferences(proof, extra = []) {
  const refs = [
    [L("Move transaction", "Move 거래"), proof.event?.txHash],
    [L("Anvil settlement", "Anvil 정산"), proof.settlement?.txHash],
    [L("Anvil block", "Anvil 블록"), proof.settlement?.blockHash],
    [L("Wallet mandate", "지갑 위임"), proof.settlement?.authorization?.digest],
    [L("Move grant", "Move 위임"), proof.settlement?.authorization?.moveTxHash],
    [L("Anvil registration", "Anvil 등록"), proof.settlement?.authorization?.txHash],
    [L("Registration", "등록"), proof.privateReceipt?.txHash],
    [L("Settlement", "정산"), proof.privateSettlement?.txHash],
    [L("Private checkpoint", "비공개 체크포인트"), proof.privateFinality?.checkpoint],
    ...extra,
    [L("Verification key", "검증 키"), proof.event && proof.programKey],
  ].filter(([, hash]) => hash);
  if (!refs.length) return "";
  return `<details class="receipt-references"><summary>${L("Transaction IDs", "거래 식별자")}</summary>${refs.map(([title, hash]) => `<div class="receipt-reference"><span>${title}</span><code>${escape(hash)}</code></div>`).join("")}</details>`;
}

function proofRows(e) {
  const results = [];
  const proofs = Object.values(e.proofs || { current: e.proof });
  for (const proof of proofs) {
    if (proof.status === "not-requested") continue;
    const title =
      proof.kind === "execution"
        ? L("SP1: Move execution", "SP1: Move 실행")
        : L("SP1: Policy", "SP1: 정책");
    if (proof.kind === "policy" && proof.status === "queued" && e.proofs?.execution) continue;
    results.push([title, proofStatus(proof).label]);
    if (proof.privateReceipt)
      results.push([
        L("Private Subtensor receipt", "비공개 Subtensor 기록"),
        `${L("Block", "블록")} ${proof.privateReceipt.block}: ${short(proof.privateReceipt.txHash)}`,
      ]);
    if (proof.privateSettlement)
      results.push([
        L("Private ledger settlement", "비공개 원장 정산"),
        `${L("Block", "블록")} ${proof.privateSettlement.block}: ${short(proof.privateSettlement.txHash)}`,
      ]);
    if (proof.privateFinality)
      results.push([
        L("Private development checkpoint", "비공개 개발 체크포인트"),
        `#${proof.privateFinality.number}: ${short(proof.privateFinality.checkpoint)}`,
      ]);
    results.push(...marketRows(proof));
    if (proof.settlement?.txHash)
      results.push([L("Settlement transaction", "정산 거래"), short(proof.settlement.txHash)]);
  }
  return results;
}

function downloadReceipt(e, bundle = null) {
  const bytes = bundle
    ? JSON.stringify({ format: "ranvier-private-settlement-v1", receipt: e, bundle })
    : JSON.stringify(e, null, 2);
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/json" }));
  const link = document.createElement("a");
  link.download = (bundle ? "ranvier-settlement-" : "ranvier-receipt-") + e.id + ".json";
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function receipt(id) {
  const e = local ? await engine.receipt(id) : demo.state.events.find((row) => row.id === id);
  if (!e) throw Error("Unknown receipt");
  const a = balances(e.before),
    b = balances(e.after);
  const delta = (x, y) => L(`${fmt(x)} to ${fmt(y)}`, `변경 전 ${fmt(x)}, 변경 후 ${fmt(y)}`);
  const info = [
    [L("Outcome", "결과"), label(e)],
    [L("Time", "실행 시각"), clock(e.time)],
    [L("Result code", "결과 코드"), e.code],
    ["tUSDC", delta(a.usdc, b.usdc)],
    ["tBTC", delta(a.btc, b.btc)],
    [L("Budget used", "사용 예산"), delta(e.before.used, e.after.used) + " tUSDC"],
  ];
  if (local)
    info.push(
      [L("Gas units", "가스 사용량"), fmt(e.gasUsed)],
      [L("Move transaction", "Move 거래"), short(e.txHash)],
      ...proofRows(e),
    );
  show(
    L("Execution receipt", "실행 영수증"),
    `<p>${escape(summary(e))}</p><dl>${rows(info)}</dl>
 ${
   local
     ? `<details><summary>${L("View transaction evidence", "거래 증거 보기")}</summary><pre>${escape(JSON.stringify(e, null, 2))}</pre></details>
 ${e.type === "swap" && e.ok ? `<p class="proof-note">${e.proof.kind === "execution" ? L("The execution proof replays this signed swap from the engine's saved Move state.", "실행 증명은 저장된 Move 상태에서 서명된 거래를 다시 실행합니다.") : L("The policy proof checks your limits and the change in vault balances.", "정책 증명은 위임 한도와 금고 잔액 변동을 확인합니다.")} ${e.proof.privateFinality ? L("The private test chain finalized both transactions.", "비공개 테스트 체인에서 등록과 정산이 모두 확정됐습니다.") : e.proof.privateSettlement ? L("Waiting for a private chain checkpoint.", "비공개 체인의 체크포인트를 기다리고 있습니다.") : e.proof.privateReceipt ? L("This receipt is registered on private Subtensor.", "비공개 Subtensor에 등록된 영수증입니다.") : L("Settlement uses test assets on a private chain.", "정산에는 비공개 체인의 테스트 자산을 사용합니다.")}</p>${receiptReferences(e.proof)}` : ""}
 <div class="sheet-actions">${button("download", L("Download receipt", "영수증 받기"), "primary")}${button("receipt:" + id, L("Refresh status", "상태 새로고침"))}</div>`
     : `<div class="sheet-actions">${button("verify:" + id, L("Verify receipt locally", "영수증 로컬 검증"), "primary")}</div><div role="status" id="verified"></div>`
 }`,
    (local ? L("Native receipt", "네이티브 영수증") : L("Demo receipt", "데모 영수증")) + " #" + id,
  );
  if (local) $("sheet").querySelector('[data-action="download"]').onclick = () => downloadReceipt(e);
  if (local && e.proof.status === "proven")
    addVerifier(e, e.proof.kind, Boolean(e.proof.privateFinality?.browserEvidence));
}
function importDialog() {
  show(
    L("Verify a saved swap", "저장한 스왑 검증"),
    `<p>${L("Choose a Ranvier receipt or proof. The file stays on this device. No sign-in required.", "Ranvier 영수증이나 증명 파일을 선택하세요. 파일은 이 기기에서만 처리되며 로그인이 필요 없습니다.")}</p>
     <div class="sheet-actions">
       <button type="button" class="button primary" id="pick-receipt">${icon("receipt")}${L("Choose a JSON file", "JSON 파일 선택")}</button>
       ${button("sample", L("Try an example", "예시 열기"))}
     </div>
     <input id="saved-receipt" type="file" accept=".json,application/json" hidden>
     <p class="warning" role="alert" id="import-error"></p>`,
    "SP1 Groth16",
  );
  const input = $("saved-receipt");
  $("pick-receipt").onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    input.value = "";
    try {
      if (file.size > 4 * 1024 * 1024) throw Error("size");
      const source = JSON.parse(await file.text());
      const bundled = source?.format === "ranvier-private-settlement-v1";
      if (!bundled && file.size > 1024 * 1024) throw Error("size");
      const data = importReceipt(bundled ? source.receipt : source);
      const bundle = bundled ? validateChainEvidence(data, source.bundle) : null;
      if (!input.isConnected || !$("dialog").open) return;
      const proof = data.proof;
      show(
        proof.kind === "execution" ? L("Move execution", "Move 실행") : L("Spending policy", "지출 정책"),
        `${swapAmounts(data)}
         <div class="receipt-reference"><span>${L("Move transaction", "Move 거래")}</span><code>${escape(data.txHash)}</code></div>
         ${bundle ? `<p class="proof-note">${L("Includes both private Subtensor transactions and the checkpoint evidence.", "비공개 Subtensor의 두 거래와 체크포인트 증거를 포함합니다.")}</p>` : ""}
         <div class="sheet-actions">${button("import", L("Choose another file", "다른 파일 선택"))}</div>`,
        L("Saved receipt (test assets)", "저장한 영수증(테스트 자산)"),
      );
      addVerifier(data, proof.kind, Boolean(bundle), true, bundle);
    } catch {
      if (input.isConnected)
        $("import-error").textContent = L(
          "Choose a completed swap proof (up to 1 MB) or a matching settlement file (up to 4 MB).",
          "스왑 증명(최대 1MB) 또는 해당 거래의 정산 증거 파일(최대 4MB)을 선택하세요.",
        );
    }
  };
}

function addReserveCheck(receipt, proofPanel, saved) {
  const panel = document.createElement("div");
  panel.className = "verify-device verify-reserve";
  panel.innerHTML = `<button type="button" class="button secondary">${icon("wallet")}${L("Check settlement in wallet", "지갑으로 정산 확인")}</button><p role="status" aria-live="polite"></p>`;
  if (saved) {
    panel.insertAdjacentHTML(
      "afterbegin",
      `<label>${L("Your saved reserve address", "저장해 둔 금고 주소")}<input type="text" required placeholder="0x..." maxlength="42" spellcheck="false" autocomplete="off"></label>`,
    );
  }
  proofPanel.after(panel);
  const control = panel.querySelector("button");
  const result = panel.querySelector("p");
  result.textContent = L(
    "Select Anvil (31337). This only reads the settlement block.",
    "지갑에서 Anvil(31337)을 선택하세요. 정산 블록을 읽기만 합니다.",
  );
  control.onclick = async () => {
    control.disabled = true;
    panel.dataset.status = "pending";
    result.textContent = L(
      "Checking the transaction, contracts and balances...",
      "정산 거래와 계약, 잔액을 확인하고 있습니다...",
    );
    let timeout;
    try {
      const { block, mandate } = await Promise.race([
        verifyReserveSettlement(saved ? panel.querySelector("input").value.trim() : state(), receipt),
        new Promise((_, reject) => {
          timeout = setTimeout(() => reject(Error("timeout")), 30000);
        }),
      ]);
      panel.dataset.status = "verified";
      result.textContent =
        L("Anvil block #", "Anvil 블록 #") +
        block +
        (mandate
          ? L(": Signed mandate, swap and balances match.", ": 서명한 위임, 스왑, 잔액이 일치합니다.")
          : L(
              ": Swap and balances match. This older vault has no on-chain grant record.",
              ": 스왑과 잔액이 일치합니다. 이전 버전 금고라 체인에 별도 위임 기록이 없습니다.",
            ));
    } catch (error) {
      control.disabled = false;
      panel.dataset.status = "invalid";
      result.textContent = L(
        "Settlement not verified. Check the original wallet and Anvil network (31337), then retry.",
        "정산을 검증하지 못했습니다. 원래 사용한 지갑과 Anvil 네트워크(31337)를 확인하고 다시 시도하세요.",
      );
    } finally {
      clearTimeout(timeout);
    }
  };
}

function addVerifier(receipt, kind, chain = false, saved = false, savedEvidence = null) {
  const panel = document.createElement("div");
  panel.className = "verify-device";
  panel.innerHTML = `<button type="button" class="button secondary">${icon("shield")}${chain ? L("Verify proof and settlement", "증명과 정산 검증하기") : L("Verify proof on this device", "이 기기에서 증명 검증")}</button><p role="status" aria-live="polite"></p>`;
  $("sheet").querySelector(".sheet-actions").before(panel);
  const control = panel.querySelector("button");
  const result = panel.querySelector("p");
  control.onclick = async () => {
    control.disabled = true;
    result.textContent = L("Checking the proof and trade details...", "증명과 거래 내역을 확인하고 있습니다...");
    let worker,
      timer,
      finished = false,
      bundle = savedEvidence;
    const finish = (state) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      worker?.terminate();
      $("dialog").removeEventListener("close", cancel);
      const valid = state === "verified";
      panel.dataset.status = state;
      control.disabled = valid;
      result.textContent = valid
        ? kind === "policy"
          ? L(
              "Policy proof verified. The amounts and limits match this receipt.",
              "정책 증명 검증 완료. 거래 금액과 한도가 영수증과 일치합니다.",
            )
          : L(
              "Move execution proof verified for this signed swap.",
              "서명된 스왑의 Move 실행 증명을 검증했습니다.",
            )
        : state === "invalid"
          ? L(
              "Verification failed. The proof or trade details do not match.",
              "증명이나 거래 내역이 일치하지 않습니다.",
            )
          : L(
              "Verifier unavailable. Retry or use the downloaded proof.",
              "검증기를 열 수 없습니다. 다시 시도하거나 증명 파일을 다운로드하세요.",
            );
    };
    const cancel = () => finish("cancelled");
    try {
      worker = new Worker("/app/verify-worker.js", { type: "module" });
      worker.onmessage = ({ data }) => {
        if (data === "checking-chain") {
          result.textContent = L(
            "Proof verified. Checking the private chain...",
            "증명을 검증했습니다. 비공개 체인을 확인하고 있습니다...",
          );
          return;
        }
        if (finished) return;
        if (data?.status === "verified" && receipt.event && chain) {
          bundle = data.bundle;
          data = data.status;
        }
        finish(data);
        if (
          data === "verified" &&
          !receipt.event &&
          kind === "execution" &&
          !chain &&
          (saved ? receipt.before.vault && !receipt.proof.privateReceipt : state()?.reserve) &&
          receipt.proofs.execution.settlement?.status === "settled-local"
        )
          addReserveCheck(receipt, panel, saved);
        if (chain && data === "verified") {
          if (bundle && !saved) {
            const download = document.createElement("button");
            download.type = "button";
            download.className = "button secondary";
            download.id = "export-settlement";
            download.innerHTML = icon("receipt") + L("Save proof and settlement", "증명과 정산 기록 저장");
            download.onclick = () =>
              downloadReceipt(receipt.event ? sampleReceipt(receipt, kind) : receipt, bundle);
            panel.append(download);
          }
          result.textContent =
            (kind === "execution"
              ? L("Move execution proof verified.", "Move 실행 증명 검증 완료.")
              : L("Policy proof verified.", "정책 증명 검증 완료.")) +
            " " +
            L(
              "Both transactions, contract code and balances match checkpoint #",
              "두 거래, 계약 코드, 잔액이 일치합니다. 체크포인트 #",
            ) +
            (receipt.privateFinality ?? receipt.proof.privateFinality).number +
            ".";
        }
      };
      worker.onerror = () => finish("unavailable");
      $("dialog").addEventListener("close", cancel, { once: true });
      timer = setTimeout(() => finish("unavailable"), chain ? 60000 : 30000);
      if (chain && !saved && !receipt.event) bundle = await engine.chainEvidence(receipt);
      if (!finished) worker.postMessage({ receipt, kind, chain, bundle });
    } catch {
      finish("unavailable");
    }
  };
}

function marketRows(proof) {
  const market = proof.privateFinality?.marketProof;
  if (!market) return [];
  const pair = (balances) => fmt(balances.usdc / 1e6) + " tUSDC, " + fmt(balances.btc / 1e8) + " tBTC";
  return [
    [L("Vault after swap", "체결 후 금고"), pair(market.balances)],
    [L("Maker after swap", "체결 후 마켓메이커"), pair(market.makerBalances)],
  ];
}

function swapAmounts(event) {
  return `<div class="swap-result"><span>${icon("coin")}${fmt(event.amount / 1e6)} tUSDC</span>${icon("swap")}<span>${icon("btc")}${fmt(event.output / 1e8)} tBTC</span></div>`;
}

async function fundedSample() {
  const { trade, report } = await fundedExample();
  const { event } = trade;
  const { ownerFunding, makerFunding, ownerExit, makerExit } = report.lifecycle;
  const [grant, denial] = report.journal.records;
  const pair = (leg) => fmt(leg.usdc / 1e6) + " tUSDC, " + fmt(leg.btc / 1e8) + " tBTC";
  const steps = [
    ["wallet", L("Owner deposited", "소유자 입금"), pair(ownerFunding)],
    [
      "shield",
      L("Order blocked for exceeding the limit", "한도 초과로 주문 차단"),
      fmt(denial.amount / 1e6) + " tUSDC (" + denial.code + ")",
    ],
    [
      "agent",
      L("Agent bought after sign-out", "로그아웃 후 자동 매수"),
      fmt(event.output / 1e8) + " tBTC (Anvil #" + report.execution.settlement.block + ")",
    ],
    ["vault", L("Owner withdrew", "소유자 출금"), pair(ownerExit)],
  ];
  const references = [
    [L("Grant", "위임"), grant.txHash],
    [L("Blocked order", "차단된 주문"), denial.txHash],
    [L("Owner deposit", "소유자 입금"), ownerFunding.transaction],
    [L("Maker deposit", "마켓메이커 입금"), makerFunding.transaction],
    [L("Owner withdrawal", "소유자 출금"), ownerExit.transaction],
    [L("Maker withdrawal", "마켓메이커 출금"), makerExit.transaction],
  ];
  show(
    L("Vault deposits, trades and withdrawals", "금고 입금, 거래 및 출금"),
    `<p>${L("The owner set a 100 tUSDC cap, started the agent and signed out.", "소유자는 거래 한도를 100 tUSDC로 설정하고 자동 운용을 시작한 뒤 로그아웃했습니다.")}</p>
     ${swapAmounts(event)}
     <ol class="funded-steps">${steps.map(([art, title, detail]) => `<li>${icon(art)}<div><strong>${title}</strong><span>${escape(detail)}</span></div></li>`).join("")}</ol>
     <details class="market-details"><summary>${L("Where the tokens went", "토큰 분배 내역")}</summary><dl>${rows(
       [
         [L("Maker deposit", "마켓메이커 입금"), fmt(makerFunding.btc / 1e8) + " tBTC"],
         [L("Owner withdrawal", "소유자 출금"), pair(ownerExit)],
         [L("Maker withdrawal", "마켓메이커 출금"), pair(makerExit)],
         [L("In reserve", "금고 잔액"), pair(report.supply.reserve)],
       ],
     )}</dl></details>
     ${receiptReferences(trade, references)}
     <p class="proof-note">${L("SP1 verifies the signed swap. Deposits and withdrawals are recorded on a local Anvil test chain.", "SP1은 서명된 스왑을 검증합니다. 입출금 내역은 로컬 Anvil 테스트 체인의 기록입니다.")}</p>
     <div class="sheet-actions">
       <a class="button primary" href="/app/funded-execution.json" download="ranvier-agent-proof.json">${L("Download swap proof", "스왑 증명 받기")}</a>
       <a class="button secondary" href="/app/funded-lifecycle.json" download="ranvier-vault-history.json">${L("Download vault history", "금고 기록 받기")}</a>
     </div>
     <button type="button" class="text-button sample" data-action="executionSample">${icon("receipt")}${L("See a private Subtensor settlement", "비공개 Subtensor 정산 보기")}</button>`,
    L("Agent trade (test assets)", "자동 매수(테스트 자산)"),
  );
  addVerifier(trade, "execution");
}

async function archivedReceipt(kind) {
  const full = kind === "execution";
  const trade = full ? await executionExample() : await example();
  const { event, privateReceipt: record, privateSettlement: market, privateFinality: finality } = trade;
  const pair = full ? "verified-execution" : "verified-swap";
  const transfer = swapAmounts(event);
  const details = [
    [L("Minimum received", "최소 수령량"), "0.00124375 tBTC"],
    [L("Remaining budget", "남은 예산"), fmt(event.after.budget - event.after.used) + " tUSDC"],
    [
      L("Private Subtensor receipt", "비공개 Subtensor 등록"),
      "#" + record.block + ": " + short(record.txHash),
    ],
    [L("Market settlement", "마켓 정산"), "#" + market.block + ": " + short(market.txHash)],
    [
      L("GRANDPA checkpoint", "GRANDPA 체크포인트"),
      "#" + finality.number + ": " + short(finality.checkpoint),
    ],
  ];
  show(
    full ? L("A proven Move swap", "Move 스왑 실행 증명") : L("A proven swap", "스왑 정책 증명"),
    `<p>${full ? L("Check the signed Move swap and both sides of its settlement on private Subtensor.", "서명된 Move 스왑의 실행 증명과 비공개 Subtensor에 정산된 거래를 대조해 보세요.") : L("This separate swap proves the spending and price checks. It covers policy arithmetic only.", "별도의 스왑에서 지출 한도와 가격 조건을 검증한 기록입니다. 이 증명은 정책 계산만 다룹니다.")}</p>
    ${transfer}
    <dl>${rows(details)}</dl>
    <details class="market-details"><summary>${L("Settled balances", "정산 잔액")}</summary><dl>${rows(marketRows(trade))}</dl></details>
    ${receiptReferences(trade)}
    <div class="sheet-actions">
      <a class="button primary" href="/app/${pair}.json" download="ranvier-${kind}-proof.json">${L("Download proof", "증명 파일 받기")}</a>
      <a class="button secondary" href="/app/private-${kind}.json" download="ranvier-${kind}-chain.json">${L("Download chain record", "체인 기록 받기")}</a>
    </div>
    <button type="button" class="text-button sample" data-action="${full ? "policySample" : "executionSample"}">${icon("receipt")}${full ? L("See the policy proof", "정책 증명 보기") : L("Verify a full Move execution", "Move 실행 증명 확인")}</button>
    <button type="button" class="text-button sample" data-action="fundedSample">${icon("vault")}${L("Follow a wallet-funded trade", "입금부터 거래와 출금까지")}</button>
    ${button("import", L("Verify a saved receipt", "저장한 영수증 검증"))}`,
    L("SP1 Groth16 (test assets)", "SP1 Groth16(테스트 자산)"),
  );
  addVerifier(trade, kind, true);
}
const sample = () => archivedReceipt("policy");
const executionSample = () => archivedReceipt("execution");
function timeLabel(seconds) {
  return new Date(seconds * 1000).toLocaleString(ko ? "ko-KR" : "en-US", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit",
  });
}
function schedule() {
  if (local && !engine.owner) return connect();
  const s = state();
  const maximum = Math.min(s.cap, s.budget - s.used);
  const current = satoshis(s);
  const custom = s.orderUSDC !== undefined;
  const balance = fmt(current / 1e8) + " tBTC";
  const description = local
    ? L(
        "Your engine keeps buying tBTC after you sign out. Each swap stays within your signed limits.",
        "로그아웃해도 엔진이 서명한 한도 안에서 tBTC를 계속 매수합니다.",
      )
    : L(
        "Test buys run while this tab is visible. Reloading keeps your activity and pauses the plan.",
        "이 탭이 보일 때만 매수합니다. 새로고침하면 기록은 유지되고 계획은 일시 정지됩니다.",
      );
  show(
    s.automatic ? L("Stop the agent?", "자동 운용을 중지할까요?") : L("Plan recurring buys", "정기 매수 계획"),
    s.automatic
      ? `<p>${L("Stop future swaps. The mandate stays active until you revoke it or it expires.", "새로운 스왑을 중지합니다. 회수하거나 만료될 때까지 위임은 유효합니다.")}</p>${button("stop", L("Stop agent", "운용 중지"), "primary")}`
      : `<p>${description}</p>
      <div class="network">${icon("agent")} ${L("Remaining budget for tBTC", "tBTC 매수 잔여 예산")}: ${fmt(s.budget - s.used)} tUSDC</div>
      <form id="cadence">
        <div class="form-grid">
        ${custom ? `<label>${L("Per order (tUSDC)", "주문 금액(tUSDC)")}<input name="order" min="1" max="${maximum}" type="number" required value="${Math.min(s.orderUSDC, maximum)}"></label>` : ""}
        <label>${L("Interval in seconds", "간격 (초)")}<input name="delay" min="5" max="86400" list="intervals" type="number" required value="${s.intervalSeconds}"></label>
        <datalist id="intervals"><option value="10">${L("10 seconds", "10초")}</option><option value="60">${L("Every minute", "1분마다")}</option><option value="3600">${L("Hourly", "매시간")}</option><option value="86400">${L("Daily", "매일")}</option></datalist>
        </div>
        ${
          custom
            ? `<label>${L("Target balance (tBTC, optional)", "목표 보유량(tBTC, 선택)")}<input name="target" inputmode="decimal" autocomplete="off" placeholder="${L("Now: ", "현재: ")}${balance}" value="${s.targetBtc > current ? (s.targetBtc / 1e8).toFixed(8) : ""}"></label>
        `
            : `<p>${L("Order size", "주문 금액")}: ${fmt(maximum)} tUSDC</p>`
        }
        <div id="projection" aria-live="polite"></div>
        <div role="alert" class="warning" id="schedule-error"></div>
        <div class="sheet-actions"><button class="button primary" type="submit">${L("Start agent", "자동 운용 시작")}</button>
          <button class="button secondary" type="button" id="export-plan">${L("Download plan CSV", "계획 CSV 저장")}</button></div></form>`,
    local ? "Move VM" : L("Demo", "데모"),
  );
  if (s.automatic) return;
  const form = $("cadence");
  form.oninput = () => planInputs(new FormData(form));
  $("export-plan").onclick = () => {
    const inputs = planInputs(new FormData(form));
    if (!inputs) return;
    const { projection, orderUSDC, interval } = inputs;
    const lines = [`order,planned_time_utc,pay_tUSDC,estimated_tBTC_at_${price()},remaining_budget_tUSDC`];
    let remaining = s.budget - s.used;
    for (let i = 0; i < projection.count; i++) {
      const amount = Math.min(remaining, orderUSDC);
      remaining -= amount;
      lines.push([i + 1, new Date((projection.first + i * interval) * 1000).toISOString(), amount,
        (btcUnits(amount, price()) / 1e8).toFixed(8), remaining].join(","));
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/csv" }));
    link.download = "ranvier-plan.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  };
  planInputs(new FormData(form));
}
function satoshis(s) {
  return local ? s.btc : Math.round(s.btc * 1e8);
}
function planInputs(raw) {
  $("schedule-error").textContent = "";
  $("projection").textContent = "";
  $("export-plan").disabled = true;
  const interval = Number(raw.get("delay"));
  const value = raw.get("target")?.trim();
  let targetBtc = null;
  if (value) {
    const [whole, fraction = ""] = value.split(".");
    targetBtc = Number(whole) * 1e8 + Number(fraction.padEnd(8, "0"));
    if (
      !/^(?:0?\.\d{1,8}|0)$/.test(value) ||
      !Number.isSafeInteger(targetBtc) ||
      targetBtc <= satoshis(state()) ||
      targetBtc > 36_000_000
    ) {
      $("schedule-error").textContent = L(
        "Enter a balance above your current holdings and at most 0.36 tBTC, with up to 8 decimal places.",
        "현재 보유량보다 크고 0.36 tBTC 이하인 값을 소수점 8자리까지 입력하세요.",
      );
      return;
    }
  }
  const s = state();
  const remaining = s.budget - s.used;
  const orderUSDC = raw.has("order") ? Number(raw.get("order")) : Math.min(s.cap, remaining);
  if (orderUSDC > s.cap) return;
  const projection = projectBuys({
    remaining, held: satoshis(s), order: orderUSDC, interval, target: targetBtc, price: price(),
    expiresAt: s.expiresAt, now: Math.floor(Date.now() / 1000),
  });
  if (!projection) return;
  if (!projection.count) {
    $("schedule-error").textContent = L(
      "No buy fits before expiry. Shorten the interval or extend the mandate.",
      "만료 전 매수할 수 없습니다. 간격을 줄이거나 위임 기간을 늘리세요.",
    );
    return;
  }
  const reason = {
    target: L("Target reached", "목표 달성"),
    budget: L("Budget spent", "예산 소진"),
    expiry: L("Mandate expires", "위임 만료"),
  }[projection.reason];
  $("projection").innerHTML = `<dl>${rows([
    [L("Planned buys", "예정 횟수"), fmt(projection.count)],
    [L("Total spend", "총 지출"), fmt(projection.spend) + " tUSDC"],
    [L("Final order", "마지막 주문"), fmt(projection.finalOrder) + " tUSDC"],
    [L("Projected balance", "예상 보유량"), fmt(projection.balance / 1e8) + " tBTC"],
    [L("First buy", "첫 매수"), timeLabel(projection.first)],
    [L("Last buy", "마지막 매수"), timeLabel(projection.last)],
    [L("Stops when", "종료 조건"), reason],
  ])}</dl><p>${L(`At ${fmt(price())} tUSDC per tBTC, assuming uninterrupted fills. Actual execution may differ.`,
    `1 tBTC당 ${fmt(price())} tUSDC로 중단 없이 체결된다고 가정합니다. 실제 결과는 달라질 수 있습니다.`)}</p>`;
  if (targetBtc && projection.balance < targetBtc)
    $("schedule-error").textContent = L("This plan stops before reaching your target.", "목표 보유량에 도달하기 전에 계획이 종료됩니다.");
  $("export-plan").disabled = false;
  return { orderUSDC, interval, targetBtc, projection };
}
function startSchedule(raw) {
  const inputs = planInputs(raw);
  if (!inputs) return;
  const { orderUSDC, interval, targetBtc } = inputs;
  return submit(async () => {
    if (local) await engine.schedule(true, interval, raw.has("order") ? { orderUSDC, targetBtc } : null);
    else demo.schedule(interval, orderUSDC, targetBtc);
    last = null;
    close();
  });
}
const errorPanel = (err) =>
  show(
    L("Could not complete the request", "요청을 처리하지 못했습니다"),
    `<p>${escape(err.message)}</p>${button("close", L("Close", "닫기"))}`,
  );
async function refresh(interactive = false) {
  if (!local || !engine) return;
  const prev = state()?.events[0]?.id;
  try {
    const s = await engine.state();
    if ((prev && prev !== s.events[0]?.id) || last) last = s.events[0] || null;
    unavailable = false;
  } catch (error) {
    unavailable = true;
    if (walletSession && engine.sessionExpired) return signOut();
    if (interactive)
      show(
        L("Engine unavailable", "엔진 연결 실패"),
        `<p>${escape(error.message)}</p><div class="sheet-actions">${button("retry", L("Retry", "재시도"))}<a class="button primary" href="/app/">${L("Use demo", "데모 열기")}</a></div>`,
      );
  }
  draw();
}
async function submit(work) {
  if (busy) return;
  busy = true;
  $("app").setAttribute("aria-busy", "true");
  try {
    await work();
  } catch (error) {
    if (walletSession && engine?.sessionExpired) return signOut();
    errorPanel(error);
  } finally {
    busy = false;
    $("app").removeAttribute("aria-busy");
    draw();
  }
}
document.addEventListener("submit", (e) => {
  e.preventDefault();
  if (e.target.id === "swap-order") return submit(() => previewSwap(e.target.elements.amount.valueAsNumber, e.target));
  if (e.target.id === "recover")
    return submit(async () => {
      const current = await readRecovery(e.target.elements.contract.value.trim(), true);
      if (e.target.isConnected && $("dialog").open) showRecovery(current);
    });
  if (e.target.id === "wallet-login") return;
  if (e.target.id === "pair") return submit(() => pair(e.target));
  const raw = new FormData(e.target);
  if (e.target.id === "cadence") return startSchedule(raw);
  const t = Object.fromEntries([...raw].map(([k, v]) => [k, Number(v)]));
  if (t.cap > t.budget) {
    $("form-error").textContent = L("Per-trade cap exceeds budget.", "거래 한도가 총예산을 초과합니다.");
    return;
  }
  submit(() => review({ ...t, slippageBps: Math.round(t.slippage * 100) }, "Grant"));
});
document.addEventListener("click", (e) => {
  const target = e.target.closest("button");
  if (!target || target.closest("#clmm-view") || (target.form && target.type === "submit") || busy) return;
  const [key, arg] = (target.dataset.action || target.id).split(":");
  if (key === "close") return close();
  if (key === "language") {
    ko = !ko;
    draw();
    return;
  }
  if (key === "search") return searchWorkspace(show, state()?.events.map(eventRow).join(""));
  if ((testMarket && ["wallet", "mode-button"].includes(key)) ||
      (key === "wallet" && !local && tab === "clmm")) return location.assign(marketLink());
  if (key === "mode-button") return chooseMode();
  if (key === "reset") {
    if (local) chooseMode();
    else {
      demo.reset();
      last = null;
      selected = "limit";
      draw();
    }
    return;
  }
  const actions = {
    retry: async () => {
      close();
      await refresh(true);
    },
    sample: executionSample,
    fundedSample,
    import: importDialog,
    policySample: sample,
    executionSample,
    paired: chooseMode,
    recover: recoverDialog,
    recoverTx,
    logout: signOut,
    reserve: () => reserveDialog(),
    reserveTx: () => reserveTx(arg),
    wallet: connect,
    edit,
    review: () => review(terms()),
    revoke: () => review(terms(), "Revoke"),
    sign,
    run: () => run("swap"),
    reviseSwap: () => swapForm(reviewedQuote?.amount),
    refreshSwap: () => previewSwap(reviewedQuote?.amount),
    confirmSwap,
    plan: schedule,
    agent: schedule,
    stop: async () => {
      if (local) await engine.schedule(false, state().intervalSeconds);
      else demo.stop();
      close();
    },
    attack,
    select: () => {
      selected = arg;
      attack();
    },
    fire: () => run(selected),
    receipt: () => receipt(Number(arg)),
    verify: () => {
      const valid = demo.check(demo.state.events.find((e) => e.id === Number(arg)));
      $("verified").textContent = valid
        ? L("Local check passed. Policy and balances match.", "로컬 검증을 마쳤습니다. 정책과 잔액이 일치합니다.")
        : L("Receipt mismatch", "영수증 불일치");
      target.hidden = true;
    },
  };
  if (actions[key]) submit(actions[key]);
});
$("dialog").addEventListener("click", (e) => {
  if (e.target === $("dialog")) close();
});
function listen() {
  const resetWallet = () => {
    if (walletSession) return void signOut();
    engine.owner = null;
    draft = null;
    close();
    draw();
  };
  window.ethereum?.on?.("accountsChanged", resetWallet);
  window.ethereum?.on?.("chainChanged", (chain) => {
    // Signing and funding use different chains. Retain only the same owner's
    // test reserve session; every action rechecks the selected account and chain.
    if (state()?.reserve && /^0x(?:0*1|0*7a69)$/i.test(chain)) {
      draft = reviewedQuote = null;
      if (!busy && !$("sheet").querySelector('[data-action^="reserveTx:"], .verify-reserve')) close();
      return;
    }
    resetWallet();
  });
  // A slow gateway must not allow overlapping polls to overwrite a newer trade.
  async function poll() {
    if (!busy && !document.hidden && !$("dialog").open) await refresh();
    setTimeout(poll, 4000);
  }
  setTimeout(poll, 4000);
}
$("dialog").addEventListener("close", () => {
  recovery = null;
  reviewedQuote = null;
  if (["#proof", "#execution", "#verify", "#funded"].includes(location.hash))
    history.replaceState(null, "", location.pathname + location.search);
  const form = $("pair");
  if (form) form.elements.pairing.value = "";
});
bindTabs(draw, () => busy);
if (local) {
  try {
    engine = new Runtime(runtimeURL);
    await refresh(true);
    listen();
  } catch (err) {
    unavailable = true;
    errorPanel(err);
  }
} else {
  setInterval(() => {
    if (local || busy) return;
    const active = demo.state.automatic;
    if (active && !document.hidden) {
      const fill = demo.tick();
      if (fill) last = fill;
      if (fill || !demo.state.automatic) draw();
    }
  }, 500);
  setInterval(() => {
    if (!local && !busy) draw();
  }, 30000);
}
draw();
if (!local && query.has("recover")) recoverDialog();
else if (!local && query.has("wallet") && !testMarket) walletDialog();
else if (!local && !testMarket && (query.has("connect") || query.has("runtime"))) chooseMode();
else if (!local && location.hash === "#funded") submit(fundedSample);
else if (!local && location.hash === "#verify") importDialog();
else if (!local && location.hash === "#proof") submit(sample);
else if (!local && location.hash === "#execution") submit(executionSample);
window.addEventListener("hashchange", () => {
  if (local || busy) return;
  if (location.hash === "#funded") submit(fundedSample);
  else if (location.hash === "#verify") importDialog();
  else if (location.hash === "#proof") submit(sample);
  else if (location.hash === "#execution") submit(executionSample);
  else if ($("sheet").querySelector("a[download]")) close();
});

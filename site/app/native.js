// SPDX-License-Identifier: AGPL-3.0-or-later
import { NativeRuntime, baseOrigin } from "./native-runtime.js";
import {
  claimFrozenBalance,
  claimWithdrawal,
  depositEscrow,
  freezeEscrow,
  refundUnconsumed,
  requestRecovery,
  inspectRecovery,
} from "./native-escrow.js";
import { signIn } from "./sign-in.js";
import "./art.js";

const $ = (id) => document.getElementById(id);
const query = new URL(location.href).searchParams;
const DEFAULT_GATEWAY = "http://127.0.0.1:29817";
let runtime,
  draft,
  quote,
  recovery,
  busy = false,
  ko = false,
  last;
const L = (en, kr) => (ko ? kr : en);
const fmt = (n) => Number(n).toLocaleString("en-US", { maximumFractionDigits: 8 });
const short = (x) => (x ? x.slice(0, 6) + "…" + x.slice(-4) : "—");
// Glass renders match the homepage; names without a glass version keep their original render.
const glass = new Set(["btc", "lock", "receipt", "swap", "wallet"]);
const icon = (name) => `<img alt="" src="/assets/3d/${glass.has(name) ? "glass-" + name : name}.webp">`;
const button = (key, label, style = "secondary") =>
  `<button type="button" class="button ${style}" data-action="${key}">${label}</button>`;
const escape = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (x) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[x],
  );
const rows = (pairs) =>
  pairs.map(([name, value]) => `<div><dt>${name}</dt><dd>${escape(value)}</dd></div>`).join("");
function show(title, html, kicker = "Ranvier · Native Market") {
  $("sheet").innerHTML =
    `<div class="sheet-header"><div><p class="eyebrow">${kicker}</p><h2 id="modal-title">${title}</h2></div><button class="text-button close" data-action="close" aria-label="${L("Close", "닫기")}">×</button></div>${html}`;
  if (!$("dialog").open) $("dialog").showModal();
  $("dialog").scrollTop = 0;
}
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
      deposit: L("Test assets deposited", "테스트 자산 입금"),
      grant: L("Mandate signed", "위임 서명 완료"),
      revoke: L("Access revoked", "권한 회수"),
      swap: e.automatic ? L("Agent swap", "자동 스왑") : L("Swap executed", "스왑 체결"),
      withdraw: L("Withdrawal requested", "출금 요청"),
    }[e.type] || L("Guardrail held", "정책 방어 완료")
  );
}
function proofLabel(proof) {
  const labels = {
    executed: L("Move recorded", "Move 기록 완료"),
    queued: L("Proof queued", "증명 대기"),
    proving: L("Generating proof", "증명 생성 중"),
    proven: L("RVNM proof ready", "RVNM 증명 준비 완료"),
    included: L("Included · awaiting confirmation", "포함됨 · 확정 대기"),
    settled: L("Settled", "정산 완료"),
    failed: L("Proof failed", "증명 실패"),
    held: L("Proof paused", "증명 일시 중지"),
  };
  return labels[proof.status] || proof.status;
}
function draw() {
  const s = state();
  document.documentElement.lang = ko ? "ko" : "en";
  $("language").textContent = L("한국어", "EN");
  $("mode-button").querySelector("b").textContent = "Native Market";
  $("mode-detail").hidden = false;
  $("mode-detail").textContent = L(
    "Shared Move market · private test assets · signed mandates",
    "공유 Move 시장 · 비공개 테스트 자산 · 서명 위임",
  );
  $("notice").textContent = L(
    "Native Market · test assets only · signed price reports",
    "Native Market · 테스트 자산 전용 · 서명된 가격 보고서",
  );
  $("reset").textContent = runtime ? L("Sign out", "로그아웃") : L("Open wallet", "지갑 열기");
  $("wallet").textContent = runtime?.owner ? short(runtime.owner) : L("Connect wallet", "지갑 연결");
  for (const node of document.querySelectorAll(".dashboard,#hero,#result,#reserve-panel")) node.hidden = !s;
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
        ? L("Deposit to begin", "입금 후 시작")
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
  $("balance-label").textContent = L("Your isolated vault", "내 격리 금고");
  const total = s.usdc / 1e6 + (s.btc / 1e8) * s.market.price;
  const [major, minor] = total
    .toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .split(".");
  $("total").innerHTML = "$" + major + `<span>.${minor}</span>`;
  $("holdings").innerHTML =
    `<span class="token">${icon("coin")}${fmt(s.usdc / 1e6)} tUSDC</span><span class="token">${icon("btc")}${fmt(s.btc / 1e8)} tBTC</span>`;
  $("run").innerHTML =
    icon(needsFunds ? "wallet" : ready ? "swap" : "agent") +
    (needsFunds
      ? L("Deposit test assets", "테스트 자산 입금")
      : ready
        ? L("Run swap", "스왑 실행")
        : L("Set mandate", "위임 설정"));
  $("attack").innerHTML = icon("shield") + L("Test guardrails", "정책 방어 테스트");
  $("attack").hidden = !ready;
  $("sample").hidden = true;
  $("hero").dataset.power = s.automatic ? "on" : "off";
  $("mandate-title").textContent = L("Native agent mandate", "네이티브 에이전트 위임");
  $("activity-title").textContent = L("Shared market activity", "공유 시장 기록");
  $("edit").textContent = L("Edit", "수정");
  $("all").textContent = L("View all", "전체 보기");
  $("budget").innerHTML = fmt(left) + ` <small>/ ${fmt(s.budget)} tUSDC</small>`;
  $("budget-label").textContent = L("Budget left", "남은 예산");
  $("meter").innerHTML = Array.from(
    { length: 40 },
    (_, i) => `<i style="--fill:${Math.max(0, Math.min(1, (left / s.budget) * 40 - i))}"></i>`,
  ).join("");
  $("facts").innerHTML = rows([
    [L("Market", "시장"), "Ranvier tUSDC/tBTC 0.05%"],
    [L("Shared depth", "공유 유동성"), `${fmt(s.market.usdc / 1e6)} tUSDC · ${fmt(s.market.btc / 1e8)} tBTC`],
    [L("Market round", "시장 라운드"), String(s.market.round)],
    [L("Per trade", "거래당 한도"), `${fmt(s.cap)} tUSDC`],
    [L("Daily left", "일일 한도 잔여"), `${fmt(daily)} tUSDC`],
    [L("Slippage", "최대 슬리피지"), `${s.slippageBps / 100}%`],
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
    s.events
      .slice(0, 3)
      .map(
        (e) =>
          `<button class="event" data-action="receipt:${e.id}"><span class="event-icon">${icon(e.ok ? (e.type === "swap" ? "swap" : "wallet") : "shield")}</span><span class="event-body"><span class="event-line"><b>${eventName(e)}</b><span class="event-time">${new Date(e.time).toLocaleTimeString()}</span></span><small>${escape(e.code)} · ${proofLabel(e.proof)}</small></span></button>`,
      )
      .join("") ||
    `<p class="empty">${L("Deposit test assets, then sign a bounded mandate.", "테스트 자산을 입금한 뒤 제한된 위임에 서명하세요.")}</p>`;
  $("audit").innerHTML =
    `<span>${icon("shield")}${escape(s.agentError || (s.market.priceValid ? (s.market.mode === "local" ? L("Open any activity to inspect its Move receipt.", "기록을 선택하면 Move 영수증을 볼 수 있습니다.") : L("Verify completed proofs in your browser.", "완성된 증명은 브라우저에서 검증할 수 있습니다.")) : L("Waiting for a fresh price. Purchases are paused.", "새 가격을 기다리는 동안 매수를 중지합니다.")))}</span>`;
  if (last) last = s.events.find((item) => item.id === last.id);
  $("result").hidden = !last;
  if (last)
    $("result").innerHTML =
      `${icon(last.ok ? "receipt" : "shield")}<div><h3>${eventName(last)}</h3><p>${escape(last.code)} · ${proofLabel(last.proof)}</p></div>${button(`receipt:${last.id}`, L("Receipt", "영수증"))}`;
  const funded = s.market.mode === "escrow";
  const locked = s.market.frozen || s.market.settlementPending;
  const walletWrites = funded && s.market.chainId === 31337;
  const free = s.usdc > 0 || s.btc > 0;
  const claims = walletWrites ? s.market.claims.length : 0;
  const statusText = s.market.frozen
    ? L("Use wallet recovery to claim your balance.", "지갑 복구에서 자산을 회수할 수 있습니다.")
    : s.market.settlementPending
      ? L("Your next trade will wait for settlement.", "다음 거래는 정산 완료 후 실행됩니다.")
      : funded
        ? L("Escrow ", "보관 계약 ") + short(s.market.escrow) + " · " + s.market.chainId
        : L("Test credits stay in this local market.", "테스트 잔액은 이 로컬 시장에서만 사용됩니다.");
  const buttons = [];
  if (!locked) {
    if (!funded || walletWrites)
      buttons.push(button("deposit", L("Deposit", "입금"), free ? "secondary" : "primary"));
    if (free) buttons.push(button("withdraw", L("Withdraw", "출금")));
  }
  if (walletWrites) {
    if (claims) buttons.push(button("claim", L("Claim withdrawal", "출금 수령"), "primary"));
    buttons.push(button("exportRecovery", L("Save recovery card", "복구 카드 저장")));
    buttons.push(button("openRecovery", L("Wallet recovery", "지갑 복구")));
  }
  $("reserve-panel").hidden = false;
  $("reserve-panel").classList.add("native-reserve");
  $("reserve-panel").innerHTML =
    `${icon("vault")}<div><h3>${funded ? L("Test asset custody", "테스트 자산 보관") : L("Local test balance", "로컬 테스트 잔액")}</h3><p>${escape(statusText)}</p></div><div class="native-funds">${buttons.join("")}</div>`;
  for (const el of document.querySelectorAll("button")) el.disabled = busy;
  $("run").disabled =
    busy || (needsFunds && !canFund) || (!needsFunds && ready && (!s.market.priceValid || !daily || !left));
  if (locked) {
    for (const el of document.querySelectorAll("#edit,#attack,#run,#mandate-actions button"))
      el.disabled = true;
    if (s.automatic)
      $("mandate-actions").querySelector('[data-action="agent"]')?.toggleAttribute("disabled", busy);
  }
}
async function login() {
  show(
    L("Open Native Market", "Native Market 열기"),
    `<p>${L("Use your wallet only to sign an origin-bound login. Deposit, mandate, and withdrawal are separate actions.", "지갑은 출처에 묶인 로그인 서명에만 사용합니다. 입금·위임·출금은 각각 별도 작업입니다.")}</p><form id="wallet-login"><label>${L("Native Market gateway", "Native Market 게이트웨이")}<input name="endpoint" type="url" required value="${DEFAULT_GATEWAY}" spellcheck="false"></label><p class="network">${icon("vault")}${L("Loopback engine · test assets only", "로컬 엔진 · 테스트 자산 전용")}</p><div role="status" id="login-status"></div><button class="button primary" type="submit">${icon("wallet")}${L("Sign in with wallet", "지갑으로 로그인")}</button></form>`,
  );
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
    `<p>${L("The agent can only buy tBTC in the shared native pool within all signed limits.", "에이전트는 모든 서명 한도 안에서만 공유 네이티브 풀의 tBTC를 매수할 수 있습니다.")}</p><form id="settings"><div class="form-grid"><label>Budget · tUSDC<input name="budget" type="number" min="1" value="${d.budget}"></label><label>Per trade · tUSDC<input name="cap" type="number" min="1" value="${d.cap}"></label><label>Daily · tUSDC<input name="daily" type="number" min="1" value="${d.daily}"></label><label>Max slippage · %<input name="slippage" type="number" min="0" max="5" step="0.01" value="${d.slippageBps / 100}"></label><label>Duration · hours<input name="duration" type="number" min="1" max="168" value="${d.duration}"></label></div><p role="alert" class="warning" id="form-error"></p><button class="button primary" type="submit">${L("Review signature", "서명 내용 검토")}</button></form>`,
    "EIP-712 · Native Market",
  );
}
async function review(policy, action = "Grant") {
  const typed = await runtime.prepare(policy, action);
  draft = { policy, typed, action };
  show(
    action === "Revoke"
      ? L("Revoke trading access?", "거래 권한을 회수할까요?")
      : L("Sign native mandate", "네이티브 위임 서명"),
    `<p>${L("This is a capability signature, not a token transfer.", "이것은 토큰 전송이 아닌 권한 서명입니다.")}</p><dl>${rows(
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
    L("Deposit test assets", "테스트 자산 입금"),
    `<p>${s.market.mode === "escrow" ? L("Approve only these exact test-asset amounts, then deposit them into the verified Anvil escrow.", "검증된 Anvil 에스크로에 이 정확한 테스트 자산 수량만 승인하고 입금합니다.") : L("Local mode records test credits only. It never asks your wallet for a transfer.", "로컬 모드는 테스트 크레딧만 기록합니다. 지갑 송금을 요청하지 않습니다.")}</p><form id="deposit"><div class="form-grid"><label>tUSDC<input name="usdc" type="number" min="0" max="20000" step="0.000001" value="1000"></label><label>tBTC<input name="btc" type="number" min="0" max="0.06" step="0.00000001" value="0"></label></div><button class="button primary" type="submit">${s.market.mode === "escrow" ? L("Approve & deposit", "승인 및 입금") : L("Record deposit", "입금 기록")}</button></form>`,
  );
}
function withdrawalDialog() {
  const s = state();
  show(
    L("Withdraw to original wallet", "원래 지갑으로 출금"),
    `<p>${L("Withdrawal requires its own EIP-712 signature and always pays the original owner. It cannot be redirected.", "출금에는 별도 EIP-712 서명이 필요하며 항상 원래 소유자에게 지급됩니다. 수취인을 바꿀 수 없습니다.")}</p><form id="withdraw"><div class="form-grid"><label>tUSDC<input name="usdc" type="number" min="0" max="${s.usdc / 1e6}" step="0.000001" value="${s.usdc / 1e6}"></label><label>tBTC<input name="btc" type="number" min="0" max="${s.btc / 1e8}" step="0.00000001" value="${s.btc / 1e8}"></label></div><button class="button primary" type="submit">${L("Review withdrawal", "출금 검토")}</button></form>`,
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
function swapForm() {
  const s = state(),
    max = Math.min(s.cap, s.budget - s.used, Math.max(0, s.daily - s.dayUsed), Math.floor(s.usdc / 1e6));
  show(
    L("Choose a native swap", "네이티브 스왑 수량"),
    `<form id="swap-order"><label>You pay · tUSDC<input name="amount" type="number" min="1" max="${max}" value="${max}"></label><dl>${rows(
      [
        [L("Market price", "시장 가격"), `${s.market.price.toLocaleString()} tUSDC / tBTC`],
        [L("Market round", "시장 라운드"), String(s.market.round)],
        [L("Daily left", "일일 한도 잔여"), `${Math.max(0, s.daily - s.dayUsed)} tUSDC`],
      ],
    )}</dl><p id="quote-status" role="status"></p><button class="button primary" type="submit">${icon("swap")}${L("Preview swap", "스왑 미리보기")}</button></form>`,
  );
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
  show(
    L("Native execution receipt", "네이티브 실행 영수증"),
    `<p>${escape(eventName(e))}</p><dl>${rows([
      [L("Outcome", "결과"), e.code],
      [L("Proof status", "증명 상태"), proofLabel(e.proof)],
      [L("Move transaction", "Move 거래"), short(e.txHash)],
      [L("Settlement transaction", "정산 거래"), e.proof.txHash ? short(e.proof.txHash) : "—"],
      [L("Proof format", "증명 형식"), "RVNM v1 · SP1 Groth16"],
    ])}</dl>${available ? `<button type="button" class="button primary" id="native-check">${L("Verify execution", "실행 증명 검증")}</button><p class="proof-note" role="status" id="native-check-result"></p>` : ""}<details><summary>${L("Raw receipt", "원본 영수증")}</summary><pre>${escape(JSON.stringify(e, null, 2))}</pre></details>`,
  );
  if (!available) return;
  const verify = $("native-check"),
    note = $("native-check-result");
  verify.onclick = async () => {
    verify.disabled = true;
    note.textContent = L(
      "Checking the signed transaction and proof…",
      "서명된 거래와 증명을 확인하고 있습니다…",
    );
    try {
      const { verifyNativeProof } = await import("./native-proof.js");
      const bundle = await runtime.proof(id);
      await verifyNativeProof(bundle, e, current.instance, current.owner);
      note.textContent = L(
        "Verified from the batch’s starting state. Chain settlement is checked separately.",
        "거래 묶음의 시작 상태에서 실행을 검증했습니다. 체인 정산은 별도입니다.",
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
  const amount = (pair) => `${fmt(pair.usdc / 1e6)} tUSDC · ${fmt(pair.btc / 1e8)} tBTC`;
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
  busy = true;
  draw();
  try {
    await fn();
  } catch (error) {
    if ($("dialog").open)
      $("sheet").insertAdjacentHTML(
        "beforeend",
        `<p class="warning" role="alert">${escape(error.message)}</p>`,
      );
    else
      show(L("Native Market error", "Native Market 오류"), `<p class="warning">${escape(error.message)}</p>`);
  } finally {
    busy = false;
    draw();
  }
}
document.addEventListener("submit", (event) => {
  const form = event.target;
  event.preventDefault();
  submit(async () => {
    if (form.id === "wallet-login") {
      $("login-status").textContent = L(
        "Confirm the sign-in message in your wallet…",
        "지갑에서 로그인 메시지를 확인하세요…",
      );
      runtime = await signIn(baseOrigin(form.endpoint.value.trim()), { RuntimeClass: NativeRuntime });
      await runtime.connect();
      close();
      draw();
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
    if (form.id === "swap-order") {
      quote = await runtime.quote(form.amount.valueAsNumber);
      show(
        L("Review native swap", "네이티브 스왑 검토"),
        `<dl>${rows([
          [L("You pay", "지불"), `${quote.amount} tUSDC`],
          [L("Expected output", "예상 수령"), `${fmt(quote.output / 1e8)} tBTC`],
          [L("Minimum output", "최소 수령"), `${fmt(quote.minOutput / 1e8)} tBTC`],
          [L("Round", "라운드"), String(quote.round)],
          [L("Quote expiry", "견적 만료"), new Date(quote.expiresAt * 1000).toLocaleTimeString()],
        ])}</dl>${button("confirmSwap", L("Confirm swap", "스왑 확정"), "primary")}`,
      );
    }
  });
});
document.addEventListener("click", (event) => {
  const target = event.target.closest("button");
  if (!target || busy || (target.form && target.type === "submit") || target.id === "native-check") return;
  const [action, arg] = (target.dataset.action || target.id).split(":");
  submit(async () => {
    if (action === "close") return close();
    if (action === "mode-button") return location.assign("/app/");
    if (action === "language") {
      ko = !ko;
      return draw();
    }
    if (action === "wallet" || action === "reset")
      return runtime ? (await runtime.logout(), location.replace("/app/?wallet&native")) : login();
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
    if (action === "confirmSwap") {
      await runtime.execute("swap", quote);
      last = state().events[0];
      close();
    }
    if (action === "agent") {
      const s = state();
      await runtime.schedule(!s.automatic, s.intervalSeconds, {
        orderUSDC: s.orderUSDC,
        targetBtc: s.targetBtc,
      });
    }
    if (action === "attack") return attack();
    if (action === "fire") {
      await runtime.execute(arg);
      last = state().events[0];
      close();
    }
    if (action === "receipt") return receipt(Number(arg));
    if (action === "all")
      return show(
        L("All native activity", "전체 네이티브 기록"),
        `<div class="feed">${state()
          .events.map(
            (e) =>
              `<button class="event" data-action="receipt:${e.id}"><b>${eventName(e)}</b><small>${escape(e.code)} · ${proofLabel(e.proof)}</small></button>`,
          )
          .join("")}</div>`,
      );
  });
});
$("dialog").addEventListener("click", (e) => {
  if (e.target === $("dialog")) close();
});
draw();
if (query.has("recover")) recoveryDialog();
else if (query.has("wallet")) login();
// Poll only an authenticated, visible workspace. Never overwrite an open review
// or wallet request: each mutation refreshes and validates its own response.
setInterval(async () => {
  if (!runtime || busy || document.hidden || $("dialog").open) return;
  try {
    await runtime.state();
    draw();
  } catch {
    /* retain last verified state; explicit actions report errors */
  }
}, 5000);

// SPDX-License-Identifier: AGPL-3.0-or-later
import { createVault } from "./demo.js";
import { Runtime } from "./runtime.js";
import "./art.js";
import { example } from "./sample.js";

const $ = (id) => document.getElementById(id);
const demo = createVault();
const runtimeURL = new URL(location.href).searchParams.get("runtime");
const local = runtimeURL !== null;
const isDev = ["localhost", "127.0.0.1"].includes(location.hostname);
const engineURL = "http://127.0.0.1:29813";
let engine,
  last,
  draft,
  selected = "limit",
  busy = false,
  unavailable = false;
let ko = false;
const L = (en, kr) => (ko ? kr : en);
const fmt = (n) => Number(n).toLocaleString("en-US", { maximumFractionDigits: 8 });
const short = (x) => (x ? x.slice(0, 6) + "…" + x.slice(-4) : "");
const clock = (n) => new Date(n).toLocaleTimeString("en-GB");
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const usd = (n) => Number(n).toLocaleString("en-US", { style: "currency", currency: "USD" });
const icon = (name) => `<img alt="" src="/assets/3d/${name}.webp">`;
const button = (key, label, style = "secondary") =>
  `<button type="button" class="button ${style}" data-action="${key}">${label}</button>`;
const rows = (list) => list.map(([k, v]) => `<div><dt>${k}</dt><dd>${escape(v)}</dd></div>`).join("");
function state() {
  if (local) return engine?.current;
  const s = demo.state;
  return { ...s, slippageBps: Math.round(s.slippage * 100), expiresAt: s.expires / 1000, owner: null };
}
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
    grant: L("Mandate signed", "위임 서명 완료"),
    revoke: L("Access revoked", "권한 회수"),
    swap: e.automatic ? L("Agent swap", "자동 스왑") : L("Swap executed", "스왑 체결"),
  }[e.type];
}
function summary(e) {
  if (e.ok) {
    if (e.type === "grant") return "EIP-712 · " + fmt((e.policy || e.after).budget) + " tUSDC";
    if (e.type === "revoke") return L("Autopilot has stopped.", "자동 운용이 중지되었어요.");
    return fmt(amount(e)) + " tUSDC → " + fmt(e.output / (local ? 1e8 : 1)) + " tBTC";
  }
  const p = e.policy || e.before;
  const limit = fmt(p.cap);
  const reasons = {
    E_TRADE_CAP: L(
      `${fmt(amount(e))} tUSDC exceeds the ${limit} tUSDC cap.`,
      `거래 한도 ${limit} tUSDC를 초과했어요.`,
    ),
    E_SLIPPAGE: L("Minimum output is below your signed limit.", "최소 수령량이 위임 조건보다 낮아요."),
    E_OUTBOUND_TRANSFER: L("External transfers are disabled.", "외부 송금이 금지됐어요."),
    E_BUDGET_EXHAUSTED: L("Trading budget exhausted.", "예산을 모두 사용했어요."),
    E_CAPABILITY_REVOKED: L("You revoked this mandate.", "권한을 회수한 위임이에요."),
    E_POOL_PRICE: L("This pool would return less than your minimum.", "최소 수령량보다 적은 스왑입니다."),
    E_MANDATE_EXPIRED: L("This mandate has expired.", "위임 기간이 끝났어요."),
  };
  return reasons[e.code] || e.code;
}
function eventIcon(e) {
  return icon(!e.ok ? "shield" : e.type === "swap" ? "swap" : e.type === "grant" ? "wallet" : "lock");
}
function eventRow(e) {
  return `<button class="event" data-action="receipt:${e.id}"><span class="event-icon">${eventIcon(e)}</span><span class="event-body"><span class="event-line"><b>${label(e)}</b><span class="event-time">${clock(e.time)}</span></span><small>${escape(summary(e))}</small></span></button>`;
}
function show(title, html, kicker = "Ranvier") {
  $("sheet").innerHTML =
    `<div class="sheet-header"><div><p class="eyebrow">${kicker}</p><h2 id="modal-title">${title}</h2></div><button class="text-button close" data-action="close" aria-label="${L("Close", "닫기")}">×</button></div>${html}`;
  if (!$("dialog").open) $("dialog").showModal();
  $("dialog").scrollTop = 0;
}
const close = () => $("dialog").close();
function draw() {
  const s = state();
  document.documentElement.lang = ko ? "ko" : "en";
  $("language").textContent = L("한국어", "EN");
  $("mode-button").querySelector("b").textContent = local ? L("Local VM", "로컬 VM") : L("Demo", "데모");
  $("wallet").textContent = local
    ? short(engine?.owner) || L("Connect wallet", "지갑 연결")
    : L("Local engine", "로컬 엔진");
  $("mode-detail").hidden = !local;
  $("mode-detail").textContent = unavailable
    ? L("Local engine unavailable · Trading paused", "로컬 엔진 연결 끊김 · 거래 중지")
    : L("Native Move execution · Test assets", "Move VM 실행 · 테스트 자산");
  $("reset").textContent = local ? L("Return to demo", "데모로 돌아가기") : L("Reset demo", "초기화");
  $("notice").textContent = local
    ? L(
        "Private lab · Test assets only · Reference price 80,000 tUSDC per tBTC",
        "로컬 테스트 · 기준 가격 1 tBTC = 80,000 tUSDC",
      )
    : L(
        "Local simulation · No wallet signatures or on-chain funds",
        "로컬 시뮬레이션 · 실제 지갑 서명이나 자금은 사용하지 않아요",
      );
  for (const el of document.querySelectorAll(".dashboard,#hero,#result")) el.hidden = !s;
  if (!s) return;
  const left = s.budget - s.used;
  const funded = !local || Boolean(s.owner);
  const valid = s.enabled && s.expiresAt * 1000 > Date.now();
  const protectedNow = valid && last && !last.ok;
  const status = !funded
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
              : local
                ? L("Authorized", "위임 완료")
                : L("Autopilot on", "자동 운용 중");
  $("live").className = "live" + (protectedNow ? " protected" : !valid ? " off" : "");
  $("live").innerHTML = "<i></i>" + status;
  $("hero").dataset.power = protectedNow ? "hold" : funded && !valid ? "off" : busy ? "run" : "on";
  $("balance-label").textContent = L("Vault balance", "금고 잔액");
  const { usdc, btc } = balances(s);
  const [a, b] = usd(usdc + btc * 80000).split(".");
  $("total").innerHTML = a + "<span>." + b + "</span>";
  $("holdings").innerHTML =
    `<span class="token">${icon("coin")}${fmt(usdc)} tUSDC</span><span class="token">${icon("btc")}${fmt(btc)} tBTC</span>`;
  $("run").innerHTML =
    icon(funded ? "swap" : "wallet") + (funded ? L("Run swap", "스왑 실행") : L("Sign mandate", "위임 서명"));
  $("attack").innerHTML = icon("shield") + L("Simulate attack", "모의 공격");
  $("attack").hidden = !funded;
  $("mandate-title").textContent = L("Agent mandate", "에이전트 위임");
  $("activity-title").textContent = L("Activity", "실행 기록");
  $("edit").textContent = L("Edit", "수정");
  $("all").textContent = L("View all", "전체 보기");
  $("budget").innerHTML = fmt(left) + " <small>/ " + fmt(s.budget) + " tUSDC</small>";
  $("budget-label").textContent = funded ? L("Budget left", "남은 예산") : L("Proposed budget", "위임 예산");
  $("meter").innerHTML = Array.from(
    { length: 40 },
    (_, i) => `<i style="--fill:${Math.max(0, Math.min(1, (left / s.budget) * 40 - i))}"></i>`,
  ).join("");
  const minutes = Math.max(0, Math.ceil((s.expiresAt - Date.now() / 1000) / 60));
  $("facts").innerHTML = rows([
    [L("Protocol", "프로토콜"), "FlowX CLMM"],
    [L("Per trade", "거래당 한도"), fmt(s.cap) + " tUSDC"],
    [L("Max slippage", "최대 슬리피지"), s.slippageBps / 100 + "%"],
    [
      L("Expires in", "남은 시간"),
      !funded ? "—" : valid ? Math.floor(minutes / 60) + "h " + (minutes % 60) + "m" : status,
    ],
  ]);
  $("mandate-actions").innerHTML =
    button("review", L("Review mandate", "위임 조건 보기")) +
    (local && valid && (left || s.automatic)
      ? button("agent", s.automatic ? L("Stop agent", "운용 중지") : L("Start agent", "자동 운용"), "primary")
      : "") +
    (s.enabled
      ? button("revoke", L("Revoke", "권한 회수"))
      : button("edit", funded ? L("Renew", "다시 위임") : L("Set up", "설정"), "primary"));
  const events = s.events.slice(0, 3);
  $("sample").innerHTML = icon("receipt") + L("Explore a proven swap", "증명된 스왑 살펴보기") + " ↗";
  $("feed").innerHTML =
    events.map(eventRow).join("") ||
    `<p class="empty">${L("Sign a mandate to open a vault with test assets.", "위임에 서명하면 테스트 자산이 담긴 금고가 열립니다.")}</p>`;
  $("audit").innerHTML =
    `<span>${icon("shield")}${local ? L("Native receipts", "Move 영수증") : L("Local receipts", "로컬 영수증")}</span>` +
    (events.length
      ? `<button class="text-button" data-action="receipt:${events[0].id}">${L("Inspect latest", "최근 기록 검증")} ↗</button>`
      : "");
  $("result").hidden = !last && !s.agentError;
  $("result").classList.toggle("blocked", Boolean(last && !last.ok));
  if (s.agentError) $("result").textContent = s.agentError;
  else if (last)
    $("result").innerHTML =
      `${eventIcon(last)}<div><h3>${label(last)}${!last.ok ? L(" · Balance unchanged", " · 잔액 변동 없음") : ""}</h3><p>${escape(summary(last))}</p></div><button class="text-button receipt-button" data-action="receipt:${last.id}">${L("Receipt", "영수증")} →</button>`;
  for (const b of document.querySelectorAll("#hero button,.dashboard button,#wallet"))
    b.disabled = busy || unavailable;
}
function chooseMode() {
  const url = new URL("/app/", !local && !isDev ? "http://127.0.0.1:4321" : location.origin);
  if (!local) url.searchParams.set("runtime", engineURL);
  show(
    L("Choose a workspace", "실행 모드 선택"),
    `<p>${local ? L("Your agent keeps running when you leave the app. Stop it or revoke its mandate before leaving if needed.", "앱을 닫아도 에이전트는 계속 실행돼요. 필요한 경우 먼저 자동 운용을 중지하거나 권한을 회수하세요.") : L("The demo runs in your browser. Connect to a local Move engine to sign a mandate and run test trades.", "데모는 브라우저에서 작동해요. 실제 서명과 테스트 거래는 로컬 Move 엔진에서 실행할 수 있어요.")}</p>
 ${!local ? `<div class="network"><code>${escape(url.origin)}</code><br>${L("Start your engine before connecting. Test tokens only.", "먼저 로컬 엔진을 시작하세요. 테스트 토큰만 사용해요.")}</div>` : ""}
 <div class="sheet-actions"><a class="button primary" href="${escape(url.href)}">${local ? L("Open demo", "데모 시작") : L("Use local engine", "로컬 엔진 사용")}</a>${button("close", L("Cancel", "취소"))}</div>`,
  );
}
async function connect() {
  if (!local) return chooseMode();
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
    `<p>${L("Only tUSDC to tBTC on FlowX. A new mandate replaces the previous one and resets its budget.", "FlowX의 tUSDC → tBTC 거래만 가능합니다. 새 위임은 기존 위임을 교체하고 예산을 다시 설정해요.")}</p>
 <form id="settings"><div class="form-grid">
 ${field("budget", L("Budget · tUSDC", "총예산 · tUSDC"), Math.min(max, t.budget), max)}
 ${field("cap", L("Per trade · tUSDC", "거래당 한도 · tUSDC"), Math.min(max, t.cap), max)}
 ${field("slippage", L("Max slippage · %", "최대 슬리피지 · %"), t.slippageBps / 100, 5, 0, 0.01)}
 ${field("duration", L("Duration · hours", "위임 기간 · 시간"), t.duration, 168)}</div>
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
      ? L("Sign mandate", "위임 서명")
      : L("Your mandate", "현재 위임");
  const details = [
    [
      L("Owner", "소유자"),
      local ? short(engine.owner || state().owner) || "—" : L("Demo wallet", "데모 지갑"),
    ],
    [L("Agent", "에이전트"), local ? short(state().agent) : "Ranvier Autopilot"],
    [L("Route", "경로"), "FlowX · tUSDC → tBTC"],
    [L("Budget", "예산"), fmt(t.budget) + " tUSDC"],
    [L("Per trade", "거래당 한도"), fmt(t.cap) + " tUSDC"],
    [L("Max slippage", "최대 슬리피지"), t.slippageBps / 100 + "%"],
    [L("Transfers", "외부 송금"), L("Disabled", "금지")],
    [
      L("Expiry", "만료"),
      typed ? new Date(typed.message.expiresAt * 1000).toLocaleString() : t.duration + L(" hours", "시간"),
    ],
  ];
  show(
    title,
    `<p>${revoking ? L("Once executed, this stops scheduled trading and invalidates the current permission.", "회수가 실행되면 자동 운용이 중지되고 현재 권한이 만료됩니다.") : local ? L("The agent trades only within these limits. Your wallet signs a message, never a transfer.", "에이전트는 지정한 조건 안에서만 거래해요. 지갑에서 송금이 아닌 위임 메시지에 서명합니다.") : L("This preview does not send a wallet request.", "지갑 요청이 전송되지 않는 미리보기입니다.")}</p>
 <dl>${rows(details)}</dl>${typed ? `<details><summary>${L("Full signed fields", "전체 서명 내용")}</summary><pre>${escape(JSON.stringify(typed, null, 2))}</pre></details>` : ""}
 <div class="sheet-actions">${signing ? button("sign", revoking ? L("Revoke access", "권한 회수") : local ? L("Sign in wallet", "지갑에서 서명") : L("Sign in demo", "데모 서명하기"), "primary") : button("edit", L("Edit and sign", "수정 후 서명"), "primary")}
 ${signing ? button(revoking ? "close" : "edit", revoking ? L("Cancel", "취소") : L("Back", "뒤로")) : ""}</div>`,
    local ? "EIP-712 · Local VM" : "EIP-712 · Demo",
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
        `Swap ${fmt(s.cap * 5)} tUSDC · Limit ${fmt(s.cap)}`,
        `${fmt(s.cap * 5)} tUSDC 스왑 · 한도 ${fmt(s.cap)}`,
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
      L("Withdrawals are disabled", "출금은 허용되지 않아요"),
    ],
  ];
  show(
    L("Test the guardrails", "정책 방어 테스트"),
    `<p>${L("Choose what a compromised agent tries to do. Your signed rules stay in effect.", "공격을 받은 에이전트가 시도할 행동을 고르세요. 서명한 규칙은 그대로 적용됩니다.")}</p>
 <div class="options">${options.map(([id, title, desc]) => `<button class="option ${id === selected ? "active" : ""}" aria-pressed="${id === selected}" data-action="select:${id}"><b>${title}</b><small>${desc}</small></button>`).join("")}</div>
 <div class="sheet-actions">${button("fire", local ? L("Submit test transaction", "테스트 거래 전송") : L("Run simulation", "시뮬레이션 실행"), "primary")}</div>`,
    "Prompt injection · " + (local ? "Local VM" : "Demo"),
  );
}
async function run(type) {
  if (local && !engine.owner) return connect();
  if (local && !state().owner) return edit();
  if (local) complete(submitted(await engine.execute(type)));
  else complete(demo.run(type));
}
async function receipt(id) {
  const e = local ? await engine.receipt(id) : demo.state.events.find((row) => row.id === id);
  if (!e) throw Error("Unknown receipt");
  const a = balances(e.before),
    b = balances(e.after);
  const delta = (x, y) => fmt(x) + " → " + fmt(y);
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
      [L("SP1 policy proof", "SP1 정책 증명"), e.proof.status],
      [L("EVM record", "EVM 기록"), e.settlement.status],
    );
  show(
    L("Execution receipt", "실행 영수증"),
    `<p>${escape(summary(e))}</p><dl>${rows(info)}</dl>
 ${
   local
     ? `<details><summary>${L("View transaction evidence", "거래 증거 보기")}</summary><pre>${escape(JSON.stringify({ transaction: e.txHash, parent: e.preRoot, result: e.postRoot, gas: e.gasUsed, proof: e.proof, record: e.settlement }, null, 2))}</pre></details>
 <p class="warning">${L("The SP1 policy check covers trade limits and balance changes. A local EVM record does not settle funds on Subtensor.", "SP1 정책 검증은 거래 한도와 잔액 변동을 확인합니다. 로컬 EVM 기록은 Subtensor 자금 정산이 아닙니다.")}</p>
 <div class="sheet-actions">${button("receipt:" + id, L("Refresh status", "상태 새로고침"))}</div>`
     : `<div class="sheet-actions">${button("verify:" + id, L("Verify receipt locally", "영수증 로컬 검증"), "primary")}</div><div role="status" id="verified"></div>`
 }`,
    (local ? "Native receipt" : "Demo receipt") + " #" + id,
  );
}
async function sample() {
  const { event, settlement, programKey, proofBytes } = await example();
  show(
    L("A proven swap", "증명된 스왑"),
    `<p>${L("Recorded on a local Move ledger with test assets. This is a separate run from your demo.", "로컬 Move 원장에서 실행한 테스트 거래예요. 현재 데모와는 별도입니다.")}</p>
   <div class="network">${icon("shield")} ${L("SP1 policy proof verified on Anvil", "Anvil에서 SP1 정책 증명 검증 완료")}</div>
   <dl>${rows([
     [L("From", "지불"), fmt(event.amount / 1e6) + " tUSDC"],
     [L("Received", "수령"), fmt(event.output / 1e8) + " tBTC"],
     [L("Minimum", "최소 수령량"), "0.00124375 tBTC"],
     [L("Trade cap", "거래당 한도"), fmt(event.before.cap) + " tUSDC"],
     [L("Remaining", "남은 예산"), fmt(event.after.budget - event.after.used) + " tUSDC"],
     [L("Move transaction", "Move 거래"), short(event.txHash)],
     [L("Local settlement", "로컬 정산"), short(settlement.txHash)],
     ["Groth16", (proofBytes.length - 2) / 2 + " bytes"],
     [L("Verification key", "검증 키"), short(programKey)],
   ])}</dl>
    <p>${L("This proof checks the budget, price floor, expiry, nonce and balance changes. It does not prove the full Move VM execution.", "예산, 최소 수령량, 만료, nonce, 잔액 변동을 증명합니다. Move VM 실행 전체의 증명은 아닙니다.")}</p>
    <a class="button primary" href="/app/verified-swap.json" download="ranvier-policy-proof.json">${L("Download evidence", "증명 파일 받기")} ↓</a>`,
    "Groth16 · Anvil 31337",
  );
}
function schedule() {
  if (!engine.owner) return connect();
  const s = state();
  show(
    s.automatic ? L("Stop the agent?", "자동 운용을 중지할까요?") : L("Schedule swaps", "자동 스왑 설정"),
    s.automatic
      ? `<p>${L("Stop future swaps. Your signed permission stays active until you revoke it.", "새로운 스왑을 중지합니다. 별도 회수 전까지 위임은 유효합니다.")}</p>${button("stop", L("Stop agent", "운용 중지"), "primary")}`
      : `<p>${L("Buy tBTC up to your per-trade limit at each interval. The agent runs on the local engine, even while this tab is closed.", "거래당 한도 안에서 정해진 간격으로 tBTC를 매수해요. 탭을 닫아도 로컬 엔진은 계속 실행됩니다.")}</p>
 <form id="cadence"><label>${L("Interval in seconds", "간격 (초)")}<input name="delay" min="5" max="86400" type="number" required value="${s.intervalSeconds}"></label>
 <div class="sheet-actions"><button class="button primary" type="submit">${L("Start agent", "자동 운용 시작")}</button></div></form>`,
  );
}
const errorPanel = (err) =>
  show(
    L("Could not complete the request", "요청을 처리하지 못했어요"),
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
    if (interactive)
      show(
        L("Local engine unavailable", "로컬 엔진 연결 실패"),
        `<p>${escape(error.message)}</p><div class="sheet-actions">${button("retry", L("Retry", "재시도"))}<a class="button primary" href="/app/">${L("Use demo", "데모 열기")}</a></div>`,
      );
  }
  draw();
}
async function submit(work) {
  if (busy) return;
  busy = true;
  $("hero").dataset.power = "run";
  $("app").setAttribute("aria-busy", "true");
  try {
    await work();
  } catch (error) {
    errorPanel(error);
  } finally {
    busy = false;
    $("app").removeAttribute("aria-busy");
    draw();
  }
}
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const raw = new FormData(e.target);
  if (e.target.id === "cadence")
    return submit(async () => {
      await engine.schedule(true, Number(raw.get("delay")));
      close();
    });
  const t = Object.fromEntries([...raw].map(([k, v]) => [k, Number(v)]));
  if (t.cap > t.budget) {
    $("form-error").textContent = L("Per-trade cap exceeds budget.", "거래 한도가 총예산을 초과합니다.");
    return;
  }
  submit(() => review({ ...t, slippageBps: Math.round(t.slippage * 100) }, "Grant"));
});
document.addEventListener("click", (e) => {
  const target = e.target.closest("button");
  if (!target || (target.form && target.type === "submit") || busy) return;
  const [key, arg] = (target.dataset.action || target.id).split(":");
  if (key === "close") return close();
  if (key === "language") {
    ko = !ko;
    draw();
    return;
  }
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
    sample,
    wallet: connect,
    edit,
    review: () => review(terms()),
    revoke: () => review(terms(), "Revoke"),
    sign,
    run: () => run("swap"),
    agent: schedule,
    stop: async () => {
      await engine.schedule(false, state().intervalSeconds);
      close();
    },
    all: () =>
      show(
        L("All activity", "전체 실행 기록"),
        `<div class="feed">${state().events.map(eventRow).join("")}</div>`,
      ),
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
        ? L("Local check passed. Policy and balances match.", "로컬 검증 완료. 정책과 잔액이 일치해요.")
        : L("Receipt mismatch", "영수증 불일치");
      target.hidden = true;
    },
  };
  if (actions[key]) submit(actions[key]);
});
$("dialog").addEventListener("click", (e) => {
  if (e.target === $("dialog")) close();
});
if (local) {
  try {
    if (!isDev)
      throw new Error(
        L("Use the local app to connect to a Move engine.", "로컬 앱에서 Move 엔진에 연결하세요."),
      );
    engine = new Runtime(runtimeURL);
    await refresh(true);
    const resetWallet = () => {
      engine.owner = null;
      draft = null;
      close();
      draw();
    };
    window.ethereum?.on?.("accountsChanged", resetWallet);
    window.ethereum?.on?.("chainChanged", resetWallet);
    setInterval(() => {
      if (!busy && !document.hidden) refresh();
    }, 4000);
  } catch (err) {
    unavailable = true;
    errorPanel(err);
  }
} else
  setInterval(() => {
    if (!busy) draw();
  }, 30000);
draw();
if (!local && location.hash === "#proof") submit(sample);

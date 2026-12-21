// SPDX-License-Identifier: AGPL-3.0-or-later
// Supply-only Aave Move vault. The wallet reviews each operation separately from login.
import { icon } from "./icons.js";

const ADDRESS = /^0x[0-9a-f]{64}$/i;
const INTEGER = /^(0|[1-9][0-9]{0,19})$/;
const MAX_UINT = (1n << 64n) - 1n;
const NAMES = {
  create: ["Create vault", "금고 만들기"],
  fund: ["Fund vault", "금고 충전"],
  supply: ["Supply", "예치"],
  withdraw: ["Withdraw to vault", "금고로 회수"],
  revoke: ["Revoke access", "권한 철회"],
  emergency: ["Emergency withdrawal", "긴급 회수"],
  redeem: ["Return to owner", "소유자에게 반환"],
};
const SNAPSHOT = ["ownerBalance", "available", "receipts", "feeBalance", "feeSpent", "supplied", "cap"];
const IDENTITY = ["instance", "owner", "agent", "vault", "asset"];
const DOMAIN_FIELDS = [["name", "string"], ["version", "string"], ["chainId", "uint256"], ["salt", "bytes32"]];
const ACTION_FIELDS = [
  ["owner", "address"], ["origin", "string"], ["instance", "bytes32"],
  ["moveOwner", "bytes32"], ["agent", "bytes32"], ["vault", "bytes32"],
  ["asset", "bytes32"], ["operation", "string"], ["amount", "uint64"],
  ["feeBuffer", "uint64"], ["feeLimit", "uint64"], ["cap", "uint64"],
  ["vaultExpiresAt", "uint64"], ["expiresAt", "uint64"],
  ["nonce", "uint64"], ["version", "uint64"], ["head", "bytes32"],
];

const copy = ko => (en, kr) => ko ? kr : en;
const escape = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const short = value => `${value.slice(0, 8)}...${value.slice(-6)}`;
const now = () => Math.floor(Date.now() / 1000);
const date = (ms, ko) => new Date(ms).toLocaleString(ko ? "ko-KR" : "en-US", { dateStyle: "medium", timeStyle: "medium" });
const same = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();
const isRaw = value => typeof value === "string" && INTEGER.test(value) && BigInt(value) <= MAX_UINT;
const isUint = value => isRaw(value) || (Number.isSafeInteger(value) && value >= 0);
const isAddress = value => typeof value === "string" && ADDRESS.test(value);
const group = value => BigInt(value).toLocaleString("en-US");
const octas = value => `${group(value)} ${BigInt(value) === 1n ? "octa" : "octas"}`;
const units = (value, ko) => `${group(value)} ${ko ? "기본 단위" : BigInt(value) === 1n ? "base unit" : "base units"}`;
const remaining = state => BigInt(state.cap) - BigInt(state.supplied);
const min = (a, b) => a < b ? a : b;
const charged = op => ["supply", "withdraw", "emergency"].includes(op);
const expired = state => state.created && Number(state.expiresAt) <= now();
const rows = pairs => pairs.map(([label, value, sensitive]) =>
  `<div><dt>${escape(label)}</dt><dd${sensitive ? ' class="sensitive"' : ""}>${escape(value)}</dd></div>`).join("");

export function lendingName(op, ko) {
  return Object.hasOwn(NAMES, op) ? NAMES[op][ko ? 1 : 0] : copy(ko)("Lending", "예치");
}

export function lendingAmount(raw, decimals, symbol) {
  const digits = BigInt(raw).toString().padStart(decimals + 1, "0");
  const fraction = decimals ? digits.slice(-decimals).replace(/0+$/, "") : "";
  return `${group(decimals ? digits.slice(0, -decimals) : digits)}${fraction ? "." + fraction : ""} ${symbol}`;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function validateSnapshot(value) {
  assert(value && SNAPSHOT.every(key => isRaw(value[key])), "Invalid lending balances.");
  assert(remaining(value) >= 0n, "Supplied amount exceeds the cumulative cap.");
}

function validateEvent(event) {
  assert(event && typeof event.op === "string" && Object.hasOwn(NAMES, event.op) &&
    isUint(event.id) && /^[1-9]\d{0,14}$/.test(String(event.id)), "Invalid lending receipt.");
  assert(Number.isSafeInteger(event.time) && event.time >= 0 && isUint(event.version) && isAddress(event.txHash), "Invalid Move transaction.");
  assert(isRaw(event.amount) && isRaw(event.feeBuffer), "Invalid receipt amount.");
  if (event.before || event.after) {
    validateSnapshot(event.before);
    validateSnapshot(event.after);
    assert(isRaw(event.feeCharged) && isRaw(event.feeLimit) && BigInt(event.feeCharged) <= BigInt(event.feeLimit),
      "Invalid lending fee.");
    assert(BigInt(event.after.feeSpent) - BigInt(event.before.feeSpent) === BigInt(event.feeCharged) &&
      BigInt(event.before.feeBalance) + BigInt(event.feeBuffer) - BigInt(event.feeCharged) === BigInt(event.after.feeBalance),
      "Inconsistent lending fee balances.");
  }
  return { ...event, id: String(event.id) };
}

export function validateLending(state, evmOwner) {
  assert(state && state.profile === "ranvier-native-lending-v1", "Invalid lending profile.");
  assert(same(state.evmOwner, evmOwner) && /^0x[0-9a-f]{40}$/i.test(state.evmOwner), "Lending state belongs to another wallet.");
  assert([...IDENTITY, "head"].every(key => isAddress(state[key])), "Invalid Move vault identity.");
  assert(typeof state.symbol === "string" && /^[a-zA-Z0-9_.-]{1,20}$/.test(state.symbol), "Invalid asset symbol.");
  assert(Number.isInteger(state.decimals) && state.decimals >= 0 && state.decimals <= 18, "Invalid asset decimals.");
  validateSnapshot(state);
  assert(isRaw(state.feePerAction) && ["nonce", "expiresAt", "version"].every(key => isUint(state[key])), "Invalid lending terms.");
  assert(typeof state.created === "boolean" && typeof state.active === "boolean" && (!state.active || state.created), "Invalid delegation.");
  assert(Array.isArray(state.events), "Invalid lending history.");
  return { ...state, events: state.events.map(validateEvent) };
}

function exactKeys(value, keys) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function matchesSchema(fields, expected) {
  return Array.isArray(fields) && fields.length === expected.length && fields.every((field, i) =>
    exactKeys(field, ["name", "type"]) && field.name === expected[i][0] && field.type === expected[i][1]);
}

function validateTypedData(typed, state, input, op, startedAt, ko) {
  const L = copy(ko);
  const invalid = L("The signature does not match your review. Refresh the vault and try again.",
    "서명 내용이 검토한 요청과 다릅니다. 금고를 새로고침한 후 다시 시도하세요.");
  assert(exactKeys(typed, ["domain", "primaryType", "types", "message"]), invalid);
  const { domain, primaryType, types, message } = typed;
  assert(primaryType === "LendingAction" && exactKeys(types, ["EIP712Domain", "LendingAction"]) &&
    matchesSchema(types.EIP712Domain, DOMAIN_FIELDS) && matchesSchema(types.LendingAction, ACTION_FIELDS), invalid);
  assert(exactKeys(domain, DOMAIN_FIELDS.map(([key]) => key)) && domain.name === "Ranvier Native Lending" &&
    domain.version === "1" && domain.chainId === 1 && same(domain.salt, state.instance), invalid);
  assert(exactKeys(message, ACTION_FIELDS.map(([key]) => key)) && message.operation === op &&
    message.origin === location.origin && same(message.owner, state.evmOwner) && same(message.moveOwner, state.owner) &&
    ["instance", "agent", "vault", "asset", "head"].every(key => same(message[key], state[key])), invalid);
  const terms = {
    amount: input.amount, feeBuffer: input.feeBuffer, cap: input.cap,
    feeLimit: charged(op) ? state.feePerAction : "0", nonce: state.nonce, version: state.version,
  };
  assert(Object.entries(terms).every(([key, value]) => isUint(message[key]) && String(message[key]) === String(value)), invalid);
  const deadline = now();
  assert(isUint(message.vaultExpiresAt) && isUint(message.expiresAt) &&
    message.expiresAt > deadline && message.expiresAt <= deadline + 600, invalid);
  if (op === "create") {
    const requestedAt = Number(message.vaultExpiresAt) - input.duration * 3600;
    assert(requestedAt >= startedAt - 2 && requestedAt <= deadline + 2, invalid);
  } else assert(String(message.vaultExpiresAt) === String(state.expiresAt), invalid);
  if (!["revoke", "emergency", "redeem"].includes(op))
    assert(BigInt(message.expiresAt) <= BigInt(message.vaultExpiresAt), invalid);
  return typed;
}

function maxAmount(state, op) {
  switch (op) {
    case "fund": return BigInt(state.ownerBalance);
    case "supply": return min(BigInt(state.available), remaining(state));
    case "withdraw": case "emergency": return BigInt(state.receipts);
    case "redeem": return BigInt(state.available);
  }
}

function enabled(state, op) {
  if (op === "create") return !state.created;
  if (!state.created) return false;
  if (op === "revoke") return state.active;
  if (maxAmount(state, op) === 0n) return false;
  if (op === "emergency" || op === "redeem") return true;
  if (!state.active || expired(state)) return false;
  return op === "fund" || BigInt(state.feeBalance) >= BigInt(state.feePerAction);
}

function validateInput(form, state, op, ko) {
  const L = copy(ko);
  const data = new FormData(form);
  const input = {
    amount: op === "revoke" || op === "create" ? "0" : data.get("amount"),
    feeBuffer: op === "fund" || op === "emergency" ? data.get("feeBuffer") : "0",
    cap: op === "create" ? data.get("cap") : "0",
    duration: op === "create" ? Number(data.get("duration")) : 0,
  };
  assert(enabled(state, op), L("This action is no longer available. Close the review and refresh your vault.",
    "지금은 이 작업을 할 수 없습니다. 검토 창을 닫고 금고를 새로고침하세요."));
  for (const key of ["amount", "feeBuffer", "cap"]) {
    assert(isRaw(input[key]) && BigInt(input[key]) <= BigInt(Number.MAX_SAFE_INTEGER),
      L("Enter a whole number between 0 and 9,007,199,254,740,991.", "0에서 9,007,199,254,740,991 사이의 정수를 입력하세요."));
  }
  if (op === "create") {
    assert(input.cap !== "0" && Number.isInteger(input.duration) && input.duration >= 1 && input.duration <= 168,
      L("Set a positive cap and a duration of 1 to 168 hours.", "한도는 1 이상, 위임 기간은 1~168시간으로 설정하세요."));
  } else if (op !== "revoke") {
    const max = maxAmount(state, op);
    assert(input.amount !== "0" && BigInt(input.amount) <= max,
      L(`Enter between 1 and ${group(max)} base units.`, `기본 단위로 1~${group(max)} 사이의 수량을 입력하세요.`));
  }
  if (op === "emergency")
    assert(BigInt(input.feeBuffer) + BigInt(state.feeBalance) >= BigInt(state.feePerAction),
      L("Add enough APT to cover the withdrawal fee.", "회수 수수료를 낼 수 있도록 APT를 추가하세요."));
  return input;
}

function description(op, ko) {
  const L = copy(ko);
  return {
    create: L("Set the most your agent may supply in total. You can revoke access, but you cannot renew it or raise the cap.",
      "에이전트가 예치할 수 있는 누적 한도를 정하세요. 권한은 철회할 수 있지만 갱신하거나 한도를 늘릴 수 없습니다."),
    fund: L("Move test assets into your lending vault. APT pays the fees separately from your principal.",
      "테스트 자산을 예치 금고로 옮깁니다. 수수료는 원금과 별개로 APT에서 지불합니다."),
    supply: L("Your agent supplies from this vault to Aave. Withdrawals do not restore the amount used from your cap.",
      "에이전트가 이 금고에서 Aave로 예치합니다. 이후 회수해도 사용한 한도는 복원되지 않습니다."),
    withdraw: L("Your agent exchanges aTokens for principal in the same vault. Return funds to the owner separately.",
      "에이전트가 aToken을 원금으로 바꿔 같은 금고로 회수합니다. 소유자에게 반환하려면 별도로 요청하세요."),
    revoke: L("This permanently stops delegated supply and withdrawal. You can still recover funds and return them to the owner.",
      "에이전트의 예치 및 회수 권한을 영구히 철회합니다. 소유자는 계속 긴급 회수와 원금 반환을 요청할 수 있습니다."),
    emergency: L("As owner, recover principal to the vault without the agent. Add APT if the fee balance is low.",
      "소유자가 에이전트 없이 원금을 금고로 회수합니다. 수수료 잔액이 부족하면 APT를 추가하세요."),
    redeem: L("Return available principal from the vault to your Move account. This does not withdraw funds from Aave.",
      "금고의 가용 원금을 내 Move 계정으로 반환합니다. Aave에 예치 중인 자산은 별도로 회수하세요."),
  }[op];
}

function modalForm(op, state, ko) {
  const L = copy(ko);
  const max = maxAmount(state, op);
  const asset = op === "withdraw" || op === "emergency" ? "aToken" : state.symbol;
  const field = (key, label, value, withMax = false) => `
    <div class="lending-field">
      <label for="lending-${key}">${escape(label)}</label>
      <div><input id="lending-${key}" name="${key}" inputmode="numeric" pattern="[0-9]+" maxlength="20"
        autocomplete="off" value="${escape(value)}" required>
      ${withMax ? `<button type="button" class="text-button" data-lending-max>${L("Max", "최대")}</button>` : ""}</div>
      <output for="lending-${key}"></output>
    </div>`;
  const fields = [];
  if (op === "create") {
    fields.push(field("cap", L("Cumulative cap (base units)", "누적 한도(기본 단위)"), "400"),
      `<label>${L("Duration (hours)", "위임 기간(시간)")}
        <input name="duration" type="number" min="1" max="168" step="1" value="24" required></label>`);
  } else if (max !== undefined) {
    fields.push(field("amount", L(`${asset} (base units)`, `${asset}(기본 단위)`),
      op === "fund" ? min(500n, max) : max, true));
    if (op === "fund" || op === "emergency") {
      const fee = BigInt(state.feePerAction);
      const shortfall = fee - BigInt(state.feeBalance);
      fields.push(field("feeBuffer", L("Add APT (octas)", "APT 추가(octas)"),
        op === "fund" ? fee * 3n : shortfall > 0n ? shortfall : 0n));
    }
  }
  return `<p>${description(op, ko)}</p>
    <form class="lending-form" data-lending-form="${op}">
      ${fields.length ? `<div class="form-grid">${fields.join("")}</div>` : ""}
      ${max === undefined ? "" : `<p class="lending-hint sensitive">${L("Maximum", "최대 수량")}: ${units(max, ko)}</p>`}
      <p class="warning" role="alert"></p>
      <div class="sheet-actions"><button type="submit" class="button primary">${icon("shield")}${L("Review signature", "서명 검토")}</button></div>
    </form>`;
}

function bindAmounts(form, op, state) {
  const update = () => {
    form.querySelectorAll("output").forEach(output => {
      const input = document.getElementById(output.htmlFor[0]);
      const apt = input.name === "feeBuffer";
      const symbol = ["withdraw", "emergency"].includes(op) ? "aToken" : state.symbol;
      output.textContent = isRaw(input.value)
        ? lendingAmount(input.value, apt ? 8 : state.decimals, apt ? "APT" : symbol) : "-";
    });
  };
  form.addEventListener("input", update);
  form.querySelector("[data-lending-max]")?.addEventListener("click", event => {
    event.stopPropagation();
    form.elements.amount.value = maxAmount(state, op).toString();
    update();
    form.elements.amount.focus();
  });
  update();
}

function preview(op, state, typed, ko) {
  const L = copy(ko);
  const msg = typed.message;
  const asset = value => `${units(value, ko)} (${lendingAmount(value, state.decimals, state.symbol)})`;
  const details = [
    [L("Acting as", "실행 권한"), op === "supply" || op === "withdraw" ? L("Delegated agent", "위임 에이전트") : L("Vault owner", "금고 소유자")],
    [L("Asset", "자산"), `${state.symbol} (${short(msg.asset)})`],
    [L("Move vault", "Move 금고"), short(msg.vault)],
  ];
  if (op === "create") details.push([L("Cumulative supply cap", "누적 예치 한도"), asset(msg.cap)]);
  if (op !== "create" && op !== "revoke") details.push([L("Principal", "원금"), asset(msg.amount)]);
  if (op === "fund" || op === "emergency") details.push([L("APT added", "추가 APT"), octas(msg.feeBuffer)]);
  if (op === "supply") details.push([L("Capacity after supply", "예치 후 남은 한도"), units(remaining(state) - BigInt(msg.amount), ko)]);
  if (op === "redeem") details.push([L("Recipient (Move owner)", "수취인(Move 소유자)"), msg.moveOwner]);
  if (op === "create" || op === "supply" || op === "withdraw")
    details.push([L("Agent authority ends", "위임 만료"), date(msg.vaultExpiresAt * 1000, ko)]);
  details.push([L("Maximum APT fee", "최대 APT 수수료"), octas(msg.feeLimit)],
    [L("Sign and submit by", "서명 및 제출 기한"), date(msg.expiresAt * 1000, ko)]);
  return `<p>${description(op, ko)}</p><dl>${rows(details)}</dl>
    <p class="network">${icon("lock")}${L("Ethereum signs this action. Only test credits move in the local Move vault.",
      "Ethereum 지갑으로 서명합니다. 로컬 Move 금고의 테스트 크레딧만 이동합니다.")}</p>
    <details><summary>${L("View EIP-712 message", "EIP-712 서명 내용 보기")}</summary><pre>${escape(JSON.stringify(typed, null, 2))}</pre></details>
    <p class="warning" role="alert"></p>
    <div class="sheet-actions"><button type="button" class="button secondary" data-lending-close>${L("Cancel", "취소")}</button>
    <button type="button" class="button primary" data-lending-confirm="${op}">${icon("wallet")}${L("Sign and submit", "서명하고 제출")}</button></div>`;
}

const inSheet = node => node.isConnected && document.getElementById("dialog").open;

function actionError(error, ko, submitted = false) {
  const L = copy(ko);
  const message = error?.message || "";
  if (error?.code === 4001 || /user rejected|denied|cancelled/i.test(message))
    return L("Signature cancelled. Nothing was submitted.", "서명을 취소했습니다. 요청이 제출되지 않았습니다.");
  if (/session|sign in|account changed|wallet changed/i.test(message))
    return L("Your wallet session changed. Sign in again.", "지갑 세션이 변경되었습니다. 다시 로그인하세요.");
  if (/expired|expiry|stale|altered/i.test(message))
    return L("The request expired or the vault changed. Close this window and review again.",
      "요청이 만료되었거나 금고 상태가 변경되었습니다. 창을 닫고 다시 검토하세요.");
  if (/slow down|429/i.test(message))
    return L("Too many requests. Wait a moment and try again.", "요청이 많습니다. 잠시 후 다시 시도하세요.");
  if (/fee|APT/i.test(message))
    return L("Check the available APT and the fee amount.", "APT 잔액과 수수료를 확인하세요.");
  if (!submitted)
    return L("Could not verify the request. Refresh your vault and review again.",
      "요청을 검증하지 못했습니다. 금고를 새로고침한 후 다시 검토하세요.");
  return L("Could not confirm this request. Check your activity before trying again.",
    "요청을 확인할 수 없습니다. 다시 시도하기 전에 실행 기록을 확인하세요.");
}

function reviewAction(op, typed, api) {
  const { state, ko, show, sign, request, close, current, busy, commit } = api;
  const L = copy(ko);
  show(lendingName(op, ko), preview(op, state, typed, ko), L("Review the vault request before signing.", "서명하기 전에 금고에 요청할 내용을 확인하세요."));
  const confirm = document.querySelector("#sheet [data-lending-confirm]");
  const warning = document.querySelector("#sheet .warning");
  document.querySelector("#sheet [data-lending-close]").onclick = event => {
    event.stopPropagation();
    close();
  };
  const key = crypto.randomUUID();
  let signed;
  confirm.onclick = async event => {
    event.stopPropagation();
    if (confirm.disabled || !current() || !inSheet(confirm)) return;
    confirm.disabled = true;
    warning.textContent = "";
    busy(true);
    try {
      if (!signed) {
        assert(typed.message.expiresAt > now() && enabled(state, op), "Request expired");
        const signature = await sign(typed);
        if (!current() || !inSheet(confirm)) return;
        assert(typed.message.expiresAt > now(), "Request expired");
        signed = { typedData: typed, signature };
      }
      // Retry the exact signed request and key if the response was lost.
      const result = await request("/lending/actions", signed, key);
      if (!current()) return;
      const next = validateLending(result?.state ?? result, state.evmOwner);
      const event = next.events[0];
      assert(IDENTITY.every(key => same(next[key], state[key])) && next.symbol === state.symbol && next.decimals === state.decimals &&
        BigInt(next.version) > BigInt(state.version) && BigInt(next.nonce) === BigInt(state.nonce) + 1n &&
        event?.op === op && String(event.version) === String(next.version) &&
        event.amount === String(typed.message.amount) && event.feeBuffer === String(typed.message.feeBuffer), "Invalid vault receipt");
      commit(next);
      if (inSheet(confirm)) close();
    } catch (error) {
      if (!current() || !inSheet(confirm)) return;
      warning.textContent = actionError(error, ko, Boolean(signed));
      if (typed.message.expiresAt > now() && !/stale|expired|altered/i.test(error?.message)) {
        confirm.disabled = false;
        if (signed) confirm.textContent = L("Retry submission", "같은 요청 다시 제출");
      }
    } finally {
      busy(false);
    }
  };
}

function openAction(op, api) {
  const { state, ko, show, request, current, busy } = api;
  const L = copy(ko);
  if (!current() || !enabled(state, op)) return;
  show(lendingName(op, ko), modalForm(op, state, ko), L("Aave Move vault", "Aave Move 금고"));
  const form = document.querySelector("#sheet .lending-form");
  bindAmounts(form, op, state);
  const submit = form.querySelector('[type="submit"]');
  const warning = form.querySelector(".warning");
  form.onsubmit = async event => {
    event.preventDefault();
    event.stopPropagation();
    if (submit.disabled || !current() || !inSheet(form)) return;
    let input;
    try {
      input = validateInput(form, state, op, ko);
    } catch (error) {
      warning.textContent = error.message;
      return;
    }
    submit.disabled = true;
    warning.textContent = "";
    busy(true);
    const startedAt = now();
    try {
      const prepared = await request("/lending/prepare", { op, ...input });
      if (!current() || !inSheet(form)) return;
      const typed = validateTypedData(prepared?.typedData, state, input, op, startedAt, ko);
      reviewAction(op, typed, api);
    } catch (error) {
      if (inSheet(form) && current()) warning.textContent = actionError(error, ko);
    } finally {
      submit.disabled = false;
      busy(false);
    }
  };
}

function balancePanels(state, ko) {
  const L = copy(ko);
  const percent = state.cap === "0" ? 0 : Number(BigInt(state.supplied) * 100n / BigInt(state.cap));
  return `<div class="lending-grid">
    <article class="panel">
      <div class="panel-title"><h2>${L("Available principal", "가용 원금")}</h2><span>${escape(state.symbol)}</span></div>
      <p class="lending-amount sensitive">${escape(lendingAmount(state.available, state.decimals, state.symbol))}</p>
      <p class="lending-caption sensitive">${units(state.available, ko)}</p>
      <dl>${rows([
        [L("Owner balance", "소유자 잔액"), units(state.ownerBalance, ko), true],
        [L("Aave aToken balance", "Aave aToken 잔액"), units(state.receipts, ko), true],
      ])}</dl>
    </article>
    <article class="panel">
      <div class="panel-title"><h2>${L("Supply capacity", "남은 예치 한도")}</h2><span class="sensitive">${percent}% ${L("used", "사용")}</span></div>
      <p class="lending-amount sensitive">${units(remaining(state), ko)}</p>
      <div class="lending-meter sensitive" role="progressbar" aria-label="${L("Cumulative supply used", "누적 예치 한도 사용률")}"
        aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><i style="--used:${percent}%"></i></div>
      <dl>${rows([
        [L("Supplied to date", "누적 예치량"), units(state.supplied, ko), true],
        [L("Cumulative cap", "누적 한도"), units(state.cap, ko), true],
      ])}</dl>
    </article>
    <article class="panel">
      <div class="panel-title"><h2>${L("Fee balance", "수수료 잔액")}</h2><span>APT</span></div>
      <p class="lending-amount sensitive">${octas(state.feeBalance)}</p>
      <p class="lending-caption sensitive">${lendingAmount(state.feeBalance, 8, "APT")}</p>
      <dl>${rows([
        [L("Fees paid", "누적 수수료"), octas(state.feeSpent), true],
        [L("Per supply or withdrawal", "예치 또는 회수 1회당"), octas(state.feePerAction)],
      ])}</dl>
    </article>
  </div>`;
}

function notice(state, ko) {
  const L = copy(ko);
  if (!state.created) return L("Create a vault to set a separate lending limit. Your trading permissions do not apply here.",
    "예치 금고를 만들고 별도 한도를 설정하세요. 기존 거래 위임은 이 금고에 적용되지 않습니다.");
  if (!state.active || expired(state)) return L("Agent access has ended and cannot be renewed. The owner can still recover and return funds.",
    "에이전트 권한이 종료되어 갱신할 수 없습니다. 소유자는 긴급 회수와 원금 반환을 계속 요청할 수 있습니다.");
  if (BigInt(state.feeBalance) < BigInt(state.feePerAction) && (state.available !== "0" || state.receipts !== "0"))
    return L("Insufficient APT. Fund the vault with principal and APT, or add APT during emergency withdrawal.",
      "APT가 부족합니다. 원금과 APT를 함께 충전하거나 긴급 회수 시 APT를 추가하세요.");
  if (remaining(state) === 0n) return L("You have used the entire supply cap. Withdrawals do not restore it.",
    "누적 예치 한도를 모두 사용했습니다. 회수해도 한도가 복원되지 않습니다.");
  return L("Withdrawals return principal to this vault without restoring your cumulative supply cap.",
    "회수한 원금은 이 금고로 돌아옵니다. 사용한 누적 예치 한도는 복원되지 않습니다.");
}

function controls(state, ko) {
  const L = copy(ko);
  const active = state.active && !expired(state);
  const status = !state.created ? L("Not set up", "생성 전") : !state.active ? L("Access revoked", "권한 철회됨")
    : expired(state) ? L("Delegation expired", "위임 만료됨") : L("Agent active", "위임 중");
  const action = (op, primary = false, label = lendingName(op, ko)) =>
    `<button type="button" class="button ${primary ? "primary" : "secondary"}" data-lending-action="${op}"
      ${enabled(state, op) ? "" : "disabled"}>${label}</button>`;
  const steps = [
    ["create", L("Set a cap and an end date.", "누적 한도와 위임 기한을 정하세요.")],
    ["fund", L("Add principal and APT for fees.", "원금과 수수료용 APT를 넣으세요.")],
    ["supply", L("Deposit from this vault into Aave.", "금고에서 Aave로 예치하세요.")],
    ["withdraw", L("Exchange aTokens for principal.", "aToken을 원금으로 바꾸세요.")],
  ];
  const next = !state.created ? "create" : enabled(state, "supply") ? "supply"
    : enabled(state, "withdraw") ? "withdraw" : active && remaining(state) ? "fund" : "";
  return `<div class="panel-title">
      <div><h2>${L("Aave Move vault", "Aave Move 금고")}</h2>
        <p>${state.created ? `${L("Delegation ends", "위임 만료")}: ${date(state.expiresAt * 1000, ko)}` :
          L("You can supply and withdraw test credits only.", "테스트 크레딧만 예치하고 회수할 수 있습니다.")}</p>
      </div><span class="live ${active ? "" : "lending-inactive"}"><i></i>${status}</span>
    </div>
    <ol class="lending-steps">${steps.map(([op, hint], i) => `
      <li class="${op === next ? "current" : ""}"><span>${i + 1}</span>
        <div><b>${lendingName(op, ko)}</b><small>${hint}</small></div>
        ${action(op, op === next, op === "withdraw" ? L("Withdraw", "회수") :
          op === "create" && state.created ? L("Created", "생성 완료") : lendingName(op, ko))}</li>`).join("")}
    </ol>
    <p class="lending-notice">${icon("info")}${notice(state, ko)}</p>
    <div class="lending-owner-actions">
      <div><b>${L("Owner controls", "소유자 전용")}</b>
        <p>${L("Exchange aTokens for principal in the vault, then return available funds to your Move account.",
          "aToken을 원금으로 바꿔 금고로 회수한 뒤, 가용 원금을 내 Move 계정으로 반환하세요.")}</p>
      </div>
      <div>${action("revoke")}${action("emergency")}${action("redeem", !active)}</div>
    </div>
    <details class="lending-identities">
      <summary>${L("Asset and vault details", "자산 및 금고 정보")}</summary>
      <dl>${rows([
        [L("Underlying asset", "기초 자산"), `${state.symbol} (${L(state.decimals + " decimals", "소수점 " + state.decimals + "자리")})`],
        [L("Asset address", "자산 주소"), state.asset], [L("Vault", "금고"), state.vault],
        [L("Ethereum owner", "Ethereum 소유자"), state.evmOwner], [L("Move owner", "Move 소유자"), state.owner],
        [L("Delegated agent", "위임 에이전트"), state.agent],
      ])}</dl>
    </details>`;
}

export function renderLending(root, api) {
  const { state, ko } = api;
  const L = copy(ko);
  const focused = root.contains(document.activeElement) ? document.activeElement.dataset : {};
  const expanded = root.querySelector(".lending-identities")?.open;
  root.innerHTML = `<section class="lending-page" aria-label="${L("Lending", "예치")}">
    ${balancePanels(state, ko)}
    <section class="panel lending-lifecycle">${controls(state, ko)}</section>
    <section class="panel lending-events">
      <div class="panel-title"><h2>${L("Lending activity", "예치 실행 기록")}</h2><span>${L("Local Move receipts", "로컬 Move 영수증")}</span></div>
      ${state.events.length ? `<div class="lending-event-list">${state.events.slice(0, 5).map(event => `
        <button type="button" class="lending-event" data-lending-receipt="${escape(event.id)}">
          <span>${icon("receipt")}</span>
          <span><b>${lendingName(event.op, ko)} #${escape(event.id)}</b>
            <small>${event.amount === "0" ? "" : `<span class="sensitive">${units(event.amount, ko)}, </span>`}${date(event.time, ko)}</small></span>
          ${icon("chevron-right")}
        </button>`).join("")}</div>` :
        `<p class="empty">${L("Your first receipt will appear here after you create the vault.", "금고를 만들면 첫 영수증이 여기에 표시됩니다.")}</p>`}
    </section>
  </section>`;
  if (expanded) root.querySelector(".lending-identities").open = true;
  root.querySelectorAll("[data-lending-action], [data-lending-receipt]").forEach(button => {
    const { lendingAction: op, lendingReceipt: id } = button.dataset;
    if ((op && focused.lendingAction === op) || (id && focused.lendingReceipt === id)) button.focus({ preventScroll: true });
    button.onclick = event => {
      event.stopPropagation();
      if (op) openAction(op, api);
      else lendingReceipt(state.events.find(item => item.id === id), api);
    };
  });
}

function receiptDetails(event, state, ko) {
  const L = copy(ko);
  const details = [[L("Executed", "실행 일시"), date(event.time, ko)]];
  if (event.amount !== "0") details.push([L("Principal", "원금"),
    `${units(event.amount, ko)} (${lendingAmount(event.amount, state.decimals, state.symbol)})`, true]);
  if (event.feeBuffer !== "0") details.push([L("APT added", "추가 APT"), octas(event.feeBuffer), true]);
  if (event.feeCharged != null)
    details.push([L("APT fee paid", "지불한 APT 수수료"), octas(event.feeCharged), true],
      [L("Signed fee limit", "서명한 수수료 상한"), octas(event.feeLimit), true]);
  const changes = [
    [L("Owner balance", "소유자 잔액"), "ownerBalance"],
    [L("Available principal", "가용 원금"), "available"],
    [L("Aave aTokens", "Aave aToken"), "receipts"],
    [L("Cumulative supply", "누적 예치량"), "supplied"],
    [L("Remaining cap", "남은 한도"), "remaining"],
    [L("APT fee balance", "APT 수수료 잔액"), "feeBalance"],
    [L("APT fees paid", "누적 APT 수수료"), "feeSpent"],
  ];
  const value = (snapshot, key) => key.startsWith("fee") ? octas(snapshot[key])
    : group(key === "remaining" ? remaining(snapshot) : snapshot[key]);
  return `<p>${L("Executed on local Move with test credits. This receipt does not prove public settlement.",
    "테스트 크레딧으로 로컬 Move에서 실행했습니다. 공개 체인 정산 증명은 아닙니다.")}</p>
    <dl>${rows(details)}</dl>
    ${event.before && event.after ? `<table class="lending-changes">
      <caption>${escape(state.symbol)} ${L("balances (base units)", "잔액(기본 단위)")}</caption>
      <thead><tr><th scope="col">${L("Balance", "항목")}</th><th scope="col">${L("Before", "실행 전")}</th><th scope="col">${L("After", "실행 후")}</th></tr></thead>
      <tbody>${changes.map(([label, key]) => `<tr><th scope="row">${label}</th>
        <td class="sensitive">${value(event.before, key)}</td><td class="sensitive">${value(event.after, key)}</td></tr>`).join("")}</tbody>
    </table>` : `<p>${L("Balance history is unavailable for this receipt.", "이 영수증에는 잔액 내역이 없습니다.")}</p>`}
    <dl>${rows([[L("Move transaction", "Move 트랜잭션"), event.txHash], [L("Move vault", "Move 금고"), state.vault]])}</dl>`;
}

export function lendingReceipt(event, { show, ko, state, request, current = () => true }) {
  if (!current() || !event) return;
  const L = copy(ko);
  const open = html => show(lendingName(event.op, ko), html, `${L("Lending receipt", "예치 영수증")} #${escape(event.id)}`);
  if (!request) return open(receiptDetails(event, state, ko));
  open(`<p role="status">${L("Loading Move receipt...", "Move 영수증을 불러오는 중입니다...")}</p>
    <button class="button secondary" type="button" data-lending-retry hidden>${L("Retry", "다시 시도")}</button>`);
  const retry = document.querySelector("#sheet [data-lending-retry]");
  const status = retry.previousElementSibling;
  async function load() {
    if (!current() || !inSheet(retry)) return;
    retry.hidden = true;
    status.textContent = L("Loading Move receipt...", "Move 영수증을 불러오는 중입니다...");
    try {
      const receipt = validateEvent(await request(`/lending/receipts/${event.id}`));
      if (!current() || !inSheet(retry)) return;
      assert(receipt.id === event.id && receipt.op === event.op && same(receipt.txHash, event.txHash) &&
        receipt.amount === event.amount && String(receipt.version) === String(event.version), "Wrong Move receipt.");
      open(receiptDetails(receipt, state, ko));
      if (document.body.dataset.tab === "activity") {
        const link = document.createElement("button");
        link.type = "button";
        link.className = "text-button";
        link.textContent = L("Open lending", "예치 보기");
        link.onclick = () => document.querySelector('#vault-nav [data-tab="lending"]').click();
        document.getElementById("sheet").append(link);
      }
    } catch {
      if (!current() || !inSheet(retry)) return;
      status.textContent = L("Could not load this receipt. Try again.", "이 영수증을 불러오지 못했습니다. 다시 시도하세요.");
      retry.hidden = false;
    }
  }
  retry.onclick = event => { event.stopPropagation(); load(); };
  load();
}

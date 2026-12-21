// SPDX-License-Identifier: AGPL-3.0-or-later
import { icon } from "./icons.js";

const views = new WeakMap();
const mode = (entry) => entry.automatic ? "automatic" : "manual";

function mount(root, ko) {
  const L = (en, kr) => ko ? kr : en;
  const locale = ko ? "ko-KR" : "en-US";
  const date = new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric" });
  const clock = new Intl.DateTimeFormat(locale, { timeStyle: "medium", hourCycle: "h23" });
  const labels = {
    product: {
      "": L("All products", "전체 상품"),
      autopilot: L("Autopilot", "자동 운용"),
      clmm: "CLMM",
      liquidity: "LP 0.30%",
      lending: L("Lending", "예치"),
      demo: L("Demo", "데모"),
    },
    type: {
      "": L("All types", "전체 유형"),
      swap: L("Swap", "스왑"),
      grant: L("Set limits", "한도 설정"),
      revoke: L("Revoke", "권한 회수"),
      deposit: L("Deposit", "입금"),
      create: L("Create vault", "금고 생성"),
      add: L("Add liquidity", "유동성 추가"),
      remove: L("Remove liquidity", "유동성 회수"),
      collect: L("Collect tokens", "토큰 수령"),
      fund: L("Fund vault", "금고 충전"),
      supply: L("Supply", "예치"),
      withdraw: L("Withdraw", "출금 및 회수"),
      emergency: L("Emergency exit", "긴급 회수"),
      redeem: L("Return to owner", "소유자 반환"),
      limit: L("Trade limit", "거래 한도"),
      slip: L("Slippage", "슬리피지"),
      transfer: L("Transfer", "송금"),
    },
    status: {
      "": L("All statuses", "전체 상태"),
      executed: L("Move executed", "Move 실행"),
      blocked: L("Blocked", "차단됨"),
      pending: L("Record pending", "기록 대기"),
      recorded: L("Anvil mirror", "Anvil 기록"),
      verified: L("Proof verified", "증명 검증 완료"),
      settled: L("Test settlement", "테스트 정산"),
      simulated: L("Simulated", "모의 실행"),
    },
    mode: {
      "": L("All modes", "전체 방식"),
      manual: L("Manual", "수동"),
      automatic: L("Automatic", "자동"),
    },
  };
  const searchLabel = L("Search activity or receipt #", "실행 내역 또는 영수증 번호 검색");
  const fields = Object.keys(labels);
  const previous = root.querySelector(".activity-tools");
  root.innerHTML = `
    <div class="activity-log">
      <div class="activity-tools" role="search" aria-label="${L("Filter activity", "실행 기록 필터")}">
        <label class="activity-search">${icon("search")}
          <input id="activity-search" type="search" autocomplete="off" placeholder="${searchLabel}" aria-label="${searchLabel}">
        </label>
        ${fields.map(field => `<label class="activity-filter">
          <select id="activity-${field}" aria-label="${labels[field][""]}"></select>${icon("chevron-down")}
        </label>`).join("")}
      </div>
      <section class="panel activity-results">
        <div class="activity-summary">
          <h2 class="activity-count" aria-live="polite"></h2>
          <button type="button" id="activity-clear" class="text-button" hidden>${icon("x")}${L("Clear filters", "필터 초기화")}</button>
          <span>${L("Newest first (local time)", "최신순(현지 시간)")}</span>
        </div>
        <div class="activity-rows"></div>
        <div class="activity-empty" hidden>${icon("activity")}<h3></h3><p></p></div>
        <p class="activity-note" hidden>${icon("info")}${L(
          "Anvil mirrors Move receipts locally. A mirror is not a settlement proof.",
          "Anvil은 Move 영수증을 로컬에 기록합니다. 이 기록은 정산 증명이 아닙니다.",
        )}</p>
      </section>
    </div>`;

  const find = selector => root.querySelector(selector);
  const input = find("#activity-search");
  const filters = fields.map(field => find("#activity-" + field));
  const list = find(".activity-rows");
  const count = find(".activity-count");
  const empty = find(".activity-empty");
  const clear = find("#activity-clear");
  const note = find(".activity-note");
  let rows = new Map();
  if (previous) input.value = previous.querySelector("input").value;
  filters.forEach((select, i) => {
    for (const [value, label] of Object.entries(labels[fields[i]])) select.add(new Option(label, value));
    if (previous) select.value = previous.querySelector("#" + select.id).value;
    select.onchange = filter;
  });
  input.oninput = filter;
  clear.onclick = event => {
    event.stopPropagation();
    input.value = "";
    for (const select of filters) select.value = "";
    filter();
    input.focus();
  };

  function filter() {
    const query = input.value.trim().toLowerCase();
    const active = query || filters.some(select => select.value);
    let visible = 0;
    let mirrored = false;
    for (const { button, text } of rows.values()) {
      button.hidden = filters.some((select, i) => select.value && select.value !== button.dataset[fields[i]])
        || (/^#\d+$/.test(query) ? query !== "#" + button.dataset.id : !text.includes(query));
      if (button.hidden) continue;
      visible++;
      if (button.dataset.status === "recorded") mirrored = true;
    }
    const total = rows.size;
    const receipts = `${total} ${total === 1 ? "receipt" : "receipts"}`;
    const summary = active
      ? L(`${visible} of ${receipts}`, `영수증 ${total}건 중 ${visible}건`)
      : L(receipts, `영수증 ${total}건`);
    if (count.textContent !== summary) count.textContent = summary;
    clear.hidden = !active;
    note.hidden = !mirrored;
    empty.hidden = visible > 0;
    if (!visible) {
      empty.querySelector("h3").textContent = total
        ? L("No matching activity", "조건에 맞는 실행 기록이 없습니다")
        : L("No activity yet", "아직 실행 기록이 없습니다");
      empty.querySelector("p").textContent = total
        ? L("Try another search or clear the filters.", "다른 검색어를 입력하거나 필터를 초기화하세요.")
        : L("Your requests and their receipts will appear here.", "요청을 보내면 이곳에서 실행 내역과 영수증을 확인할 수 있습니다.");
    }
  }

  function update(entries, onOpen) {
    for (const control of [input, ...filters]) {
      control.disabled = !entries.length;
      if (control.disabled) control.value = "";
    }
    const next = new Map();
    const ordered = [...entries].sort((a, b) => b.time - a.time || b.id - a.id || a.key.localeCompare(b.key));
    for (const entry of ordered) {
      // Keep the actual button across polls so focus returns to the same receipt after closing a dialog.
      const prior = rows.get(entry.key);
      const button = prior?.button || document.createElement("button");
      button.onclick = event => {
        event.stopPropagation();
        onOpen(entry);
      };
      if (list.children[next.size] !== button) list.insertBefore(button, list.children[next.size] || null);
      const { id, product, type, status, title, detail } = entry;
      const method = mode(entry);
      const signature = JSON.stringify([id, product, type, status, title, detail, method, entry.time]);
      if (prior?.signature === signature) {
        next.set(entry.key, prior);
        continue;
      }
      const stamp = new Date(entry.time);
      const symbol = status === "blocked" ? "shield" : entry.automatic ? "agent"
        : type === "swap" ? "swap" : product === "lending" ? "vault" : "wallet";
      button.type = "button";
      button.className = "activity-row";
      Object.assign(button.dataset, { id, product, type, status, mode: method });
      button.innerHTML = `
        <span class="event-icon">${icon(symbol)}</span>
        <span class="activity-title"><b></b> <small></small></span>
        <span class="activity-detail sensitive"></span>
        <span class="activity-product">${labels.product[product]} <small>${labels.mode[method]}</small></span>
        <time datetime="${stamp.toISOString()}">${date.format(stamp)} <small>${clock.format(stamp)}</small></time>
        <span class="activity-status">${labels.status[status]}</span>
        ${icon("chevron-right")}`;
      button.title = L("Open receipt", "영수증 열기");
      button.querySelector("b").textContent = title;
      button.querySelector("small").textContent = "#" + id;
      // The source knows each asset's precision. Keep its separate, unit-labeled quantities intact.
      button.querySelector(".activity-detail").textContent = detail;
      const text = [title, detail, "#" + id, product, method, type, status, labels.type[type],
        labels.product[product], labels.mode[method], labels.status[status], date.format(stamp), clock.format(stamp)]
        .join(" ").toLowerCase();
      next.set(entry.key, { button, text, signature });
    }
    for (const [key, { button }] of rows) if (!next.has(key)) button.remove();
    rows = next;
    filter();
  }
  return { ko, input, update };
}

export function renderActivity(root, { ko, entries, onOpen }) {
  let view = views.get(root);
  if (!view || view.ko !== ko || !root.contains(view.input)) {
    view = mount(root, ko);
    views.set(root, view);
  }
  view.update(entries, onOpen);
}

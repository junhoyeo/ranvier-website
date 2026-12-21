// SPDX-License-Identifier: AGPL-3.0-or-later
"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { icon } from "../../../../site/app/icons.js";
import { liquidityBins } from "../../../../site/app/pool-chart.js";
import {
  BOUND, decimal, fullRange, inRange, liquidityFor, parseAmount, priceAt, priceRange,
  samePool, tokenAmounts, tokenRates, validateLiquidity, validateQuote, validateResult,
} from "../../../../site/app/liquidity-model.js";

export { validateLiquidity };

const copy = ko => (en, kr) => ko ? kr : en;
const price = n => Number(n).toLocaleString("en-US", Number(n) >= 10
  ? { maximumFractionDigits: 2, minimumFractionDigits: 2 } : { maximumSignificantDigits: 6 });
const MAX_POSITION = 60000000000000n;
const MAX_SWAP = 100000000000n;
const asInput = n => Number(n.toPrecision(9)).toString();
const rangeText = (r, L) => fullRange(r) ? L("Full range", "전체 범위")
  : price(priceAt(r.upper)) + L(" to ", "~") + price(priceAt(r.lower));
const amountX = x => decimal(x, 6, true) + " tUSDC";
const amountY = y => decimal(y, 8, true) + " tBTC";
const both = (x, y) => [BigInt(x) && amountX(x), BigInt(y) && amountY(y)].filter(Boolean).join(" + ") || "0";
const when = (ms, ko) => new Date(ms).toLocaleString(ko ? "ko-KR" : "en-US",
  { dateStyle: "medium", timeStyle: "medium" });
const name = (p, L) => ({
  add: p.newPosition ? L("New position", "새 포지션") : L("Increase liquidity", "유동성 추가"),
  remove: L("Remove liquidity", "유동성 회수"), collect: L("Collect tokens", "토큰 수령"),
  swap: L("Swap tUSDC for tBTC", "tUSDC를 tBTC로 스왑"),
})[p.op];

function Icon({ id }) {
  // icon() returns only known static paths from the dashboard icon set.
  return <span className="rv-lp-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: icon(id) }} />;
}

function Pair() {
  return <span className="rv-lp-pair"><Icon id="coin" /><Icon id="btc" />
    <b>tUSDC / tBTC</b><span className="rv-lp-tier">0.30%</span></span>;
}

function Row({ label, children, masked = true }) {
  return <div><dt>{label}</dt><dd className={masked ? "sensitive" : ""}>{children}</dd></div>;
}

function Status({ range, state, L }) {
  const empty = range.liquidity === "0";
  const active = !empty && inRange(range, state.currentTick);
  return <span className={"rv-lp-status" + (active ? " active" : "")}>
    {empty ? L("Empty", "비어 있음") : active ? L("In range", "범위 내") : L("Out of range", "범위 밖")}
  </span>;
}

function TokenInput({ id, x, value, balance, change, max, onMax, disabled, error, label, L }) {
  const symbol = x ? "tUSDC" : "tBTC";
  return <div className="rv-lp-token">
    <div className="rv-lp-line">
      <label htmlFor={id}>{label || (x ? L("Deposit tUSDC", "tUSDC 예치") : L("Deposit tBTC", "tBTC 예치"))}</label>
      <span className="rv-lp-balance">{L("LP balance", "LP 잔액")} <b className="sensitive">{decimal(balance, x ? 6 : 8, true)}</b>
        <button className="text-button" type="button" disabled={disabled || !max}
          onClick={onMax || (() => change(decimal(max, x ? 6 : 8)))}
          aria-label={L(`Use maximum ${symbol}`, `${symbol} 최대 금액 입력`)}>{L("Max", "최대")}</button>
      </span>
    </div>
    <div className="rv-lp-value">
      <input className="sensitive" inputMode="decimal" id={id} value={value} autoComplete="off" maxLength={28}
        disabled={disabled} placeholder={disabled ? "-" : "0"} aria-invalid={!!error} onChange={event => change(event.target.value)} />
      <b><Icon id={x ? "coin" : "btc"} />{symbol}</b>
    </div>
  </div>;
}

function Submit({ disabled, pending, children, L }) {
  return <button className="button primary rv-lp-submit" type="submit" data-lp="review" disabled={disabled || pending}>
    {pending ? L("Getting quote...", "견적 요청 중...") : children}
  </button>;
}

function RangeChart({ state, range, L }) {
  const spot = Number(state.price);
  const all = fullRange(range);
  const min = all ? spot / 1.35 : priceAt(range.upper);
  const max = all ? spot * 1.35 : priceAt(range.lower);
  const low = Math.min(spot, min), high = Math.max(spot, max);
  const margin = Math.max(0.03, Math.log(high / low) * 0.2);
  const start = low / Math.exp(margin), end = high * Math.exp(margin);
  const x = p => Math.log(p / start) / Math.log(end / start) * 400;
  const bars = liquidityBins(state, start, end, 64);
  const peak = Math.max(...bars.map(bin => bin.value), 1e-10);
  const a = all ? 0 : x(min), b = all ? 400 : x(max);
  return <div className="rv-lp-chart sensitive">
    <svg viewBox="0 0 400 100" preserveAspectRatio="none" role="img" aria-label={
      L("Pool liquidity by price. Selected range: ", "가격별 풀 유동성. 선택 범위: ") + rangeText(range, L)}>
      <rect x={a} y="2" width={b - a} height="97" fill="var(--accent-soft)" />
      {bars.map((bin, i) => {
        const height = 76 * bin.value / peak;
        const left = i * 400 / bars.length;
        const active = left + 200 / bars.length >= a && left + 200 / bars.length <= b;
        return <rect key={i} x={left + 0.7} width={400 / bars.length - 1.4} height={height} y={99 - height}
          rx="1.3" fill={active ? "var(--chart)" : "var(--border)"} opacity={active ? ".78" : "1"} />;
      })}
      {[a, b].map(value => <line key={value} x1={value} x2={value} y1="2" y2="100" stroke="var(--accent)" strokeWidth="1.5" />)}
      <line x1={x(spot)} x2={x(spot)} y1="3" y2="100" stroke="var(--ink)" strokeDasharray="3 3" strokeWidth="1.5" />
      <circle cx={x(spot)} cy="5" r="3" fill="var(--ink)" />
    </svg>
    <div className="rv-lp-line"><span>{price(start)}</span><span>{price(end)}</span></div>
  </div>;
}

function RangeEditor({ state, range, preset, setPreset, bounds, setBounds, position, L }) {
  return <section className="rv-lp-range">
    <div className="rv-lp-line">
      <h3>{L("Price range", "가격 범위")}</h3>
      {range && <Status range={range} state={state} L={L} />}
    </div>
    <p className="rv-lp-spot">{L("Current price", "현재 가격")} <b>{price(state.price)}</b> tUSDC / tBTC</p>
    {!position && <div className="rv-lp-presets" role="group" aria-label={L("Price range", "가격 범위")}>
      {[5, 10, 25, "full", "custom"].map(option =>
        <button key={option} type="button" data-lp-preset={option} aria-pressed={preset === option}
          onClick={() => setPreset(option)}>
          {option === "full" ? L("Full range", "전체 범위") : option === "custom" ? L("Custom", "직접 설정") : "+/-" + option + "%"}
        </button>)}
    </div>}
    {range ? <RangeChart state={state} range={range} L={L} /> : <div className="rv-lp-chart rv-lp-invalid">
      {L("Enter a valid price range.", "올바른 가격 범위를 입력하세요.")}</div>}
    {position || preset === "full" ? <div className="rv-lp-fixed sensitive">{rangeText(range, L)}</div> :
      <div className="rv-lp-bounds">
        {["min", "max"].map((key, index) => <label key={key} htmlFor={"lp-" + key + "-price"}>
          {index ? L("Max price", "최고 가격") : L("Min price", "최저 가격")}
          <input id={"lp-" + key + "-price"} autoComplete="off" inputMode="decimal" className="sensitive" maxLength={28}
            value={bounds[index]} aria-invalid={!range} onChange={event => {
              const next = [...bounds];
              next[index] = event.target.value;
              setBounds(next);
            }} />
        </label>)}
      </div>}
    <p className={"rv-lp-help" + (!range ? " rv-lp-error" : "")}>
      {!range ? L("Min must be below max by at least one price step.", "최저 가격은 최고 가격보다 최소 한 가격 단위만큼 낮아야 합니다.")
        : fullRange(range) ? L("Earn fees at every supported price.", "지원되는 모든 가격에서 수수료를 받습니다.")
        : position ? L("The range stays fixed when you increase a position.", "유동성을 추가해도 기존 가격 범위는 바뀌지 않습니다.")
        : <>{L("Nearest available prices: ", "적용되는 가장 가까운 가격: ")}<b className="sensitive">{rangeText(range, L)}</b></>}
    </p>
  </section>;
}

function Deposit({ state, position, prepare, pending, L }) {
  const [preset, setPreset] = useState(10);
  const [custom, setCustom] = useState([]);
  const [edit, setEdit] = useState({ side: "x", value: "" });
  const width = typeof preset === "number" ? preset / 100 : 0.1;
  const bounds = preset === "custom" ? custom : [1 - width, 1 + width].map(k => asInput(Number(state.price) * k));
  const range = position || (preset === "full" ? { lower: -BOUND, upper: BOUND } :
    bounds.every(v => /^(?:\d+\.?\d*|\.\d+)$/.test(v)) && priceRange(...bounds.map(Number)));
  const rates = range && tokenRates(range, state.sqrtPriceX64);
  const disabledX = !rates || rates.x[0] === 0n, disabledY = !rates || rates.y[0] === 0n;
  const side = edit.side;
  const amount = parseAmount(edit.value, side === "x" ? 6 : 8);
  const locked = side === "x" ? disabledX : disabledY;
  const available = MAX_POSITION - BigInt(position?.liquidity ?? 0);
  const maxLiquidity = rates ? [liquidityFor(rates.x, state.balanceX), liquidityFor(rates.y, state.balanceY)]
    .reduce((a, b) => a < b ? a : b, available) : 0n;
  // A rounded tBTC amount can imply slightly more tUSDC than is available.
  // Keep the affordable liquidity itself when either Max button is selected.
  const useMax = () => setEdit({ side: "max", value: "" });
  const liquidity = side === "max" ? maxLiquidity : rates && amount && !locked ? liquidityFor(rates[side], amount) : 0n;
  const { x, y } = rates ? tokenAmounts(rates, liquidity, true) : { x: 0n, y: 0n };
  const overX = x > BigInt(state.balanceX), overY = y > BigInt(state.balanceY);
  let error = "";
  if (!position && state.positions.length >= 16)
    error = L("You have 16 positions. Increase an existing one instead.", "포지션은 최대 16개입니다. 기존 포지션에 추가하세요.");
  else if (!position && state.nextPositionId > 128)
    error = L("This pool is full. You can still increase an existing position.", "풀의 포지션 한도에 도달했습니다. 기존 포지션에는 추가할 수 있습니다.");
  else if (range && edit.value && !locked) {
    if (!liquidity) error = L("Enter a larger amount with the correct decimal places.", "소수 자릿수를 확인하고 금액을 늘려 주세요.");
    else if (overX || overY) {
      const symbol = overX ? "tUSDC" : "tBTC";
      error = L(`Insufficient ${symbol} balance.`, `${symbol} 잔액이 부족합니다.`);
    } else if (liquidity > available) error = L("This exceeds the position limit. Reduce the deposit.", "포지션 한도를 초과합니다. 예치 금액을 줄이세요.");
  }
  function changeRange(option, values) {
    if (option === "custom") setCustom(values || bounds);
    setPreset(option);
  }
  return <form className="rv-lp-grid" onSubmit={event => {
    event.preventDefault();
    if (liquidity && !error) prepare({ op: "add", ...(position ? { positionId: position.positionId } : range), liquidity: String(liquidity) });
  }}>
    <RangeEditor {...{ state, range, preset, bounds, position, L }} setPreset={choice => changeRange(choice)}
      setBounds={values => changeRange("custom", values)} />
    <section className="rv-lp-deposit">
      <h3>{L("Deposit amounts", "예치 금액")}</h3>
      <p className="rv-lp-help">{!range || (!disabledX && !disabledY)
        ? L("Enter either amount. The other follows the pool price.", "한쪽 금액을 입력하면 풀 가격에 따라 다른 금액이 계산됩니다.")
        : disabledX ? L("Above the current price. Deposit tBTC only.", "현재 가격보다 높은 범위입니다. tBTC만 예치하세요.")
        : L("Below the current price. Deposit tUSDC only.", "현재 가격보다 낮은 범위입니다. tUSDC만 예치하세요.")}</p>
      <TokenInput id="lp-amount-x" x L={L} balance={state.balanceX} max={maxLiquidity} onMax={useMax} disabled={disabledX} error={overX}
        value={disabledX ? "" : side === "x" ? edit.value : liquidity ? decimal(x, 6) : ""}
        change={value => setEdit({ side: "x", value })} />
      <TokenInput id="lp-amount-y" L={L} balance={state.balanceY} max={maxLiquidity} onMax={useMax} disabled={disabledY} error={overY}
        value={disabledY ? "" : side === "y" ? edit.value : liquidity ? decimal(y, 8) : ""}
        change={value => setEdit({ side: "y", value })} />
      {error && <p role="alert" className="rv-lp-error">{error}</p>}
      <Submit L={L} disabled={!liquidity || !!error} pending={pending}>
        {position ? L("Review increase", "추가 내역 검토") : L("Review position", "포지션 검토")}
      </Submit>
    </section>
  </form>;
}

function Positions({ state, prepare, edit, onAction, L }) {
  if (!state.positions.length) return <div className="rv-lp-empty">
    <Pair />
    <h3>{L("No positions yet", "아직 포지션이 없습니다")}</h3>
    <p>{L("Choose a price range to start earning swap fees.", "가격 범위를 선택하고 스왑 수수료를 받으세요.")}</p>
    <button className="button primary" data-lp="add" onClick={() => onAction("add")}>{L("New position", "새 포지션")}</button>
  </div>;
  return <div className="rv-lp-positions">
    {state.positions.map(p => {
      const share = inRange(p, state.currentTick) && state.liquidity !== "0"
        ? Number(p.liquidity) / Number(state.liquidity) * 100 : 0;
      const principalX = BigInt(p.owedX) - BigInt(p.feesX), principalY = BigInt(p.owedY) - BigInt(p.feesY);
      return <article key={p.positionId} data-lp-position={p.positionId}>
        <div className="rv-lp-line"><span className="rv-lp-key"><Pair /><b className="sensitive">#{p.positionId}</b></span>
          <Status range={p} state={state} L={L} /></div>
        <div className="rv-lp-line rv-lp-title">
          <b className="sensitive">{rangeText(p, L)}</b><span>tUSDC / tBTC</span>
        </div>
        <dl className="rv-lp-facts">
          <Row label={L("Current principal", "현재 원금")}>{both(p.principalX, p.principalY)}</Row>
          <Row label={L("Active pool share", "활성 유동성 지분")}>{share > 0 && share < 0.01 ? "<0.01%" : share.toFixed(2) + "%"}</Row>
          <Row label={L("Liquidity units", "유동성 단위")}>{BigInt(p.liquidity).toLocaleString("en-US")}</Row>
          <Row label={L("Accrued fees", "누적 수수료")}>{both(p.feesX, p.feesY)}</Row>
          <Row label={L("Removed principal", "회수한 원금")}>{both(principalX, principalY)}</Row>
          <Row label={L("Ready to collect", "수령 가능")}>{both(p.owedX, p.owedY)}</Row>
        </dl>
        <div className="rv-lp-actions">
          <button className="button secondary" data-lp="increase" onClick={() => edit("increase", p)}>{L("Increase", "추가")}</button>
          <button className="button secondary" data-lp="remove" onClick={() => edit("remove", p)}
            disabled={p.liquidity === "0"}>{L("Remove", "회수")}</button>
          <button className="button primary" data-lp="collect" disabled={p.owedX === "0" && p.owedY === "0"}
            onClick={() => prepare({ op: "collect", positionId: p.positionId })}>{L("Collect", "수령")}</button>
        </div>
      </article>;
    })}
  </div>;
}

function Remove({ state, position, prepare, pending, L }) {
  const [percent, setPercent] = useState(50);
  const liquidity = BigInt(position.liquidity) * BigInt(percent) / 100n;
  const { x, y } = tokenAmounts(tokenRates(position, state.sqrtPriceX64), liquidity, false);
  return <form className="rv-lp-narrow" onSubmit={event => {
    event.preventDefault();
    if (liquidity) prepare({ op: "remove", positionId: position.positionId, liquidity: String(liquidity) });
  }}>
    <div className="rv-lp-line"><Pair /><b className="sensitive">#{position.positionId}</b></div>
    <div className="rv-lp-line rv-lp-percent"><label htmlFor="lp-remove-percent">{L("Amount to remove", "회수 비율")}</label>
      <output className="sensitive">{percent}%</output></div>
    <input type="range" id="lp-remove-percent" min="1" max="100" step="1" value={percent}
      className="sensitive" onChange={event => setPercent(Number(event.target.value))} />
    <div className="rv-lp-presets">
      {[25, 50, 75, 100].map(n => <button type="button" aria-pressed={percent === n} data-lp-percent={n}
        key={n} onClick={() => setPercent(n)}>{n}%</button>)}
    </div>
    <dl className="rv-lp-facts">
      <Row label={L("Principal released", "회수할 원금")}>{both(x, y)}</Row>
      <Row label={L("Available after removal", "회수 후 수령 가능")}>{both(x + BigInt(position.owedX), y + BigInt(position.owedY))}</Row>
    </dl>
    <p className="rv-lp-help">{L("Removal stops earning on this amount. Collect separately to return the tokens to your LP balance.",
      "회수한 금액은 더 이상 수수료를 받지 않습니다. 별도로 수령하면 토큰이 LP 잔액에 반영됩니다.")}</p>
    <Submit L={L} disabled={!liquidity || !(x || y)} pending={pending}>{L("Review removal", "회수 내역 검토")}</Submit>
  </form>;
}

function Swap({ state, prepare, pending, L }) {
  const [value, setValue] = useState("");
  const amount = parseAmount(value, 6);
  const balance = BigInt(state.balanceX);
  const error = value && (!amount ? L("Enter a positive amount with up to 6 decimals.", "소수점 이하 6자리 이내의 양수를 입력하세요.")
    : amount > balance ? L("Insufficient tUSDC", "tUSDC 잔액 부족")
    : amount > MAX_SWAP ? L("Maximum swap: 100,000 tUSDC", "최대 스왑 금액: 100,000 tUSDC") : "");
  return <form className="rv-lp-narrow" onSubmit={event => {
    event.preventDefault();
    if (amount && !error) prepare({ op: "swap", amount: String(amount) });
  }}>
    <Pair />
    <TokenInput id="lp-swap-amount" x value={value} balance={state.balanceX} change={setValue} error={error}
      max={balance < MAX_SWAP ? balance : MAX_SWAP} label={L("You pay", "지불 금액")} L={L} />
    <dl className="rv-lp-facts">
      <Row masked={false} label={L("Current price", "현재 가격")}>{price(state.price)} tUSDC / tBTC</Row>
      <Row masked={false} label={L("Pool fee", "풀 수수료")}>0.30%</Row>
      <Row masked={false} label={L("You receive", "수령 자산")}><Icon id="btc" /> tBTC</Row>
    </dl>
    <p className="rv-lp-help">{L("Review the exact output before signing. If the pool changes, you will need a new quote.",
      "서명하기 전에 정확한 수령량을 확인하세요. 풀 상태가 바뀌면 새 견적이 필요합니다.")}</p>
    {error && <p className="rv-lp-error" role="alert">{error}</p>}
    <Submit L={L} disabled={!amount || !!error} pending={pending}>{L("Review swap", "스왑 검토")}</Submit>
  </form>;
}

function Breakdown({ event: p, L }) {
  return <>
    {p.op !== "swap" && <>
      <Row label={L("Position", "포지션")}>#{p.positionId}</Row>
      <Row label={L("Range (tUSDC / tBTC)", "가격 범위(tUSDC / tBTC)")}>{rangeText(p, L)}</Row>
    </>}
    {(p.op === "add" || p.op === "swap") && <Row label={L("From LP balance", "LP 잔액에서 차감")}>{both(p.debitX, p.debitY)}</Row>}
    {p.op === "swap" && <>
      <Row label={L("Fee included", "포함된 수수료")}>{amountX(p.feeX)}</Row>
      <Row label={L("Exact output (minimum)", "정확한 수령량(최솟값)")}>{amountY(p.creditY)}</Row>
    </>}
    {p.op === "remove" && <>
      <Row label={L("Added to collectable principal", "수령 가능 원금에 추가")}>{both(p.principalX, p.principalY)}</Row>
      <Row label={L("To LP balance", "LP 잔액으로 수령")}>{L("None until collection", "수령 전까지 없음")}</Row>
    </>}
    {p.op === "collect" && <>
      <Row label={L("Removed principal", "회수한 원금")}>{both(p.principalX, p.principalY)}</Row>
      <Row label={L("Fees earned", "받은 수수료")}>{both(p.feesX, p.feesY)}</Row>
      <Row label={L("To LP balance", "LP 잔액으로 수령")}>{both(p.creditX, p.creditY)}</Row>
    </>}
    {(p.op === "add" || p.op === "remove") &&
      <Row label={L("Liquidity change", "유동성 변동")}>{p.op === "add" ? "+" : "-"}{BigInt(p.liquidity).toLocaleString("en-US")}</Row>}
  </>;
}

function Receipt({ cached, receiptId, request, ko, onAction, state, L }) {
  const [saved, setSaved] = useState();
  useEffect(() => {
    if (cached) return;
    let active = true;
    request("/liquidity/receipts/" + receiptId).then(row => {
      if (!active || String(row.id) !== String(receiptId)) throw Error("Receipt mismatch");
      const checked = validateLiquidity({ ...state, events: [row] }, state.evmOwner);
      setSaved(checked.events[0]);
    }).catch(() => { if (active) setSaved(null); });
    return () => { active = false; };
  }, [cached, receiptId, request, state]);
  const event = cached ?? saved;
  if (event === undefined) return <p role="status">{L("Loading receipt...", "영수증 불러오는 중...")}</p>;
  if (!event) return <p role="alert" className="rv-lp-error">{L("Receipt not found in this wallet.", "이 지갑에서 영수증을 찾을 수 없습니다.")}</p>;
  return <section className="rv-lp-narrow">
    <div className="rv-lp-line"><Pair /><span className="rv-lp-status active">{L("Confirmed", "체결 완료")}</span></div>
    <h3>{name(event, L)}</h3>
    <dl className="rv-lp-facts">
      <Breakdown event={event} L={L} />
      <Row label={L("Date", "일시")}>{when(event.time, ko)}</Row>
      <Row label={L("Move version", "Move 버전")}>{event.version}</Row>
      <Row label={L("Transaction hash", "트랜잭션 해시")}><code data-lp="tx-hash">{event.txHash}</code></Row>
    </dl>
    {event.op === "remove" && <p className="rv-lp-help">{L("Go to your positions and collect the released tokens.",
      "내 포지션에서 회수한 토큰을 수령하세요.")}</p>}
    <button className="button primary rv-lp-submit" data-lp="positions" onClick={() => onAction("positions")}>
      {L("View positions", "내 포지션 보기")}
    </button>
  </section>;
}

function problem(error, L, submitted) {
  const message = error?.message || "";
  if (error?.code === 4001 || /user (rejected|denied)|signature cancel/i.test(message))
    return L("Signature canceled. Nothing was submitted.", "서명을 취소했습니다. 요청이 제출되지 않았습니다.");
  if (/session|sign in|wallet changed|account changed/i.test(message))
    return L("Sign in again with the same wallet.", "같은 지갑으로 다시 로그인하세요.");
  if (/expired|stale|changed|altered|version|nonce/i.test(message))
    return L("Quote expired or pool changed. Refresh and review again.", "견적이 만료되었거나 풀이 변경되었습니다. 새로고침한 뒤 다시 검토하세요.");
  if (/Move rejected/i.test(message))
    return L("The pool could not fill this request. Check the amount and available liquidity.", "풀이 요청을 처리하지 못했습니다. 금액과 가용 유동성을 확인하세요.");
  if (/insufficient|balance/i.test(message)) return L("Check your token balances and try a smaller amount.", "잔액을 확인하고 더 작은 금액으로 시도하세요.");
  if (/output|too small|zero/i.test(message)) return L("Too small to return any tokens. Increase the amount.", "수령할 토큰이 없습니다. 금액을 늘려 주세요.");
  if (/limit|capacity|maximum|too many positions/i.test(message))
    return L("Pool or position limit reached. Try a smaller amount or an existing position.", "풀 또는 포지션 한도에 도달했습니다. 금액을 줄이거나 기존 포지션을 이용하세요.");
  return submitted ? L("We could not confirm the action. Retry this submission or check Activity.", "체결을 확인할 수 없습니다. 같은 요청을 다시 제출하거나 실행 기록을 확인하세요.")
    : L("We could not verify this quote. Refresh and try again.", "견적을 검증할 수 없습니다. 새로고침한 뒤 다시 시도하세요.");
}

function Review({ review, dismiss, state, ko, sign, request, current, commit, busy, onAction, L }) {
  const { quote, input, key } = review;
  const { preview, typedData, expiresAt } = quote;
  const dialog = useRef(null);
  const signed = useRef(null);
  const active = useRef(false);
  const latest = useRef(state);
  useLayoutEffect(() => { latest.current = state; }, [state]);
  const [stage, setStage] = useState("");
  const [failure, setFailure] = useState(null);
  const [expired, setExpired] = useState(false);
  const blocked = expired || quote.state.head !== state.head || quote.state.version !== state.version || quote.state.nonce !== state.nonce ||
    /expired|stale|changed|altered|version|nonce/i.test(failure?.message ?? "");
  useLayoutEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    const id = setTimeout(() => setExpired(true), Math.max(0, expiresAt * 1000 - Date.now()));
    return () => clearTimeout(id);
  }, [expiresAt]);

  const cancel = () => { if (!active.current) dismiss(); };
  async function confirm() {
    const alive = () => current() && dialog.current?.open;
    if (!alive() || blocked || active.current) return;
    active.current = true;
    busy(true);
    setFailure(null);
    let next;
    try {
      if (!signed.current) {
        setStage("signing");
        validateQuote(quote, state, input, location.origin);
        const signature = await sign(typedData);
        if (!alive()) return;
        if (expiresAt * 1000 <= Date.now()) throw Error("Quote expired");
        if (latest.current.head !== quote.state.head || latest.current.nonce !== quote.state.nonce) throw Error("Pool changed");
        signed.current = { typedData, signature };
      }
      setStage("submitting");
      const response = await request("/liquidity/actions", signed.current, key);
      if (!alive()) return;
      next = validateResult(response?.state ?? response, state, preview);
    } catch (error) {
      if (alive()) setFailure(error);
    } finally {
      active.current = false;
      busy(false);
      setStage("");
    }
    if (next && alive()) {
      dismiss();
      commit(next);
      onAction("receipt", next.events[0].id);
    }
  }

  return <dialog className="rv-lp-dialog" data-lp-review={preview.op} ref={dialog} aria-labelledby="lp-review-title"
    onCancel={event => { event.preventDefault(); cancel(); }}
    onClick={event => { if (event.target === event.currentTarget) cancel(); }}>
    <section className="sheet">
      <div className="sheet-header">
        <h2 id="lp-review-title">{name(preview, L)}</h2>
        <button className="close" aria-label={L("Close", "닫기")} onClick={cancel} disabled={!!stage}><Icon id="x" /></button>
      </div>
      <dl>
        <Row label={L("Pool", "풀")} masked={false}>tUSDC / tBTC (0.30%)</Row>
        <Breakdown event={preview} L={L} />
        <Row label={L("Wallet", "지갑")}>{state.evmOwner.slice(0, 8)}...{state.evmOwner.slice(-6)}</Row>
        <Row label={L("Valid until", "만료 시각")} masked={false}>{when(expiresAt * 1000, ko)}</Row>
      </dl>
      {preview.op === "remove" && <p>{L("Collect separately to move this principal to your wallet.", "원금을 지갑으로 옮기려면 별도로 수령하세요.")}</p>}
      {preview.op === "swap" && <p>{L("The exact output is locked. A change to the pool invalidates this quote.",
        "수령량이 고정됩니다. 풀 상태가 변경되면 이 견적은 무효가 됩니다.")}</p>}
      <p className="network"><Icon id="lock" />{L("Sign once for this action. Only test assets move in the local Move pool.",
        "이 작업만 별도로 서명합니다. 로컬 Move 풀의 테스트 자산만 이동합니다.")}</p>
      <details><summary>{L("View signature details", "서명 내용 보기")}</summary>
        <pre className="sensitive">{JSON.stringify(typedData, null, 2)}</pre></details>
      {(failure || blocked) && <p className="warning" role="alert">
        {problem(failure || Error("stale"), L, !!signed.current)}
      </p>}
      <div className="sheet-actions">
        <button className="button secondary" data-lp="cancel" onClick={cancel} disabled={!!stage}>{L("Cancel", "취소")}</button>
        <button className="button primary" data-lp="confirm" disabled={!!stage || blocked} onClick={confirm}>
          <Icon id="wallet" />
          {stage === "signing" ? L("Check your wallet...", "지갑을 확인하세요.")
            : stage === "submitting" ? L("Submitting...", "제출 중...")
            : signed.current ? L("Retry submission", "다시 제출")
            : failure ? L("Retry signature", "다시 서명") : L("Confirm in wallet", "지갑에서 확인")}
        </button>
      </div>
    </section>
  </dialog>;
}

export default function Liquidity(props) {
  const { action, state, request, current, commit, ko, receiptId, onAction, onClose } = props;
  const L = copy(ko);
  const [editing, setEditing] = useState(null);
  const [review, setReview] = useState(null);
  const [pending, setPending] = useState("");
  const [message, setMessage] = useState("");
  const active = useRef(false);
  const mounted = useRef(false);
  const latest = useRef(state);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useLayoutEffect(() => { latest.current = state; }, [state]);

  const position = state.positions.find(p => p.positionId === editing?.id);
  const view = position ? editing.view : action;
  const title = {
    add: L("New position", "새 포지션"), increase: L("Increase liquidity", "유동성 추가"),
    remove: L("Remove liquidity", "유동성 회수"), positions: L("Your positions", "내 포지션"),
    swap: L("Swap tUSDC for tBTC", "tUSDC를 tBTC로 스왑"), receipt: L("Transaction receipt", "거래 영수증"),
  }[view];

  async function load(input) {
    const alive = () => mounted.current && current();
    if (active.current || review || !alive()) return;
    active.current = true;
    setPending(input ? "prepare" : "refresh");
    setMessage("");
    try {
      const result = input ? await request("/liquidity/prepare", input) : await request("/liquidity/state");
      if (!alive()) return;
      const next = validateLiquidity(input ? result.state : result, state.evmOwner);
      if (!samePool(next, latest.current)) throw Error("Stale pool");
      if (!input || next.head !== state.head || next.version !== state.version) {
        commit(next);
        if (input) throw Error("Pool changed");
      } else {
        const quote = validateQuote(result, latest.current, input, location.origin);
        setReview({ quote, input, key: crypto.randomUUID() });
      }
    } catch (error) {
      if (alive()) setMessage(input ? problem(error, L, false)
        : L("We could not refresh the pool. Try again.", "풀을 새로고침할 수 없습니다. 다시 시도하세요."));
    } finally {
      active.current = false;
      setPending("");
    }
  }

  const edit = (view, p) => {
    setMessage("");
    setEditing(p ? { view, id: p.positionId } : null);
  };
  const form = { state, position, prepare: load, pending: pending === "prepare", L };
  return <div className="rv-lp" data-lp-view={view}>
    <div className="rv-lp-line rv-lp-top">
      <button className="text-button" data-lp="back" disabled={!!pending} onClick={() => editing ? edit() : onClose()}>
        <Icon id="arrow-left" />{editing ? L("Your positions", "내 포지션") : L("Pool details", "풀 상세")}
      </button>
      <button className="icon-button" data-lp="refresh" disabled={!!pending} onClick={() => load()}
        aria-label={L("Refresh pool", "풀 새로고침")}><Icon id="refresh" /></button>
    </div>
    <div className="rv-lp-line rv-lp-head">
      <h2>{title}{position && <span className="sensitive"> #{position.positionId}</span>}</h2>
      {(view === "add" || view === "increase") && <Pair />}
      {view === "positions" && state.positions.length > 0 && <button className="button primary" disabled={!!pending}
        data-lp="add" onClick={() => onAction("add")}>{L("New position", "새 포지션")}</button>}
    </div>
    <p className="rv-lp-help">{L("This pool uses its own test balances, separate from Autopilot and your Ethereum wallet.",
      "이 풀의 테스트 잔액은 자동 운용 금고 및 이더리움 지갑 잔액과 별개입니다.")}</p>
    {message && <p className="rv-lp-error" role="alert">{message}</p>}
    {pending && <p role="status" className="rv-lp-help">{pending === "refresh" ? L("Refreshing...", "새로고침 중...") :
      L("Checking the quote...", "견적 확인 중...")}</p>}
    <fieldset className="rv-lp-body" disabled={!!pending} aria-label={title}>
      {(view === "add" || view === "increase") && <Deposit {...form} />}
      {view === "positions" && <Positions {...form} edit={edit} onAction={onAction} />}
      {view === "remove" && <Remove {...form} />}
      {view === "swap" && <Swap {...form} />}
      {view === "receipt" && <Receipt cached={state.events.find(p => String(p.id) === String(receiptId))}
        {...{ L, ko, onAction, request, receiptId, state }} />}
    </fieldset>
    {review && <Review {...props} {...{ L, review }} dismiss={() => setReview(null)} />}
  </div>;
}

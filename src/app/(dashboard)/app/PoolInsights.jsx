// SPDX-License-Identifier: AGPL-3.0-or-later
"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { icon } from "../../../../site/app/icons.js";
import { liquidityBins, priceBounds } from "../../../../site/app/pool-chart.js";

const windows = { "1D": 1, "1W": 7, "1M": 30, ALL: Infinity };
const number = (n, digits = 2) => n == null || !Number.isFinite(Number(n)) ? "-"
  : Number(n).toLocaleString("en-US", { maximumFractionDigits: digits });
const money = n => n > 0 && n < 0.01 ? number(n, 6) : number(n);
const price = n => !(n > 0) ? "-" : n < 0.0001 || n > 1e10 ? Number(n).toExponential(3)
  : number(n, n < 100 ? 6 : 2);
const axis = n => Math.abs(n) < 1000 ? price(n)
  : n >= 1e10 ? price(n) : Number(n).toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 2 });
const raw = (n, places = 6) => n == null ? null : Number(n) / 10 ** places;
const tvl = p => p.price > 0 && p.reserveX != null && p.reserveY != null
  ? raw(p.reserveX) + raw(p.reserveY, 8) * Number(p.price) : null;
const stamp = (time, ko) => new Date(time).toLocaleString(ko ? "ko-KR" : "en-US", {
  month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
});

function Icon({ name }) {
  // Dashboard icon() returns only static paths from its own allowlist.
  return <span className="pi-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: icon(name) }} />;
}

function PoolHeader({ L, selected, onSelect, onAction, lpAvailable, readOnly }) {
  const lp = selected === "lp";
  return <header className="pi-header">
    <div className="pi-title">
      <span className="pi-pair"><Icon name="coin" /><Icon name="btc" /></span>
      <h2>tUSDC <span>/</span> tBTC</h2>
      <div role="group" aria-label={L("Select pool", "풀 선택")} className="pi-picker">
        <button type="button" data-pool-select="protected" aria-pressed={!lp} onClick={() => onSelect("protected")}>
          <Icon name="shield" />{L("Protected", "보호 풀")} (0.05%)
        </button>
        {lpAvailable && <button type="button" data-pool-select="lp" aria-pressed={lp} onClick={() => onSelect("lp")}>
          LP (0.30%)
        </button>}
      </div>
    </div>
    {!readOnly && <div className="pi-actions">
      <button type="button" className="button secondary" data-pool-action="swap" onClick={() => onAction("swap")}>
        <Icon name="swap" />{L("Swap", "스왑")}
      </button>
      {lpAvailable && <button type="button" className="button primary" data-pool-action="add" onClick={() => onAction("add")}>
        <span aria-hidden="true">+</span>{L("Add liquidity", "유동성 추가")}{!lp && " (0.30%)"}
      </button>}
    </div>}
  </header>;
}

function Metrics({ pool, L }) {
  const stats = pool.stats24h;
  return <dl className="panel pi-metrics">
    {[
      ["tvl", L("TVL at pool price", "풀 가격 기준 TVL"), money(tvl(pool))],
      ["volume", L("24h volume", "24시간 거래량"), money(raw(stats?.volumeX))],
      ["fees", L("24h fees", "24시간 수수료"), number(raw(stats?.feeX), 6)],
      ["swaps", L("24h swaps", "24시간 스왑"), number(stats?.swaps, 0)],
    ].map(([id, title, value]) => <div key={id}>
      <dt>{title}</dt>
      <dd className="sensitive" data-pool-stat={id}>{value}{id !== "swaps" && value !== "-" && <small> tUSDC</small>}</dd>
    </div>)}
  </dl>;
}

function CopyId({ value, L }) {
  const [state, setState] = useState("");
  useEffect(() => {
    if (!state) return;
    const timer = setTimeout(() => setState(""), 2000);
    return () => clearTimeout(timer);
  }, [state]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState(L("Copied", "복사 완료"));
    } catch {
      setState(L("Copy failed", "복사 실패"));
    }
  }
  return <button type="button" className="pi-id" title={value} onClick={copy}
    aria-label={L("Copy ", "복사 ") + value}>
    <span aria-live="polite">{state || value.slice(0, 6) + "..." + value.slice(-4)}</span>
    <svg aria-hidden="true" viewBox="0 0 16 16">
      <rect x="5.5" y="5.5" width="8.5" height="8.5" rx="2" />
      <path d="M3.5 10.5A2 2 0 0 1 2 8.5V4a2 2 0 0 1 2-2h4.5a2 2 0 0 1 2 1.5" />
    </svg>
  </button>;
}

function Reserves({ pool, lpAvailable, selected, onAction, L }) {
  const total = tvl(pool);
  const share = total > 0 ? 100 * raw(pool.reserveX) / total : null;
  const ranges = pool.ranges?.filter(r => r.liquidity > 0) ?? [];
  return <aside className="panel pi-reserves">
    <h3>{L("Pool balances", "풀 보유량")}</h3>
    {share != null && <div className="pi-split sensitive" aria-hidden="true"><i style={{ width: share + "%" }} /></div>}
    {[
      ["coin", "tUSDC", raw(pool.reserveX), 6, share],
      ["btc", "tBTC", raw(pool.reserveY, 8), 8, share == null ? null : 100 - share],
    ].map(([id, label, amount, digits, percent]) => <div key={id} className="pi-asset">
      <Icon name={id} /><span>{label}</span>
      <strong className="sensitive">{number(amount, digits)}</strong>
      {percent != null && <small className="sensitive">{number(percent, 1)}%</small>}
    </div>)}
    <dl className="pi-facts">
      {pool.referencePrice > 0 && <div><dt>{L("Reference price", "기준 가격")}</dt>
        <dd className="sensitive">{price(pool.referencePrice)} tUSDC</dd></div>}
      <div><dt>{L("Current tick", "현재 틱")}</dt><dd>{number(pool.currentTick, 0)}</dd></div>
      <div><dt>{L("Tick spacing", "틱 간격")}</dt><dd>{number(pool.tickSpacing, 0)}</dd></div>
      <div><dt>{L("Active liquidity", "활성 유동성")}</dt><dd className="sensitive">{number(pool.liquidity, 0)}</dd></div>
      <div><dt>{L("Price ranges", "가격 범위 수")}</dt><dd>{pool.price ? number(ranges.length) : "-"}</dd></div>
      {pool.pool && <div><dt>{L("Pool ID", "풀 ID")}</dt><dd><CopyId value={pool.pool} L={L} /></dd></div>}
    </dl>
    {lpAvailable && <button type="button" className="pi-positions" data-pool-action="positions" onClick={() => onAction("positions")}>
      {L("My positions", "내 포지션")}{selected !== "lp" && " (0.30%)"} <Icon name="arrow-right" />
    </button>}
  </aside>;
}

// Fit nearby initialized ranges around spot; don't let a single full-range
// position compress every narrower range into a single pixel.
function distribution(pool, zoom, count) {
  const spot = Number(pool.price);
  if (!(spot > 0)) return [];
  const edges = (pool.ranges ?? []).filter(r => r.liquidity > 0).flatMap(r => priceBounds(r, pool.usdcIsX));
  if (!edges.length) return [];
  const distances = edges.map(p => Math.abs(Math.log(p / spot)));
  const near = distances.filter(d => d <= Math.log(8));
  const fit = near.length ? Math.max(0.02, ...near) * 1.15 : Math.log(8);
  const radius = Math.min(88, fit * 2 ** -zoom);
  return liquidityBins(pool, spot / Math.exp(radius), spot * Math.exp(radius), count);
}

function series(pool, metric, period) {
  const since = (pool.asOf ?? Date.now()) - windows[period] * 86400000;
  const points = [];
  for (const sample of pool.history ?? []) {
    if (!(sample.time >= since)) continue;
    const value = metric === "price" ? Number(sample.price) : metric === "tvl" ? tvl(sample) : raw(sample.volumeX);
    if (value == null || !Number.isFinite(value) || (metric !== "tvl" && value <= 0)) continue;
    points.push({ time: sample.time, value });
  }
  return points;
}

function usePlotWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(560);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

function bandText(point, L) {
  return price(point.low) + L(" to ", "~") + price(point.high);
}

function Plot({ points, metric, width, ko, L }) {
  const unique = useId();
  const [hover, setHover] = useState(null);
  const depth = metric === "liquidity", volume = metric === "volume";
  const line = !depth && !volume;
  const count = points.length, last = count - 1;
  const left = 2, right = width - 2, bottom = 212, top = depth ? 43 : 21;
  const span = right - left;
  const step = span / count;
  const values = points.map(p => p.value);
  const hi = Math.max(...values), lo = Math.min(...values);
  const pad = (hi - lo) * 0.1 || Math.max(hi * 0.01, 1e-6);
  const floor = line ? Math.max(0, lo - pad) : 0;
  const peak = line ? hi + pad : hi || 1;
  const y = value => bottom - (value - floor) / (peak - floor) * (bottom - top);
  const duration = points[last].time - points[0].time;
  const x = i => {
    if (depth || !duration) return left + (i + 0.5) * step;
    const margin = volume ? Math.min(12, step * 0.35) : 5;
    return left + margin + (span - 2 * margin) * ((points[i].time - points[0].time) / duration);
  };
  const path = line ? points.map((p, i) => (i ? "H" + x(i) + "V" : "M" + x(i) + " ") + y(p.value)).join("") : "";
  const selected = hover != null ? Math.min(last, hover) : depth ? Math.floor(count / 2) : last;
  const point = points[selected];
  const describe = p => depth ? bandText(p, L) : stamp(p.time, ko);
  const value = (metric === "price" ? price(point.value) : money(point.value)) + " tUSDC";
  const cursor = x(selected);
  const choose = event => {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = (event.clientX - rect.left) * width / rect.width;
    let index = 0;
    while (index < last && px >= (x(index) + x(index + 1)) / 2) index++;
    setHover(index);
  };
  const onKey = event => {
    const target = { ArrowLeft: selected - 1, ArrowRight: selected + 1,
      ArrowDown: selected - 1, ArrowUp: selected + 1, Home: 0, End: last, Escape: null };
    if (!Object.hasOwn(target, event.key)) return;
    event.preventDefault();
    setHover(event.key === "Escape" ? null : Math.max(0, Math.min(last, target[event.key])));
  };
  const ticks = width < 420 ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1];
  const timeLabel = time => new Date(time).toLocaleString(ko ? "ko-KR" : "en-US", duration > 86400000
    ? { month: "short", day: "numeric" }
    : { hour: "2-digit", minute: "2-digit", second: duration < 120000 ? "2-digit" : undefined, hour12: false });
  const plotLabel = depth ? L("Liquidity by price", "가격별 유동성")
    : { price: L("Pool price", "풀 가격"), tvl: "TVL", volume: L("Swap volume", "스왑 거래량") }[metric];
  return <>
    <svg data-pool-plot="" className="pi-plot" width="100%" height="245" viewBox={`0 0 ${width} 245`}
      role="slider" tabIndex={0} aria-label={plotLabel} aria-valuemin={0} aria-valuemax={last}
      aria-valuenow={selected} aria-valuetext={describe(point) + ", " + value}
      onPointerMove={choose} onPointerDown={choose}
      onPointerLeave={event => { if (event.pointerType === "mouse") setHover(null); }}
      onPointerCancel={() => setHover(null)} onBlur={() => setHover(null)} onKeyDown={onKey}>
      <defs>
        {["usdc", "btc", "trend"].map(color => <linearGradient key={color}
          id={unique + color} x1="0" x2="0" y1="0" y2="1" className={"pi-" + color}>
          <stop offset="0" stopColor="currentColor" stopOpacity={color === "trend" ? 0.27 : 0.95} />
          <stop offset="1" stopColor="currentColor" stopOpacity={color === "trend" ? 0.02 : 0.45} />
        </linearGradient>)}
      </defs>
      {[0, 0.25, 0.5, 0.75, 1].map(frac => <line key={frac}
        x1={left} x2={right} y1={top + (bottom - top) * frac} y2={top + (bottom - top) * frac}
        stroke={frac === 1 ? "var(--border)" : "var(--line)"} strokeDasharray={frac === 1 ? "" : "3 4"} />)}
      {line && count > 1 && <>
        <path d={path + "V" + bottom + "H" + x(0) + "Z"} fill={`url(#${unique}trend)`} />
        <path d={path} fill="none" stroke="var(--chart)" strokeWidth="2" strokeLinejoin="round" />
      </>}
      {line && <circle cx={x(last)} cy={y(points[last].value)} r="4" fill="var(--chart)" />}
      {!line && points.map((p, i) => {
        const w = depth ? step * 0.83 : Math.min(22, step * 0.72);
        return <rect data-pool-bin="" key={i} x={x(i) - w / 2} y={y(p.value)}
          width={w} height={bottom - y(p.value)} rx={Math.min(2, w / 3)}
          opacity={hover == null || selected === i ? 1 : 0.55}
          fill={depth ? `url(#${unique}${i < count / 2 ? "usdc" : "btc"})` : "var(--chart)"} />;
      })}
      {depth && <g>
        <line x1={width / 2} x2={width / 2} y1={20} y2={bottom} stroke="var(--ink)" strokeDasharray="3 3" />
        <rect x={width / 2 - 34} width="68" height="22" rx="6" fill="var(--ink)" />
        <text x={width / 2} y={15} textAnchor="middle" fill="var(--panel)">{L("Spot", "현재가")}</text>
      </g>}
      {(depth || duration > 0 ? ticks : [0.5]).map(f => {
        const label = depth ? axis(points[0].low * (points[last].high / points[0].low) ** f)
          : timeLabel(points[0].time + f * duration);
        return <text key={f} x={left + span * f} y={234} textAnchor={!f ? "start" : f === 1 ? "end" : "middle"}
          fill={depth && f === 0.5 ? "var(--ink)" : "var(--faint)"}>{label}</text>;
      })}
      <text x={left} y={top - 8} fill="var(--faint)">{axis(peak)} tUSDC</text>
      {hover != null && <g>
        <line x1={cursor} x2={cursor} y1={top - 4} y2={bottom} stroke="var(--muted)" strokeDasharray="3 3" />
        <line x1={left} x2={right} y1={y(point.value)} y2={y(point.value)} stroke="var(--muted)" strokeDasharray="3 3" />
        <circle cx={cursor} cy={y(point.value)} r="4" fill="var(--ink)" stroke="var(--panel)" strokeWidth="2" />
      </g>}
    </svg>
    {hover != null && <div data-pool-tooltip="" className="pi-tip" role="tooltip" style={{
      [cursor > width / 2 ? "right" : "left"]: Math.max(0, Math.min(cursor, width - cursor, width - 205)) + 9,
    }}>
      <span>{describe(point)}</span>
      <strong>{value}</strong>
      {depth && point.btc > 0 && <span>{L("About", "약")} {number(point.btc, 8)} tBTC</span>}
    </div>}
  </>;
}

function Chart({ pool, ko, L }) {
  const [metric, setMetric] = useState("liquidity");
  const [period, setPeriod] = useState("1D");
  const [zoom, setZoom] = useState(0);
  const [ref, width] = usePlotWidth();
  const depth = metric === "liquidity";
  const count = Math.max(24, Math.floor(width / 13) * 2);
  const points = useMemo(() => depth ? distribution(pool, zoom, count) : series(pool, metric, period),
    [pool, count, depth, zoom, metric, period]);
  const hasDepth = depth && points.some(p => p.value > 0);
  const limited = pool.historyLimited && !depth;
  const dailyVolume = period === "1D" && pool.stats24h?.volumeX != null;
  const title = metric === "tvl" ? "TVL" : metric === "volume"
    ? limited && !dailyVolume ? L("Volume in chart", "차트 내 거래량") : L("Swap volume", "스왑 거래량")
    : L("Pool price", "풀 가격");
  const headline = metric === "tvl" ? money(tvl(pool)) : metric === "volume"
    ? dailyVolume ? money(raw(pool.stats24h.volumeX)) : points.length ? money(points.reduce((sum, p) => sum + p.value, 0)) : "-"
    : price(pool.price);
  return <section className="panel pi-chart">
    <div className="pi-toolbar">
      <div className="pi-tabs" role="group" aria-label={L("Chart metric", "차트 지표")}>
        {Object.entries({ liquidity: L("Liquidity", "유동성"), price: L("Price", "가격"), tvl: "TVL", volume: L("Volume", "거래량") })
          .map(([id, label]) => <button key={id} type="button" data-pool-chart={id} aria-pressed={metric === id}
            onClick={() => setMetric(id)}>{label}</button>)}
      </div>
      {depth ? <div className="pi-tools" role="group" aria-label={L("Price range", "가격 범위")}>
        {[
          ["out", "-", L("Zoom out", "축소"), zoom - 1, zoom <= -6],
          ["in", "+", L("Zoom in", "확대"), zoom + 1, zoom >= 6],
          ["reset", <Icon key="reset" name="refresh" />, L("Reset zoom", "확대 초기화"), 0, zoom === 0],
        ].map(([id, symbol, label, target, disabled]) => <button type="button" key={id}
          data-pool-zoom={id} onClick={() => setZoom(target)} disabled={disabled || !points.length}
          aria-label={label} title={label}>{symbol}</button>)}
      </div> : <div className="pi-period" role="group" aria-label={L("Time range", "조회 기간")}>
        {Object.keys(windows).map(id => <button type="button" key={id} data-pool-window={id} aria-pressed={period === id}
          onClick={() => setPeriod(id)}>{id === "ALL" ? L("All", "전체") : id}</button>)}
      </div>}
    </div>
    <div className="pi-readout">
      <div>
        <span>{title}</span>
        <div className="pi-headline sensitive">
          <strong data-pool-spot={depth || metric === "price" ? "" : undefined}>{headline}</strong>
          <small>tUSDC{(depth || metric === "price") && " / tBTC"}</small>
        </div>
      </div>
      {depth && <div className="pi-legend">
        <span className="pi-usdc">tUSDC</span><span className="pi-btc">tBTC</span>
      </div>}
    </div>
    <div className="pi-canvas" ref={ref}>
      {(depth ? hasDepth : points.length > 0)
        ? <Plot key={metric + period + zoom} points={points} width={width} metric={metric} ko={ko} L={L} />
        : <p className="pi-empty">{!pool.price ? L("Pool analytics unavailable.", "풀 분석 데이터를 불러올 수 없습니다.")
          : depth ? L("No liquidity in this price range.", "이 가격 범위에 유동성이 없습니다.")
          : limited ? L("No matching observations in recent history.", "최근 기록에 이 조건과 맞는 데이터가 없습니다.")
          : metric === "volume" ? L("No swaps recorded for this period.", "이 기간에 기록된 스왑이 없습니다.")
          : L("No observations for this period.", "이 기간에 기록된 데이터가 없습니다.")}</p>}
    </div>
    <p className="pi-caption">{depth ? L("Liquidity at spot (tUSDC), log price scale", "현재가 기준 유동성(tUSDC), 로그 가격 축")
      : limited ? L(`Chart limited to the latest ${pool.history.length} observations`, `차트에는 최근 ${pool.history.length}건만 표시됩니다`)
      : metric === "volume" ? L("Volume per recorded swap (tUSDC)", "스왑별 거래량(tUSDC)")
      : L("Recorded pool snapshots", "기록된 풀 스냅샷")}</p>
  </section>;
}

function Transactions({ pool, ko, L }) {
  const [filter, setFilter] = useState("all");
  const [limit, setLimit] = useState(8);
  const transactions = pool.transactions ?? [];
  const types = { all: L("All types", "모든 유형"), swap: L("Swap", "스왑"),
    add: L("Add", "추가"), remove: L("Remove", "회수"), collect: L("Collect", "수령") };
  const rows = transactions.filter(tx => filter === "all" || tx.op === filter);
  return <section className="panel pi-tx" data-pool-transactions="">
    <div className="pi-toolbar">
      <h3>{L("Transactions", "거래 내역")}</h3>
      {transactions.length > 0 && <select data-pool-filter="" value={filter} aria-label={L("Transaction type", "거래 유형")}
        onChange={event => { setFilter(event.target.value); setLimit(8); }}>
        {Object.entries(types).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>}
    </div>
    {rows.length ? <>
      <table>
        <thead><tr><th>{L("Type", "유형")}</th><th>tUSDC</th><th>tBTC</th>
          <th>{L("Transaction", "트랜잭션")}</th><th>{L("Time", "시각")}</th></tr></thead>
        <tbody>{rows.slice(0, limit).map(tx => {
          const x = tx.op === "swap" ? tx.debitX : tx.op === "collect" ? tx.creditX : tx.principalX;
          const y = tx.op === "swap" || tx.op === "collect" ? tx.creditY : tx.principalY;
          return <tr key={tx.txHash || tx.version} data-pool-tx={tx.op}>
            <td><span className={"pi-type pi-" + tx.op}>
              <Icon name={tx.op === "swap" ? "swap" : tx.op === "collect" ? "wallet" : tx.op === "add" ? "arrow-right" : "arrow-left"} />
              {types[tx.op]}</span></td>
            <td className="sensitive">{number(raw(x), 6)}<small> tUSDC</small></td>
            <td className="sensitive">{number(raw(y, 8), 8)}<small> tBTC</small></td>
            <td>{tx.txHash ? <CopyId value={tx.txHash} L={L} /> : "-"}</td>
            <td><time dateTime={new Date(tx.time).toISOString()}>{stamp(tx.time, ko)}</time></td>
          </tr>;
        })}</tbody>
      </table>
      {rows.length > limit && <button type="button" className="text-button" onClick={() => setLimit(limit + 12)}>
        {L("Show more", "더 보기")} <Icon name="chevron-down" /></button>}
    </> : <p className="pi-empty">{!pool.price ? L("Transaction history unavailable.", "거래 내역을 불러올 수 없습니다.")
      : filter === "all" ? L("No transactions recorded yet.", "아직 기록된 거래가 없습니다.")
      : L("No transactions of this type.", "이 유형의 거래가 없습니다.")}</p>}
  </section>;
}

export default function PoolInsights({ ko, pool, selected, onSelect, onAction, loading, error, onRetry, lpAvailable, readOnly = false }) {
  const L = (en, kr) => ko ? kr : en;
  return <section className="clmm-pool pi" data-pool={selected} aria-busy={!!loading}>
    <PoolHeader {...{ L, selected, onSelect, onAction, lpAvailable, readOnly }} />
    {error && <div role="alert" className="pi-error">
      <span>{L("We could not update the pool data.", "풀 분석 데이터를 갱신하지 못했습니다.")}</span>
      {onRetry && <button type="button" className="text-button" onClick={onRetry} disabled={loading}>{L("Retry", "다시 시도")}</button>}
    </div>}
    {pool ? <>
      <Metrics pool={pool} L={L} />
      <div className="pi-main" key={selected}>
        <Chart {...{ pool, ko, L }} />
        <Reserves pool={pool} L={L} lpAvailable={lpAvailable && !readOnly} selected={selected} onAction={onAction} />
      </div>
      <Transactions key={"transactions-" + selected} {...{ pool, ko, L }} />
    </> : !error && <div role="status" className="panel pi-empty">{L("Loading pool...", "풀 불러오는 중...")}</div>}
  </section>;
}

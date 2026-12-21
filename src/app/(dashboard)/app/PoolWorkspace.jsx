// SPDX-License-Identifier: AGPL-3.0-or-later
"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import PoolInsights from "./PoolInsights";
import Liquidity from "./Liquidity";

async function read(path, signal) {
  const response = await fetch(path, {
    signal, redirect: "error", credentials: "omit", cache: "no-store",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw Error("Pool unavailable");
  return response.json();
}

// Legacy/escrow gateways expose balances but may predate the read-only pool feed.
function localPool(market) {
  if (!market) return null;
  const ratio = (Number(market.sqrtPriceX64) / 2 ** 64) ** 2;
  const price = ratio > 0 ? 100 * (market.usdcIsX ? 1 / ratio : ratio) : null;
  return {
    ...market, price, referencePrice: market.priceValid ? market.price : null,
    reserveX: String(market.usdc), reserveY: String(market.btc), feeRate: 500, tickSpacing: 10,
    ranges: price && market.lower != null ? [{
      lower: market.lower, upper: market.upper, liquidity: market.liquidity,
    }] : [],
    history: [], stats24h: null, transactions: [],
  };
}

function usePoolData(selected, live, enabled, revision) {
  const [feed, setFeed] = useState({});
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer;
    async function update() {
      try {
        if (document.hidden && timer) return;
        const path = selected === "lp" ? "liquidity" : "pool";
        const result = live ? await read("/api/v1/clmm/" + path, signal)
          : (await read("/app/pool-snapshot.json", signal))[selected];
        if (result?.feeRate !== (selected === "lp" ? 3000 : 500) ||
            !Array.isArray(result.history) || !Array.isArray(result.ranges)) throw Error("Invalid pool");
        if (!signal.aborted) setFeed({ selected, pool: result });
      } catch {
        if (!signal.aborted) setFeed(previous => ({
          selected, pool: previous.selected === selected ? previous.pool : null, error: true,
        }));
      } finally {
        if (live && !signal.aborted) timer = setTimeout(update, 15000);
      }
    }
    update();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [selected, live, enabled, revision, retry]);
  return { ...(feed.selected === selected ? feed : {}), retry: () => setRetry(n => n + 1) };
}

export default function PoolWorkspace(props) {
  const { ko, live, signedIn, swap, route, onSelect, state, owner, market, connect } = props;
  const L = (en, kr) => ko ? kr : en;
  const readOnly = !live && !signedIn;
  const [guestLP, setGuestLP] = useState(null);
  useEffect(() => {
    if (!live || signedIn) return;
    const controller = new AbortController();
    read("/api/v1/capabilities", controller.signal).then(info => {
      if (!controller.signal.aborted)
        setGuestLP(info.liquidity?.profile === "ranvier-liquidity-v1" && info.liquidity.enabled === true);
    }).catch(() => { if (!controller.signal.aborted) setGuestLP(false); });
    return () => controller.abort();
  }, [live, signedIn]);
  const discovering = props.discovering || (live && !signedIn && guestLP == null);
  const lpAvailable = readOnly || (signedIn ? props.lpAvailable : guestLP);
  const unavailable = route.selected === "lp" && !lpAvailable;
  const selected = lpAvailable && route.selected === "lp" ? "lp" : "protected";
  const privateLP = signedIn && selected === "lp";
  const feed = usePoolData(selected, live, !swap && !privateLP && !unavailable && (live || readOnly),
    live && selected === "protected" ? market?.round : null);
  const pool = privateLP ? state : feed.pool && selected === "protected" && market?.priceValid
    ? { ...feed.pool, referencePrice: String(market.price) } : feed.pool ?? localPool(market);
  const onAction = (action, id) => {
    const vault = action === "swap" && selected === "protected";
    if (!signedIn) return connect(vault ? null : "lp", vault ? null : action);
    if (vault) return onSelect(null);
    onSelect("lp", action, id, action === "receipt");
  };
  const edit = privateLP && route.action && state;
  const controls = signedIn ? <div className="clmm-tabs" role="group" aria-label={L("Market view", "시장 보기")}>
    <button type="button" data-clmm="tab-swap" aria-pressed={!!swap} onClick={() => onSelect(null)}>
      {L("Swap", "스왑")}
    </button>
    <button type="button" data-clmm="tab-pool" aria-pressed={!swap && !edit}
      onClick={() => onSelect(swap ? "protected" : selected)}>{L("Pools", "풀")}</button>
    {lpAvailable && <button type="button" data-clmm="tab-positions" aria-pressed={!!edit}
      onClick={() => onSelect("lp", "positions")}>{L("Positions", "포지션")}</button>}
  </div> : null;

  return <>
    {createPortal(controls, document.getElementById("clmm-toolbar"))}
    {createPortal(swap ? null : unavailable ? <div className="panel product-unavailable" role="status">
      <div>{discovering ? L("Checking available pools...", "이용 가능한 풀을 확인하고 있습니다.")
        : L("This market does not offer LP positions.", "이 마켓에서는 LP 포지션을 지원하지 않습니다.")}</div>
      {!discovering && <button className="button secondary" onClick={() => onSelect("protected")}>
        {L("Open protected pool", "보호 풀 보기")}
      </button>}
    </div> : <>
      {readOnly && <div className="clmm-intro">
        <span><strong>{L("Move market snapshot", "Move 마켓 기록")}</strong>
          {pool?.asOf && ": " + new Date(pool.asOf).toLocaleString(ko ? "ko-KR" : "en-US")}
          {L(" (read only)", " (조회 전용)")}
        </span>
        <button type="button" className="button secondary" onClick={() => connect(null)}>
          {L("Open trading gateway", "거래 게이트웨이 열기")}
        </button>
      </div>}
      {edit ? <section className="panel clmm-pool" data-pool="lp">
        <Liquidity {...props} key={[owner, route.action, route.receiptId].join(":")}
          action={route.action} receiptId={route.receiptId}
          onAction={onAction} onClose={() => onSelect("lp")} />
      </section> : <PoolInsights ko={ko} pool={pool} selected={selected} lpAvailable={lpAvailable}
        onSelect={onSelect} onAction={onAction} readOnly={readOnly}
        error={privateLP ? props.error : feed.error} onRetry={privateLP ? props.retry : feed.retry}
        loading={privateLP ? props.loading : !pool && !feed.error} />}
    </>, document.getElementById("pool-explorer"))}
  </>;
}

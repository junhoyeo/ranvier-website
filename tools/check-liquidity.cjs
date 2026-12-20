// SPDX-License-Identifier: AGPL-3.0-or-later
// Run against a disposable testnet_app.py with liquidity enabled. See defi-browser.cjs.
const assert = require("node:assert/strict");
const { apiResult, site, withWallets } = require("./defi-browser.cjs");

const dialog = "dialog[data-lp-review][open]";
const confirm = dialog + " [data-lp=confirm]";
const review = "[data-lp=review]";
const position = (id) => `[data-lp-position="${id}"]`;
const receipt = (event) => `.activity-row[data-product=liquidity][data-id="${event.id}"]`;

async function fits(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert(overflow <= 0, `Page overflows the viewport by ${overflow}px`);
}

async function spot(user, selected, pool) {
  const selector = `.clmm-pool[data-pool=${selected}] [data-pool-spot]`;
  const formatted = Number(pool.price).toLocaleString("en-US", { maximumFractionDigits: 2 });
  await user.wait(selector, formatted);
  assert.equal(await user.page.locator(selector).innerText(), formatted);
}

async function openPools({ page, wallet, tab, click, wait }) {
  await tab("clmm");
  await page.locator("body[data-tab=clmm] #clmm-view").waitFor();
  const protectedPool = await apiResult(page, "clmm/pool", () => click("[data-clmm=tab-pool]"));
  await wait(".clmm-pool[data-pool=protected]", "0.05%");
  assert.equal(protectedPool.feeRate, 500);
  assert(Number(protectedPool.price) > 0);
  await spot({ page, wait }, "protected", protectedPool);
  await fits(page);

  const pool = await apiResult(page, "liquidity/state", () => click("[data-pool-select=lp]"));
  await wait(".clmm-pool[data-pool=lp]", "0.30%");
  assert.equal(pool.feeRate, 3000);
  assert.notEqual(pool.pool, protectedPool.pool);
  assert.equal(pool.evmOwner, wallet.address.toLowerCase());
  assert(BigInt(pool.balanceX) > 0n && BigInt(pool.balanceY) > 0n);
  assert.deepEqual(pool.positions, []);
  await spot({ page, wait }, "lp", pool);
  await fits(page);
  return pool;
}

async function charts({ page, click }, pool) {
  const plot = page.locator("[data-pool-plot]");
  const tooltip = page.locator("[data-pool-tooltip]");
  await click("[data-pool-chart=liquidity]");
  await plot.waitFor();
  assert.equal(await plot.getAttribute("role"), "slider");
  assert(await plot.locator("[data-pool-bin]").count() > 1);
  await plot.hover();
  await tooltip.waitFor();
  assert.match(await tooltip.innerText(), /[0-9]/);
  await plot.press("Home");
  const first = await plot.getAttribute("aria-valuenow");
  await plot.press("ArrowRight");
  assert(Number(await plot.getAttribute("aria-valuenow")) > Number(first));
  await plot.press("Escape");
  await tooltip.waitFor({ state: "hidden" });
  await click("[data-pool-zoom=in]");
  await click("[data-pool-zoom=reset]");
  for (const chart of ["price", "tvl", "volume"]) {
    const selector = `[data-pool-chart=${chart}]`;
    await click(selector);
    await page.locator(selector + '[aria-pressed=true]').waitFor();
  }
  await click('[data-pool-window="1W"]');
  await page.locator('[data-pool-window="1W"][aria-pressed=true]').waitFor();
  const swaps = await page.locator("[data-pool-stat=swaps]").innerText();
  assert.equal(Number(swaps.replaceAll(",", "")), pool.stats24h.swaps);
  await click("[data-pool-chart=liquidity]");
  await fits(page);
}

async function prepare({ page, wallet, click, signed }, operation, selector = review) {
  const count = signed.length;
  const prepared = await apiResult(page, "liquidity/prepare", () => click(selector));
  await page.locator(confirm + ":enabled").waitFor();
  assert.equal(signed.length, count, "A preview must not request a wallet signature");
  const { typedData, state, preview } = prepared;
  const { message, domain } = typedData;
  assert.equal(typedData.primaryType, "LiquidityAction");
  assert.equal(domain.salt, state.instance);
  assert.equal(message.origin, site);
  assert.equal(message.owner, wallet.address.toLowerCase());
  assert.equal(message.moveOwner, state.owner);
  assert.equal(message.operation, operation);
  assert.equal(preview.op, operation);
  for (const field of ["pool", "head", "version", "nonce"]) {
    assert.equal(String(message[field]), String(state[field]), field);
  }
  for (const field of ["positionId", "lower", "upper", "liquidity", "amount", "debitX", "debitY", "creditX", "creditY"]) {
    assert.equal(String(message[field]), String(preview[field]), field);
  }
  await fits(page);
  return prepared;
}

async function execute({ page, signed, wait }, prepared) {
  const before = prepared.state;
  const count = signed.length;
  let requests = 0;
  const action = (request) => { if (request.url() === site + "/api/v1/liquidity/actions") requests++; };
  page.on("request", action);
  if (prepared.preview.newPosition) {
    await page.evaluate(() => { window.ethereum.rejectNext = true; });
    await page.locator(confirm).click();
    await wait(dialog + " [role=alert]", /reject|denied|cancel/i);
    assert.equal(signed.length, count);
    assert.equal(requests, 0, "A rejected signature must not submit anything");
  }
  const after = await apiResult(page, "liquidity/actions", () => prepared.preview.newPosition
    ? page.locator(confirm).evaluate(button => { button.click(); button.click(); })
    : page.locator(confirm).click());
  const event = after.events[0];
  await wait("[data-lp=tx-hash]", event.txHash);
  page.off("request", action);
  assert.equal(requests, 1, "A double click must submit once");
  assert.equal(signed.length, count + 1);
  assert.deepEqual(signed.at(-1).message, prepared.typedData.message);
  assert.equal(after.evmOwner, before.evmOwner);
  assert.equal(after.pool, before.pool);
  assert.notEqual(after.head, before.head);
  assert.equal(BigInt(after.nonce), BigInt(before.nonce) + 1n);
  assert.equal(event.op, prepared.preview.op);
  assert.match(event.txHash, /^0x[a-f0-9]{64}$/i);
  for (const asset of ["X", "Y"]) {
    const change = BigInt(event["credit" + asset]) - BigInt(event["debit" + asset]);
    assert.equal(BigInt(after["balance" + asset]) - BigInt(before["balance" + asset]), change);
    assert.equal(BigInt(before["reserve" + asset]) - BigInt(after["reserve" + asset]), change);
  }
  await fits(page);
  return after;
}

async function deposit(user) {
  const { click, fill, page } = user;
  await click("[data-pool-action=add]");
  assert(await page.locator(review).isDisabled());
  await click("[data-lp-preset=custom]");
  await fill("#lp-min-price", 0);
  assert(await page.locator(review).isDisabled());
  assert(await page.locator("#lp-amount-x").isDisabled());
  await click('[data-lp-preset="10"]');
  await fill("#lp-amount-x", 100001);
  assert(await page.locator(review).isDisabled(), "Over-budget deposit");
  await fill("#lp-amount-x", 1000);
  assert(Number(await page.locator("#lp-amount-y").inputValue()) > 0);
  const add = await prepare(user, "add");
  const { lower, upper, debitX, debitY } = add.preview;
  assert(add.preview.newPosition && lower <= add.state.currentTick && add.state.currentTick < upper);
  assert(upper - lower < 3000 && lower % 60 === 0 && upper % 60 === 0);
  assert(BigInt(debitX) > 0n && BigInt(debitX) <= 1_000_000_000n && BigInt(debitY) > 0n);
  const state = await execute(user, add);
  assert.equal(state.positions.length, 1);
  const [opened] = state.positions;
  assert.equal(opened.liquidity, add.preview.liquidity);
  assert.equal(opened.feesX, "0");
  await click("[data-lp=back]");
  await charts(user, state);
  await click("[data-pool-action=positions]");
  assert(await page.locator(position(opened.positionId) + " [data-lp=collect]").isDisabled());

  await click(position(opened.positionId) + " [data-lp=increase]");
  await fill("#lp-amount-x", 100);
  const increase = await prepare(user, "add");
  assert.equal(increase.preview.newPosition, false);
  assert.equal(increase.preview.positionId, opened.positionId);
  assert.deepEqual([increase.preview.lower, increase.preview.upper], [lower, upper]);
  const increased = await execute(user, increase);
  assert.equal(increased.positions.length, 1);
  assert.equal(increased.positions[0].position, opened.position);
  assert.equal(BigInt(increased.positions[0].liquidity), BigInt(opened.liquidity) + BigInt(increase.preview.liquidity));
  await click("[data-lp=positions]");
  return increased;
}

async function remove(user, id, percent) {
  await user.click(position(id) + " [data-lp=remove]");
  await user.click(`[data-lp-percent="${percent}"]`);
  assert.equal(await user.page.locator("#lp-remove-percent").inputValue(), String(percent));
  return prepare(user, "remove");
}

async function competingSwap(a, b, opened) {
  const id = opened.positions[0].positionId;
  const other = await openPools(b);
  assert.equal(other.head, opened.head);
  await b.click("[data-pool-action=swap]");
  await b.fill("#lp-swap-amount", 1000);
  const swap = await prepare(b, "swap");
  assert.equal(swap.preview.amount, "1000000000");
  assert(BigInt(swap.preview.creditY) > 0n && BigInt(swap.preview.feeX) > 0n);
  await remove(a, id, 50);
  const traded = await execute(b, swap);
  assert.equal(traded.stats24h.swaps, other.stats24h.swaps + 1);
  assert.notEqual(traded.sqrtPriceX64, opened.sqrtPriceX64);
  assert.deepEqual(traded.positions, []);

  // A reviewed against the previous price. No removal should have landed.
  const [stale] = await Promise.all([
    a.page.waitForResponse(site + "/api/v1/liquidity/actions"),
    a.click(confirm),
  ]);
  assert.equal(stale.status(), 400);
  assert.match((await stale.json()).error, /stale/i);
  await a.page.locator(dialog + " [role=alert]").waitFor();
  assert(await a.page.locator(confirm).isDisabled());
  await a.click(dialog + " [data-lp=cancel]");
  const updated = await apiResult(a.page, "liquidity/state", () => a.click("[data-lp=refresh]"));
  assert.equal(updated.head, traded.head);
  assert.equal(updated.nonce, opened.nonce);
  assert.equal(updated.positions[0].liquidity, opened.positions[0].liquidity);
  assert(BigInt(updated.positions[0].feesX) > 0n);
  await a.click("[data-lp=back]");
  await a.page.locator(position(id) + " [data-lp=collect]:enabled").waitFor();
  return traded;
}

async function withdraw(user, { positionId: id, liquidity }) {
  const collect = () => prepare(user, "collect", position(id) + " [data-lp=collect]");
  const fees = await collect();
  assert(BigInt(fees.preview.feesX) > 0n);
  assert.equal(fees.preview.creditX, fees.preview.feesX);
  const paid = await execute(user, fees);
  assert.equal(paid.positions[0].owedX, "0");
  assert.equal(paid.positions[0].liquidity, liquidity);
  await user.click("[data-lp=positions]");
  const partial = await execute(user, await remove(user, id, 50));
  assert.equal(BigInt(partial.positions[0].liquidity), BigInt(liquidity) - BigInt(liquidity) / 2n);
  await user.click("[data-lp=positions]");
  const full = await execute(user, await remove(user, id, 100));
  assert.equal(full.positions[0].liquidity, "0");
  await user.click("[data-lp=positions]");
  assert(await user.page.locator(position(id) + " [data-lp=remove]").isDisabled());
  const redeemed = await execute(user, await collect());
  for (const asset of ["X", "Y"]) {
    const principal = BigInt(partial.events[0]["principal" + asset]) + BigInt(full.events[0]["principal" + asset]);
    assert(principal > 0n);
    assert.equal(BigInt(full.positions[0]["owed" + asset]), principal);
    assert.equal(BigInt(redeemed["balance" + asset]) - BigInt(paid["balance" + asset]), principal);
    assert.equal(redeemed.positions[0]["owed" + asset], "0");
  }
  await user.click("[data-lp=positions]");
  assert(await user.page.locator(position(id) + " [data-lp=collect]").isDisabled());
  return partial.events[0];
}

async function history(a, b, removed, swap) {
  await a.tab("activity");
  await a.click(receipt(removed));
  await a.wait("#clmm-view [data-lp=tx-hash]", removed.txHash);
  await a.changeAccount(b.wallet);
  await a.tab("activity");
  await a.page.locator(receipt(swap)).waitFor();
  assert.equal(await a.page.locator(receipt(removed)).count(), 0);
  assert.equal(await a.page.locator("[data-lp-position]").count(), 0);
  assert(!(await a.page.locator("body").innerText()).includes(removed.txHash));
}

async function main() {
  await withWallets(320, async (a, b) => {
    await openPools(a);
    const opened = await deposit(a);
    await b.click("#language");
    const traded = await competingSwap(a, b, opened);
    await b.click("[data-lp=back]");
    await b.wait("[data-pool-chart=liquidity]", "유동성");
    await spot(b, "lp", traded);
    await charts(b, traded);
    await b.page.locator("[data-pool-tx=add]").first().waitFor();
    await b.page.locator("[data-pool-filter]").selectOption("swap");
    await b.wait(`[data-pool-tx=swap]:has([title="${traded.events[0].txHash}"])`, "스왑");
    assert.equal(await b.page.locator("[data-pool-tx]:not([data-pool-tx=swap])").count(), 0);
    await b.click("[data-pool-action=positions]");
    await b.wait("[data-lp-view=positions]", "아직 포지션이 없습니다");
    await fits(b.page);
    const removed = await withdraw(a, opened.positions[0]);
    await history(a, b, removed, traded.events[0]);
  });
  console.log("Liquidity: pool charts, two wallets, stale reviews, fees, removal, receipts and 320px Korean views passed.");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

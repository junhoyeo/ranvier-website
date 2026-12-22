// SPDX-License-Identifier: AGPL-3.0-or-later
// Two fresh wallets against a disposable, credit-only testnet_app.py with Lending.
// Set RANVIER_TEST_MARKET_ORIGIN for HTTPS, or RANVIER_TEST_MARKET_PORT for its
// loopback backend started with --origin https://ranvier.test.
const assert = require("node:assert/strict");
const { apiResult, site, withWallets } = require("./defi-browser.cjs");

async function authorize({ page, signed, click, fill, tab, atTab, wait }) {
  await tab("overview");
  await click("#reserve-panel [data-action=deposit]");
  await fill("#deposit [name=usdc]", 1000);
  await fill("#deposit [name=btc]", 0);
  const funded = await apiResult(page, "deposits", () => click("#deposit [type=submit]"));
  assert.equal(funded.market.mode, "local");
  assert.equal(funded.usdc, 1_000_000_000);
  assert.equal(funded.btc, 0);
  await click("#edit");
  await fill("#settings [name=budget]", 500);
  await fill("#settings [name=cap]", 100);
  await fill("#settings [name=daily]", 200);
  await click("#settings [type=submit]");
  const grant = await apiResult(page, "mandates", () => click("#sheet [data-action=sign]"));
  assert(grant.enabled);
  assert.equal(grant.budget, 500);
  assert.equal(grant.cap, 100);
  assert.equal(grant.daily, 200);
  assert.deepEqual(signed.map((item) => item.primaryType), ["SignIn", "Mandate"]);
  assert.equal(signed[1].domain.salt, grant.instance);
  await tab("autopilot");
  await click("#plan");
  await fill("#native-plan [name=order]", 25);
  await wait("#projection", "200 tUSDC");
  const download = page.waitForEvent("download");
  await click("#export-plan");
  assert.equal((await download).suggestedFilename(), "ranvier-plan.csv");
  await click("#sheet .close");
  await tab("clmm");
  await page.goBack();
  await atTab("autopilot");
  await page.goForward();
  await atTab("clmm");
  await click("[data-clmm=tab-pool]");
  await wait(".clmm-pool", "0.05%");
  await click("[data-clmm=tab-swap]");
  await click("[data-clmm=max]");
  assert.equal(await page.locator("[data-clmm-amount]").inputValue(), "100");
}

async function quote({ page, wallet, fill, click }) {
  await fill("[data-clmm-amount]", 50);
  const order = await apiResult(page, "quotes", () => click(".clmm-quote-button"));
  assert.equal(order.owner, wallet.address.toLowerCase());
  assert.equal(order.amount, 50);
  assert(order.output >= order.minOutput && order.minOutput > 0);
  await page.locator('.clmm-quote[data-quote-state="ready"]').waitFor();
  return order;
}

async function swap({ page, wallet, signed, click }, quote) {
  const result = await apiResult(page, "actions", () => click("[data-clmm=confirm]"));
  const event = result.events.find((row) => row.id === result.submittedId);
  assert(event.ok && event.type === "swap" && !event.automatic);
  assert.equal(event.owner, wallet.address.toLowerCase());
  assert.equal(event.after.usdc, 950_000_000);
  assert.equal(event.before.usdc - event.after.usdc, 50_000_000);
  assert.equal(event.after.btc - event.before.btc, quote.output);
  assert.equal(event.after.used, 50);
  assert.equal(event.after.dayUsed, 50);
  assert.equal(result.market.round, quote.round);
  assert.equal(signed.length, 2, "An authorized swap must not request a new signature");
  await page.locator("dialog .swap-done").waitFor();
  await click(".swap-done [data-action=close]");
  await page.locator(".clmm-message.good").waitFor();
  return event;
}

async function sharedMarket(a, b) {
  for (const user of [a, b]) await authorize(user);
  const first = await quote(a);
  const other = await quote(b);
  assert.equal(first.head, other.head);
  assert.equal(first.round, other.round);
  const bSwap = await swap(b, other);
  // A poll may have already invalidated the old quote before the click.
  await a.page.locator(".clmm-quote").evaluate((panel) => panel.querySelector("[data-clmm=confirm]")?.click());
  await a.wait(".clmm-quote-empty", /market changed/i);
  assert.equal(await a.page.locator("[data-clmm=confirm]").count(), 0);
  const fresh = await quote(a);
  assert.notEqual(fresh.head, first.head);
  assert(fresh.round > first.round);
  assert.equal(fresh.actionNonce, first.actionNonce);
  const aSwap = await swap(a, fresh);
  assert.notEqual(aSwap.txHash, bSwap.txHash);
  return { aSwap, bSwap };
}

async function lend({ page, wallet, signed, click, fill }, op, input = {}) {
  const count = signed.length;
  await click(`[data-lending-action="${op}"]`);
  const form = `#sheet [data-lending-form="${op}"]`;
  for (const [name, value] of Object.entries(input)) await fill(`${form} [name="${name}"]`, value);
  const raw = (name) => String(Math.round((input[name] || 0) * (name === "feeBuffer" ? 1e8 : 1e6)));
  const review = await apiResult(page, "lending/prepare", () => click(form + " [type=submit]"));
  const { message, domain } = review.typedData;
  assert.equal(message.operation, op);
  assert.equal(message.origin, site);
  assert.equal(message.owner, wallet.address.toLowerCase());
  assert.equal(message.instance, domain.salt);
  assert.notEqual(domain.salt, signed[1].domain.salt);
  assert.equal(Number(message.feeLimit), ["supply", "withdraw", "emergency"].includes(op) ? 100_000 : 0);
  for (const name of ["amount", "feeBuffer", "cap"]) assert.equal(String(message[name]), raw(name));
  assert.equal(signed.length, count, "Preview must not request a signature");
  const confirm = () => click("#sheet [data-lending-confirm]");
  if (op === "create") {
    let submissions = 0;
    const countRequests = (request) => {
      if (request.url() === site + "/api/v1/lending/actions") submissions++;
    };
    page.on("request", countRequests);
    await page.evaluate(() => { window.ethereum.rejectNext = true; });
    await confirm();
    await page.locator("#sheet p").filter({ hasText: /reject|denied|cancel/i }).waitFor();
    page.off("request", countRequests);
    assert.equal(submissions, 0, "A declined signature must never reach the action endpoint");
    assert.equal(signed.length, count);
  }
  const state = await apiResult(page, "lending/actions", confirm);
  await page.locator("#dialog").waitFor({ state: "hidden" });
  assert.equal(signed.length, count + 1);
  assert.equal(signed.at(-1).primaryType, "LendingAction");
  assert.deepEqual(signed.at(-1).message, message);
  assert.equal(state.evmOwner, wallet.address.toLowerCase());
  assert.equal(state.instance, domain.salt);
  assert.equal(state.owner, message.moveOwner);
  const event = state.events[0];
  assert.equal(event.op, op);
  assert.equal(event.amount, raw("amount"));
  assert.match(event.txHash, /^0x[a-f0-9]{64}$/i);
  return state;
}

// Token amounts in tUSDC, fees in thousandths of an APT.
function balances(state, available, receipts, supplied, feeBalance) {
  assert.deepEqual([state.symbol, state.decimals], ["tUSDC", 6]);
  assert.deepEqual(
    [state.available, state.receipts, state.supplied, state.cap].map((value) => Number(value) / 1e6),
    [available, receipts, supplied, 400],
  );
  assert.deepEqual([state.feeBalance, state.feePerAction].map((value) => Number(value) / 1e5), [feeBalance, 1]);
}

async function lifecycle(user) {
  const { page, tab } = user;
  await tab("lending");
  const created = await lend(user, "create", { cap: 400, duration: 24 });
  assert(created.created && created.active);
  const funded = await lend(user, "fund", { amount: 500, feeBuffer: 0.003 });
  balances(funded, 500, 0, 0, 3);
  assert.equal(BigInt(created.ownerBalance) - BigInt(funded.ownerBalance), 500_000_000n);
  const supplied = await lend(user, "supply", { amount: 400 });
  balances(supplied, 100, 400, 400, 2);
  const partial = await lend(user, "withdraw", { amount: 250 });
  balances(partial, 350, 150, 400, 1);
  assert(await page.locator("[data-lending-action=supply]").isDisabled(), "Withdrawal must not restore capacity");
  assert.equal(await page.locator(".lending-meter").getAttribute("aria-valuenow"), "100");
  const revoked = await lend(user, "revoke");
  assert.equal(revoked.active, false);
  assert(await page.locator("[data-lending-action=withdraw]").isDisabled(), "Revoked agent can still withdraw");
  const recovered = await lend(user, "emergency", { amount: 150, feeBuffer: 0 });
  balances(recovered, 500, 0, 400, 0);
  const redeemed = await lend(user, "redeem", { amount: 500 });
  balances(redeemed, 0, 0, 400, 0);
  assert.equal(redeemed.ownerBalance, created.ownerBalance);
  return partial.events[0];
}

const row = (product, event) => `.activity-row[data-product="${product}"][data-id="${event.id}"]`;

async function activity(a, b, { aSwap, bSwap }, withdrawal) {
  await a.tab("activity");
  await a.click(row("clmm", aSwap));
  await a.wait("#sheet", "Match the Move receipt");
  const receipt = JSON.parse(await a.page.locator("#sheet pre").textContent());
  assert.equal(receipt.txHash, aSwap.txHash);
  assert.equal(receipt.localChain.chainId, 31337);
  assert.equal(receipt.localChain.moveHash, receipt.txHash);
  assert.equal(receipt.localChain.usdc, receipt.after.usdc);
  assert.equal(receipt.localChain.btc, receipt.after.btc);
  await a.click("#sheet .close");
  await a.page.locator("#activity-product").selectOption("lending");
  const partial = row("lending", withdrawal);
  await a.page.locator(partial).waitFor();
  assert.equal(await a.page.locator(".activity-row:visible").count(), 7);
  assert.equal(await a.page.locator(row("clmm", aSwap)).isVisible(), false);
  await a.page.locator("#activity-type").selectOption("withdraw");
  assert.equal(await a.page.locator(".activity-row:visible").count(), 1);
  await a.click(partial);
  await a.wait("#sheet", withdrawal.txHash);
  assert.doesNotMatch(await a.page.locator("#sheet").innerText(), /Anvil|\b31337\b/);
  assert.equal(a.signed.filter((item) => item.primaryType === "SignIn").length, 1);

  // Reload drops the bearer, preserves the route, and restores only the signed-in wallet's history.
  await a.page.reload();
  await a.page.locator("#welcome").waitFor();
  await a.login();
  await a.atTab("activity");
  await a.click(partial);
  await a.wait("#sheet", withdrawal.txHash);

  // B has a native swap of its own, but has never created a lending vault.
  // Repeat in A's page with the old receipt open to exercise accountsChanged.
  for (const user of [b, a]) {
    if (user === a) {
      await a.changeAccount(b.wallet);
      assert.equal(a.signed.at(-1).primaryType, "SignIn");
      assert.equal(a.signed.at(-1).message.owner, b.wallet.address.toLowerCase());
    }
    await user.tab("lending");
    await user.page.locator("[data-lending-action=create]:enabled").waitFor();
    assert.equal(await user.page.locator("[data-lending-receipt]").count(), 0);
    await user.tab("activity");
    await user.page.locator(row("clmm", bSwap)).waitFor();
    assert.equal(await user.page.locator(row("clmm", aSwap)).count(), 0);
    assert.equal(await user.page.locator(".activity-row[data-product=lending]").count(), 0);
    assert(!(await user.page.locator("body").innerText()).includes(withdrawal.txHash));
    assert(await user.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
}

async function main() {
  await withWallets(390, async (a, b) => {
    const swaps = await sharedMarket(a, b);
    const partial = await lifecycle(a);
    await activity(a, b, swaps, partial);
    await b.click("#wallet");
    await b.click("#sheet .close");
    assert(await b.page.locator("#wallet").isEnabled());
    await b.click("#welcome button");
    await b.login();
    await b.page.locator(row("clmm", swaps.bSwap)).waitFor();
  });
  console.log("DeFi tabs: two owners, stale quote and fresh fills, supply-only recovery, receipts and account change passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

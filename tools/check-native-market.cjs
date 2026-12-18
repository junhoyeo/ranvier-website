// SPDX-License-Identifier: AGPL-3.0-or-later
// Public UI regression for the isolated Native Market entry point.  Runtime
// signature/schema checks live in native-runtime.js; this intentionally never
// starts a market, prover, or chain process.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

async function main() {
  const { createSiteServer } = await import("./serve.mjs");
  const server = createSiteServer({ live: false });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const width of [320, 375, 768, 1200]) {
      const page = await browser.newPage({ viewport: { width, height: 860 }, reducedMotion: "reduce" });
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(base + "/app/?wallet&native");
      await page.locator("dialog").filter({ hasText: "Open Native Market" }).waitFor();
      assert.match(await page.locator("dialog").innerText(), /Loopback engine/);
      assert.equal(
        await page.locator("#wallet-login input[name=endpoint]").inputValue(),
        "http://127.0.0.1:29817",
      );
      assert.equal(await page.locator("#wallet-login input[type=password]").count(), 0);
      await page.locator("dialog .close").click();
      await page.locator("#language").click();
      await page.locator("#wallet").click();
      assert.match(await page.locator("dialog").innerText(), /Native Market 열기/);
      assert.match(await page.locator("#notice").innerText(), /테스트 자산 전용/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log("Native Market isolated login UI, Korean copy and responsive widths passed.");
  } finally {
    await browser.close();
    server.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

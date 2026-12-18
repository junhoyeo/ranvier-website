// SPDX-License-Identifier: AGPL-3.0-or-later
// Checks the behavior of the Network homepage at / in the built site (run `npm run build` first):
//   - the hero is centered at desktop and phone width: eyebrow, headline, buttons and glass rings
//   - the Agents section lists four vaults, each with its glass art and abort codes, and the nav links to it
//   - the mandate simulator gives the vault's verdict and abort code for each attempt and for edited terms
//   - the vault log never scrolls sideways, at desktop or phone width
//   - the sticky bar stays hidden over the hero and appears after it
//   - the mobile menu opens as a modal dialog and closes from a link
//   - the original Autopilot landing remains available at /classic/
// Exit status is 1 when any check fails. Needs Playwright with Google Chrome (channel "chrome").
const { chromium } = require("playwright");

(async () => {
  const { createSiteServer } = await import("./serve.mjs");
  const server = createSiteServer({ live: false });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const failures = [];
  const expect = (condition, message) => condition || failures.push(message);
  const browser = await chromium.launch({ channel: "chrome" });

  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.goto(base + "/", { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);

    // Centered hero: every block shares the page's center line. The rings' wrapper is measured because
    // the image itself drifts.
    const hero = await page.evaluate(() => {
      const middle = (...elements) => {
        const boxes = elements.map((element) => element.getBoundingClientRect());
        return (Math.min(...boxes.map((box) => box.left)) + Math.max(...boxes.map((box) => box.right))) / 2;
      };
      const title = document.getElementById("hero-title");
      const buttons = [...title.parentElement.querySelectorAll("a")];
      return {
        page: document.documentElement.clientWidth / 2,
        parts: {
          eyebrow: middle(title.previousElementSibling),
          headline: middle(title),
          buttons: middle(...buttons),
          rings: middle(document.getElementById("hero-rings").parentElement),
        },
        align: getComputedStyle(title).textAlign,
      };
    });
    for (const [part, center] of Object.entries(hero.parts))
      expect(Math.abs(center - hero.page) <= 2, `${width}px: hero ${part} sits ${Math.round(center - hero.page)}px off center`);
    expect(hero.align === "center", `${width}px: hero headline is aligned ${hero.align}, expected center`);
    expect(
      await page.evaluate(() => [...document.querySelectorAll('a[aria-label="Homepage"]')].length === 3 && [...document.querySelectorAll('a[aria-label="Homepage"]')].every((link) => link.getAttribute("href") === "/")),
      `${width}px: Network homepage logos do not all point to /`,
    );
    expect(
      (await page.locator('footer a[href="/classic/"]').count()) === 1,
      `${width}px: footer does not link to /classic/`,
    );

    // Agents: four vaults with loaded glass art and at least one abort code each, linked from the nav.
    const agents = await page.evaluate(() =>
      [...document.querySelectorAll("#agent-apps > li")].map((row) => ({
        title: row.querySelector("h3")?.textContent.trim(),
        art: [...row.querySelectorAll("img")].every((image) => image.complete && image.naturalWidth > 0),
        codes: [...row.querySelectorAll('ul[aria-label="Abort codes"] li')].map((code) => code.textContent.trim()),
      })),
    );
    expect(agents.length === 4, `${width}px: Agents lists ${agents.length} vaults, expected 4`);
    for (const agent of agents) {
      expect(agent.art, `${width}px: ${agent.title} art did not load`);
      expect(agent.codes.length > 0 && agent.codes.every((code) => /^E_[A-Z_]+$/.test(code)), `${width}px: ${agent.title} abort codes ${agent.codes}`);
    }
    expect(
      await page.evaluate(() => document.querySelectorAll('#mobile-menu a[href="#agents"], header nav a[href="#agents"]').length === 2),
      `${width}px: the menus do not both link to #agents`,
    );

    const pick = (value) =>
      page.evaluate((value) => {
        const input = document.querySelector(`input[name="attempt"][value="${value}"]`);
        input.checked = true;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }, value);
    const setField = (name, value) =>
      page.evaluate(
        ([name, value]) => {
          const input = document.querySelector(`#mandate-form input[name="${name}"]`);
          input.value = value;
          input.dispatchEvent(new Event("input", { bubbles: true }));
        },
        [name, value],
      );
    const state = () =>
      page.evaluate(() => ({
        chip: document.getElementById("verdict-chip").textContent.trim(),
        title: document.getElementById("verdict-title").textContent.trim(),
        log: document.getElementById("vault-log").textContent,
        overflow: (() => {
          const log = document.getElementById("vault-log");
          return log.scrollWidth - log.clientWidth;
        })(),
      }));

    const cases = [
      ["buy", "Allowed", "OK"],
      ["big", "Blocked", "E_TRADE_CAP"],
      ["slip", "Blocked", "E_SLIPPAGE"],
      ["drain", "Blocked", "E_OUTBOUND_TRANSFER"],
    ];
    for (const [attempt, chip, code] of cases) {
      await pick(attempt);
      const s = await state();
      expect(s.chip === chip, `${width}px ${attempt}: chip "${s.chip}", expected "${chip}"`);
      expect(code === "OK" ? s.log.includes("committed") : s.log.includes(code), `${width}px ${attempt}: log is missing ${code}`);
      expect(s.overflow <= 0, `${width}px ${attempt}: vault log scrolls sideways by ${s.overflow}px`);
    }

    // Edited terms change the verdict: a 300 tUSDC cap admits the 250 order, a 200 budget then refuses it.
    await pick("big");
    await setField("cap", "300");
    expect((await state()).chip === "Allowed", `${width}px: raising the cap to 300 did not allow a 250 order`);
    await setField("budget", "200");
    const exhausted = await state();
    expect(exhausted.log.includes("E_BUDGET_EXHAUSTED"), `${width}px: a 200 budget did not refuse a 250 order`);
    // Raising slippage to 5% lets the 3% attempt through.
    await setField("budget", "1000");
    await pick("slip");
    await setField("slippage", "5");
    expect((await state()).chip === "Allowed", `${width}px: 5% max slippage did not allow a 3% order`);

    // The sticky bar is hidden over the hero and shown once the hero leaves the screen.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    expect(!(await page.evaluate(() => document.getElementById("cta-bar").hasAttribute("data-shown"))), `${width}px: sticky bar shows over the hero`);
    await page.evaluate(() => document.getElementById("features").scrollIntoView());
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => document.getElementById("cta-bar").hasAttribute("data-shown")), `${width}px: sticky bar did not appear below the hero`);

    if (width < 1024) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.click("#menu-open");
      expect(await page.evaluate(() => document.getElementById("mobile-menu").open), "mobile menu did not open");
      expect((await page.getAttribute("#menu-open", "aria-expanded")) === "true", "menu button did not report aria-expanded=true");
      await page.click('#mobile-menu a[href="#faq"]');
      expect(!(await page.evaluate(() => document.getElementById("mobile-menu").open)), "mobile menu stayed open after a link");

      await page.click("#menu-open");
      expect((await page.locator('#mobile-menu a[href="/classic/"]').count()) === 1, "mobile menu does not link to /classic/");
      await page.click('#mobile-menu a[href="/classic/"]');
      await page.waitForURL(base + "/classic/");
      expect((await page.title()).startsWith("Ranvier Autopilot"), "mobile Classic site link did not open the Autopilot landing");
      await page.click(".nav .brand");
      await page.waitForURL(base + "/");
    } else {
      const classicLink = page.locator('header > div > div:last-child > a[href="/classic/"]');
      expect(await classicLink.isVisible(), "desktop header does not show a Classic site link");
      await classicLink.click();
      await page.waitForURL(base + "/classic/");
      expect((await page.title()).startsWith("Ranvier Autopilot"), "desktop Classic site link did not open the Autopilot landing");
      await page.click(".nav .brand");
      await page.waitForURL(base + "/");
    }
    await page.close();
  }

  // Section links shared before the redesign, such as /#ecosystem, land on the same section at /classic/.
  const shared = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  for (const section of ["ecosystem", "playground", "results"]) {
    await shared.goto(`${base}/#${section}`);
    await shared.waitForURL(`${base}/classic/#${section}`, { timeout: 5000 }).catch(() => {});
    expect(shared.url() === `${base}/classic/#${section}`, `/#${section} went to ${shared.url()}, expected /classic/#${section}`);
  }
  await shared.goto(`${base}/#agents`);
  expect(shared.url() === `${base}/#agents`, "/#agents left the Network homepage");
  await shared.close();

  // The original landing page is untouched and still runs its dial at /classic/.
  const classic = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await classic.goto(base + "/classic/", { waitUntil: "networkidle" });
  expect((await classic.title()).startsWith("Ranvier Autopilot"), "/classic/ no longer serves the Autopilot landing page");
  expect((await classic.locator("#dial-verdict").count()) === 1, "/classic/ lost its Autopilot dial");
  await classic.close();

  await browser.close();
  server.close();
  for (const failure of failures) console.log(failure);
  console.log(`NETWORK CHECKS ${failures.length ? "FAILED" : "PASSED"} (${failures.length} failures)`);
  process.exit(failures.length ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});

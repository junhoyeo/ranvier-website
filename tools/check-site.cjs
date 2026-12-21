// SPDX-License-Identifier: AGPL-3.0-or-later
// Checks the static Next export in out/ (run `npm run build` first). Serves it with the vercel.json rules and
// opens it in Google Chrome at several widths. It reports:
//   - routes: / and /classic/ serve their pages, /network redirects (307) to /, /checkpoint1 redirects (307) to the deck PDF, nothing else is served
//   - horizontal page overflow, fonts or images that did not load, and console errors
//   - text below 4.5:1 contrast against the color behind it
//   - copy that breaks the deck's writing rules (see README.md)
// Exit status is 1 when any issue is found. Needs Playwright with Google Chrome (channel "chrome").
const { chromium } = require("playwright");

const BANNED_CHARS = [
  ["·", "middle dot"],
  ["—", "em dash"],
  ["–", "en dash"],
];
const BANNED_PHRASES = [/\bnot only\b/i, /\bis where\b/i, /\bat the (heart|center)\b/i, /\bby design\b/i, /\bit's\b|\bwe're\b|\bdon't\b|\bcan't\b|\bisn't\b/i];
const WIDTHS = [1440, 1024, 768, 390, 320];
// The Network redesign is the homepage; the original Autopilot landing stays at /classic/.
const PAGES = ["/", "/classic/"];
const FONTS = ['400 16px "Geist"', '600 16px "Geist"', '400 16px "Code"'];

(async () => {
  const { createSiteServer } = await import("./serve.mjs");
  const server = createSiteServer({ live: false });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const issues = [];

  const head = async (path) => {
    const response = await fetch(base + path, { redirect: "manual" });
    return { status: response.status, location: response.headers.get("location"), robots: response.headers.get("x-robots-tag") };
  };
  for (const path of PAGES) {
    const index = await head(path);
    if (index.status !== 200) issues.push(`${path} returned ${index.status}`);
    if (index.robots !== "noindex") issues.push(`${path} is missing X-Robots-Tag: noindex`);
  }
  for (const path of ["/network", "/network/"]) {
    const legacy = await head(path);
    if (legacy.status !== 307 || legacy.location !== "/") issues.push(`${path} returned ${legacy.status} to ${legacy.location}`);
  }
  if ((await head("/network/styles.css")).status !== 200) issues.push("Network styles are not served");
  for (const path of ["/", "/classic/", "/app/"]) {
    const html = await (await fetch(base + path)).text();
    const chunks = [...html.matchAll(/<script [^>]*src="(\/_next\/static\/chunks\/[^"]+\.js)"/g)];
    if (!chunks.length) issues.push(`${path} has no Next.js client bundle`);
    for (const [, src] of chunks) {
      if ((await head(src)).status !== 200) issues.push(`${path} is missing ${src}`);
    }
  }
  const deck = await head("/checkpoint1");
  if (deck.status !== 307 || !/^\/Ranvier_Track1_Deck_draft_v\d+\.pdf$/.test(deck.location || "")) issues.push(`/checkpoint1 returned ${deck.status} to ${deck.location}`);
  else if ((await head(deck.location)).status !== 200) issues.push(`${deck.location} is not served`);
  for (const version of [2, 3]) {
    const path = `/Ranvier_Track1_Deck_draft_v${version}.pdf`;
    if ((await head(path)).status !== 200) issues.push(`${path} is not served`);
  }
  for (const path of ["/deck.html", "/vercel.json", "/README.md", "/src/input.css", "/src/network.css", "/tools/build-site.mjs", "/tools/studio/glass.py", "/.env.local", "/assets/.DS_Store", "/assets/logos/aave.png"]) {
    const { status } = await head(path);
    if (status !== 404) issues.push(`${path} returned ${status}; only the page, its assets, and versioned deck PDFs may be served`);
  }

  const browser = await chromium.launch({ channel: "chrome" });
  for (const [path, width] of PAGES.flatMap((path) => WIDTHS.map((width) => [path, width]))) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("requestfailed", (request) => errors.push(`request failed: ${request.url()}`));
    await page.goto(base + path, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    const report = await page.evaluate(
      ({ fonts, chars, phrases, first }) => {
        const out = [];
        const doc = document.documentElement;
        if (doc.scrollWidth > doc.clientWidth) out.push(`page scrolls sideways: ${doc.scrollWidth} > ${doc.clientWidth}`);
        for (const font of fonts) if (!document.fonts.check(font)) out.push(`font not loaded: ${font}`);
        for (const image of document.images) if (!image.complete || image.naturalWidth === 0) out.push(`image not loaded: ${image.src}`);

        // Tailwind v4 colors compute to oklch() and color-mix() values, so convert through a canvas, which
        // accepts any CSS color and reads back 8-bit sRGB.
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        const cache = new Map();
        const parse = (value) => {
          if (cache.has(value)) return cache.get(value);
          context.clearRect(0, 0, 1, 1);
          context.fillStyle = "#010203";
          context.fillStyle = value;
          context.fillRect(0, 0, 1, 1);
          const [r, g, b, alpha] = context.getImageData(0, 0, 1, 1).data;
          const color = alpha === 0 ? { r: 0, g: 0, b: 0, a: 0 } : { r, g, b, a: alpha / 255 };
          cache.set(value, color);
          return color;
        };
        const luminance = ({ r, g, b }) => {
          const f = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
          return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
        };
        const blend = (top, bottom) => ({ r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a), a: 1 });
        const backdrop = (element) => {
          const layers = [];
          for (let node = element; node; node = node.parentElement) {
            const color = parse(getComputedStyle(node).backgroundColor);
            if (color && color.a > 0) layers.push(color);
            if (color && color.a === 1) break;
          }
          return layers.reverse().reduce((under, over) => blend(over, under), { r: 15, g: 15, b: 15, a: 1 });
        };
        const seen = new Set();
        for (const element of document.querySelectorAll("body *")) {
          // [data-decorative][aria-hidden] marks texture drawn with characters (the /network/ ASCII art); it is
          // not read as text, so contrast does not apply. Both attributes are required.
          if (element.closest('script, style, [hidden], [popover]:not(:popover-open), .sr-only, svg, [data-decorative][aria-hidden="true"]')) continue;
          const own = [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim());
          if (!own) continue;
          const style = getComputedStyle(element);
          if (style.visibility === "hidden" || style.display === "none") continue;
          const color = parse(style.color);
          if (!color) continue;
          const behind = backdrop(element);
          const fg = blend(color, behind);
          const [hi, lo] = [luminance(fg), luminance(behind)].sort((a, b) => b - a);
          const ratio = (hi + 0.05) / (lo + 0.05);
          const large = parseFloat(style.fontSize) >= 24 || (parseFloat(style.fontSize) >= 18.66 && Number(style.fontWeight) >= 700);
          const text = element.textContent.trim().replace(/\s+/g, " ").slice(0, 50);
          if (ratio < (large ? 3 : 4.5) && !seen.has(text)) {
            seen.add(text);
            out.push(`contrast ${ratio.toFixed(2)}:1 for "${text}"`);
          }
        }

        if (first) {
          const copy = document.body.innerText;
          for (const [ch, name] of chars) if (copy.includes(ch)) out.push(`banned character: ${name}`);
          for (const { source, flags } of phrases) {
            const m = copy.match(new RegExp(source, flags));
            if (m) out.push(`banned phrase: ${m[0]}`);
          }
          for (const p of document.querySelectorAll("main p, footer p")) {
            const text = p.textContent.trim().replace(/\s+/g, " ");
            if (p.closest("dl, ol, ul, figure, [data-marquee]") || text.split(" ").length < 8) continue;
            if (!/[.?:]$/.test(text)) out.push(`sentence without final punctuation: "${text.slice(-50)}"`);
          }
        }
        return out;
      },
      { fonts: FONTS, chars: BANNED_CHARS, phrases: BANNED_PHRASES.map((r) => ({ source: r.source, flags: r.flags })), first: width === WIDTHS[0] },
    );
    for (const item of [...report, ...errors]) issues.push(`${path} ${width}px: ${item}`);
    await page.close();
  }
  await browser.close();
  server.close();
  for (const issue of issues) console.log(issue);
  console.log(`PAGES ${PAGES.length}, WIDTHS ${WIDTHS.length}, ISSUES ${issues.length}`);
  process.exit(issues.length ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});

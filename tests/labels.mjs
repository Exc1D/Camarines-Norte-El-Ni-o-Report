// Label regression check: every place that reports the measure on screen keeps its label (or,
// on a small map, its numbered pin) after every way of opening a place and coming back.
//
//   npm run build && npx vite preview --port 4173 &
//   node tests/labels.mjs http://localhost:4173/
//
// Needs Playwright with Chromium (npx playwright install chromium). Exits non-zero on failure.
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");

const BASE = (process.argv[2] || "http://localhost:4173/").replace(/\/?$/, "/");
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
let failed = 0;

async function open(context, hash = "") {
  await context.addInitScript(() => sessionStorage.setItem("tagtuyot:intro", "seen"));
  const page = await context.newPage();
  page.on("pageerror", (e) => { failed++; console.log("  page error:", e.message); });
  await page.goto(`${BASE}?debug${hash}`);
  await page.waitForSelector("#intro.is-done", { state: "attached", timeout: 60000 });
  await page.waitForTimeout(2500);
  return page;
}
// labels and pins actually on screen, and how many places the measure has a value for
const count = (page) => page.evaluate(() => {
  const on = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.style.visibility !== "hidden").length;
  const a = window.__app;
  return { labels: on(".lb--mun"), pins: on(".lb--pin"), metric: a.state.metric, sel: a.state.sel?.id ?? null };
});
const reportedFor = (page) => page.evaluate(() => {
  const a = window.__app;
  return a.state.metric === "water" ? 12 : [...document.querySelectorAll("#rank .rb__val")].filter((e) => !e.classList.contains("is-na")).length;
});
function expect(name, c, want) {
  const got = c.labels + c.pins;
  const ok = got === want;
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${c.labels} labels + ${c.pins} pins, want ${want} (${c.metric})`);
}

// the two screens do not depend on each other, so they run side by side
await Promise.all([["desktop 1440", { viewport: { width: 1440, height: 900 } }], ["phone", { ...devices["iPhone 13"] }]].map(async ([name, opts]) => {
  const ctx = await browser.newContext(opts);
  for (const metric of ["water", "farmers", "value"]) {
    const page = await open(ctx, metric === "water" ? "" : `#/?m=${metric}`);
    const want = name === "phone" && metric !== "water" ? await page.evaluate(() => [...document.querySelectorAll(".rl__v")].filter((e) => !e.classList.contains("is-na")).length) : await reportedFor(page);
    expect(`${name} · overview`, await count(page), want);
    // open a place, then leave it three ways: Escape, the browser's Back, the Overview button
    for (const leave of ["Escape", "Back", "Overview"]) {
      // open Labo the way a reader does: from the ranking (the strip, or the list on a phone)
      await page.evaluate(() => document.querySelector('#rank .rb[data-id="labo"], .rl__b[data-id="labo"]')?.click());
      await page.waitForTimeout(2500);
      if (leave === "Escape") await page.keyboard.press("Escape");
      else if (leave === "Back") await page.goBack();
      else await page.click("#btn-reset");
      await page.waitForTimeout(3000);
      expect(`${name} · after Labo, ${leave}`, await count(page), want);
    }
    await page.close();
  }
  await ctx.close();
}));
await browser.close();
console.log(failed ? `${failed} failure(s)` : "all label checks passed");
process.exit(failed ? 1 : 0);

// Interaction check: the key as a filter, questions, search, comparison, links and history, the
// dossier's tools, the request explorer, the table filter, the briefing's chapters, "near me",
// and on a phone: nothing wider than the screen and no control too small to tap.
//
//   npm run build && npx vite preview --port 4173 &
//   node tests/interactions.mjs http://localhost:4173/
//
// Needs Playwright with Chromium. Exits non-zero on failure. The groups run side by side.
import { createRequire } from "module";
const { chromium, devices } = createRequire(import.meta.url)("playwright");

const BASE = (process.argv[2] || "http://localhost:4173/").replace(/\/?$/, "/");
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
let failed = 0;
const ok = (name, pass, got = "") => { if (!pass) failed++; console.log(`${pass ? "ok  " : "FAIL"} ${name}${pass ? "" : `: ${JSON.stringify(got)}`}`); };
const DESK = { viewport: { width: 1440, height: 900 } };

async function open(opts, hash = "", args = []) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(() => sessionStorage.setItem("tagtuyot:intro", "seen"));
  if (args.length) await ctx.addInitScript(...args);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => ok("no page error", false, e.message));
  await page.goto(`${BASE}?debug${hash}`);
  await page.waitForSelector("#intro.is-done", { state: "attached", timeout: 60000 });
  await page.waitForTimeout(1200);
  return { page, ctx };
}
const state = (p) => p.evaluate(() => { const s = window.__app.state, f = document.activeElement; return { hash: location.hash, metric: s.metric, mun: s.sel?.id ?? null, bgy: s.selBgy?.name ?? null, only: s.only, focus: { ...f?.dataset, id_: f?.id } }; });
const has = (p, sel) => p.evaluate((q) => { const e = document.querySelector(q); return !!e && !e.hidden; }, sel);

const groups = {
  async key() {
    const { page: p } = await open(DESK);
    ok("all eight measures fit at 1440 × 900", await p.evaluate(() => { const r = document.querySelector("#rail"); return r.scrollHeight <= r.clientHeight + 1; }));
    await p.click('#legend [data-only="critical"]');
    let s = await state(p);
    ok("a row of the key isolates its class", s.only === "critical" && s.hash.includes("k=critical"), s);
    ok("focus stays on the row", s.focus.only === "critical", s.focus);
    await p.waitForTimeout(400);
    ok("only its places keep a label", (await p.locator(".lb--mun").count()) === 5);
    await p.keyboard.press("Escape");
    ok("Escape brings everything back", (await state(p)).only === null);
    await p.keyboard.press("2");
    await p.click('#legend [data-only="flag"]');
    await p.click('.legend__only [data-id="labo"]');
    ok("a place named in the key opens", (await state(p)).mun === "labo");
    await p.goBack();
    await p.waitForTimeout(300);
    s = await state(p);
    ok("Back restores the isolated class", s.mun === null && s.only === "flag", s);
    await p.keyboard.press("1");
    ok("a new measure lets the class go", (await state(p)).only === null);
  },
  async links() {
    const { page: p } = await open(DESK, "#/?m=farmers&k=4");
    let s = await state(p);
    ok("a link keeps its isolated class", s.metric === "farmers" && s.only === "4", s);
    await p.evaluate(() => { location.hash = "#/?m=farmers&k=nonsense"; });
    await p.waitForTimeout(300);
    s = await state(p);
    ok("an unknown class is dropped from the address", s.only === null && !s.hash.includes("k="), s);
    await p.evaluate(() => { location.hash = "#/compare/labo,daet,basud"; });
    await p.waitForTimeout(300);
    ok("a comparison has an address", (await p.locator("#compare select").count()) === 3);
    await p.goBack();
    await p.waitForTimeout(300);
    ok("Back closes it", !(await has(p, "#compare")));
  },
  async dossier() {
    const { page: p } = await open(DESK, "#/basud?m=farmers");
    await p.click('[data-act="next"]');
    let s = await state(p);
    ok("next walks the ranking and keeps focus", s.mun === "mercedes" && s.focus.act === "next", s);
    await p.click('.pnav [data-go="Barangays"]');
    const settled = await p.waitForFunction(() => document.querySelector('.pnav [data-go="Barangays"]').hasAttribute("aria-current") && document.querySelector(".pnav").getBoundingClientRect().top - document.querySelector("#panel-body").getBoundingClientRect().top < 1.5, null, { timeout: 8000 }).then(() => true, () => false);
    ok("the section line follows the reader", settled);
    const gap = await p.evaluate(() => document.querySelector(".pnav").getBoundingClientRect().top - document.querySelector("#panel-body").getBoundingClientRect().top);
    ok("nothing shows above the pinned line", Math.abs(gap) < 1.5, gap);
    await p.click('[data-act="compare"]');
    await p.selectOption('[data-slot="1"]', "daet");
    await p.click("[data-add]");
    s = await state(p);
    ok("compare from the dossier, then three", /^#\/compare\/mercedes,daet,[a-z-]+$/.test(s.hash), s.hash);
    await p.keyboard.press("Escape");
    s = await state(p);
    ok("closing returns to the place", s.hash.startsWith("#/mercedes") && s.focus.act === "compare", s);
  },
  async questions() {
    const { page: p } = await open(DESK);
    const n = await p.locator(".askb").count();
    for (let i = 0; i < n; i++) {
      await p.evaluate(() => { if (window.__app.state.sel) window.__app.selectMun(null); });
      const before = await p.evaluate(() => { window.__app.setMetric("area"); return JSON.stringify([location.hash, !!document.querySelector("#reqs")]); });
      const q = await p.locator(".askb").nth(i).textContent();
      await p.locator(".askb").nth(i).click();
      ok(`answers: ${q.replace("→", "")}`, (await p.evaluate(() => JSON.stringify([location.hash, !!document.querySelector("#reqs")]))) !== before);
    }
    await p.click('.dotb[data-req="mercedes"] >> nth=0');
    ok("one dot lists one municipality's lines", (await p.locator("#reqs .reqs__m").count()) === 1);
  },
  async search() {
    const { page: p, ctx } = await open(DESK);
    const find = async (t) => { await p.keyboard.press("/"); await p.keyboard.type(t); return p.locator("#palette-list li").allTextContents(); };
    let r = await find("daett");
    ok("forgives a slip", r[0] === "Did you mean" && r[1].startsWith("Daet"), r);
    await p.keyboard.press("Escape");
    r = await find("sta rosa norte");
    ok("knows the sheet's spellings", r.some((x) => x.startsWith("Santa Rosa Norte")), r);
    await p.keyboard.press("Escape");
    r = await find("drums and pail");
    ok("finds words of the sheet", r[0] === "In the sheet", r);
    await p.keyboard.press("Enter");
    ok("and points at the line", await has(p, ".is-found"));
    await find("water critical");
    await p.keyboard.press("Enter");
    ok("answers a typed question", (await state(p)).only === "critical");
    await ctx.grantPermissions(["geolocation", "clipboard-read", "clipboard-write"]);
    await ctx.setGeolocation({ latitude: 14.112, longitude: 122.955 });
    await p.click("#btn-locate");
    await p.waitForFunction(() => window.__app.state.sel, null, { timeout: 5000 });
    ok("finds the reader's barangay", (await state(p)).mun === "daet");
    await p.click('[data-act="share"]');
    await p.waitForTimeout(200);
    ok("copies this view's link", (await p.evaluate(() => navigator.clipboard.readText())) === p.url());
    await ctx.setGeolocation({ latitude: 14.6, longitude: 121 });
    await p.click("#btn-locate");
    ok("says so outside the province", await p.waitForFunction(() => /outside Camarines Norte/.test(document.querySelector("#toast").textContent), null, { timeout: 5000 }).then(() => true, () => false));
  },
  async sheets() {
    const { page: p } = await open(DESK);
    await p.keyboard.press("t");
    await p.click('[data-level="bgy"]');
    await p.fill("#ledger-find", "sta cruz");
    const rows = await p.evaluate(() => [...document.querySelectorAll("#table-body tbody tr")].filter((r) => !r.hidden).map((r) => r.cells[0].textContent));
    ok("the table filters by name", rows.length > 0 && rows.every((x) => x.includes("Santa Cruz")), rows);
    await p.keyboard.press("Escape");
    await p.keyboard.press("Escape");
    await p.keyboard.press("?");
    ok("? opens help straight after another sheet", await has(p, "#help"));
    await p.keyboard.press("Escape");
    await p.keyboard.press("f");
    ok("full map", await p.evaluate(() => getComputedStyle(document.querySelector("#panel")).visibility === "hidden"));
    await p.keyboard.press("Escape");
    ok("and back", !(await p.evaluate(() => document.documentElement.classList.contains("is-full"))));
    await p.keyboard.press("p");
    await p.click('#story-progress [data-k="4"]');
    ok("a briefing chapter opens from its segment", (await state(p)).hash === "#/briefing/5");
  },
  async phone() {
    const { page: p } = await open(devices["iPhone 13"], "#/labo?m=farmers");
    const fits = () => p.evaluate(() => [...document.querySelectorAll("#app button, #app select, #app input")].filter((e) => e.offsetParent && getComputedStyle(e).visibility !== "hidden" && !e.closest("#rail, .pnav, .legend__cats, .modal__body")).map((e) => [e.outerHTML.slice(0, 70), e.getBoundingClientRect()]).filter(([, r]) => r.width && (r.right > innerWidth + 1 || r.left < -1)).map(([h]) => h));
    ok("nothing runs off the screen", (await fits()).length === 0, await fits());
    await p.tap('[data-act="compare"]');
    ok("the comparison fits", await p.evaluate(() => { const b = document.querySelector("#compare-body"); return b.scrollWidth <= b.clientWidth + 1; }));
    await p.tap("#compare [data-close]");
    await p.tap('.pnav [data-go="Requests"]');
    await p.waitForTimeout(700);
    ok("a section tab raises the sheet", await p.evaluate(() => document.documentElement.classList.contains("is-sheet-full")));
  },
  async noWebGL() {
    const { page: p } = await open(DESK, "#/?m=farmers", [() => { HTMLCanvasElement.prototype.getContext = () => null; }]);
    ok("without WebGL the flat map stands in", await has(p, "svg.flatmap"));
    const all = await p.locator(".fm-dot").count();
    await p.click('#legend [data-only="4"]');
    ok("and the key still isolates", all === 12 && (await p.locator(".fm-dot").count()) === 3, all);
  },
};
await Promise.all(Object.entries(groups).map(([name, run]) => run().catch((e) => ok(name, false, e.message.slice(0, 300)))));
await browser.close();
console.log(failed ? `${failed} failure(s)` : "all interaction checks passed");
process.exit(failed ? 1 : 0);

import "./fonts.css";
import "./style.css";
import "./explore.css";
import { loadAll, METRIC, METRICS, WATER, munValue, fmt, DEFAULT_METRIC, ranked, scaleFor, placesIn, placeAt } from "./data.js";
import { createUI } from "./ui.js";
import { createStory } from "./story.js";

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const phone = () => innerWidth <= 760;

// The map needs WebGL. Without it the report still works (totals, ranking, dossier, table);
// with it, the map code (MapLibre, the largest chunk) downloads in parallel with the data.
const webgl = (() => {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch { return false; }
})();
const mapModule = webgl ? import("./map.js") : null;

// ------------------------------------------------------------------ loader
// Progress is real: bytes of every file against the build manifest (85%), the type (5%) and the
// map's first complete frame (10%). The coastline is drawn in step with it, exactly where the map
// will place it, so when the sheet lifts the line simply stays. The full intro plays once per
// session; repeat visits, deep links and reduced motion get a quick hand-off, and any key or
// click skips it.
const intro = document.getElementById("intro");
const pctEl = document.getElementById("intro-pct");
const stepEl = document.getElementById("intro-step");
const liveEl = document.getElementById("intro-live");
const svg = document.getElementById("intro-trace");
const parts = { data: 0, fonts: 0, map: webgl ? 0 : 1 };
const target = () => parts.data * 0.85 + parts.fonts * 0.05 + parts.map * 0.1;
const STEPS = [
  [0, "Opening the situation report"],
  [0.12, "Tracing the coastline"],
  [0.4, "Reading 12 municipalities"],
  [0.62, "Reading 280 barangay rows"],
  [0.86, "Setting the type"],
  [0.93, "Drawing the map"],
];
let quick = reduceMotion || sessionStorage.getItem("tagtuyot:intro") === "seen" || /^#\/[a-z]/.test(location.hash);
if (quick) intro.classList.add("is-quick");
let shown = 0, traced = [], head = null, failed = false, lastStep = "";
function drawProgress() {
  const t = target();
  shown = quick ? t : Math.min(t, shown + Math.max(0.002, (t - shown) * 0.09));
  if (!failed) {
    pctEl.textContent = String(Math.floor(shown * 100));
    const step = STEPS.filter(([at]) => shown >= at).pop()[1];
    if (step !== lastStep) { lastStep = step; stepEl.textContent = step; liveEl.textContent = step; } // announced per step, not per frame
  }
  for (const p of traced) p.el.style.strokeDashoffset = String(p.len * (1 - shown));
  if (head && traced[0]) {
    const pt = traced[0].el.getPointAtLength(traced[0].len * shown);
    head.setAttribute("cx", pt.x);
    head.setAttribute("cy", pt.y);
    head.setAttribute("r", shown >= 1 ? 0 : 3.5);
  }
  if (shown < 1) requestAnimationFrame(drawProgress);
}
requestAnimationFrame(drawProgress);
const until = (fn) => new Promise((r) => { const k = () => (fn() ? r() : requestAnimationFrame(k)); k(); });
function skipIntro() {
  if (quick) return;
  quick = true;
  intro.classList.add("is-quick");
}
document.getElementById("intro-skip").addEventListener("click", skipIntro);
intro.addEventListener("click", skipIntro);

Promise.race([
  Promise.all([
    document.fonts.load('560 100px "Fraunces Variable"'),
    document.fonts.load('italic 400 100px "Fraunces Variable"'),
    document.fonts.load('700 80px "Archivo Variable"'),
    document.fonts.load('11px "IBM Plex Mono"'),
  ]),
  sleep(2500),
]).then(() => { parts.fonts = 1; intro.classList.add("has-fonts"); knockout(); setTimeout(knockout, 1300); }); // the title settles after its entrance

let base = null, mapFailed = !webgl;
function makeMap(provinceLines) {
  if (base || mapFailed) return;
  return mapModule.then(({ createMap }) => {
    if (base) return;
    try {
      base = createMap(document.getElementById("map"), { provinceLines, flat: phone() });
      base.map.on("error", (e) => console.warn("map:", e?.error?.message ?? e));
      base.loaded.then(traceOutline);
    } catch (err) {
      console.warn("The map could not start:", err);
      mapFailed = true;
      parts.map = 1;
    }
  });
}
function traceOutline() {
  if (!base) return;
  base.map.jumpTo(base.startCam());
  svg.innerHTML = "";
  traced = base.outlinePaths().map((d) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", "path");
    el.setAttribute("d", d);
    svg.appendChild(el);
    const len = el.getTotalLength();
    el.style.strokeDasharray = String(len);
    el.style.strokeDashoffset = String(len * (1 - shown));
    return { el, len };
  }).sort((a, b) => b.len - a.len);
  head = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  head.setAttribute("class", "head");
  svg.appendChild(head);
  knockout();
}
// The trace never strikes through the type: like a map's lettering, every line of copy is
// knocked out of the coastline with a soft-edged mask, so the line pauses under the words.
function knockout() {
  const ns = "http://www.w3.org/2000/svg";
  const box = svg.getBoundingClientRect();
  const rects = [...intro.querySelectorAll(".intro__kicker, .intro__title span, .intro__sub, .intro__meter > span, .intro__gloss, .intro__skip")]
    .map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height);
  svg.querySelector("#ko")?.remove();
  const defs = document.createElementNS(ns, "defs");
  defs.id = "ko";
  defs.innerHTML = `<filter id="ko-blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="4"/></filter>
    <mask id="ko-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="${box.width}" height="${box.height}"><rect width="${box.width}" height="${box.height}" fill="#fff"/>
    <g filter="url(#ko-blur)">${rects.map((r) => `<rect x="${(r.left - box.left - 8).toFixed(1)}" y="${(r.top - box.top - 4).toFixed(1)}" width="${(r.width + 16).toFixed(1)}" height="${(r.height + 8).toFixed(1)}" rx="6"/>`).join("")}</g></mask>`;
  svg.prepend(defs);
  for (const p of svg.querySelectorAll("path, circle")) p.setAttribute("mask", "url(#ko-mask)");
}
const onLoadResize = () => traceOutline();
addEventListener("resize", onLoadResize);

let model;
let provinceLinesJson = null;
try {
  model = await loadAll({
    onProgress: (f) => (parts.data = f),
    onFile: (key, json) => { if (key === "provinceLines") { provinceLinesJson = json; makeMap(json); } },
  });
  if (webgl && !mapFailed) {
    await makeMap(provinceLinesJson);
    if (base) await Promise.race([base.loaded, sleep(15000).then(() => { throw new Error("map timed out"); })]).catch((err) => { console.warn(err); mapFailed = true; });
  }
} catch (err) {
  failed = true;
  stepEl.textContent = "The report could not be loaded. Check your connection, then reload the page.";
  liveEl.textContent = stepEl.textContent;
  intro.classList.add("is-failed");
  throw err;
}

// margin notes: the facts a number alone does not say, pinned to their municipality on the map
{
  const jp = model.byId.get("jose-panganiban");
  const cap = model.byId.get("capalonga");
  model.notes = [];
  if (jp && /full bed capacity/i.test(jp.issues?.health?.value ?? "")) model.notes.push({ mun: jp.id, text: `Both hospitals at full bed capacity; ${fmt.int(jp.metrics.cases)} illness cases.`, metrics: ["cases", "farmers", "individuals", "families", "needs"] });
  if (cap?.metrics.needsAmount) model.notes.push({ mun: cap.id, text: `The only costed request: ${fmt.pesoShort(cap.metrics.needsAmount)}, from cloud seeding to water trucks.`, metrics: ["farmers", "individuals", "families", "needs", "value"] });
}

// ------------------------------------------------------------------ app state
// The app object is the single place state changes go through.
const app = {
  state: { metric: DEFAULT_METRIC, sel: null, selBgy: null, scope: "local", only: null, flat: phone() },
  map: null,
  ui: null,
  story: null,
  setMetric(id, { silent = false } = {}) {
    if (!METRIC[id]) return;
    app.state.metric = id;
    app.state.only = null;
    app.map.setMetric(id);
    app.ui.setMetric(id);
    app.ui.renderPanel();
    if (!silent) { writeHash(); app.ui.announce(`Mapping ${METRIC[id].short.toLowerCase()}.`); }
  },
  setScope(scope, { silent = false } = {}) {
    app.state.scope = scope;
    app.state.only = null;
    app.map.setScope(scope);
    app.ui.refreshLegend();
    if (silent) return;
    writeHash();
    app.ui.announce(scope === "province" ? "Barangays drawn on one scale for the whole province." : `Barangays drawn on ${app.state.sel?.name ?? "the municipality"}’s own scale.`);
  },
  // keep one class of the key on the map and set the others aside; null shows everything again
  setOnly(key, { silent = false } = {}) {
    app.state.only = key;
    app.map.setOnly(key);
    app.ui.refreshOnly();
    if (silent) return;
    writeHash();
    const s = app.state, { hits, pool } = placesIn(model, s.metric, s.sel, s.scope, key);
    app.ui.announce(key == null ? "Showing every place." : `Showing ${hits.length} of ${pool.length}: ${hits.slice(0, 12).map((p) => p.name).join(", ")}.`);
  },
  // a question's answer: the province, on one measure, with one class isolated
  show({ metric, only = null }) {
    if (app.state.sel) app.selectMun(null);
    app.setMetric(metric);
    if (only != null) app.setOnly(only);
  },
  // walk the ranking as it is drawn
  step(d) {
    const list = ranked(model, app.state.metric), i = app.state.sel ? list.indexOf(app.state.sel) : d > 0 ? -1 : 0;
    app.selectMun(list[(i + d + list.length) % list.length]);
  },
  async share() {
    const link = location.href;
    // a phone has its own share sheet; everywhere else the link goes to the clipboard
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try { return await navigator.share({ title: document.title, url: link }); } catch (err) { if (err.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(link); toast("Link copied. It opens on exactly this view."); }
    catch { toast(`This browser will not copy for you. The link: ${link}`); }
  },
  // The position is read once, matched to a barangay here in the browser, and never sent anywhere.
  locate() {
    const btn = document.getElementById("btn-locate");
    if (!navigator.geolocation) return toast("This browser cannot give a position. Search for your barangay instead.");
    btn.classList.add("is-busy");
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      btn.classList.remove("is-busy");
      const ll = [coords.longitude, coords.latitude], at = placeAt(model, ll);
      if (!at.mun) return toast("You seem to be outside Camarines Norte, so there is nothing to show for your position.");
      app.map.setHere(ll);
      if (at.bgy) app.selectBgy(at.bgy); else app.selectMun(at.mun);
      toast(`You are in ${at.name ? `${at.name}, ` : ""}${at.mun.name}.${at.name && !at.bgy ? " The sheet does not list this barangay." : ""}`);
    }, (err) => {
      btn.classList.remove("is-busy");
      toast(err.code === 1 ? "Your position was not shared. Search for your barangay instead." : "Your position could not be read. Search for your barangay instead.");
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  },
  // the map alone, with its key: for reading it closely or putting it on a screen in a meeting
  setFull(on) {
    document.documentElement.classList.toggle("is-full", on);
    const b = document.getElementById("btn-full");
    b.setAttribute("aria-pressed", String(on));
    app.ui.refreshLegend();
    setTimeout(() => app.map.resize(), 60);
    app.ui.announce(on ? "Full map. Press Escape to bring the panels back." : "Panels shown.");
  },
  setFlat(flat) {
    app.state.flat = flat;
    app.map.setFlat(flat);
    app.ui.refreshLegend();
    document.getElementById("btn-flat").setAttribute("aria-pressed", String(flat));
    document.getElementById("btn-3d").setAttribute("aria-pressed", String(!flat));
  },
  selectMun(m, { fly = true, silent = false } = {}) {
    if (app.state.sel === m && !app.state.selBgy) { if (m && fly) app.map.flyToMun(m); return; }
    app.state.sel = m;
    app.state.selBgy = null;
    app.state.only = null;
    if (m) dropHint();
    app.ui.hideTip();
    app.map.hoverBgy(null);
    app.map.select(m, { fly });
    app.ui.refreshSelection();
    if (!silent) {
      writeHash({ push: true });
      if (m) {
        const v = munValue(m, app.state.metric), mt = METRIC[app.state.metric];
        app.ui.announce(`${m.name} opened. ${mt.categorical ? `Water sources: ${WATER[m.waterKey].label}` : `${mt.label}: ${v == null ? "not reported" : mt.fmt(v)}`}.`);
      } else app.ui.announce("Province overview.");
    }
  },
  selectBgy(b, { fly = true, silent = false } = {}) {
    if (!b) return;
    dropHint();
    if (app.state.sel !== b.mun) {
      app.state.sel = b.mun;
      app.state.only = null;
      app.map.select(b.mun, { fly: false });
      app.ui.refreshSelection();
    }
    app.state.selBgy = b;
    app.map.selectBgy(b, { fly });
    app.ui.scrollToBgy(b);
    if (!silent) { writeHash({ push: true }); app.ui.announce(`Barangay ${b.name}, ${b.mun.name}, shown on the map.`); }
  },
  clearBgy() {
    app.state.selBgy = null;
    app.map.selectBgy(null);
    app.ui.renderPanel();
    writeHash({ push: true });
    app.map.flyToMun(app.state.sel);
  },
};

const handlers = {
  fail(kind) {
    const btn = document.getElementById(kind === "sat" ? "btn-sat" : "btn-terrain");
    btn.setAttribute("aria-pressed", "false");
    toast(kind === "sat" ? "Satellite imagery could not load (the image server did not answer). It has been switched off." : "Relief shading could not load (the elevation server did not answer). It has been switched off.");
  },
  hover: (hit, ev) => { app.ui.showTip(hit, ev); app.ui.markHover(hit.mun ?? null); },
  view: () => app.ui?.drawSizeKey(),
  click: (hit) => {
    if (hit.bgy) {
      const b = model.bgyByPsgc.get(hit.bgy);
      if (b) return app.selectBgy(b, { fly: false });
    }
    if (hit.mun) {
      const m = model.byPsgc.get(hit.mun);
      if (app.state.sel !== m || app.state.selBgy) app.selectMun(m);
    } else if (app.state.sel) app.selectMun(null);
  },
};
if (base && !mapFailed) app.map = base.attach(model, handlers);
else {
  // no WebGL: the same map, drawn flat in SVG (see flatmap.js); anything it lacks is a no-op
  const { createFlatMap } = await import("./flatmap.js");
  const flat = createFlatMap(document.getElementById("map"), model, handlers);
  app.map = new Proxy(flat, { get: (t, k) => (k in t ? t[k] : () => {}) });
  app.state.flat = true; // the key must describe circles, not columns
  document.body.classList.add("no-map");
  document.getElementById("nomap").hidden = false;
}
app.ui = createUI(model, app);
if (/[?&]debug/.test(location.search)) window.__app = app;
app.story = createStory(model, app);
app.setFlat(app.state.flat);

// ------------------------------------------------------------------ URL state: #/labo?m=area&b=501606012
// Opening a place adds a history entry (Back returns to where you were); changing the measure does not.
// An address that names a place always names its measure too, so a shared link shows what its
// sender saw even if the atlas later opens on another measure; the scale is kept when it is not
// the default. An address without a measure (older links, the bare home page) keeps the one in force.
function hashFor(s) {
  const q = new URLSearchParams();
  if (s.metric !== DEFAULT_METRIC || s.sel) q.set("m", s.metric);
  if (s.selBgy?.psgc) q.set("b", s.selBgy.psgc);
  if (s.sel && s.scope === "province") q.set("s", "province");
  if (s.only != null) q.set("k", s.only);
  return `#/${s.sel ? s.sel.id : ""}${q.toString() ? "?" + q : ""}`;
}
// the tab and the history list name what is on screen
const BASE_TITLE = "Tagtuyot · El Niño 2026 in Camarines Norte";
function updateTitle() {
  if (app.story?.active) return; // the briefing titles its own chapters
  const s = app.state, mt = METRIC[s.metric];
  document.title = s.sel ? `${s.selBgy ? `${s.selBgy.name}, ` : ""}${s.sel.name} · ${mt.label} · Tagtuyot` : s.metric !== DEFAULT_METRIC ? `${mt.label} · ${BASE_TITLE}` : BASE_TITLE;
}
function writeHash({ push = false } = {}) {
  updateTitle();
  const h = hashFor(app.state);
  const url = h === "#/" ? location.pathname + location.search : h;
  if ((location.hash || "#/") === h) return;
  if (push) history.pushState(null, "", url); else history.replaceState(null, "", url);
}
function readHash() {
  const [path, qs] = location.hash.replace(/^#\/?/, "").split("?");
  const q = new URLSearchParams(qs ?? "");
  const bgy = q.get("b") ? model.bgyByPsgc.get(+q.get("b")) ?? null : null;
  return { mun: bgy?.mun ?? model.byId.get(decodeURIComponent(path ?? "")) ?? null, metric: METRIC[q.get("m")] ? q.get("m") : null, bgy, scope: q.get("s") === "province" ? "province" : "local", only: q.get("k") };
}
function applyHash() {
  // only app addresses (#/…) change the view; in-page anchors such as the skip link do not
  if (location.hash && !location.hash.startsWith("#/")) return;
  const bm = location.hash.match(/^#\/briefing(?:\/(\d+))?\/?$/);
  if (bm) return app.story.start(Math.max(0, (+bm[1] || 1) - 1), { fromUrl: true });
  if (app.story.active) app.story.stop({ fromUrl: true });
  const cm = location.hash.match(/^#\/compare(?:\/([a-z,-]*))?$/);
  if (cm) return app.ui.compare.open((cm[1] ?? "").split(",").filter(Boolean), { fromUrl: true });
  if (app.ui.compare.isOpen) app.ui.compare.closeQuietly();
  const h = readHash();
  if (h.metric && h.metric !== app.state.metric) app.setMetric(h.metric, { silent: true });
  if (h.scope !== app.state.scope && (h.mun || h.bgy)) app.setScope(h.scope, { silent: true });
  if (h.bgy) { if (h.bgy !== app.state.selBgy) app.selectBgy(h.bgy, { silent: true }); }
  else if (h.mun !== app.state.sel || app.state.selBgy) {
    if (app.state.selBgy && h.mun === app.state.sel) { app.state.selBgy = null; app.map.selectBgy(null); app.ui.renderPanel(); app.map.flyToMun(h.mun); }
    else app.selectMun(h.mun, { silent: true });
  }
  // an isolated class is only kept if the measure in force has it
  const only = h.only && placesIn(model, app.state.metric, app.state.sel, app.state.scope, null).pool.length && isBucket(h.only) ? h.only : null;
  if (only !== app.state.only) app.setOnly(only, { silent: true });
  // an address that names nothing in the sheet is rewritten to what is actually shown
  if (location.hash && location.hash !== "#/" && hashFor(app.state) !== location.hash) history.replaceState(null, "", hashFor(app.state) === "#/" ? location.pathname : hashFor(app.state));
  updateTitle();
}
const isBucket = (k) => (METRIC[app.state.metric].categorical ? ["critical", "below", "normal", "na"] : ["0", "1", "2", "3", "4", "zero", "na", ...(scaleFor(model, app.state.metric, app.state.sel).level === "mun" ? ["flag"] : [])]).includes(k);
app.writeHash = () => writeHash();

// a short notice for things that went wrong outside the reader's control
function toast(text) {
  let t = document.getElementById("toast");
  if (!t) { t = Object.assign(document.createElement("p"), { id: "toast", className: "toast" }); t.setAttribute("role", "status"); document.getElementById("app").appendChild(t); }
  t.textContent = text;
  t.classList.add("is-on");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove("is-on"), 6000);
}

// One tip, once, for a reader with a mouse who has not opened anything yet.
const hint = document.getElementById("hint");
const seen = { get: () => { try { return localStorage.getItem("tagtuyot:hint"); } catch { return "1"; } }, set: () => { try { localStorage.setItem("tagtuyot:hint", "1"); } catch { /* private mode: the tip simply returns */ } } };
function dropHint() { if (hint.hidden) return; hint.hidden = true; seen.set(); app.map.relabel?.(); }
document.getElementById("hint-x").addEventListener("click", dropHint);

// The skip link moves focus to the dossier's title; it must not touch the address (which holds
// the reader's place) the way a plain in-page anchor would.
document.querySelector(".skip").addEventListener("click", (e) => {
  e.preventDefault();
  app.ui.openDrawer({ focus: false });
  const t = document.getElementById("panel-title") ?? document.getElementById("panel-body");
  t.focus();
  t.scrollIntoView({ block: "nearest" });
});

// ------------------------------------------------------------------ boot
const initial = readHash();
if (initial.metric) app.state.metric = initial.metric;
app.ui.setMetric(app.state.metric);
app.ui.renderPanel();
app.map.setMetric(app.state.metric);
const play = await app.map.reveal();
parts.map = 1;
await until(() => shown >= 1 && (parts.fonts === 1 || quick));
removeEventListener("resize", onLoadResize);
if (!quick) await sleep(300);

// hand-off: the loader's sun lands in the masthead and becomes the mark; the wordmark is
// revealed only once it has landed, so the sun never crosses the type
const sun = document.getElementById("intro-sun");
const markSun = document.getElementById("mark-sun");
const from = sun.getBoundingClientRect(), to = markSun.getBoundingClientRect();
markSun.style.visibility = "hidden";
sun.style.transition = quick ? "transform 0.6s cubic-bezier(0.65, 0, 0.35, 1), opacity 0.6s" : "transform 1.15s cubic-bezier(0.65, 0, 0.35, 1)";
sun.style.transform = `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width})`;
document.body.classList.add("is-ready");
intro.classList.add("is-leaving");
const landed = sleep(reduceMotion ? 0 : quick ? 620 : 1180).then(() => {
  markSun.style.visibility = "";
  sun.style.visibility = "hidden";
  document.body.classList.add("is-landed");
});
await play({ quick });
await landed;
intro.classList.add("is-done");
sessionStorage.setItem("tagtuyot:intro", "seen");
if (initial.bgy) app.selectBgy(initial.bgy, { silent: true });
else if (initial.mun) app.selectMun(initial.mun, { silent: true });
applyHash();
addEventListener("popstate", applyHash);
addEventListener("hashchange", applyHash);

// ------------------------------------------------------------------ controls
document.getElementById("btn-flat").addEventListener("click", () => app.setFlat(true));
document.getElementById("btn-3d").addEventListener("click", () => app.setFlat(false));
const toggle = (id, fn) => {
  const b = document.getElementById(id);
  b.addEventListener("click", () => {
    const on = b.getAttribute("aria-pressed") !== "true";
    b.setAttribute("aria-pressed", String(on));
    fn(on);
  });
};
document.getElementById("btn-in").addEventListener("click", () => app.map.zoomBy(0.8));
document.getElementById("btn-out").addEventListener("click", () => app.map.zoomBy(-0.8));
document.getElementById("btn-locate").addEventListener("click", () => app.locate());
document.getElementById("btn-full").addEventListener("click", () => app.setFull(!document.documentElement.classList.contains("is-full")));
if (webgl && !mapFailed && !app.state.sel && !app.story.active && !seen.get() && matchMedia("(hover: hover) and (min-width: 1181px)").matches) hint.hidden = false;
toggle("btn-terrain", (on) => app.map.setRelief(on));
toggle("btn-sat", (on) => app.map.setSat(on));
document.getElementById("btn-reset").addEventListener("click", () => (app.state.sel ? app.selectMun(null) : app.map.flyOverview()));
document.querySelector(".mark").addEventListener("click", (e) => {
  e.preventDefault();
  if (app.story.active) app.story.stop();
  else if (app.state.sel) app.selectMun(null);
  else app.map.flyOverview();
});

// ------------------------------------------------------------------ keyboard
addEventListener("keydown", (e) => {
  if (!intro.classList.contains("is-done")) {
    if (["Escape", "Enter", " "].includes(e.key)) { e.preventDefault(); skipIntro(); }
    return;
  }
  // open dialogs own the keyboard (they handle Tab and Escape themselves)
  if (app.ui.dialogOpen) return;
  if (e.target.closest("input, textarea, select")) return;
  if (e.metaKey || e.ctrlKey || e.altKey) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); app.ui.openPalette(); }
    return;
  }
  if (e.key === "/") { e.preventDefault(); app.ui.openPalette(); return; }
  if (e.key === "Escape") {
    if (app.ui.drawerOpen) return app.ui.closeDrawer();
    if (app.story.active) return app.story.stop();
    if (app.state.only != null) return app.setOnly(null);
    if (app.state.selBgy) return app.clearBgy();
    if (app.state.sel) return app.selectMun(null);
    if (document.documentElement.classList.contains("is-full")) return app.setFull(false);
    return app.map.flyOverview();
  }
  if (app.story.active) {
    if (e.key === "ArrowRight") app.story.next();
    if (e.key === "ArrowLeft") app.story.prev();
    if (e.key === " " && !e.target.closest("button")) { e.preventDefault(); app.story.togglePause(); }
    return;
  }
  const onControl = e.target.closest("button, a, .maplibregl-canvas");
  const mt = METRICS.find((m) => m.key === e.key);
  if (mt) return app.setMetric(mt.id);
  if (e.key.toLowerCase() === "p") return app.story.start();
  if (e.key.toLowerCase() === "t") return app.ui.openTable();
  if (e.key.toLowerCase() === "c") return app.ui.compare.open();
  if (e.key.toLowerCase() === "f") return document.getElementById("btn-full").click();
  if (e.key === "?") return app.ui.openHelp();
  if ((e.key === "+" || e.key === "=" || e.key === "-") && !e.target.closest(".maplibregl-canvas")) return app.map.zoomBy(e.key === "-" ? -0.8 : 0.8);
  if (!onControl && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
    app.step(e.key === "ArrowRight" ? 1 : -1);
  }
});

// keep the subject framed when the window changes size (rotation, split screen, devtools)
let rz;
addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => app.map.resize(), 140); });

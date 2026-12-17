import "@fontsource-variable/fraunces/full.css";
import "@fontsource-variable/fraunces/full-italic.css";
import "@fontsource-variable/archivo/wdth.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./style.css";
import { loadAll, METRIC, METRICS } from "./data.js";
import { createMap } from "./map.js";
import { createUI } from "./ui.js";
import { createStory } from "./story.js";

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ loader
// Progress is real: bytes of every file against the build manifest (85%), the type (5%) and the
// map's first complete frame (10%). The coastline is drawn in step with it, exactly where the map
// will place it, so when the sheet lifts the line simply stays.
const intro = document.getElementById("intro");
const pctEl = document.getElementById("intro-pct");
const stepEl = document.getElementById("intro-step");
const svg = document.getElementById("intro-trace");
const parts = { data: 0, fonts: 0, map: 0 };
const target = () => parts.data * 0.85 + parts.fonts * 0.05 + parts.map * 0.1;
const STEPS = [
  [0, "Opening the situation report"],
  [0.12, "Tracing the coastline"],
  [0.4, "Reading 12 municipalities"],
  [0.62, "Reading 280 barangay rows"],
  [0.86, "Setting the type"],
  [0.93, "Raising the model"],
];
let shown = 0, traced = [], head = null, failed = false;
function drawProgress() {
  const t = target();
  shown = reduceMotion ? t : Math.min(t, shown + Math.max(0.002, (t - shown) * 0.09));
  if (!failed) {
    pctEl.textContent = String(Math.floor(shown * 100));
    stepEl.textContent = STEPS.filter(([at]) => shown >= at).pop()[1];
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

Promise.race([
  Promise.all([
    document.fonts.load('560 100px "Fraunces Variable"'),
    document.fonts.load('italic 400 100px "Fraunces Variable"'),
    document.fonts.load('700 80px "Archivo Variable"'),
    document.fonts.load('11px "IBM Plex Mono"'),
  ]),
  sleep(2500),
]).then(() => { parts.fonts = 1; intro.classList.add("has-fonts"); });

let base = null;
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
}
const onLoadResize = () => traceOutline();
addEventListener("resize", onLoadResize);

let model;
try {
  model = await loadAll({
    onProgress: (f) => (parts.data = f),
    onFile: (key, json) => {
      if (key !== "provinceLines") return;
      base = createMap(document.getElementById("map"), { provinceLines: json });
      base.loaded.then(traceOutline);
    },
  });
  await base.loaded;
} catch (err) {
  failed = true;
  stepEl.textContent = "The report could not be loaded. Check the connection and reload the page.";
  throw err;
}

// The app object is the single place state changes go through.
const app = {
  state: { metric: "farmers", sel: null, selBgy: null },
  map: null,
  ui: null,
  story: null,
  setMetric(id, { silent = false } = {}) {
    if (!METRIC[id]) return;
    app.state.metric = id;
    app.map.setMetric(id);
    app.ui.setMetric(id);
    app.ui.renderPanel();
    if (!silent) writeHash();
  },
  selectMun(m, { fly = true, silent = false } = {}) {
    if (app.state.sel === m && !app.state.selBgy) { if (m && fly) app.map.flyToMun(m); return; }
    app.state.sel = m;
    app.state.selBgy = null;
    app.ui.hideTip();
    app.map.hoverBgy(null);
    app.map.select(m, { fly });
    app.ui.refreshSelection();
    if (!silent) writeHash();
  },
  selectBgy(b, { fly = true } = {}) {
    if (!b) return;
    if (app.state.sel !== b.mun) {
      app.state.sel = b.mun;
      app.map.select(b.mun, { fly: false });
      app.ui.refreshSelection();
    }
    app.state.selBgy = b;
    app.map.selectBgy(b, { fly });
    app.ui.scrollToBgy(b);
    writeHash();
  },
};

app.map = base.attach(model, {
  hover: (hit, ev) => app.ui.showTip(hit, ev),
  click: (hit) => {
    if (hit.bgy) {
      const b = model.bgyByPsgc.get(hit.bgy);
      if (b) return app.selectBgy(b, { fly: false });
    }
    if (hit.mun) {
      const m = model.byPsgc.get(hit.mun);
      if (app.state.sel !== m) app.selectMun(m);
    } else if (app.state.sel) app.selectMun(null);
  },
});
app.ui = createUI(model, app);
app.story = createStory(model, app);

// ------------------------------------------------------------------ URL state: #/labo?m=area&b=501606012
function writeHash() {
  const s = app.state;
  const q = new URLSearchParams();
  if (s.metric !== "farmers") q.set("m", s.metric);
  if (s.selBgy?.psgc) q.set("b", s.selBgy.psgc);
  const h = `#/${s.sel ? s.sel.id : ""}${q.toString() ? "?" + q : ""}`;
  if (location.hash !== h) history.replaceState(null, "", h === "#/" ? location.pathname + location.search : h);
}
function readHash() {
  const [path, qs] = location.hash.replace(/^#\/?/, "").split("?");
  const q = new URLSearchParams(qs ?? "");
  return { mun: model.byId.get(path) ?? null, metric: q.get("m"), bgy: q.get("b") ? model.bgyByPsgc.get(+q.get("b")) : null };
}

// ------------------------------------------------------------------ boot
app.ui.setMetric(app.state.metric);
app.ui.renderPanel();
const initial = readHash();
if (initial.metric && METRIC[initial.metric]) { app.state.metric = initial.metric; app.ui.setMetric(initial.metric); }
app.map.setMetric(app.state.metric);
const play = await app.map.reveal();
parts.map = 1;
await until(() => shown >= 1 && parts.fonts === 1);
removeEventListener("resize", onLoadResize);
if (!reduceMotion) await sleep(350);

// hand-off: the loader's sun lands in the masthead and becomes the mark
const sun = document.getElementById("intro-sun");
const markSun = document.getElementById("mark-sun");
const from = sun.getBoundingClientRect(), to = markSun.getBoundingClientRect();
markSun.style.visibility = "hidden";
sun.style.transition = reduceMotion ? "none" : "transform 1.25s cubic-bezier(0.65, 0, 0.35, 1)";
sun.style.transform = `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width})`;
document.body.classList.add("is-ready");
intro.classList.add("is-leaving");
const landed = sleep(reduceMotion ? 0 : 1300).then(() => { markSun.style.visibility = ""; sun.style.visibility = "hidden"; });
setTimeout(() => app.ui.countUp(), reduceMotion ? 0 : 500);
await play();
await landed;
intro.classList.add("is-done");
if (initial.bgy) app.selectBgy(initial.bgy);
else if (initial.mun) app.selectMun(initial.mun);
window.addEventListener("hashchange", () => {
  const h = readHash();
  if (h.metric && h.metric !== app.state.metric) app.setMetric(h.metric, { silent: true });
  if (h.bgy) app.selectBgy(h.bgy);
  else if (h.mun !== app.state.sel) app.selectMun(h.mun, { silent: true });
});

// ------------------------------------------------------------------ controls
const btn2d = document.getElementById("btn-2d");
btn2d.addEventListener("click", () => {
  const flat = !app.map.state.flat;
  app.map.setFlat(flat);
  btn2d.textContent = flat ? "2D" : "3D";
});
const toggle = (id, fn) => {
  const b = document.getElementById(id);
  b.addEventListener("click", () => {
    const on = !b.classList.contains("is-on");
    b.classList.toggle("is-on", on);
    b.setAttribute("aria-pressed", String(on));
    fn(on);
  });
};
toggle("btn-terrain", (on) => app.map.setRelief(on));
toggle("btn-sat", (on) => app.map.setSat(on));
document.getElementById("btn-reset").addEventListener("click", () => (app.state.sel ? app.selectMun(null) : app.map.flyOverview()));
document.querySelector(".mark").addEventListener("click", (e) => { e.preventDefault(); if (app.story.active) app.story.stop(); else if (app.state.sel) app.selectMun(null); else app.map.flyOverview(); });

// ------------------------------------------------------------------ keyboard
addEventListener("keydown", (e) => {
  if (e.target.closest("input, textarea")) return;
  if (e.metaKey || e.ctrlKey) {
    if (e.key.toLowerCase() === "k") { e.preventDefault(); app.ui.openPalette(); }
    return;
  }
  if (e.key === "/") { e.preventDefault(); app.ui.openPalette(); return; }
  if (e.key === "Escape") {
    if (app.ui.paletteOpen) return app.ui.closePalette();
    if (app.ui.tableOpen) return app.ui.closeTable();
    if (app.story.active) return app.story.stop();
    if (app.state.selBgy) { app.map.selectBgy(null); app.state.selBgy = null; app.ui.renderPanel(); writeHash(); return app.map.flyToMun(app.state.sel); }
    if (app.state.sel) return app.selectMun(null);
    return app.map.flyOverview();
  }
  if (app.story.active) {
    if (e.key === "ArrowRight") app.story.next();
    if (e.key === "ArrowLeft") app.story.prev();
    if (e.key === " ") { e.preventDefault(); app.story.togglePause(); }
    return;
  }
  const mt = METRICS.find((m) => m.key === e.key);
  if (mt) return app.setMetric(mt.id);
  if (e.key.toLowerCase() === "p") app.story.start();
  if (e.key.toLowerCase() === "t") app.ui.openTable();
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
    const list = model.muns;
    const i = app.state.sel ? list.indexOf(app.state.sel) : -1;
    const n = (i + (e.key === "ArrowRight" ? 1 : -1) + list.length) % list.length;
    app.selectMun(list[n]);
  }
});
addEventListener("resize", () => app.map.resize());

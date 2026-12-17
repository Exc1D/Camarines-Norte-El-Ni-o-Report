import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/jetbrains-mono";
import "./style.css";
import { loadAll, METRIC, METRICS } from "./data.js";
import { createMap } from "./map.js";
import { createUI } from "./ui.js";
import { createStory } from "./story.js";

const model = await loadAll();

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

app.map = createMap(document.getElementById("map"), model, {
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
await app.map.ready;
app.map.setMetric(app.state.metric);
document.getElementById("intro").classList.add("is-done");
const initial = readHash();
if (initial.metric) app.setMetric(initial.metric, { silent: true });
setTimeout(() => app.ui.countUp(), 900);
await app.map.intro();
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
const btnTerrain = document.getElementById("btn-terrain");
btnTerrain.classList.add("is-on");
btnTerrain.addEventListener("click", () => btnTerrain.classList.toggle("is-on", app.map.toggleLayer("hillshade")));
const btnSat = document.getElementById("btn-sat");
btnSat.addEventListener("click", () => btnSat.classList.toggle("is-on", app.map.toggleLayer("sat")));
document.getElementById("btn-reset").addEventListener("click", () => (app.state.sel ? app.selectMun(null) : app.map.flyOverview()));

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

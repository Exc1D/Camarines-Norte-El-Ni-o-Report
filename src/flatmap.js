// The map without WebGL. Some browsers, remote desktops and locked-down machines cannot draw the
// 3D map; rather than leave a hole, they get the same map drawn flat in SVG: the same coastline,
// the same proportional circles in the same five classes, the same water-status fill, the same
// labels (placed by the same engine) and the same clicks. Only the columns and the satellite and
// relief layers are missing.
import { RAMP, WATER, METRIC, NA_FILL, munValue, bgyValue, scaleFor, flagsFor, esc, inBucket, DEFAULT_METRIC } from "./data.js";
import { createLabels } from "./labels.js";
import { freePad, uiRects } from "./layout.js";

const NS = "http://www.w3.org/2000/svg";
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const K = Math.cos((14.1 * Math.PI) / 180); // equirectangular, true to scale at the province
// px radius of the largest circle (area carries the value), sized to the room the map has
let MAX_R = 30, MAX_R_BGY = 17;

const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent?.appendChild(n);
  return n;
};
const P = ([lon, lat]) => [lon * K, -lat];
function pathOf(geom) {
  const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.type === "MultiPolygon" ? geom.coordinates : [];
  let d = "";
  for (const poly of polys) for (const ring of poly) {
    ring.forEach((c, i) => { const [x, y] = P(c); d += `${i ? "L" : "M"}${x.toFixed(5)},${y.toFixed(5)}`; });
    d += "Z";
  }
  return d;
}

export function createFlatMap(container, model, { hover, click, view: onView }) {
  const state = { metric: DEFAULT_METRIC, sel: null, selBgy: null, scope: "local", only: null, flat: true, view: null };
  const svg = el("svg", { class: "flatmap", "aria-hidden": "true", preserveAspectRatio: "none" });
  container.appendChild(svg);
  const defs = el("defs", {}, svg);
  const hatch = el("pattern", { id: "fm-hatch", patternUnits: "userSpaceOnUse", width: 1, height: 1, patternTransform: "rotate(45)" }, defs);
  el("rect", { width: "100%", height: "100%", fill: NA_FILL }, hatch);
  const hatchLine = el("line", { x1: 0, y1: 0, x2: 0, y2: 1, stroke: "#b9ad97", "stroke-width": 0.3 }, hatch);

  const gLand = el("g", { class: "fm-land" }, svg);
  const gMun = el("g", { class: "fm-mun" }, svg);
  const gBgy = el("g", { class: "fm-bgy" }, svg);
  const gLines = el("g", { class: "fm-lines" }, svg);
  const gMarks = el("g", { class: "fm-marks" }, svg);

  for (const f of model.context.features) el("path", { d: pathOf(f.geometry), class: "fm-context" }, gLand);
  const munPath = new Map(), bgyPath = new Map();
  for (const f of model.mun.features) {
    const p = el("path", { d: pathOf(f.geometry), class: "fm-m" }, gMun);
    p.dataset.psgc = f.properties.psgc;
    munPath.set(f.properties.psgc, p);
  }
  const bgyFeatures = new Map();
  for (const f of model.bgy.features) {
    if (!bgyFeatures.has(f.properties.mun)) bgyFeatures.set(f.properties.mun, []);
    bgyFeatures.get(f.properties.mun).push(f);
  }
  const selLine = el("path", { class: "fm-sel" }, gLines);
  const hovLine = el("path", { class: "fm-hov" }, gLines);
  const munPoint = new Map(model.munPts.features.map((f) => [f.properties.psgc, f.geometry.coordinates]));
  const bgyPoint = new Map(model.bgyPts.features.map((f) => [f.properties.psgc, f.geometry.coordinates]));
  const bgyName = new Map(model.bgy.features.map((f) => [f.properties.psgc, f.properties.name]));
  const pb = model.muns.reduce((b, m) => [Math.min(b[0], m.bbox[0]), Math.min(b[1], m.bbox[1]), Math.max(b[2], m.bbox[2]), Math.max(b[3], m.bbox[3])], [Infinity, Infinity, -Infinity, -Infinity]);

  // ------------------------------------------------------------ camera: a tweened viewBox
  let vb = null, scale = 1, renderHooks = [];
  function boxFor(bb) {
    const W = container.clientWidth || innerWidth, H = container.clientHeight || innerHeight;
    const pad = freePad();
    const [x0, y1] = P([bb[0], bb[1]]), [x1, y0] = P([bb[2], bb[3]]);
    const bw = x1 - x0, bh = y1 - y0;
    const fw = Math.max(40, W - pad.left - pad.right), fh = Math.max(40, H - pad.top - pad.bottom);
    const s = Math.min(fw / bw, fh / bh);
    MAX_R = Math.max(13, Math.min(30, Math.min(fw, fh) * 0.07));
    MAX_R_BGY = MAX_R * 0.57;
    return [x0 - pad.left / s - (fw / s - bw) / 2, y0 - pad.top / s - (fh / s - bh) / 2, W / s, H / s, s];
  }
  function apply(b) {
    vb = b;
    scale = b[4];
    svg.setAttribute("viewBox", b.slice(0, 4).map((v) => v.toFixed(6)).join(" "));
    const u = 7 / scale;
    hatch.setAttribute("width", u); hatch.setAttribute("height", u);
    hatchLine.setAttribute("y2", u); hatchLine.setAttribute("stroke-width", 1.4 / scale);
    drawMarks();
    renderHooks.forEach((f) => f());
  }
  let anim = 0;
  function moveTo(bb, { duration = 900 } = {}) {
    const to = boxFor(bb);
    cancelAnimationFrame(anim);
    if (!vb || reduceMotion || !duration) { apply(to); onView?.(); return; }
    const from = vb, t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / duration), e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      // interpolate in log-scale so zooms feel even
      const s = Math.exp(Math.log(from[4]) + (Math.log(to[4]) - Math.log(from[4])) * e);
      const W = from[2] * from[4], H = from[3] * from[4];
      const cx = from[0] + from[2] / 2 + (to[0] + to[2] / 2 - from[0] - from[2] / 2) * e;
      const cy = from[1] + from[3] / 2 + (to[1] + to[3] / 2 - from[1] - from[3] / 2) * e;
      apply([cx - W / s / 2, cy - H / s / 2, W / s, H / s, s]);
      if (t < 1) anim = requestAnimationFrame(step);
      else onView?.();
    };
    anim = requestAnimationFrame(step);
  }
  const screen = (ll) => { const [x, y] = P(ll); return { x: (x - vb[0]) * scale, y: (y - vb[1]) * scale }; };

  // ------------------------------------------------------------ drawing
  let sc = null;
  function refresh() {
    const mt = METRIC[state.metric], cat = !!mt.categorical, sel = state.sel;
    sc = scaleFor(model, state.metric, sel, state.scope);
    const showBgy = sc.level === "bgy";
    for (const m of model.muns) {
      const p = munPath.get(m.psgc);
      const v = munValue(m, state.metric);
      const quiet = sel && sel !== m;
      let fill = quiet ? "#ebe4d5" : "#f7f2e8";
      if (cat) fill = WATER[m.waterKey].color;
      else if (v == null && !quiet && !(showBgy && sel === m)) fill = "url(#fm-hatch)";
      p.setAttribute("fill", fill);
      p.style.opacity = (cat && quiet) || (!showBgy && !inBucket(state.only, sc, state.metric, m)) ? 0.3 : 1;
    }
    gBgy.replaceChildren();
    if (sel) {
      const rows = new Map(sel.barangays.filter((b) => b.psgc).map((b) => [b.psgc, b]));
      for (const f of bgyFeatures.get(sel.psgc) ?? []) {
        const b = rows.get(f.properties.psgc);
        const v = b ? bgyValue(b, state.metric) : null;
        const p = el("path", { d: pathOf(f.geometry), class: "fm-b" }, gBgy);
        p.dataset.psgc = f.properties.psgc;
        p.setAttribute("fill", showBgy && cat && b ? WATER[b.waterKey].color : showBgy && v == null ? "url(#fm-hatch)" : "#f7f2e8");
        if (showBgy && b && !inBucket(state.only, sc, state.metric, b)) p.style.opacity = 0.3;
        if (b && state.selBgy === b) p.classList.add("is-sel");
      }
    }
    selLine.setAttribute("d", sel ? munPath.get(sel.psgc).getAttribute("d") : "");
    drawMarks();
    updateLabels();
  }

  function drawMarks() {
    if (!sc || !vb) return;
    gMarks.replaceChildren();
    const mt = METRIC[state.metric];
    if (mt.categorical) return;
    const sel = state.sel, showBgy = sc.level === "bgy";
    const items = [];
    if (showBgy) {
      for (const b of sel.barangays) {
        const v = bgyValue(b, state.metric);
        if (v == null || !bgyPoint.has(b.psgc) || !inBucket(state.only, sc, state.metric, b)) continue;
        items.push({ c: bgyPoint.get(b.psgc), v, r: v === 0 ? 2.5 : Math.max(3, Math.sqrt(v / sc.max) * MAX_R_BGY), sel: state.selBgy === b, id: b.psgc, bgy: true });
      }
    } else {
      for (const m of model.muns) {
        const v = munValue(m, state.metric);
        if (v == null || (sel && sel !== m) || !inBucket(state.only, sc, state.metric, m)) continue;
        items.push({ c: munPoint.get(m.psgc), v, r: v === 0 ? 3 : Math.max(4, Math.sqrt(v / sc.max) * MAX_R), id: m.psgc });
      }
    }
    items.sort((a, b) => b.v - a.v); // small circles drawn last, on top
    for (const it of items) {
      const [x, y] = P(it.c);
      const ci = it.v === 0 ? -1 : sc.cls.index(it.v);
      el("circle", { cx: x, cy: y, r: it.r / scale, fill: it.sel ? "#e0461d" : ci < 0 ? "#f7f2e8" : RAMP[ci], class: "fm-dot" }, gMarks);
    }
  }

  // ------------------------------------------------------------ labels, by the shared engine
  const adapter = {
    getContainer: () => container,
    project: (ll) => (vb ? screen(ll) : { x: -999, y: -999 }),
    getZoom: () => 99,
    on: (ev, f) => { if (ev === "render") renderHooks.push(f); },
  };
  const labels = createLabels(adapter, { obstacles: uiRects });
  const flagIcon = '<svg class="lb__flag" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 11V1.5M2.5 2h6.5l-1.6 2.4L9 6.8H2.5"/></svg>';
  function updateLabels() {
    const mt = METRIC[state.metric], cat = !!mt.categorical, sel = state.sel, list = [];
    const showBgy = sc?.level === "bgy";
    for (const m of model.muns) {
      const v = munValue(m, state.metric), isSel = sel === m;
      if (sel && !isSel) { list.push({ id: `m${m.psgc}`, kind: "quiet", lngLat: munPoint.get(m.psgc), priority: 10, droppable: true, html: `<span class="lb__n">${esc(m.name)}</span>` }); continue; }
      if (isSel && showBgy) { list.push({ id: `m${m.psgc}`, kind: "district", lngLat: munPoint.get(m.psgc), priority: 20, droppable: true, html: `<span class="lb__n">${esc(m.name)}</span>` }); continue; }
      if (!inBucket(state.only, sc, state.metric, m)) continue;
      const val = cat ? `<i class="lb__st lb__st--${m.waterKey}"></i>${esc(WATER[m.waterKey].label)}` : v == null ? "Not reported" : esc(mt.fmtShort(v));
      list.push({
        id: `m${m.psgc}`, kind: "mun", lngLat: munPoint.get(m.psgc), cls: cat ? `is-${m.waterKey}` : v == null ? "is-na" : "",
        priority: (cat ? 1000 + WATER[m.waterKey].rank * 100 : v == null ? 100 : 200 + (v / (sc.max || 1)) * 700) + (isSel ? 5000 : 0),
        html: `<span class="lb__v">${val}${flagsFor(m, state.metric).length ? flagIcon : ""}</span><span class="lb__n">${esc(m.name)}</span>`,
      });
    }
    if (sel && showBgy) {
      const ranked = sel.barangays.filter((b) => bgyPoint.has(b.psgc)).map((b) => ({ b, v: bgyValue(b, state.metric) })).filter((x) => x.v != null && inBucket(state.only, sc, state.metric, x.b)).sort((a, z) => z.v - a.v);
      const chosen = (cat && !state.only ? ranked.filter((x) => x.b.waterKey === "critical") : ranked).slice(0, innerWidth <= 760 ? 5 : 9);
      if (state.selBgy && !chosen.some((x) => x.b === state.selBgy) && bgyPoint.has(state.selBgy.psgc)) chosen.push({ b: state.selBgy, v: bgyValue(state.selBgy, state.metric) });
      for (const { b, v } of chosen) {
        const val = cat ? `<i class="lb__st lb__st--${b.waterKey}"></i>${esc(WATER[b.waterKey].label)}` : esc(mt.fmtShort(v));
        list.push({ id: `b${b.psgc}`, kind: "bgy", lngLat: bgyPoint.get(b.psgc), priority: 3000 + (state.selBgy === b ? 2000 : 0) + (cat ? 0 : v / (sc.max || 1)) * 100, cls: state.selBgy === b ? "is-sel" : "", html: `<span class="lb__v">${val}</span><span class="lb__n">${esc(b.name)}</span>` });
      }
    }
    labels.set(list);
  }

  // ------------------------------------------------------------ pointer
  const hitOf = (t) => {
    const p = t.closest?.("path");
    if (!p?.dataset.psgc) return {};
    if (p.classList.contains("fm-b")) return { bgy: +p.dataset.psgc, mun: state.sel?.psgc };
    return { mun: +p.dataset.psgc };
  };
  const norm = (h) => h;
  svg.addEventListener("pointermove", (e) => {
    const h = norm(hitOf(e.target));
    hovLine.setAttribute("d", h.mun && !h.bgy && model.byPsgc.get(h.mun) !== state.sel ? munPath.get(h.mun)?.getAttribute("d") ?? "" : "");
    svg.style.cursor = h.mun || h.bgy ? "pointer" : "";
    hover(h, e);
  });
  svg.addEventListener("pointerleave", (e) => { hovLine.setAttribute("d", ""); hover({}, e); });
  svg.addEventListener("click", (e) => click(norm(hitOf(e.target))));

  // ------------------------------------------------------------ API (what the app asks of a map)
  const view = () => (state.selBgy || state.sel ? state.sel.bbox : pb);
  return {
    get state() { return state; },
    provinceBbox: pb,
    bgyName,
    async reveal() {
      refresh();
      moveTo(pb, { duration: 0 });
      // the sheets are on screen only once the page is ready: frame again for the space they leave
      return async () => { await new Promise((r) => setTimeout(r, 950)); moveTo(view(), { duration: 0 }); };
    },
    setMetric(id) { state.metric = id; state.only = null; refresh(); },
    setScope(s) { state.scope = s; state.only = null; refresh(); },
    setOnly(k) { state.only = k; refresh(); },
    select(m) { state.sel = m; state.only = null; state.selBgy = null; refresh(); moveTo(m ? m.bbox : pb); },
    selectBgy(b) { state.selBgy = b; refresh(); },
    hoverMun(m) { hovLine.setAttribute("d", m && m !== state.sel ? munPath.get(m.psgc)?.getAttribute("d") ?? "" : ""); },
    hoverBgy() {},
    setFlat() {},
    setRelief() {},
    setSat() {},
    flyOverview() { moveTo(pb); },
    flyToMun(m) { moveTo(m.bbox); },
    flyToBgy() { moveTo(view()); },
    camFor: (bb) => ({ bb }),
    easeCamera(c) { if (c?.bb) moveTo(c.bb); },
    jumpCamera(c) { if (c?.bb) moveTo(c.bb, { duration: 0 }); },
    getCamera: () => ({ bb: view() }),
    resize() { moveTo(view(), { duration: 0 }); },
    relabel: updateLabels,
    sizeFor(v) { return sc && !sc.categorical && sc.max ? { kind: "r", px: Math.sqrt(v / sc.max) * (sc.level === "bgy" ? MAX_R_BGY : MAX_R) } : null; },
  };
}

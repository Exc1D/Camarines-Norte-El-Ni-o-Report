import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// v6 resolves its worker next to the bundle by default; let Vite emit it as an asset instead.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
maplibregl.setWorkerUrl(new URL(workerUrl, import.meta.url).href);
import { RAMP, NA_FILL, WATER, METRIC, munValue, bgyValue, scaleFor, flagsFor, esc, dataUrl, DEFAULT_METRIC, abbrev, inBucket } from "./data.js";
import { createLabels } from "./labels.js";
import { freePad, uiRects } from "./layout.js";

// ------------------------------------------------------------------ encoding
// Honest by construction. Counts are drawn as columns that all stand on the same footprint, so
// only height carries the number (a large municipality no longer looks worse just for being large).
// In 2D the same counts become circles whose *area* is proportional to the value. The ground stays
// neutral paper: colouring land by a raw count would again reward area. Water status is a
// property of a place, not a count, so it alone is mapped as a flat, categorical fill.
const PAPER = "#efe8da";
const SEA = "#d6d8ce";
const LAND = "#e6e0d2";
const LAND_NEAR = "#e8e2d4";
const GROUND = "#f7f2e8";
const GROUND_QUIET = "#ebe4d5"; // neighbours when one municipality is open
const INK = "#17130f";
const SUN = "#e0461d";
const HOVER = RAMP.map((c) => mix(c, "#ffffff", 0.32));

const MUN_R = 1300; // metres: every municipal column has this footprint
const MUN_MAX_H = 13000; // metres for the largest value
const MUN_DISC_R = 4600; // metres: radius of the largest 2D circle
const ZERO_H = 50; // a reported zero is a low disc, never nothing (and never z-fighting)
const EMPTY = { type: "FeatureCollection", features: [] };
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const ease = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Atlas annotations around the province (water bodies in italic, neighbours in small caps).
const PLACES = [
  { t: "Philippine Sea", c: [122.7, 14.62], k: "sea" },
  { t: "Lamon Bay", c: [122.1, 14.36], k: "sea" },
  { t: "San Miguel Bay", c: [123.26, 13.84], k: "sea" },
  { t: "Camarines Sur", c: [122.98, 13.72], k: "land" },
  { t: "Quezon", c: [122.38, 13.9], k: "land" },
];

export function createMap(container, { provinceLines, flat = false }) {
  const pb = bboxOf(provinceLines);
  const center = [(pb[0] + pb[2]) / 2, (pb[1] + pb[3]) / 2];
  const geo = (data = EMPTY, extra = {}) => ({ type: "geojson", data, tolerance: 0, ...extra });

  const map = new maplibregl.Map({
    container,
    attributionControl: false,
    center,
    zoom: 8.5,
    maxPitch: 70,
    minZoom: 6.3,
    maxBounds: [[117.5, 9.5], [128, 18.5]],
    renderWorldCopies: false,
    fadeDuration: 0,
    pixelRatio: Math.min(devicePixelRatio || 1, 2),
    style: {
      version: 8,
      light: { anchor: "viewport", color: "#fff4e4", intensity: 0.3, position: [1.25, 210, 38] },
      sky: { "sky-color": PAPER, "horizon-color": PAPER, "fog-color": PAPER, "sky-horizon-blend": 1, "horizon-fog-blend": 1, "fog-ground-blend": 1, "atmosphere-blend": 0 },
      sources: {
        world: geo(),
        context: geo(),
        borders: geo(),
        graticule: geo(),
        provinceLines: geo(provinceLines, { lineMetrics: true }),
        mun: geo(EMPTY, { promoteId: "psgc" }),
        bgy: geo(EMPTY, { promoteId: "psgc" }),
        munCols: geo(EMPTY, { promoteId: "psgc" }),
        bgyCols: geo(EMPTY, { promoteId: "psgc" }),
        munDiscs: geo(EMPTY, { promoteId: "psgc" }),
        bgyDiscs: geo(EMPTY, { promoteId: "psgc" }),
        // Optional layers: their tiles load only when switched on (a source with no visible layer is idle).
        dem: { type: "raster-dem", tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], encoding: "terrarium", tileSize: 256, maxzoom: 12 },
        sat: { type: "raster", tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"], tileSize: 256, maxzoom: 18 },
      },
      layers: [
        { id: "bg", type: "background", paint: { "background-color": SEA } },
        { id: "world", type: "fill", source: "world", paint: { "fill-color": LAND, "fill-antialias": false } },
        { id: "context", type: "fill", source: "context", paint: { "fill-color": LAND_NEAR, "fill-antialias": false } },
        { id: "mun-ground", type: "fill", source: "mun", paint: { "fill-color": GROUND, "fill-antialias": false, "fill-color-transition": { duration: 400 } } },
        { id: "mun-na", type: "fill", source: "mun", filter: ["in", ["get", "psgc"], ["literal", []]], paint: { "fill-pattern": "hatch" } },
        { id: "bgy-ground", type: "fill", source: "bgy", filter: ["==", ["get", "mun"], -1], paint: { "fill-color": GROUND, "fill-opacity": 1, "fill-antialias": false } },
        { id: "bgy-na", type: "fill", source: "bgy", filter: ["in", ["get", "psgc"], ["literal", []]], paint: { "fill-pattern": "hatch" } },
        { id: "sat", type: "raster", source: "sat", layout: { visibility: "none" }, paint: { "raster-opacity": 0.62, "raster-saturation": -0.9, "raster-contrast": 0.1, "raster-brightness-min": 0.32, "raster-fade-duration": 400 } },
        {
          id: "hillshade", type: "hillshade", source: "dem", layout: { visibility: "none" },
          paint: { "hillshade-exaggeration": 0, "hillshade-exaggeration-transition": { duration: 1200 }, "hillshade-shadow-color": "#6d5a43", "hillshade-highlight-color": "#fffaf0", "hillshade-accent-color": "#8c7a62", "hillshade-illumination-direction": 315 },
        },
        { id: "graticule", type: "line", source: "graticule", paint: { "line-color": INK, "line-opacity": 0.07, "line-width": 0.6 } },
        { id: "world-line", type: "line", source: "world", paint: { "line-color": INK, "line-opacity": 0.22, "line-width": 0.6 } },
        { id: "coast", type: "line", source: "context", paint: { "line-color": INK, "line-opacity": 0.34, "line-width": 0.75 } },
        { id: "borders", type: "line", source: "borders", paint: { "line-color": INK, "line-opacity": 0.3, "line-width": 0.7, "line-dasharray": [3, 2.5] } },
        { id: "mun-line", type: "line", source: "mun", paint: { "line-color": INK, "line-opacity": 0, "line-opacity-transition": { duration: 900 }, "line-width": 0.6 } },
        { id: "bgy-line", type: "line", source: "bgy", filter: ["==", ["get", "mun"], -1], paint: { "line-color": INK, "line-opacity": 0.38, "line-width": 0.5 } },
        { id: "province-trace", type: "line", source: "provinceLines", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": INK, "line-width": 1.5, "line-opacity": 0.9 } },
        { id: "mun-hover", type: "line", source: "mun", paint: { "line-color": INK, "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 2, 0] } },
        { id: "mun-sel", type: "line", source: "mun", filter: ["==", ["get", "psgc"], -1], paint: { "line-color": INK, "line-width": 2.2 } },
        { id: "bgy-hover", type: "line", source: "bgy", filter: ["==", ["get", "mun"], -1], paint: { "line-color": INK, "line-width": ["case", ["boolean", ["feature-state", "sel"], false], 2.6, ["boolean", ["feature-state", "hover"], false], 1.6, 0] } },
        // 2D: proportional circles (area = value), largest drawn first so small ones stay on top
        { id: "mun-disc", type: "fill", source: "munDiscs", layout: { visibility: flat ? "visible" : "none" }, paint: { "fill-color": discColor(), "fill-opacity": 0.92 } },
        { id: "mun-disc-line", type: "line", source: "munDiscs", layout: { visibility: flat ? "visible" : "none" }, paint: { "line-color": INK, "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 1.8, 0.8] } },
        { id: "bgy-disc", type: "fill", source: "bgyDiscs", layout: { visibility: flat ? "visible" : "none" }, paint: { "fill-color": discColor(), "fill-opacity": 0.92 } },
        { id: "bgy-disc-line", type: "line", source: "bgyDiscs", layout: { visibility: flat ? "visible" : "none" }, paint: { "line-color": INK, "line-width": ["case", ["boolean", ["feature-state", "sel"], false], 2.2, ["boolean", ["feature-state", "hover"], false], 1.6, 0.7] } },
        // 3D: equal-footprint columns. Opacity 1 (never translucent), so nothing shows through.
        // each column's footprint is ruled in ink on the ground, so the palest class still has an
        // edge against the paper (a stub of the first class was all but invisible in 3D)
        { id: "mun-col-foot", type: "line", source: "munCols", filter: ["in", ["get", "psgc"], ["literal", []]], layout: { visibility: flat ? "none" : "visible" }, paint: { "line-color": INK, "line-width": 0.9, "line-opacity": 0.75 } },
        { id: "bgy-col-foot", type: "line", source: "bgyCols", filter: ["in", ["get", "psgc"], ["literal", []]], layout: { visibility: flat ? "none" : "visible" }, paint: { "line-color": INK, "line-width": 0.7, "line-opacity": 0.7 } },
        column("mun-col", "munCols", flat),
        column("bgy-col", "bgyCols", flat),
        // the selected barangay's column again, in a layer of its own drawn last: when one is
        // chosen the others turn translucent and this one stands whole in front of them
        { ...column("bgy-col-sel", "bgyCols", flat), filter: ["==", ["get", "psgc"], -1] },
      ],
    },
  });

  function column(id, source, hidden) {
    return {
      id, type: "fill-extrusion", source, layout: { visibility: hidden ? "none" : "visible" },
      paint: {
        "fill-extrusion-height": ["coalesce", ["feature-state", "h"], 0],
        "fill-extrusion-base": 0,
        "fill-extrusion-opacity": 1,
        "fill-extrusion-vertical-gradient": true,
        "fill-extrusion-color": colColor(),
      },
    };
  }
  function classMatch(ramp) {
    return ["match", ["coalesce", ["feature-state", "ci"], ["get", "ci"], -1], ...ramp.flatMap((c, i) => [i, c]), NA_FILL];
  }
  function colColor() {
    return ["case", ["boolean", ["feature-state", "sel"], false], SUN, ["boolean", ["feature-state", "hover"], false], classMatch(HOVER), classMatch(RAMP)];
  }
  function discColor() {
    return ["case", ["boolean", ["feature-state", "sel"], false], SUN, ["boolean", ["feature-state", "hover"], false], ["match", ["get", "ci"], ...HOVER.flatMap((c, i) => [i, c]), NA_FILL], ["match", ["get", "ci"], ...RAMP.flatMap((c, i) => [i, c]), NA_FILL]];
  }

  // hatch pattern for "not reported": ink lines on paper, the same swatch the key shows
  const hatch = makeHatch();
  const addHatch = () => { if (!map.hasImage("hatch")) map.addImage("hatch", hatch, { pixelRatio: 2 }); };
  map.on("styleimagemissing", (e) => e.id === "hatch" && addHatch());
  const loaded = new Promise((resolve) => map.on("load", () => { addHatch(); resolve(); }));

  // ---------------------------------------------------------------- camera helpers (usable before data)
  const state = { flat };
  // The map frames its subject inside whatever the sheets leave free, measured from the layout
  // itself (offsets ignore entry transforms), so every viewport and the briefing card just work.
  const panelPad = freePad;
  // absolutePadding: fit the bounds inside the free area (ignoring whatever padding the map has
  // now) and hand back that padding, so the move itself centres the subject in the free area.
  function camFor(bb, { pitch = 50, bearing = -12, zoomAdj = 0 } = {}) {
    const b = state.flat ? 0 : bearing;
    let padding = panelPad(), cam;
    for (const k of [1, 0.5, 0]) {
      const p = { top: padding.top * k, bottom: padding.bottom * k, left: padding.left * k, right: padding.right * k };
      cam = map.cameraForBounds([[bb[0], bb[1]], [bb[2], bb[3]]], { padding: p, bearing: b, absolutePadding: true });
      if (cam) { padding = p; break; }
    }
    if (!cam) cam = { center: [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2], zoom: map.getZoom() };
    const phone = innerWidth <= 760;
    return { center: cam.center, zoom: cam.zoom + zoomAdj, padding, bearing: b, pitch: state.flat ? 0 : phone ? Math.min(pitch, 42) : pitch };
  }
  // The loader draws the coastline exactly where the map will: same camera, flat, north up.
  const startCam = () => camFor(pb, { pitch: 0, bearing: 0 });
  map.jumpTo(startCam());

  function outlinePaths() {
    const lines = provinceLines.features.flatMap((f) => (f.geometry.type === "LineString" ? [f.geometry.coordinates] : f.geometry.coordinates));
    return lines.map((l) => "M" + l.map((c) => { const p = map.project(c); return `${p.x.toFixed(1)},${p.y.toFixed(1)}`; }).join("L"));
  }

  // ================================================================ attach data
  function attach(model, on) {
    const { mun, bgy, munPts, bgyPts, muns } = model;
    for (const [id, d] of Object.entries({ world: model.world, context: model.context, borders: model.borders, graticule: model.graticule, mun, bgy })) map.getSource(id).setData(d);
    Object.assign(state, {
      metric: DEFAULT_METRIC,
      scope: "local",
      only: null, // the class of the key being isolated, if any
      sel: null,
      selBgy: null,
      heights: new Map(),
      tweens: new Map(),
      raf: null,
      revealed: false,
      introDone: false,
      shownBgyFor: null,
      view: { kind: "overview" },
    });
    const munPoint = new Map(munPts.features.map((f) => [f.properties.psgc, f.geometry.coordinates]));
    const bgyPoint = new Map(bgyPts.features.map((f) => [f.properties.psgc, f.geometry.coordinates]));
    const bgyByMun = new Map();
    for (const f of bgy.features) {
      if (!bgyByMun.has(f.properties.mun)) bgyByMun.set(f.properties.mun, []);
      bgyByMun.get(f.properties.mun).push(f.properties.psgc);
    }
    const bgyName = new Map(bgy.features.map((f) => [f.properties.psgc, f.properties.name]));

    // equal footprints. Barangay columns are sized per municipality from how tightly its barangays
    // sit (a fifth of the typical gap), so neighbouring columns never merge.
    map.getSource("munCols").setData({ type: "FeatureCollection", features: muns.map((m) => circle(munPoint.get(m.psgc), MUN_R, { psgc: m.psgc })) });
    const bgyR = new Map();
    for (const m of muns) {
      const pts = (bgyByMun.get(m.psgc) ?? []).map((id) => bgyPoint.get(id)).filter(Boolean);
      const nn = pts.map((p, i) => Math.min(...pts.filter((_, j) => j !== i).map((q) => metres(p, q)))).sort((a, b) => a - b);
      const typical = nn[Math.floor(nn.length * 0.25)] ?? 1500;
      bgyR.set(m.psgc, Math.max(70, Math.min(420, typical * 0.3)));
    }
    map.getSource("bgyCols").setData({
      type: "FeatureCollection",
      features: bgy.features.filter((f) => bgyPoint.has(f.properties.psgc)).map((f) => circle(bgyPoint.get(f.properties.psgc), bgyR.get(f.properties.mun), { psgc: f.properties.psgc, mun: f.properties.mun }, 18)),
    });
    const bgyMaxH = new Map(muns.map((m) => {
      const bb = m.frame ?? m.bbox;
      const span = Math.min(metres([bb[0], bb[1]], [bb[2], bb[1]]), metres([bb[0], bb[1]], [bb[0], bb[3]]));
      return [m.psgc, Math.max(2500, span * 0.42)];
    }));
    // On the province-wide scale one barangay value must look the same in every municipality, so
    // height and circle size use one reference for all of them (the median of the local ones).
    const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
    const PROV_BGY_H = median([...bgyMaxH.values()]);
    const PROV_BGY_DISC = median([...bgyR.values()]) * 3.2;
    const bgyHeightRef = (m) => (state.scope === "province" ? PROV_BGY_H : bgyMaxH.get(m.psgc));
    const bgyDiscRef = (m) => (state.scope === "province" ? PROV_BGY_DISC : bgyR.get(m.psgc) * 3.2);
    let here = null;
    const discR = new Map(); // current circle radius (m) per mark, for the label engine

    // -------------------------------------------------------------- heights (tweened)
    const key = (src, id) => `${src}:${id}`;
    function setH(src, id, to, delay = 0, dur = 900) {
      const k = key(src, id);
      const from = state.heights.get(k) ?? 0;
      if (reduceMotion || from === to || !state.revealed) {
        state.tweens.delete(k);
        state.heights.set(k, to);
        map.setFeatureState({ source: src, id }, { h: to });
        return;
      }
      state.tweens.set(k, { src, id, from, to, start: performance.now() + delay, dur });
      kick();
    }
    function jumpH(src, id, h) {
      const k = key(src, id);
      state.tweens.delete(k);
      state.heights.set(k, h);
      map.setFeatureState({ source: src, id }, { h });
    }
    function kick() {
      if (state.raf) return;
      const step = (now) => {
        let active = false;
        for (const [k, tw] of state.tweens) {
          const p = (now - tw.start) / tw.dur;
          if (p < 0) { active = true; continue; }
          const v = p >= 1 ? tw.to : tw.from + (tw.to - tw.from) * ease(p);
          state.heights.set(k, v);
          map.setFeatureState({ source: tw.src, id: tw.id }, { h: v });
          if (p >= 1) state.tweens.delete(k); else active = true;
        }
        state.raf = active ? requestAnimationFrame(step) : null;
      };
      state.raf = requestAnimationFrame(step);
    }
    const rippleDelay = (c) => Math.hypot(c[0] - center[0], c[1] - center[1]) * 1500;

    // -------------------------------------------------------------- refresh: one pass sets everything
    function refresh({ ripple = false } = {}) {
      const mt = state.metric;
      const cat = !!METRIC[mt].categorical;
      const sel = state.sel;
      const sc = scaleFor(model, mt, sel, state.scope);
      const showBgy = sc.level === "bgy";
      state.scaleInfo = sc;
      const isIn = (p) => inBucket(state.only, sc, mt, p);

      // ground: neutral paper; water status as a flat categorical fill
      map.setPaintProperty("mun-ground", "fill-color", cat
        ? ["match", ["get", "psgc"], ...muns.flatMap((m) => [m.psgc, sel && sel !== m ? mix(WATER[m.waterKey].color, GROUND_QUIET, 0.72) : !showBgy && !isIn(m) ? mix(WATER[m.waterKey].color, GROUND, 0.86) : WATER[m.waterKey].color]), GROUND]
        : sel ? ["case", ["==", ["get", "psgc"], sel.psgc], GROUND, GROUND_QUIET] : GROUND);
      const naMun = muns.filter((m) => munValue(m, mt) == null && (!sel || sel === m) && !(showBgy && sel === m) && isIn(m)).map((m) => m.psgc);
      map.setFilter("mun-na", ["in", ["get", "psgc"], ["literal", naMun]]);
      map.setFilter("mun-sel", ["==", ["get", "psgc"], sel ? sel.psgc : -1]);

      // municipal columns and circles
      const munFeatures = [], visibleMuns = [], shownMuns = [];
      for (const m of muns) {
        const v = munValue(m, mt);
        const visible = !cat && v != null && (!sel || (sel === m && !showBgy));
        const ci = v == null ? -1 : v === 0 ? -1 : sc.cls?.index(v) ?? -1;
        map.setFeatureState({ source: "munCols", id: m.psgc }, { ci, sel: false });
        if (!visible) { jumpH("munCols", m.psgc, 0); continue; }
        visibleMuns.push(m.psgc);
        if (isIn(m)) shownMuns.push(m.psgc);
        let h = v === 0 ? ZERO_H : Math.max(120, (v / sc.max) * MUN_MAX_H);
        if (!state.revealed) h = 120;
        setH("munCols", m.psgc, h, ripple ? rippleDelay(munPoint.get(m.psgc)) : 0, ripple ? 1500 : 900);
        const rr = v === 0 ? 400 : Math.max(500, Math.sqrt(v / sc.max) * MUN_DISC_R);
        discR.set(`m${m.psgc}`, rr);
        munFeatures.push(circle(munPoint.get(m.psgc), rr, { psgc: m.psgc, ci, v }, 48));
      }
      munFeatures.sort((a, b) => b.properties.v - a.properties.v);
      map.getSource("munDiscs").setData({ type: "FeatureCollection", features: munFeatures });
      // hidden columns leave the layer entirely: a zero-height prism would flicker on the ground
      // a class left out by the key keeps its inked footprint (or its ring): set aside, not gone
      map.setFilter("mun-col", ["in", ["get", "psgc"], ["literal", shownMuns]]);
      map.setFilter("mun-disc", ["in", ["get", "psgc"], ["literal", shownMuns]]);
      map.setFilter("mun-col-foot", ["in", ["get", "psgc"], ["literal", visibleMuns]]);

      // barangays of the open municipality
      const ids = sel ? bgyByMun.get(sel.psgc) ?? [] : [];
      const rows = new Map(sel ? sel.barangays.filter((b) => b.psgc).map((b) => [b.psgc, b]) : []);
      const naB = [], bgyFeatures = [], showIds = [], inIds = [];
      const fresh = showBgy && state.shownBgyFor !== sel.psgc;
      const maxH = sel ? bgyHeightRef(sel) : 0;
      ids.forEach((id, i) => {
        const b = rows.get(id);
        const v = b ? bgyValue(b, mt) : null;
        if (showBgy && b && v == null && isIn(b)) naB.push(id);
        if (!showBgy || cat || v == null) return;
        const ci = v === 0 ? -1 : sc.cls.index(v);
        map.setFeatureState({ source: "bgyCols", id }, { ci });
        showIds.push(id);
        if (isIn(b)) inIds.push(id);
        const h = v === 0 ? ZERO_H * 0.6 : Math.max(40, (v / sc.max) * maxH);
        if (fresh) jumpH("bgyCols", id, 0);
        setH("bgyCols", id, h, fresh ? 80 + i * 14 : 0, 850);
        const rr = v === 0 ? 60 : Math.max(70, Math.sqrt(v / sc.max) * bgyDiscRef(sel));
        discR.set(`b${id}`, rr);
        bgyFeatures.push(circle(bgyPoint.get(id), rr, { psgc: id, ci, v }, 40));
      });
      bgyFeatures.sort((a, b) => b.properties.v - a.properties.v);
      map.getSource("bgyDiscs").setData({ type: "FeatureCollection", features: bgyFeatures });
      map.setFilter("bgy-col", ["in", ["get", "psgc"], ["literal", inIds]]);
      map.setFilter("bgy-disc", ["in", ["get", "psgc"], ["literal", inIds]]);
      map.setFilter("bgy-col-foot", ["in", ["get", "psgc"], ["literal", showIds]]);
      state.shownBgyFor = showBgy ? sel.psgc : null;

      // barangay ground: water status by barangay, hatch where the sheet is blank
      const inSel = ["==", ["get", "mun"], sel ? sel.psgc : -1];
      if (cat && showBgy) {
        map.setPaintProperty("bgy-ground", "fill-color", ["match", ["get", "psgc"], ...[...rows.values()].filter((b) => b.waterKey !== "none").flatMap((b) => [b.psgc, isIn(b) ? WATER[b.waterKey].color : mix(WATER[b.waterKey].color, GROUND, 0.86)]), "rgba(0,0,0,0)"]);
      } else map.setPaintProperty("bgy-ground", "fill-color", "rgba(0,0,0,0)");
      map.setFilter("bgy-ground", inSel);
      map.setFilter("bgy-na", ["in", ["get", "psgc"], ["literal", naB]]);
      for (const id of ["bgy-line", "bgy-hover"]) map.setFilter(id, inSel);
      markSelBgy();
      updateLabels();
    }

    function markSelBgy() {
      const id = state.selBgy?.psgc;
      for (const src of ["bgyCols", "bgyDiscs", "bgy"]) {
        if (state.prevSelBgy != null) map.setFeatureState({ source: src, id: state.prevSelBgy }, { sel: false });
        if (id != null) map.setFeatureState({ source: src, id }, { sel: true });
      }
      state.prevSelBgy = id ?? null;
      map.setFilter("bgy-col-sel", ["==", ["get", "psgc"], id ?? -1]);
      map.setPaintProperty("bgy-col", "fill-extrusion-opacity", id != null ? 0.38 : 1);
    }

    function setMode(flat) {
      for (const id of ["mun-col", "bgy-col", "bgy-col-sel", "mun-col-foot", "bgy-col-foot"]) map.setLayoutProperty(id, "visibility", flat ? "none" : "visible");
      for (const id of ["mun-disc", "mun-disc-line", "bgy-disc", "bgy-disc-line"]) map.setLayoutProperty(id, "visibility", flat ? "visible" : "none");
    }

    // -------------------------------------------------------------- labels
    const labels = createLabels(map, {
      obstacles: uiRects,
      avoid: () => { if (!here) return []; const p = map.project(here.getLngLat()); return [{ l: p.x - 46, r: p.x + 46, t: p.y - 12, b: p.y + 28 }]; },
    });

    // -------------------------------------------------------------- offshore pointer
    // Framing the core leaves a municipality's far islands (Vinzons' Calaguas barangays, Paracale's
    // Macolabo) beyond the edge of the view. Rather than shrink the mainland to fit them, a pointer
    // waits on the edge of the free area, aimed at them: it names them, says how far out they are,
    // carries their share of the figure on show and takes the camera there. Once there, it turns
    // round and leads back to the mainland.
    const awayEl = document.createElement("button");
    awayEl.type = "button";
    awayEl.className = "away";
    awayEl.hidden = true;
    awayEl.innerHTML = '<svg class="away__arrow" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10h13M11 5l5 5-5 5"/></svg><span class="away__txt"></span>';
    map.getContainer().appendChild(awayEl);
    let awayTarget = null;
    awayEl.addEventListener("click", () => {
      if (!awayTarget) return;
      const m = awayTarget.m;
      if (awayTarget.back) { flyToMun(m); on.view?.(); }
      else flyToAway(m);
    });
    function awayContent() {
      const m = state.sel, v = state.view;
      const back = v.kind === "away" || (v.kind === "bgy" && m.away.bgys.includes(v.b));
      const mt = METRIC[state.metric];
      const names = m.away.bgys.map((b) => b.name);
      const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
      if (back) {
        const f = frameOf(m);
        return { m, back, center: [(f[0] + f[2]) / 2, (f[1] + f[3]) / 2], html: `<b>Back to ${esc(m.name)}</b><small>mainland, ${m.away.km} km</small>`, label: `Back to the ${m.name} mainland, ${m.away.km} kilometres away` };
      }
      const vals = m.away.bgys.map((b) => bgyValue(b, state.metric)).filter((x) => x != null);
      let fig = "";
      if (!mt.categorical && vals.length && mt.fmtShort) fig = `${mt.fmtShort(vals.reduce((a, b) => a + b, 0))} ${mt.id === "farmers" ? "farmers" : mt.id === "individuals" ? "people" : mt.id === "families" ? "families" : mt.id === "cases" ? "cases" : ""}`.trim();
      const many = names.length > 1;
      const head = many ? `${names.length} island barangays` : esc(names[0]);
      return {
        m, back, center: m.away.center,
        html: `<b>${head}</b><small>${m.away.km} km offshore${fig ? ` · ${esc(fig)}` : ""}</small>${many ? `<small class="away__names">${esc(list)}</small>` : ""}`,
        label: `Show ${list}, ${many ? `${names.length} island barangays` : "an island barangay"} of ${m.name}, ${m.away.km} kilometres offshore${fig ? `; ${fig}` : ""}`,
      };
    }
    let awayKey = "";
    function updateAway() {
      const m = state.sel, v = state.view;
      const want = state.introDone && m?.away && ["mun", "away", "bgy"].includes(v?.kind) && !document.body.classList.contains("is-story");
      if (!want) { awayEl.hidden = true; awayTarget = null; return; }
      const c = awayContent();
      const key = `${m.psgc}|${c.back}|${state.metric}`;
      if (key !== awayKey) {
        awayKey = key;
        awayEl.querySelector(".away__txt").innerHTML = c.html;
        awayEl.setAttribute("aria-label", c.label);
        awayEl.classList.toggle("is-back", c.back);
      }
      awayTarget = c;
      placeAway();
    }
    function placeAway() {
      if (!awayTarget) return;
      const pad = panelPad(), W = map.getContainer().clientWidth, H = map.getContainer().clientHeight;
      const R = { l: pad.left, t: pad.top, r: W - pad.right, b: H - pad.bottom };
      const mid = { x: (R.l + R.r) / 2, y: (R.t + R.b) / 2 };
      // the pointer is for places out of sight: once any of them is in the clear part of the
      // view (its label explains it), the pointer steps aside
      const seen = (ll) => {
        const p = map.project(ll), back = map.unproject(p);
        return Math.hypot(back.lng - ll[0], back.lat - ll[1]) < 0.01 && p.x > R.l + 8 && p.x < R.r - 8 && p.y > R.t + 8 && p.y < R.b - 8;
      };
      const pts = awayTarget.back ? [awayTarget.center] : awayTarget.m.away.bgys.map((b) => bgyPoint.get(b.psgc)).filter(Boolean);
      if ((pts.length ? pts : [awayTarget.center]).some(seen)) { awayEl.hidden = true; return; }
      // aim: a short step from the middle of the view towards the target, safe even when the
      // target itself lies past the horizon of a tilted map
      const c0 = map.unproject([mid.x, mid.y]);
      const step = [c0.lng + (awayTarget.center[0] - c0.lng) * 0.04, c0.lat + (awayTarget.center[1] - c0.lat) * 0.04];
      const q = map.project(step);
      let dx = q.x - mid.x, dy = q.y - mid.y;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      awayEl.hidden = false;
      const w = awayEl.offsetWidth, h = awayEl.offsetHeight;
      // where the ray from the middle leaves the free area, pulled in by half the pointer's size
      const hw = Math.max(1, (R.r - R.l) / 2 - w / 2 - 6), hh = Math.max(1, (R.b - R.t) / 2 - h / 2 - 6);
      const t = Math.min(Math.abs(dx) > 1e-6 ? hw / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-6 ? hh / Math.abs(dy) : Infinity);
      awayEl.style.transform = `translate(${(mid.x + dx * t - w / 2).toFixed(1)}px, ${(mid.y + dy * t - h / 2).toFixed(1)}px)`;
      awayEl.style.setProperty("--a", `${Math.atan2(dy, dx).toFixed(3)}rad`);
      awayEl.classList.toggle("is-left", dx < -0.35);
    }
    map.on("move", placeAway);
    // Screen position of a point at an altitude. MapLibre projects only the ground, so this
    // rebuilds its perspective camera (same field of view, pitch and padded centre): the ground
    // point is lifted back into camera space, raised, and projected again.
    function projectAt(ll, alt) {
      const p0 = map.project(ll);
      const th = (map.getPitch() * Math.PI) / 180;
      if (!alt || th < 1e-3) return p0;
      const cv = map.getCanvas(), W = cv.clientWidth, H = cv.clientHeight, pad = map.getPadding();
      const cx = pad.left + (W - pad.left - pad.right) / 2, cy = pad.top + (H - pad.top - pad.bottom) / 2;
      const D = (0.5 * H) / Math.tan(((map.getVerticalFieldOfView() * Math.PI) / 180) / 2);
      const ux = p0.x - cx, uy = p0.y - cy;
      const y = (uy * D) / (D * Math.cos(th) + uy * Math.sin(th));
      const x = (ux * (D - y * Math.sin(th))) / D;
      const z = alt * pxPerMetre(ll);
      const depth = Math.max(1, D - y * Math.sin(th) - z * Math.cos(th));
      return { x: cx + (D / depth) * x, y: cy + (D / depth) * (y * Math.cos(th) - z * Math.sin(th)) };
    }
    const pxPerMetre = (ll) => (512 * 2 ** map.getZoom()) / (40075016.686 * Math.cos((ll[1] * Math.PI) / 180));
    // what a label must keep clear of, and where it hangs from: a column's whole silhouette (the
    // label sits on its top), or a circle's disc
    function markGeo(lid, src, id, ll, footR) {
      const base = map.project(ll), k = pxPerMetre(ll);
      if (!state.flat) {
        const h = state.heights.get(key(src, id)) ?? 0;
        if (h <= 0) return null;
        const top = projectAt(ll, h), r = Math.max(3, footR * k);
        return { box: { l: Math.min(base.x, top.x) - r, r: Math.max(base.x, top.x) + r, t: top.y - r * 0.6, b: base.y + r * 0.6 }, anchor: top, gap: 4, up: true };
      }
      const rr = discR.get(lid);
      if (!rr) return null;
      const r = rr * k;
      return { box: { l: base.x - r, r: base.x + r, t: base.y - r, b: base.y + r }, anchor: base, gap: r + 4 };
    }
    const flagIcon = '<svg class="lb__flag" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 11V1.5M2.5 2h6.5l-1.6 2.4L9 6.8H2.5"/></svg>';
    const statusIcon = (k) => `<i class="lb__st lb__st--${k}"></i>`;
    function updateLabels() {
      const mt = METRIC[state.metric];
      const cat = !!mt.categorical;
      const sel = state.sel;
      const phone = innerWidth <= 760;
      const list = [];
      if (!state.introDone) return labels.set([]);
      // a small map well (landscape phone, split screen) gets one-line labels with the
      // cartographer's abbreviations, so twelve of them still fit without piling up
      const pp = panelPad();
      const tight = (innerWidth - pp.left - pp.right) * (innerHeight - pp.top - pp.bottom) < 60000;
      const nameOf = (n) => (tight ? abbrev(n) : n);
      // in a tight well only the five largest carry names; every one still carries its value
      const named = new Set(tight ? [...muns].filter((m) => munValue(m, state.metric) != null).sort((a, z) => (munValue(z, state.metric) ?? 0) - (munValue(a, state.metric) ?? 0)).slice(0, 5) : muns);
      const showBgy = state.scaleInfo?.level === "bgy";
      // the ranking's order (largest first, blanks last), for the pins that stand in for labels
      // on a small map: pin 3 is the third row of the ranking list beside it
      const rankNo = new Map(muns.map((m) => [m, munValue(m, state.metric)]).sort((a, z) => (z[1] ?? -1) - (a[1] ?? -1) || a[0].name.localeCompare(z[0].name)).map(([m], i) => [m, i + 1]));
      const small = phone || tight || innerHeight <= 500; // landscape phones too
      for (const m of muns) {
        const v = munValue(m, state.metric);
        const isSel = sel === m;
        if (sel && !isSel) {
          // neighbours keep their names, quietly
          list.push({ id: `m${m.psgc}`, kind: "quiet", lngLat: munPoint.get(m.psgc), priority: 10, droppable: true, html: `<span class="lb__n">${esc(m.name)}</span>` });
          continue;
        }
        if (isSel && showBgy) {
          list.push({ id: `m${m.psgc}`, kind: "district", lngLat: munPoint.get(m.psgc), priority: 20, droppable: true, html: `<span class="lb__n">${esc(m.name)}</span>` });
          continue;
        }
        if (!isSel && !inBucket(state.only, state.scaleInfo, state.metric, m)) continue; // set aside by the key
        const flagged = flagsFor(m, state.metric).length > 0;
        let val, cls = "", pri;
        if (cat) {
          val = `${statusIcon(m.waterKey)}${esc(WATER[m.waterKey].label)}`;
          cls = `is-${m.waterKey}`;
          pri = 1000 + WATER[m.waterKey].rank * 100;
        } else if (v == null) {
          // blanks are hatched on the map and set apart in the ranking: on the overview their
          // labels would outnumber the figures, so only an opened place says it in words
          if (!isSel) continue;
          val = "Not reported";
          cls = "is-na";
          pri = 100;
        } else {
          val = esc(phone || tight ? mt.fmtShort(v) : mt.fmtLabel ? mt.fmtLabel(v) : mt.fmtShort(v));
          pri = 200 + (v / (state.scaleInfo?.max || 1)) * 700;
        }
        // on a phone the fill and the dot already say the status: the label is the dot and the
        // short name, so twelve of them fit beside their places instead of on long leaders
        const pin = `<span>${rankNo.get(m)}</span>`;
        if (cat && small && !isSel) {
          // a label that would sit far from its place becomes a pin keyed to the ranking list
          list.push({ id: `m${m.psgc}`, kind: "mun", lngLat: munPoint.get(m.psgc), priority: pri, droppable: true, maxLeader: 40, pin, cls: `${cls} lb--tight lb--dot`, markBox: null, html: `<span class="lb__v">${statusIcon(m.waterKey)}</span><span class="lb__n">${esc(abbrev(m.name))}</span>` });
          continue;
        }
        list.push({
          id: `m${m.psgc}`, kind: "mun", lngLat: munPoint.get(m.psgc), priority: pri + (isSel ? 5000 : 0), cls: cls + (tight ? " lb--tight" : ""),
          ...(small && !isSel ? { droppable: true, maxLeader: 40, pin } : {}),
          markBox: cat ? null : () => markGeo(`m${m.psgc}`, "munCols", m.psgc, munPoint.get(m.psgc), MUN_R),
          html: `<span class="lb__v">${val}${flagged ? flagIcon : ""}</span>${!tight || cat || isSel || named.has(m) ? `<span class="lb__n">${esc(nameOf(m.name))}</span>` : ""}`,
        });
      }
      if (sel && showBgy) {
        const ranked = sel.barangays
          .filter((b) => b.psgc && bgyPoint.has(b.psgc))
          .map((b) => ({ b, v: bgyValue(b, state.metric) }))
          .filter((x) => x.v != null && inBucket(state.only, state.scaleInfo, state.metric, x.b))
          .sort((a, z) => z.v - a.v || a.b.name.localeCompare(z.b.name));
        const n = phone ? 5 : 9;
        const chosen = cat && !state.only ? ranked.filter((x) => x.b.waterKey === "critical").slice(0, n) : ranked.slice(0, n);
        if (state.selBgy && !chosen.some((x) => x.b === state.selBgy) && bgyPoint.has(state.selBgy.psgc)) chosen.push({ b: state.selBgy, v: bgyValue(state.selBgy, state.metric) });
        // offshore barangays are few and far apart: they always carry a label, so the islands
        // explain themselves when the camera goes there
        for (const b of sel.away?.bgys ?? []) if (!chosen.some((x) => x.b === b) && bgyPoint.has(b.psgc)) chosen.push({ b, v: bgyValue(b, state.metric) });
        for (const { b, v } of chosen) {
          const val = cat ? `${statusIcon(b.waterKey)}${esc(WATER[b.waterKey].label)}` : v == null ? "Not reported" : esc(mt.fmtShort(v));
          const isSelB = state.selBgy === b;
          list.push({
            id: `b${b.psgc}`, kind: "bgy", lngLat: bgyPoint.get(b.psgc), markBox: cat ? null : () => markGeo(`b${b.psgc}`, "bgyCols", b.psgc, bgyPoint.get(b.psgc), bgyR.get(sel.psgc)), priority: 3000 + (isSelB ? 2000 : 0) + (cat ? WATER[b.waterKey].rank : v / (state.scaleInfo.max || 1)) * 100,
            cls: isSelB ? "is-sel" : "", html: `<span class="lb__v">${val}</span><span class="lb__n">${esc(b.name)}</span>`,
          });
        }
      }
      if (!phone) {
        for (const p of PLACES) list.push({ id: `p${p.t}`, kind: "place", cls: `lb--${p.k}`, lngLat: p.c, priority: 1, droppable: true, minZoom: 7.4, html: esc(p.t) });
      }
      // margin notes: the facts a number alone does not say (overview, roomy screens only)
      if (!sel && !state.only && innerWidth > 1100 && !document.body.classList.contains("is-story")) {
        for (const n of model.notes ?? []) {
          const m = model.byId.get(n.mun);
          if (!m || (n.metrics && !n.metrics.includes(state.metric))) continue;
          list.push({ id: `n${n.mun}`, kind: "note", lngLat: munPoint.get(m.psgc), priority: 5, droppable: true, html: `<b>${esc(m.name)}</b>${esc(n.text)}` });
        }
      }
      labels.set(list);
      updateAway();
    }

    // -------------------------------------------------------------- scale bar + north arrow
    const scaleEl = document.getElementById("mapscale");
    const scaleBar = scaleEl?.querySelector(".mapscale__bar");
    const scaleTxt = scaleEl?.querySelector(".mapscale__t");
    const northEl = document.getElementById("btn-north");
    function updateScale() {
      if (!scaleEl) return;
      const c = map.getCenter();
      const mpp = (40075016.686 * Math.cos((c.lat * Math.PI) / 180)) / (512 * Math.pow(2, map.getZoom()));
      const maxM = mpp * 110;
      const nice = [1, 2, 5, 10, 20, 25, 50, 100, 200].map((k) => k * 1000).filter((m) => m <= maxM).pop() ?? 500;
      scaleBar.style.width = `${(nice / mpp).toFixed(1)}px`;
      scaleTxt.textContent = nice >= 1000 ? `${nice / 1000} km` : `${nice} m`;
      if (northEl) northEl.querySelector("svg").style.transform = `rotate(${-map.getBearing()}deg)`;
    }
    map.on("move", updateScale);
    northEl?.addEventListener("click", () => map.easeTo({ bearing: 0, duration: 700 }));
    updateScale();

    // -------------------------------------------------------------- interaction
    let hoveredMun = null, hoveredBgy = null;
    const setHoverMun = (psgc) => {
      if (hoveredMun === psgc) return;
      for (const src of ["mun", "munCols", "munDiscs"]) {
        if (hoveredMun != null) map.setFeatureState({ source: src, id: hoveredMun }, { hover: false });
        if (psgc != null) map.setFeatureState({ source: src, id: psgc }, { hover: true });
      }
      hoveredMun = psgc;
    };
    const setHoverBgy = (psgc) => {
      if (hoveredBgy === psgc) return;
      for (const src of ["bgy", "bgyCols", "bgyDiscs"]) {
        if (hoveredBgy != null) map.setFeatureState({ source: src, id: hoveredBgy }, { hover: false });
        if (psgc != null) map.setFeatureState({ source: src, id: psgc }, { hover: true });
      }
      hoveredBgy = psgc;
    };
    function pick(point) {
      const layers = ["bgy-col", "bgy-disc", "bgy-ground", "mun-col", "mun-disc", "mun-ground"].filter((id) => map.getLayoutProperty(id, "visibility") !== "none");
      const box = [[point.x - 3, point.y - 3], [point.x + 3, point.y + 3]];
      const fs = map.queryRenderedFeatures(box, { layers });
      const b = fs.find((f) => f.layer.id.startsWith("bgy"));
      const m = fs.find((f) => f.layer.id.startsWith("mun"));
      if (b && state.sel && (b.properties.mun ?? state.sel.psgc) === state.sel.psgc) return { bgy: b.properties.psgc ?? b.id, mun: state.sel.psgc };
      if (m) return { mun: m.properties.psgc ?? m.id };
      return {};
    }
    map.on("mousemove", (e) => {
      if (!state.introDone) return;
      const hit = pick(e.point);
      setHoverBgy(hit.bgy ?? null);
      setHoverMun(hit.bgy ? null : hit.mun ?? null);
      map.getCanvas().style.cursor = hit.mun ? "pointer" : "";
      on.hover?.(hit, e.originalEvent);
    });
    map.getCanvas().addEventListener("mouseleave", () => { setHoverBgy(null); setHoverMun(null); on.hover?.({}, null); });
    // a click made while the columns are still rising is kept and acted on once they settle,
    // rather than silently dropped
    let pendingClick = null;
    map.on("click", (e) => {
      const hit = pick(e.point);
      if (state.introDone) on.click?.(hit);
      else if (hit.mun) pendingClick = hit;
    });

    // -------------------------------------------------------------- camera
    // Moves are not marked "essential": with reduced motion the browser setting turns them into cuts.
    function flyOverview(opts = {}) {
      state.view = { kind: "overview" };
      map.flyTo({ ...camFor(pb), duration: opts.duration ?? 1600, curve: 1.3 });
      updateAway();
    }
    // the core frame (mainland plus the barangays near each other); offshore groups are reached
    // through the edge pointer below
    const frameOf = (m) => m.frame ?? m.bbox;
    // an island group can be a single point: give its frame a sensible minimum size (about 9 km)
    const grow = (b, min = 0.08) => {
      const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, w = Math.max(min, (b[2] - b[0]) * 1.5) / 2, h = Math.max(min, (b[3] - b[1]) * 1.5) / 2;
      return [cx - w, cy - h, cx + w, cy + h];
    };
    function flyToMun(m, opts = {}) {
      state.view = { kind: "mun", m };
      map.flyTo({ ...camFor(frameOf(m), { pitch: 54, bearing: opts.bearing ?? -18, zoomAdj: -0.05 }), duration: opts.duration ?? 1600, curve: 1.4 });
      updateAway();
    }
    function flyToAway(m, opts = {}) {
      if (!m.away) return flyToMun(m, opts);
      state.view = { kind: "away", m };
      map.flyTo({ ...camFor(grow(m.away.box), { pitch: 54, bearing: -18 }), duration: opts.duration ?? 1500, curve: 1.4 });
      updateAway();
    }
    function flyToBgy(b) {
      // keep the municipality (or the island group the barangay belongs to) in frame and lean
      // towards the barangay: context stays readable
      const m = b.mun;
      if (!b.bbox || !m?.bbox) return;
      state.view = { kind: "bgy", b };
      const offshore = m.away?.bgys.includes(b);
      const bb = offshore ? grow(m.away.box) : frameOf(m), cx = (b.bbox[0] + b.bbox[2]) / 2, cy = (b.bbox[1] + b.bbox[3]) / 2;
      const k = offshore ? 0.5 : 0.42, w = (bb[2] - bb[0]) * k, h = (bb[3] - bb[1]) * k;
      map.flyTo({ ...camFor([cx - w, cy - h, cx + w, cy + h], { pitch: 54, bearing: -22 }), duration: 1300 });
      updateAway();
    }
    function refit() {
      const v = state.view;
      const look = { pitch: map.getPitch() || 54, bearing: map.getBearing() };
      const cam = v.kind === "mun" ? camFor(frameOf(v.m), look) : v.kind === "away" ? camFor(grow(v.m.away.box), look) : v.kind === "bgy" ? null : camFor(pb, { pitch: map.getPitch() || 50, bearing: map.getBearing() });
      if (cam) map.jumpTo(cam);
      else if (v.kind === "bgy") flyToBgy(v.b);
      labels.refresh();
      updateAway();
    }


    // -------------------------------------------------------------- the reveal
    // Called once the loader has drawn the coastline: municipal lines fade in, the sheet tilts
    // into 3D and the columns rise from the province centre outward, then the labels settle.
    async function settled(limit = 4000) {
      await new Promise((r) => {
        if (map.loaded() && map.areTilesLoaded()) return r();
        map.once("idle", r);
        setTimeout(r, limit);
      });
    }
    async function reveal() {
      refresh();
      await settled();
      return async function play({ quick = false } = {}) {
        const fast = quick || reduceMotion;
        map.setPaintProperty("mun-line", "line-opacity", 0.5);
        if (!fast) await sleep(350);
        const target = camFor(pb);
        if (fast) map.jumpTo(target);
        else map.easeTo({ ...target, duration: 2400, easing: easeInOut });
        if (!fast) await sleep(200);
        state.revealed = !fast;
        refresh({ ripple: !fast });
        state.revealed = true;
        if (!fast) await sleep(1300);
        state.introDone = true;
        refresh();
        if (pendingClick) { on.click?.(pendingClick); pendingClick = null; }
      };
    }

    // -------------------------------------------------------------- optional layers
    async function setRelief(onOff) {
      failures.dem = 0;
      if (onOff && !map.getSource("sea")) {
        map.addSource("sea", { type: "geojson", data: dataUrl("sea.geojson"), tolerance: 0 });
        // the sea mask sits above the shading, so relief stops at the shoreline
        map.addLayer({ id: "sea-mask", type: "fill", source: "sea", paint: { "fill-color": SEA, "fill-antialias": false } }, "graticule");
      }
      if (onOff) {
        map.setPaintProperty("hillshade", "hillshade-exaggeration", 0);
        map.setLayoutProperty("hillshade", "visibility", "visible");
        await settled();
        // fade the shading in only once every tile has arrived (no blurry-to-sharp popping)
        if (map.getLayoutProperty("hillshade", "visibility") === "visible") map.setPaintProperty("hillshade", "hillshade-exaggeration", 0.42);
      } else {
        map.setLayoutProperty("hillshade", "visibility", "none");
      }
    }
    function setSat(onOff) {
      map.setLayoutProperty("sat", "visibility", onOff ? "visible" : "none");
      failures.sat = 0;
    }
    map.on("moveend", () => on.view?.());
    map.once("idle", () => on.view?.());
    // optional imagery comes from other hosts; when it cannot load, say so and switch it off
    // rather than leave a pressed button that changes nothing
    const failures = { sat: 0, dem: 0 };
    map.on("error", (e) => {
      const id = e?.sourceId;
      if (!(id in failures)) return;
      const layer = id === "sat" ? "sat" : "hillshade";
      if (map.getLayoutProperty(layer, "visibility") !== "visible") return;
      if (++failures[id] === 3) {
        if (id === "sat") setSat(false); else setRelief(false);
        on.fail?.(id === "sat" ? "sat" : "relief");
      }
    });

    return {
      map,
      reveal,
      get state() { return state; },
      // a new measure, scale or place has other classes, so an isolated one is let go
      setMetric(id) { state.metric = id; state.only = null; refresh(); },
      setScope(scope) { state.scope = scope; state.only = null; refresh(); },
      setOnly(k) { state.only = k; refresh(); },
      zoomBy(d) { map.easeTo({ zoom: map.getZoom() + d, duration: 320 }); },
      // the reader's own position, marked only after they ask for it
      setHere(ll) {
        if (!here) {
          const el = Object.assign(document.createElement("div"), { className: "here" });
          el.innerHTML = "<i></i><span>You are here</span>";
          here = new maplibregl.Marker({ element: el, anchor: "center" });
        }
        here.setLngLat(ll).addTo(map);
      },
      select(m, { fly = true } = {}) {
        state.selBgy = null;
        state.only = null;
        state.sel = m;
        refresh();
        if (fly) m ? flyToMun(m) : flyOverview();
        else state.view = m ? { kind: "mun", m } : { kind: "overview" };
        updateAway();
      },
      selectBgy(b, { fly = true } = {}) {
        state.selBgy = b;
        markSelBgy();
        updateLabels();
        if (b && fly) flyToBgy(b);
        if (!b && state.sel) state.view = { kind: "mun", m: state.sel };
        updateAway();
      },
      hoverMun: setHoverMun,
      hoverBgy: setHoverBgy,
      setFlat(flat) {
        state.flat = flat;
        setMode(flat);
        map.easeTo({ pitch: flat ? 0 : 50, bearing: flat ? 0 : map.getBearing() || -12, duration: 800 });
      },
      setRelief,
      setSat,
      flyOverview,
      flyToMun,
      flyToBgy,
      easeCamera(opts) { map.flyTo(opts); },
      jumpCamera(opts) { map.jumpTo(opts); },
      getCamera() { return { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(), padding: map.getPadding() }; },
      camFor,
      provinceBbox: pb,
      resize() { map.resize(); refit(); },
      relabel: updateLabels,
      bgyName,
      // how big a value is drawn right now, for the key: circle radius in 2D, column height in
      // 3D (measured at the centre of the view; perspective makes nearer columns look taller)
      sizeFor(v) {
        const sc = state.scaleInfo;
        if (!sc || sc.categorical || !sc.max) return null;
        const c = map.getCenter(), ll = [c.lng, c.lat], bgyLvl = sc.level === "bgy";
        if (state.flat) return { kind: "r", px: Math.sqrt(v / sc.max) * (bgyLvl ? bgyDiscRef(state.sel) : MUN_DISC_R) * pxPerMetre(ll) };
        const a = map.project(ll), b = projectAt(ll, (v / sc.max) * (bgyLvl ? bgyHeightRef(state.sel) : MUN_MAX_H));
        return { kind: "h", px: Math.hypot(b.x - a.x, b.y - a.y), w: 2 * (bgyLvl ? bgyR.get(state.sel.psgc) : MUN_R) * pxPerMetre(ll) };
      },
    };
  }

  return { map, loaded, outlinePaths, startCam, attach };
}

// ------------------------------------------------------------------ helpers
function bboxOf(fc) {
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  const walk = (c) => {
    if (typeof c[0] === "number") b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[0]), Math.max(b[3], c[1])];
    else c.forEach(walk);
  };
  fc.features.forEach((f) => walk(f.geometry.coordinates));
  return b;
}

function metres(a, b) {
  const k = Math.cos(((a[1] + b[1]) / 2) * (Math.PI / 180));
  return Math.hypot((a[0] - b[0]) * 111320 * k, (a[1] - b[1]) * 110540);
}

// a geographic circle (true metres, so it scales with the map like the land does)
function circle(c, r, props, n = 32) {
  const k = Math.cos((c[1] * Math.PI) / 180);
  const ring = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    ring.push([c[0] + (Math.cos(a) * r) / (111320 * k), c[1] + (Math.sin(a) * r) / 110540]);
  }
  return { type: "Feature", properties: props, geometry: { type: "Polygon", coordinates: [ring] } };
}

function mix(a, b, t) {
  const h = (x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16));
  const A = h(a), B = h(b);
  return "#" + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, "0")).join("");
}

function makeHatch() {
  const s = 16;
  const c = document.createElement("canvas");
  c.width = c.height = s;
  const g = c.getContext("2d");
  g.fillStyle = "#ece5d7";
  g.fillRect(0, 0, s, s);
  g.strokeStyle = "rgba(23,19,15,0.34)";
  g.lineWidth = 1.4;
  g.beginPath();
  for (let o = -s; o <= s * 2; o += 8) { g.moveTo(o, s); g.lineTo(o + s, 0); }
  g.stroke();
  return g.getImageData(0, 0, s, s);
}

import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// v6 resolves its worker next to the bundle by default; let Vite emit it as an asset instead.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
maplibregl.setWorkerUrl(new URL(workerUrl, import.meta.url).href);
import { RAMP, WATER, METRIC, munValue, bgyValue, esc, dataUrl } from "./data.js";

// ------------------------------------------------------------------ the paper model
// The map is drawn as a physical relief model on a sun-bleached sheet: bone land, grey-green sea,
// carbon-ink coastlines, and prisms in one straw-to-oxblood family. Nothing is ever extruded to
// zero height (zero-height prisms z-fight with the ground), and nothing streams in by default.
const PAPER = "#efe8da";
const SEA = "#d5d5cb";
const LAND = "#e6e0d2";
const LAND_NEAR = "#e9e3d5";
const GROUND = "#f5efe3";
const INK = "#17130f";
const DIM = "#e4dccd";
const SUN = "#e0461d";

const MUN_MAX_H = 8500; // metres for the tallest municipality prism
const BGY_MAX_H = 6000; // metres for the tallest barangay column
const MUN_SLAB = 160; // resting height before the reveal, and the floor for tiny values
const MUN_NA = 110; // "not reported" slabs: hatched, low, never zero
const BGY_NA = 70;
const ISLET_H = 240; // islets keep their municipality's colour but stay low
const EMPTY = { type: "FeatureCollection", features: [] };
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const ease = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Atlas annotations around the province (water bodies in italic, neighbours in small caps).
const PLACES = [
  { t: "Philippine Sea", c: [122.62, 14.62], k: "sea" },
  { t: "Lamon Bay", c: [122.12, 14.36], k: "sea" },
  { t: "San Miguel Bay", c: [123.26, 13.84], k: "sea" },
  { t: "Camarines Sur", c: [122.92, 13.74], k: "land" },
  { t: "Quezon", c: [122.44, 13.87], k: "land" },
];

export function createMap(container, { provinceLines }) {
  const pb = bboxOf(provinceLines);
  const center = [(pb[0] + pb[2]) / 2, (pb[1] + pb[3]) / 2];
  const geo = (data = EMPTY, extra = {}) => ({ type: "geojson", data, tolerance: 0, ...extra });

  const map = new maplibregl.Map({
    container,
    attributionControl: false,
    center,
    zoom: 8.5,
    maxPitch: 72,
    minZoom: 5,
    renderWorldCopies: false,
    fadeDuration: 0,
    pixelRatio: Math.min(devicePixelRatio || 1, 2),
    style: {
      version: 8,
      light: { anchor: "viewport", color: "#fff2df", intensity: 0.26, position: [1.25, 205, 32] },
      sky: { "sky-color": PAPER, "horizon-color": PAPER, "fog-color": PAPER, "sky-horizon-blend": 1, "horizon-fog-blend": 1, "fog-ground-blend": 1, "atmosphere-blend": 0 },
      sources: {
        world: geo(),
        context: geo(),
        coast: geo(),
        borders: geo(),
        graticule: geo(),
        province: geo(),
        provinceLines: geo(provinceLines, { lineMetrics: true }),
        mun: geo(EMPTY, { promoteId: "psgc" }),
        munSolid: geo(EMPTY, { promoteId: "psgc" }),
        bgy: geo(EMPTY, { promoteId: "psgc" }),
        munPts: geo(EMPTY, { promoteId: "psgc" }),
        // Optional layers: their tiles load only when switched on (a source with no visible layer is idle).
        dem: { type: "raster-dem", tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], encoding: "terrarium", tileSize: 256, maxzoom: 12 },
        sat: { type: "raster", tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"], tileSize: 256, maxzoom: 18 },
      },
      layers: [
        { id: "bg", type: "background", paint: { "background-color": SEA } },
        { id: "world", type: "fill", source: "world", paint: { "fill-color": LAND, "fill-antialias": false } },
        { id: "context", type: "fill", source: "context", paint: { "fill-color": LAND_NEAR, "fill-antialias": false } },
        { id: "cn-ground", type: "fill", source: "province", paint: { "fill-color": GROUND, "fill-antialias": false } },
        { id: "sat", type: "raster", source: "sat", layout: { visibility: "none" }, paint: { "raster-opacity": 0.62, "raster-saturation": -0.9, "raster-contrast": 0.1, "raster-brightness-min": 0.32, "raster-fade-duration": 400 } },
        {
          id: "hillshade", type: "hillshade", source: "dem", layout: { visibility: "none" },
          paint: { "hillshade-exaggeration": 0, "hillshade-exaggeration-transition": { duration: 1200 }, "hillshade-shadow-color": "#6d5a43", "hillshade-highlight-color": "#fffaf0", "hillshade-accent-color": "#8c7a62", "hillshade-illumination-direction": 315 },
        },
        { id: "graticule", type: "line", source: "graticule", paint: { "line-color": INK, "line-opacity": 0.07, "line-width": 0.6 } },
        { id: "world-line", type: "line", source: "world", paint: { "line-color": INK, "line-opacity": 0.22, "line-width": 0.6 } },
        { id: "coast", type: "line", source: "coast", paint: { "line-color": INK, "line-opacity": 0.34, "line-width": 0.75 } },
        { id: "borders", type: "line", source: "borders", paint: { "line-color": INK, "line-opacity": 0.3, "line-width": 0.7, "line-dasharray": [3, 2.5] } },
        // flat (2D) thematic fills; hidden in 3D so nothing sits under the prisms
        { id: "mun-flat", type: "fill", source: "mun", layout: { visibility: "none" }, paint: { "fill-color": seqColor(), "fill-opacity": 0, "fill-opacity-transition": { duration: 500 } } },
        { id: "mun-na-flat", type: "fill", source: "mun", layout: { visibility: "none" }, filter: ["==", ["get", "psgc"], -1], paint: { "fill-pattern": "hatch", "fill-opacity": 0, "fill-opacity-transition": { duration: 500 } } },
        { id: "bgy-flat", type: "fill", source: "bgy", layout: { visibility: "none" }, filter: ["==", ["get", "mun"], -1], paint: { "fill-color": seqColor(), "fill-opacity": 0, "fill-opacity-transition": { duration: 500 } } },
        { id: "bgy-na-flat", type: "fill", source: "bgy", layout: { visibility: "none" }, filter: ["==", ["get", "mun"], -1], paint: { "fill-pattern": "hatch", "fill-opacity": 0, "fill-opacity-transition": { duration: 500 } } },
        { id: "mun-line", type: "line", source: "mun", paint: { "line-color": INK, "line-opacity": 0, "line-opacity-transition": { duration: 900 }, "line-width": 0.6 } },
        { id: "bgy-line", type: "line", source: "bgy", filter: ["==", ["get", "mun"], -1], paint: { "line-color": INK, "line-opacity": 0.4, "line-width": 0.5 } },
        { id: "province-trace", type: "line", source: "provinceLines", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": INK, "line-width": 1.5, "line-opacity": 0.9 } },
        { id: "pulse", type: "circle", source: "munPts", filter: ["in", ["get", "psgc"], ["literal", []]], paint: { "circle-radius": 10, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": WATER.critical.color, "circle-stroke-width": 1.5, "circle-stroke-opacity": 0.7, "circle-pitch-alignment": "map" } },
        { id: "mun-hover", type: "line", source: "mun", paint: { "line-color": INK, "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 2, 0] } },
        { id: "mun-sel", type: "line", source: "mun", filter: ["==", ["get", "psgc"], -1], paint: { "line-color": INK, "line-width": 2.2 } },
        { id: "bgy-hover", type: "line", source: "bgy", filter: ["==", ["get", "mun"], -1], paint: { "line-color": INK, "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 1.8, ["boolean", ["feature-state", "sel"], false], 2.4, 0] } },
        // the model: prisms. Opacity is 1 (never translucent), so the ground never shows through.
        extrusion("mun-3d", "munSolid", seqColor(), ["==", ["get", "psgc"], -1]),
        extrusion("mun-3d-islet", "munSolid", seqColor(), ["==", ["get", "psgc"], -1], ISLET_H),
        extrusion("mun-na-3d", "munSolid", null, ["==", ["get", "psgc"], -1]),
        extrusion("bgy-3d", "bgy", seqColor(), ["==", ["get", "mun"], -1]),
        extrusion("bgy-na-3d", "bgy", null, ["==", ["get", "mun"], -1]),
      ],
    },
  });

  function extrusion(id, source, color, filter, cap) {
    const h = ["coalesce", ["feature-state", "h"], 0];
    const l = {
      id, type: "fill-extrusion", source,
      paint: {
        "fill-extrusion-height": cap ? ["min", h, cap] : h,
        "fill-extrusion-base": 0,
        "fill-extrusion-opacity": 0,
        "fill-extrusion-opacity-transition": { duration: 700 },
        "fill-extrusion-vertical-gradient": true,
      },
    };
    if (color) l.paint["fill-extrusion-color"] = color;
    else l.paint["fill-extrusion-pattern"] = "hatch";
    if (filter) l.filter = filter;
    return l;
  }

  // hatch pattern for "not reported": ink lines on paper, the same swatch the legend shows
  const hatch = makeHatch();
  const addHatch = () => { if (!map.hasImage("hatch")) map.addImage("hatch", hatch, { pixelRatio: 1 }); };
  map.on("styleimagemissing", (e) => e.id === "hatch" && addHatch());
  const loaded = new Promise((resolve) => map.on("load", () => { addHatch(); resolve(); }));

  // ---------------------------------------------------------------- camera helpers (usable before data)
  const panelPad = () => {
    const w = innerWidth;
    const story = document.body.classList.contains("is-story");
    if (w <= 760) return story ? { top: 130, bottom: 290, left: 18, right: 18 } : { top: 104, bottom: innerHeight * 0.44 + 84, left: 18, right: 18 };
    if (story) return { top: 120, bottom: 120, left: 520, right: 80 };
    const panel = document.getElementById("panel")?.offsetWidth ?? 420;
    const index = document.getElementById("index")?.offsetWidth ?? 300;
    return { top: 96, bottom: 150, left: index + 56, right: panel + 56 };
  };
  const state = { flat: false };
  function camFor(bb, { pitch = 52, bearing = -14, zoomAdj = 0 } = {}) {
    const cam = map.cameraForBounds([[bb[0], bb[1]], [bb[2], bb[3]]], { padding: panelPad(), bearing });
    const phone = innerWidth <= 760;
    return { center: cam.center, zoom: cam.zoom + zoomAdj, bearing, pitch: state.flat ? 0 : phone ? Math.min(pitch, 44) : pitch };
  }
  // The loader draws the coastline exactly where the map will: same camera, flat, north up.
  const startCam = () => camFor(pb, { pitch: 0, bearing: 0, zoomAdj: 0.15 });
  map.jumpTo(startCam());

  function outlinePaths() {
    const lines = provinceLines.features.flatMap((f) => (f.geometry.type === "LineString" ? [f.geometry.coordinates] : f.geometry.coordinates));
    return lines.map((l) => "M" + l.map((c) => { const p = map.project(c); return `${p.x.toFixed(1)},${p.y.toFixed(1)}`; }).join("L"));
  }

  // ---------------------------------------------------------------- colours
  function seqColor() {
    const t = ["min", 1, ["+", ["coalesce", ["feature-state", "t"], 0], ["case", ["boolean", ["feature-state", "hover"], false], 0.16, 0]]];
    const stops = RAMP.flatMap((c, i) => [i / (RAMP.length - 1), c]);
    return ["case", ["boolean", ["feature-state", "dim"], false], DIM, ["interpolate", ["linear"], t, ...stops]];
  }
  function catColor() {
    return [
      "case",
      ["boolean", ["feature-state", "dim"], false], DIM,
      ["boolean", ["feature-state", "hover"], false],
      ["match", ["coalesce", ["feature-state", "cat"], 0], 3, "#7e140e", 2, "#a86c0c", 1, "#2b5a41", DIM],
      ["match", ["coalesce", ["feature-state", "cat"], 0], 3, WATER.critical.color, 2, WATER.below.color, 1, WATER.normal.color, DIM],
    ];
  }

  // ================================================================ attach data
  function attach(model, on) {
    const { mun, bgy, munPts, muns } = model;
    for (const [id, d] of Object.entries({ world: model.world, context: model.context, coast: model.coast, borders: model.borders, graticule: model.graticule, province: model.province, mun, munSolid: model.munSolids, bgy, munPts })) {
      map.getSource(id).setData(d);
    }
    Object.assign(state, {
      metric: "farmers",
      sel: null,
      selBgy: null,
      heights: new Map(),
      tweens: new Map(),
      raf: null,
      revealed: false,
      introDone: false,
      bgyScaleMax: {},
      shownBgyFor: null,
    });
    for (const mt of Object.keys(METRIC)) {
      let mx = 0;
      for (const m of muns) for (const b of m.barangays) mx = Math.max(mx, bgyValue(b, mt) ?? 0);
      state.bgyScaleMax[mt] = mx;
    }
    const bgyByMun = new Map();
    for (const f of bgy.features) {
      if (!bgyByMun.has(f.properties.mun)) bgyByMun.set(f.properties.mun, []);
      bgyByMun.get(f.properties.mun).push(f.properties.psgc);
    }

    function applyColorMode() {
      const c = METRIC[state.metric].categorical ? catColor() : seqColor();
      for (const [id, prop] of [["mun-3d", "fill-extrusion-color"], ["mun-3d-islet", "fill-extrusion-color"], ["bgy-3d", "fill-extrusion-color"], ["mun-flat", "fill-color"], ["bgy-flat", "fill-color"]]) map.setPaintProperty(id, prop, c);
    }

    // -------------------------------------------------------------- heights
    const mkey = (psgc) => `m${psgc}`;
    const bkey = (psgc) => `b${psgc}`;
    function setTarget(key, to, delay = 0, dur = 1100) {
      const from = state.heights.get(key) ?? to;
      if (reduceMotion || from === to) {
        state.tweens.delete(key);
        state.heights.set(key, to);
        writeHeight(key, to);
        return;
      }
      state.tweens.set(key, { from, to, start: performance.now() + delay, dur });
      kick();
    }
    function jumpHeight(key, h) {
      state.tweens.delete(key);
      state.heights.set(key, h);
      writeHeight(key, h);
    }
    function writeHeight(key, h) {
      if (key[0] === "m") map.setFeatureState({ source: "munSolid", id: Number(key.slice(1)) }, { h });
      else map.setFeatureState({ source: "bgy", id: Number(key.slice(1)) }, { h });
    }
    // municipal state lives on both the outline source (2D, lines) and the solids (3D)
    const setMun = (id, st) => {
      map.setFeatureState({ source: "mun", id }, st);
      map.setFeatureState({ source: "munSolid", id }, st);
    };
    function kick() {
      if (state.raf) return;
      const step = (now) => {
        let active = false;
        for (const [key, tw] of state.tweens) {
          const p = (now - tw.start) / tw.dur;
          if (p < 0) { active = true; continue; }
          const v = p >= 1 ? tw.to : tw.from + (tw.to - tw.from) * ease(p);
          state.heights.set(key, v);
          writeHeight(key, v);
          if (p >= 1) state.tweens.delete(key); else active = true;
        }
        state.raf = active ? requestAnimationFrame(step) : null;
      };
      state.raf = requestAnimationFrame(step);
    }
    const munPoint = new Map(munPts.features.map((f) => [f.properties.psgc, f.geometry.coordinates]));
    const rippleDelay = (c) => Math.hypot(c[0] - center[0], c[1] - center[1]) * 1400;

    function munT(m) {
      const mt = state.metric;
      const v = munValue(m, mt);
      if (v == null) return null;
      if (mt === "water") return (v / 3) * 0.75;
      const max = Math.max(...muns.map((x) => munValue(x, mt) ?? 0)) || 1;
      return v / max;
    }
    function bgyT(b) {
      const v = bgyValue(b, state.metric);
      if (v == null) return null;
      if (state.metric === "water") return (v / 3) * 0.75;
      return v / (state.bgyScaleMax[state.metric] || 1);
    }

    function refresh({ ripple = false } = {}) {
      const mt = state.metric;
      const sel = state.sel;
      const showBgy = !!sel && sel.barangays.some((b) => bgyValue(b, mt) != null);
      const na = [];
      for (const m of muns) {
        const t = munT(m);
        const isSel = sel === m;
        const dim = !!sel && !isSel;
        if (t == null) na.push(m.psgc);
        setMun(m.psgc, { t: t ?? 0, cat: mt === "water" ? munValue(m, "water") ?? 0 : 0, dim });
        let h;
        if (!state.revealed) h = t == null ? MUN_NA : MUN_SLAB;
        else if (t == null) h = dim ? MUN_NA * 0.7 : MUN_NA;
        else if (isSel) h = Math.max(t, 0.02) * 2600;
        else if (dim) h = Math.max(t * 1500, 90);
        else h = Math.max(t, 0.02) * MUN_MAX_H;
        setTarget(mkey(m.psgc), h, ripple ? rippleDelay(munPoint.get(m.psgc)) : 0, ripple ? 1500 : 1100);
      }
      // the selected municipality steps aside when its barangays take over
      const hidden = showBgy ? sel.psgc : -1;
      const notHidden = ["!=", ["get", "psgc"], hidden];
      // with a municipality selected, the others are quiet paper context: no hatching on them
      const isNa = ["in", ["get", "psgc"], ["literal", sel ? na.filter((id) => id === sel.psgc) : na]];
      map.setFilter("mun-3d", ["all", notHidden, ["!", isNa], ["==", ["get", "part"], "main"]]);
      map.setFilter("mun-3d-islet", ["all", notHidden, ["!", isNa], ["==", ["get", "part"], "islet"]]);
      map.setFilter("mun-flat", ["all", notHidden, ["!", isNa]]);
      map.setFilter("mun-na-3d", ["all", notHidden, isNa]);
      map.setFilter("mun-na-flat", ["all", notHidden, isNa]);
      map.setFilter("mun-sel", ["==", ["get", "psgc"], sel ? sel.psgc : -1]);

      // barangays
      const visibleMun = showBgy ? sel.psgc : -1;
      const bgyNa = [];
      if (showBgy) {
        const fresh = state.shownBgyFor !== sel.psgc;
        const startH = state.heights.get(mkey(sel.psgc)) ?? MUN_SLAB;
        const ids = bgyByMun.get(sel.psgc) ?? [];
        const rows = new Map(sel.barangays.filter((b) => b.psgc).map((b) => [b.psgc, b]));
        ids.forEach((id, i) => {
          const b = rows.get(id);
          const t = b ? bgyT(b) : null;
          if (t == null) bgyNa.push(id);
          map.setFeatureState({ source: "bgy", id }, { t: t ?? 0, cat: mt === "water" && b ? bgyValue(b, "water") ?? 0 : 0, sel: state.selBgy?.psgc === id });
          const h = t == null ? BGY_NA : Math.max(t, 0.03) * BGY_MAX_H;
          // the municipality's block splits into its barangays: every column starts at the block's height
          if (fresh) jumpHeight(bkey(id), startH);
          setTarget(bkey(id), h, fresh ? 120 + i * 12 : 0, 950);
        });
        state.shownBgyFor = sel.psgc;
      } else state.shownBgyFor = null;
      const inMun = ["==", ["get", "mun"], visibleMun];
      const bNa = ["in", ["get", "psgc"], ["literal", bgyNa]];
      map.setFilter("bgy-3d", ["all", inMun, ["!", bNa]]);
      map.setFilter("bgy-flat", ["all", inMun, ["!", bNa]]);
      map.setFilter("bgy-na-3d", ["all", inMun, bNa]);
      map.setFilter("bgy-na-flat", ["all", inMun, bNa]);
      for (const id of ["bgy-line", "bgy-hover"]) map.setFilter(id, ["==", ["get", "mun"], sel ? sel.psgc : -1]);

      // pulse rings for critical water
      const critical = muns.filter((m) => m.waterKey === "critical").map((m) => m.psgc);
      map.setFilter("pulse", ["in", ["get", "psgc"], ["literal", mt === "water" && !sel && state.introDone ? critical : []]]);
      updateLabels();
    }

    function setMode(flat) {
      const ext = ["mun-3d", "mun-3d-islet", "mun-na-3d", "bgy-3d", "bgy-na-3d"];
      const flats = ["mun-flat", "mun-na-flat", "bgy-flat", "bgy-na-flat"];
      for (const id of ext) map.setPaintProperty(id, "fill-extrusion-opacity", flat ? 0 : 1);
      for (const id of flats) {
        if (flat) map.setLayoutProperty(id, "visibility", "visible");
        map.setPaintProperty(id, "fill-opacity", flat ? (id.includes("na") ? 0.9 : 0.92) : 0);
      }
      clearTimeout(setMode.t);
      if (!flat) setMode.t = setTimeout(() => flats.forEach((id) => map.setLayoutProperty(id, "visibility", "none")), 520);
    }

    // -------------------------------------------------------------- labels (DOM markers)
    const munLabels = new Map();
    for (const m of muns) {
      const el = document.createElement("div");
      el.className = "mlabel";
      el.innerHTML = `<div class="mlabel__v"></div><div class="mlabel__n">${esc(m.name)}</div>`;
      const mk = new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat(munPoint.get(m.psgc));
      munLabels.set(m.psgc, { el, mk, v: el.querySelector(".mlabel__v") });
    }
    const placeMarkers = PLACES.map((p) => {
      const el = document.createElement("div");
      el.className = `alabel alabel--${p.k}`;
      el.textContent = p.t;
      return new maplibregl.Marker({ element: el, anchor: "center", pitchAlignment: "map", rotationAlignment: "map" }).setLngLat(p.c);
    });
    let bgyMarkers = [];
    function updateLabels() {
      const mt = METRIC[state.metric];
      const showMun = state.introDone && map.getZoom() > 7.5;
      for (const m of muns) {
        const L = munLabels.get(m.psgc);
        if (showMun && !L.added) { L.mk.addTo(map); L.added = true; }
        if (!showMun && L.added) { L.mk.remove(); L.added = false; }
        const v = munValue(m, state.metric);
        L.v.textContent = mt.categorical ? (m.waterKey === "none" ? "n/r" : WATER[m.waterKey].label) : v == null ? "n/r" : mt.fmtShort(v);
        L.el.classList.toggle("is-na", v == null);
        L.el.classList.toggle("is-dim", !!state.sel);
        L.el.dataset.p = state.sel ? -1 : v ?? -0.5;
      }
      bgyMarkers.forEach((x) => x.remove());
      bgyMarkers = [];
      if (state.sel && state.introDone) {
        const top = state.sel.barangays
          .filter((b) => b.psgc && b.bbox)
          .map((b) => ({ b, v: bgyValue(b, state.metric) }))
          .filter((x) => x.v != null)
          .sort((a, z) => z.v - a.v)
          .slice(0, 10);
        for (const { b, v } of top) {
          const el = document.createElement("div");
          el.className = "mlabel mlabel--bgy";
          const val = mt.categorical ? WATER[b.waterKey].label : mt.fmtShort ? mt.fmtShort(v) : v;
          el.innerHTML = `<div class="mlabel__v">${esc(val)}</div><div class="mlabel__n">${esc(b.name)}</div>`;
          const c = labelPoint(b.psgc) ?? [(b.bbox[0] + b.bbox[2]) / 2, (b.bbox[1] + b.bbox[3]) / 2];
          el.dataset.p = 1e9 + v;
          bgyMarkers.push(new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat(c).addTo(map));
        }
      }
    }
    map.on("zoomend", () => updateLabels());

    // Hide labels that would overlap a more important one (higher value wins).
    let declutterQueued = false;
    function declutter() {
      declutterQueued = false;
      const els = [...container.querySelectorAll(".mlabel:not(.is-dim)")].map((el) => ({ el, p: +el.dataset.p || 0 })).sort((a, b) => b.p - a.p);
      const placed = [];
      for (const { el } of els) {
        const r = el.getBoundingClientRect();
        const box = { l: r.left - 4, r: r.right + 4, t: r.top - 2, b: r.bottom + 2 };
        const hit = placed.some((q) => box.l < q.r && box.r > q.l && box.t < q.b && box.b > q.t);
        el.classList.toggle("is-hidden", hit);
        if (!hit) placed.push(box);
      }
    }
    map.on("render", () => { if (!declutterQueued) { declutterQueued = true; requestAnimationFrame(declutter); } });

    const bgyLabelPt = new Map();
    function labelPoint(psgc) {
      if (bgyLabelPt.has(psgc)) return bgyLabelPt.get(psgc);
      const f = bgy.features.find((x) => x.properties.psgc === psgc);
      const p = f ? polylabelish(f.geometry) : null;
      bgyLabelPt.set(psgc, p);
      return p;
    }

    // -------------------------------------------------------------- interaction
    let hoveredMun = null, hoveredBgy = null;
    const setHoverMun = (psgc) => {
      if (hoveredMun === psgc) return;
      if (hoveredMun != null) setMun(hoveredMun, { hover: false });
      hoveredMun = psgc;
      if (psgc != null) setMun(psgc, { hover: true });
    };
    const setHoverBgy = (psgc) => {
      if (hoveredBgy === psgc) return;
      if (hoveredBgy != null) map.setFeatureState({ source: "bgy", id: hoveredBgy }, { hover: false });
      hoveredBgy = psgc;
      if (psgc != null) map.setFeatureState({ source: "bgy", id: psgc }, { hover: true });
    };
    function pick(point) {
      const layers = state.flat ? ["bgy-flat", "bgy-na-flat", "mun-flat", "mun-na-flat"] : ["bgy-3d", "bgy-na-3d", "mun-3d", "mun-3d-islet", "mun-na-3d"];
      const fs = map.queryRenderedFeatures(point, { layers });
      const b = fs.find((f) => f.layer.id.startsWith("bgy"));
      const m = fs.find((f) => f.layer.id.startsWith("mun"));
      if (b && state.sel && b.properties.mun === state.sel.psgc) return { bgy: b.properties.psgc, mun: b.properties.mun };
      if (m) return { mun: m.properties.psgc };
      return {};
    }
    // a surveyor's readout that follows the cursor
    const coord = document.createElement("div");
    coord.className = "coord";
    container.appendChild(coord);
    map.on("mousemove", (e) => {
      coord.textContent = `${dms(e.lngLat.lat, "N", "S")}  ${dms(e.lngLat.lng, "E", "W")}`;
      coord.style.transform = `translate(${e.point.x + 14}px, ${e.point.y + 16}px)`;
      coord.classList.add("is-on");
      if (!state.introDone) return;
      const hit = pick(e.point);
      setHoverBgy(hit.bgy ?? null);
      setHoverMun(hit.bgy ? null : hit.mun ?? null);
      map.getCanvas().style.cursor = hit.mun ? "pointer" : "crosshair";
      coord.classList.toggle("is-hit", !!hit.mun);
      on.hover?.(hit, e.originalEvent);
    });
    map.getCanvas().addEventListener("mouseleave", () => { coord.classList.remove("is-on"); setHoverBgy(null); setHoverMun(null); on.hover?.({}, null); });
    map.on("click", (e) => { if (state.introDone) on.click?.(pick(e.point)); });

    // -------------------------------------------------------------- camera
    function flyOverview(opts = {}) {
      map.flyTo({ ...camFor(pb, { zoomAdj: 0.15 }), duration: opts.duration ?? 1800, curve: 1.3, essential: true });
    }
    function flyToMun(m, opts = {}) {
      map.flyTo({ ...camFor(m.bbox, { pitch: 56, bearing: opts.bearing ?? -20, zoomAdj: -0.1 }), duration: opts.duration ?? 1800, curve: 1.4, essential: true });
    }
    function flyToBgy(b) {
      if (!b.bbox) return;
      map.flyTo({ ...camFor(b.bbox, { pitch: 58, bearing: -28, zoomAdj: -1.2 }), duration: 1400, essential: true });
    }

    // -------------------------------------------------------------- the reveal
    // Called once the loader has drawn the coastline. Sequence: the paper world appears around the
    // inked outline, municipal lines fade in, the sheet tilts into 3D and the prisms rise from the
    // province centre outward, then labels and place names settle.
    async function settled() {
      await new Promise((r) => {
        if (map.loaded() && map.areTilesLoaded()) return r();
        map.once("idle", r);
        setTimeout(r, 4000);
      });
    }
    async function reveal() {
      refresh();
      await settled();
      return async function play() {
        map.setPaintProperty("mun-line", "line-opacity", 0.5);
        if (!reduceMotion) await sleep(450);
        placeMarkers.forEach((mk) => mk.addTo(map));
        const target = camFor(pb, { zoomAdj: 0.15 });
        if (reduceMotion) map.jumpTo(target);
        else map.easeTo({ ...target, duration: 3000, easing: easeInOut, essential: true });
        if (!reduceMotion) await sleep(250);
        for (const id of ["mun-3d", "mun-3d-islet", "mun-na-3d", "bgy-3d", "bgy-na-3d"]) map.setPaintProperty(id, "fill-extrusion-opacity", 1);
        state.revealed = true;
        refresh({ ripple: true });
        if (!reduceMotion) await sleep(2700);
        state.introDone = true;
        refresh();
      };
    }

    // pulse rings
    if (!reduceMotion) {
      const pulse = () => {
        if (state.metric === "water" && state.introDone) {
          const p = ((performance.now() / 1000) % 2.2) / 2.2;
          map.setPaintProperty("pulse", "circle-radius", 8 + p * 40);
          map.setPaintProperty("pulse", "circle-stroke-opacity", 0.75 * (1 - p));
        }
        setTimeout(() => requestAnimationFrame(pulse), 50);
      };
      pulse();
    }

    // -------------------------------------------------------------- optional layers
    async function setRelief(onOff) {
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
    }

    applyColorMode();
    return {
      map,
      reveal,
      get state() { return state; },
      setMetric(id) { state.metric = id; applyColorMode(); refresh(); },
      select(m, { fly = true } = {}) {
        if (state.selBgy?.psgc) map.setFeatureState({ source: "bgy", id: state.selBgy.psgc }, { sel: false });
        state.selBgy = null;
        state.sel = m;
        refresh();
        if (fly) m ? flyToMun(m) : flyOverview();
      },
      selectBgy(b, { fly = true } = {}) {
        if (state.selBgy?.psgc) map.setFeatureState({ source: "bgy", id: state.selBgy.psgc }, { sel: false });
        state.selBgy = b;
        if (b?.psgc) map.setFeatureState({ source: "bgy", id: b.psgc }, { sel: true });
        if (b && fly) flyToBgy(b);
      },
      hoverMun: setHoverMun,
      hoverBgy: setHoverBgy,
      setFlat(flat) {
        state.flat = flat;
        setMode(flat);
        map.easeTo({ pitch: flat ? 0 : 52, duration: 900 });
      },
      setRelief,
      setSat,
      flyOverview,
      flyToMun,
      flyToBgy,
      easeCamera(opts) { map.flyTo({ ...opts, essential: true }); },
      camFor,
      provinceBbox: pb,
      resize() { map.resize(); },
    };
  }

  return { map, loaded, outlinePaths, startCam, attach };
}

// ------------------------------------------------------------------ helpers
function dms(v, pos, neg) {
  const a = Math.abs(v);
  const d = Math.floor(a);
  const m = (a - d) * 60;
  return `${d}°${m.toFixed(1).padStart(4, "0")}′${v >= 0 ? pos : neg}`;
}

function bboxOf(fc) {
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  const walk = (c) => {
    if (typeof c[0] === "number") b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[0]), Math.max(b[3], c[1])];
    else c.forEach(walk);
  };
  fc.features.forEach((f) => walk(f.geometry.coordinates));
  return b;
}

// Label anchor: centroid of the largest ring (cheap polylabel stand-in).
function polylabelish(g) {
  const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  let best = null, bestA = -1;
  for (const p of polys) {
    const ring = p[0];
    let a = 0, cx = 0, cy = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
      a += f; cx += (ring[j][0] + ring[i][0]) * f; cy += (ring[j][1] + ring[i][1]) * f;
    }
    if (Math.abs(a) > bestA) { bestA = Math.abs(a); best = a ? [cx / (3 * a), cy / (3 * a)] : ring[0]; }
  }
  return best;
}

function makeHatch() {
  const s = 16;
  const c = document.createElement("canvas");
  c.width = c.height = s;
  const g = c.getContext("2d");
  g.fillStyle = "#e3dccd";
  g.fillRect(0, 0, s, s);
  g.strokeStyle = "rgba(23,19,15,0.3)";
  g.lineWidth = 1.2;
  g.beginPath();
  for (let o = -s; o <= s * 2; o += 8) { g.moveTo(o, s); g.lineTo(o + s, 0); }
  g.stroke();
  return g.getImageData(0, 0, s, s);
}

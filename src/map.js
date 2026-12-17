import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// v6 resolves its worker next to the bundle by default; let Vite emit it as an asset instead.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
maplibregl.setWorkerUrl(new URL(workerUrl, import.meta.url).href);
import { RAMP, WATER, METRIC, munValue, bgyValue, fmt, esc } from "./data.js";

const MUN_MAX_H = 8500; // metres for the tallest municipality prism
const BGY_MAX_H = 6000; // metres for the tallest barangay column
const NA_COLOR = "#1b212c";
const DIM_COLOR = "#121821";
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const ease = (t) => 1 - Math.pow(1 - t, 3);

export function createMap(container, model, on) {
  const { mun, bgy, munPts, province, context, world, muns } = model;
  const pb = bboxOf(province);
  const center = [(pb[0] + pb[2]) / 2, (pb[1] + pb[3]) / 2];

  const map = new maplibregl.Map({
    container,
    attributionControl: false,
    center: [121.6, 12.4],
    zoom: 1.7,
    pitch: 0,
    bearing: 0,
    maxPitch: 75,
    renderWorldCopies: false,
    fadeDuration: 0,
    style: {
      version: 8,
      projection: { type: "globe" },
      sky: {
        "sky-color": "#05080e",
        "horizon-color": "#3a1a0a",
        "fog-color": "#06090f",
        "sky-horizon-blend": 0.55,
        "horizon-fog-blend": 0.7,
        "fog-ground-blend": 0.82,
        "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 5, 0.6, 8, 0],
      },
      sources: {
        world: { type: "geojson", data: world },
        context: { type: "geojson", data: context },
        province: { type: "geojson", data: province },
        mun: { type: "geojson", data: mun, promoteId: "psgc" },
        bgy: { type: "geojson", data: bgy, promoteId: "psgc" },
        munPts: { type: "geojson", data: munPts, promoteId: "psgc" },
        dem: {
          type: "raster-dem",
          tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
          encoding: "terrarium",
          tileSize: 256,
          maxzoom: 12,
        },
        sat: {
          type: "raster",
          tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
          tileSize: 256,
          maxzoom: 18,
        },
      },
      layers: [
        { id: "bg", type: "background", paint: { "background-color": "#060a11" } },
        { id: "world", type: "fill", source: "world", paint: { "fill-color": "#111722" } },
        { id: "context", type: "fill", source: "context", paint: { "fill-color": "#151c27" } },
        { id: "sat", type: "raster", source: "sat", layout: { visibility: "none" }, paint: { "raster-opacity": 0.85, "raster-saturation": -0.5, "raster-brightness-max": 0.75 } },
        {
          id: "hillshade", type: "hillshade", source: "dem",
          paint: {
            "hillshade-exaggeration": 0.55,
            "hillshade-shadow-color": "#020306",
            "hillshade-highlight-color": "rgba(255, 196, 140, 0.20)",
            "hillshade-accent-color": "#0b0f16",
            "hillshade-illumination-direction": 315,
          },
        },
        { id: "context-line", type: "line", source: "context", paint: { "line-color": "#2a3444", "line-width": 0.8 } },
        { id: "world-line", type: "line", source: "world", paint: { "line-color": "#1f2733", "line-width": 0.6 } },
        { id: "province-glow", type: "line", source: "province", paint: { "line-color": "#ff7a1f", "line-width": 14, "line-blur": 14, "line-opacity": 0.3 } },
        { id: "province-edge", type: "line", source: "province", paint: { "line-color": "#ffb366", "line-width": 1.1, "line-opacity": 0.7 } },
        { id: "mun-flat", type: "fill", source: "mun", paint: { "fill-color": seqColor(), "fill-opacity": 0.35 } },
        { id: "mun-na", type: "fill", source: "mun", paint: { "fill-pattern": "hatch", "fill-opacity": ["case", ["boolean", ["feature-state", "na"], false], 0.9, 0] } },
        { id: "bgy-flat", type: "fill", source: "bgy", filter: ["==", ["get", "mun"], -1], paint: { "fill-color": seqColor(), "fill-opacity": 0.55 } },
        { id: "bgy-na", type: "fill", source: "bgy", filter: ["==", ["get", "mun"], -1], paint: { "fill-pattern": "hatch", "fill-opacity": ["case", ["boolean", ["feature-state", "na"], false], 0.7, 0] } },
        { id: "mun-line", type: "line", source: "mun", paint: { "line-color": "#ffffff", "line-opacity": 0.22, "line-width": 0.8 } },
        { id: "bgy-line", type: "line", source: "bgy", filter: ["==", ["get", "mun"], -1], paint: { "line-color": "#ffffff", "line-opacity": 0.28, "line-width": 0.6 } },
        {
          id: "mun-3d", type: "fill-extrusion", source: "mun",
          paint: { "fill-extrusion-color": seqColor(), "fill-extrusion-height": ["coalesce", ["feature-state", "h"], 0], "fill-extrusion-base": 0, "fill-extrusion-opacity": 0.94, "fill-extrusion-vertical-gradient": true },
        },
        {
          id: "bgy-3d", type: "fill-extrusion", source: "bgy", filter: ["==", ["get", "mun"], -1],
          paint: { "fill-extrusion-color": seqColor(), "fill-extrusion-height": ["coalesce", ["feature-state", "h"], 0], "fill-extrusion-base": 0, "fill-extrusion-opacity": 0.96, "fill-extrusion-vertical-gradient": true },
        },
        {
          id: "pulse", type: "circle", source: "munPts", filter: ["in", ["get", "psgc"], ["literal", []]],
          paint: { "circle-radius": 10, "circle-color": "rgba(255,77,79,0)", "circle-stroke-color": "#ff4d4f", "circle-stroke-width": 2, "circle-stroke-opacity": 0.6, "circle-pitch-alignment": "map" },
        },
        { id: "mun-hover", type: "line", source: "mun", paint: { "line-color": "#ffe0b8", "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 2.4, 0], "line-opacity": 0.95 } },
        { id: "mun-sel", type: "line", source: "mun", filter: ["==", ["get", "psgc"], -1], paint: { "line-color": "#ff8a2b", "line-width": 2.6, "line-blur": 0.5 } },
        { id: "bgy-hover", type: "line", source: "bgy", filter: ["==", ["get", "mun"], -1], paint: { "line-color": "#ffffff", "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 2, ["boolean", ["feature-state", "sel"], false], 2.4, 0] } },
      ],
    },
  });

  // hatch pattern for "not reported"
  const hatch = makeHatch();
  map.on("styleimagemissing", (e) => {
    if (e.id === "hatch" && !map.hasImage("hatch")) map.addImage("hatch", hatch, { pixelRatio: 2 });
  });

  const state = {
    metric: "farmers",
    sel: null,
    selBgy: null,
    hoverMun: null,
    hoverBgy: null,
    flat: false,
    heights: new Map(), // key -> current height
    tweens: new Map(), // key -> {from,to,start,dur}
    raf: null,
    introDone: false,
    critical: [],
    bgyScaleMax: {},
  };

  // province-wide barangay maxima per metric so columns compare across municipalities
  for (const mt of Object.keys(METRIC)) {
    let mx = 0;
    for (const m of muns) for (const b of m.barangays) mx = Math.max(mx, bgyValue(b, mt) ?? 0);
    state.bgyScaleMax[mt] = mx;
  }

  const ready = new Promise((resolve) => {
    map.on("load", () => {
      if (!map.hasImage("hatch")) map.addImage("hatch", hatch, { pixelRatio: 2 });
      resolve();
    });
  });

  // ---------------------------------------------------------------- colours
  function seqColor() {
    const t = ["+", ["coalesce", ["feature-state", "t"], 0], ["case", ["boolean", ["feature-state", "hover"], false], 0.16, 0]];
    const stops = RAMP.flatMap((c, i) => [i / (RAMP.length - 1), c]);
    return [
      "case",
      ["boolean", ["feature-state", "sel"], false], "#fff4e3",
      ["boolean", ["feature-state", "dim"], false], DIM_COLOR,
      ["boolean", ["feature-state", "na"], false], NA_COLOR,
      ["interpolate", ["linear"], t, ...stops],
    ];
  }
  function catColor() {
    return [
      "case",
      ["boolean", ["feature-state", "sel"], false], "#fff4e3",
      ["boolean", ["feature-state", "dim"], false], DIM_COLOR,
      ["boolean", ["feature-state", "hover"], false],
      ["match", ["coalesce", ["feature-state", "cat"], 0], 3, "#ff8587", 2, "#ffd36b", 1, "#62e892", NA_COLOR],
      ["match", ["coalesce", ["feature-state", "cat"], 0], 3, WATER.critical.color, 2, WATER.below.color, 1, WATER.normal.color, NA_COLOR],
    ];
  }
  function applyColorMode() {
    const c = METRIC[state.metric].categorical ? catColor() : seqColor();
    for (const [id, prop] of [["mun-3d", "fill-extrusion-color"], ["bgy-3d", "fill-extrusion-color"], ["mun-flat", "fill-color"], ["bgy-flat", "fill-color"]]) {
      map.setPaintProperty(id, prop, c);
    }
  }

  // ---------------------------------------------------------------- heights & states
  const mkey = (psgc) => `m${psgc}`;
  const bkey = (psgc) => `b${psgc}`;

  function setTarget(key, to, delay = 0, dur = 1100) {
    const from = state.heights.get(key) ?? 0;
    if (reduceMotion) {
      state.heights.set(key, to);
      writeHeight(key, to);
      return;
    }
    state.tweens.set(key, { from, to, start: performance.now() + delay, dur });
    kick();
  }
  function writeHeight(key, h) {
    const source = key[0] === "m" ? "mun" : "bgy";
    map.setFeatureState({ source, id: Number(key.slice(1)) }, { h });
  }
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

  function rippleDelay(lngLat) {
    const dx = lngLat[0] - center[0], dy = lngLat[1] - center[1];
    return Math.sqrt(dx * dx + dy * dy) * 900;
  }

  const munPoint = new Map(munPts.features.map((f) => [f.properties.psgc, f.geometry.coordinates]));

  function munT(m) {
    const mt = state.metric;
    const v = munValue(m, mt);
    if (v == null) return null;
    if (mt === "water") return (v / 3) * 0.6;
    const max = Math.max(...muns.map((x) => munValue(x, mt) ?? 0)) || 1;
    return v / max;
  }
  function bgyT(b) {
    const v = bgyValue(b, state.metric);
    if (v == null) return null;
    if (state.metric === "water") return (v / 3) * 0.6;
    return v / (state.bgyScaleMax[state.metric] || 1);
  }

  function refresh({ ripple = false } = {}) {
    const mt = state.metric;
    const sel = state.sel;
    const showBgy = sel && sel.barangays.some((b) => bgyValue(b, mt) != null);
    for (const m of muns) {
      const t = munT(m);
      const isSel = sel && sel.psgc === m.psgc;
      const dim = !!sel && !isSel;
      map.setFeatureState({ source: "mun", id: m.psgc }, {
        t: t ?? 0, na: t == null, cat: mt === "water" ? munValue(m, "water") ?? 0 : 0, dim,
      });
      let h = t == null ? 0 : Math.max(t, 0.025) * MUN_MAX_H;
      if (state.flat || !state.introDone) h = 0;
      else if (isSel) h = showBgy ? 0 : Math.max(t ?? 0, 0.025) * 2500; // sink to reveal barangays
      else if (dim) h = (t ?? 0) * 1600;
      setTarget(mkey(m.psgc), h, ripple ? rippleDelay(munPoint.get(m.psgc)) : 0);
    }
    // barangays
    const visibleMun = sel ? sel.psgc : -1;
    for (const id of ["bgy-3d", "bgy-flat", "bgy-na", "bgy-line", "bgy-hover"]) map.setFilter(id, ["==", ["get", "mun"], visibleMun]);
    map.setFilter("mun-sel", ["==", ["get", "psgc"], sel ? sel.psgc : -1]);
    // when the barangays take over, take the municipality's own polygon out of the way
    const hideMun = ["!=", ["get", "psgc"], showBgy ? sel.psgc : -1];
    for (const id of ["mun-3d", "mun-flat", "mun-na"]) map.setFilter(id, hideMun);
    if (sel) {
      sel.barangays.forEach((b, i) => {
        if (!b.psgc) return;
        const t = bgyT(b);
        map.setFeatureState({ source: "bgy", id: b.psgc }, {
          t: t ?? 0, na: t == null, cat: mt === "water" ? bgyValue(b, "water") ?? 0 : 0, sel: state.selBgy === b,
        });
        const h = state.flat || t == null ? 0 : Math.max(t, 0.02) * BGY_MAX_H;
        setTarget(bkey(b.psgc), h, 250 + i * 14, 900);
      });
      // barangays of the selected municipality without a sheet row
      for (const f of bgy.features) {
        if (f.properties.mun !== sel.psgc) continue;
        if (!model.bgyByPsgc.has(f.properties.psgc)) {
          map.setFeatureState({ source: "bgy", id: f.properties.psgc }, { t: 0, na: true, cat: 0 });
          setTarget(bkey(f.properties.psgc), 0);
        }
      }
    }
    map.setPaintProperty("mun-flat", "fill-opacity", state.flat ? 0.9 : sel ? 0.15 : 0.35);
    map.setPaintProperty("bgy-flat", "fill-opacity", state.flat ? 0.92 : 0.5);
    // pulse rings for critical water
    state.critical = muns.filter((m) => m.waterKey === "critical").map((m) => m.psgc);
    map.setFilter("pulse", ["in", ["get", "psgc"], ["literal", mt === "water" && !sel ? state.critical : []]]);
    updateLabels();
  }

  function collapseBgy(prev) {
    if (!prev) return;
    for (const b of prev.barangays) if (b.psgc) setTarget(bkey(b.psgc), 0, 0, 500);
  }

  // ---------------------------------------------------------------- labels (DOM markers)
  const munLabels = new Map();
  for (const m of muns) {
    const el = document.createElement("div");
    el.className = "mlabel";
    el.innerHTML = `<div class="mlabel__n">${esc(m.name)}</div><div class="mlabel__v"></div>`;
    const mk = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat(munPoint.get(m.psgc));
    munLabels.set(m.psgc, { el, mk, v: el.querySelector(".mlabel__v") });
  }
  let bgyMarkers = [];
  function updateLabels() {
    const mt = METRIC[state.metric];
    const showMun = state.introDone && map.getZoom() > 7.5;
    for (const m of muns) {
      const L = munLabels.get(m.psgc);
      if (showMun && !L.added) { L.mk.addTo(map); L.added = true; }
      if (!showMun && L.added) { L.mk.remove(); L.added = false; }
      const v = munValue(m, state.metric);
      L.v.textContent = mt.categorical ? (m.waterKey === "none" ? "not reported" : WATER[m.waterKey].label) : v == null ? "not reported" : mt.fmtShort(v);
      L.el.classList.toggle("is-dim", !!state.sel);
      L.el.dataset.p = state.sel ? -1 : v ?? -0.5;
    }
    bgyMarkers.forEach((x) => x.remove());
    bgyMarkers = [];
    if (state.sel && state.introDone) {
      const ranked = state.sel.barangays
        .filter((b) => b.psgc && b.bbox)
        .map((b) => ({ b, v: bgyValue(b, state.metric) }))
        .sort((a, z) => (z.v ?? -1) - (a.v ?? -1));
      const top = ranked.filter((x) => x.v != null).slice(0, 10);
      const list = top.length ? top : ranked.slice(0, 0);
      for (const { b, v } of list) {
        const el = document.createElement("div");
        el.className = "mlabel mlabel--bgy";
        const val = mt.categorical ? WATER[b.waterKey].label : mt.fmtShort ? mt.fmtShort(v) : v;
        el.innerHTML = `<div class="mlabel__n">${esc(b.name)}</div><div class="mlabel__v">${esc(val)}</div>`;
        const c = labelPoint(b.psgc) ?? [(b.bbox[0] + b.bbox[2]) / 2, (b.bbox[1] + b.bbox[3]) / 2];
        el.dataset.p = 1e9 + (v ?? 0);
        bgyMarkers.push(new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat(c).addTo(map));
      }
    }
  }
  map.on("zoomend", () => updateLabels());

  // Hide labels that would overlap a more important one (higher value wins).
  let declutterQueued = false;
  function declutter() {
    declutterQueued = false;
    const els = [...container.querySelectorAll(".mlabel:not(.is-dim)")]
      .map((el) => ({ el, p: +el.dataset.p || 0 }))
      .sort((a, b) => b.p - a.p);
    const placed = [];
    for (const { el } of els) {
      const r = el.getBoundingClientRect();
      const box = { l: r.left - 4, r: r.right + 4, t: r.top - 2, b: r.bottom + 2 };
      const hit = placed.some((q) => box.l < q.r && box.r > q.l && box.t < q.b && box.b > q.t);
      el.classList.toggle("is-hidden", hit);
      if (!hit) placed.push(box);
    }
  }
  map.on("render", () => {
    if (!declutterQueued) { declutterQueued = true; requestAnimationFrame(declutter); }
  });

  const bgyLabelPt = new Map();
  function labelPoint(psgc) {
    if (bgyLabelPt.has(psgc)) return bgyLabelPt.get(psgc);
    const f = bgy.features.find((x) => x.properties.psgc === psgc);
    const p = f ? polylabelish(f.geometry) : null;
    bgyLabelPt.set(psgc, p);
    return p;
  }

  // ---------------------------------------------------------------- interaction
  let hoveredMun = null, hoveredBgy = null;
  const setHoverMun = (psgc) => {
    if (hoveredMun === psgc) return;
    if (hoveredMun != null) map.setFeatureState({ source: "mun", id: hoveredMun }, { hover: false });
    hoveredMun = psgc;
    if (psgc != null) map.setFeatureState({ source: "mun", id: psgc }, { hover: true });
  };
  const setHoverBgy = (psgc) => {
    if (hoveredBgy === psgc) return;
    if (hoveredBgy != null) map.setFeatureState({ source: "bgy", id: hoveredBgy }, { hover: false });
    hoveredBgy = psgc;
    if (psgc != null) map.setFeatureState({ source: "bgy", id: psgc }, { hover: true });
  };

  function pick(point) {
    const layers = state.flat ? ["bgy-flat", "mun-flat"] : ["bgy-3d", "mun-3d", "bgy-flat", "mun-flat"];
    const fs = map.queryRenderedFeatures(point, { layers: layers.filter((l) => map.getLayer(l)) });
    const b = fs.find((f) => f.layer.id.startsWith("bgy"));
    const m = fs.find((f) => f.layer.id.startsWith("mun"));
    if (b && state.sel && b.properties.mun === state.sel.psgc) return { bgy: b.properties.psgc, mun: b.properties.mun };
    if (m) return { mun: m.properties.psgc };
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
  map.on("click", (e) => {
    if (!state.introDone) return;
    const hit = pick(e.point);
    on.click?.(hit);
  });

  // ---------------------------------------------------------------- camera
  const panelPad = () => {
    const w = innerWidth;
    const story = document.body.classList.contains("is-story");
    if (w <= 760) return story ? { top: 150, bottom: 260, left: 16, right: 16 } : { top: 120, bottom: innerHeight * 0.42 + 56, left: 12, right: 12 };
    if (story) return { top: 120, bottom: 360, left: 80, right: 80 };
    const panel = document.getElementById("panel")?.offsetWidth ?? 420;
    return { top: w <= 1100 ? 170 : 110, bottom: 150, left: w <= 1100 ? 90 : 250, right: panel + 40 };
  };
  function camFor(bb, { pitch = 52, bearing = -14, zoomAdj = 0 } = {}) {
    const cam = map.cameraForBounds([[bb[0], bb[1]], [bb[2], bb[3]]], { padding: panelPad(), bearing });
    const phone = innerWidth <= 760;
    return { center: cam.center, zoom: cam.zoom + zoomAdj, bearing, pitch: state.flat ? 0 : phone ? Math.min(pitch, 42) : pitch };
  }
  function flyOverview(opts = {}) {
    map.flyTo({ ...camFor(pb, { zoomAdj: 0.15 }), duration: opts.duration ?? 1800, curve: 1.3, essential: true });
  }
  function flyToMun(m, opts = {}) {
    map.flyTo({ ...camFor(m.bbox, { pitch: 58, bearing: opts.bearing ?? -20, zoomAdj: -0.1 }), duration: opts.duration ?? 1800, curve: 1.4, essential: true });
  }
  function flyToBgy(b) {
    if (!b.bbox) return;
    map.flyTo({ ...camFor(b.bbox, { pitch: 60, bearing: -28, zoomAdj: -1.2 }), duration: 1400, essential: true });
  }

  // idle globe spin until intro
  let spin = true;
  function spinGlobe() {
    if (!spin) return;
    const c = map.getCenter();
    map.easeTo({ center: [c.lng + 1.2, c.lat], duration: 1000, easing: (t) => t });
  }
  map.on("moveend", () => spinGlobe());
  map.on("load", () => spinGlobe());

  async function intro() {
    await ready;
    spin = false;
    map.stop();
    // wait until the geojson sources have rendered once
    await new Promise((r) => (map.loaded() ? r() : (map.once("idle", r), setTimeout(r, 1200))));
    const target = camFor(pb, { zoomAdj: 0.15 });
    await new Promise((r) => {
      map.once("moveend", r);
      if (reduceMotion) map.jumpTo(target), r();
      else map.flyTo({ ...target, duration: 5200, curve: 1.55, essential: true, easing: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2) });
    });
    state.introDone = true;
    refresh({ ripple: true });
  }

  // glow pulse
  if (!reduceMotion) {
    const pulse = () => {
      const t = performance.now() / 1000;
      if (map.getLayer("province-glow")) map.setPaintProperty("province-glow", "line-opacity", 0.22 + 0.12 * Math.sin(t * 1.6));
      if (map.getLayer("pulse") && state.metric === "water") {
        const p = (t % 1.8) / 1.8;
        map.setPaintProperty("pulse", "circle-radius", 8 + p * 34);
        map.setPaintProperty("pulse", "circle-stroke-opacity", 0.8 * (1 - p));
      }
      setTimeout(() => requestAnimationFrame(pulse), 50);
    };
    ready.then(pulse);
  }

  return {
    map,
    ready,
    intro,
    get state() { return state; },
    setMetric(id) {
      state.metric = id;
      applyColorMode();
      refresh();
    },
    select(m, { fly = true } = {}) {
      const prev = state.sel;
      if (prev && prev !== m) collapseBgy(prev);
      if (state.selBgy) map.setFeatureState({ source: "bgy", id: state.selBgy.psgc }, { sel: false });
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
    hoverMun(psgc) { setHoverMun(psgc); },
    hoverBgy(psgc) { setHoverBgy(psgc); },
    setFlat(flat) {
      state.flat = flat;
      refresh();
      map.easeTo({ pitch: flat ? 0 : 52, duration: 900 });
    },
    toggleLayer(id) {
      const vis = map.getLayoutProperty(id, "visibility") !== "none";
      map.setLayoutProperty(id, "visibility", vis ? "none" : "visible");
      return !vis;
    },
    flyOverview,
    flyToMun,
    flyToBgy,
    easeCamera(opts) { map.flyTo({ ...opts, essential: true }); },
    camFor,
    provinceBbox: pb,
    resize() { map.resize(); },
  };
}

// ------------------------------------------------------------------ helpers
function bboxOf(fc) {
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  const walk = (c) => {
    if (typeof c[0] === "number") { b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[0]), Math.max(b[3], c[1])]; }
    else c.forEach(walk);
  };
  fc.features.forEach((f) => walk(f.geometry.coordinates));
  return b;
}

// Label anchor: centroid of the largest ring, nudged inside if needed (cheap polylabel stand-in).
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
  g.fillStyle = "#141922";
  g.fillRect(0, 0, s, s);
  g.strokeStyle = "#2f3746";
  g.lineWidth = 2.5;
  g.beginPath();
  for (let o = -s; o <= s * 2; o += 8) { g.moveTo(o, s); g.lineTo(o + s, 0); }
  g.stroke();
  return g.getImageData(0, 0, s, s);
}

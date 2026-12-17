import { fmt, esc, WATER } from "./data.js";

const $ = (s) => document.querySelector(s);
const CHAPTER_MS = 9000;

export function buildChapters(model) {
  const { muns, totals, byId } = model;
  const top = (k) => muns.filter((m) => m.metrics[k] != null).sort((a, b) => b.metrics[k] - a.metrics[k]);
  const names = (arr) => arr.map((m) => `<b>${esc(m.name)}</b>`).join(", ").replace(/, ([^,]*)$/, " and $1");
  const critical = muns.filter((m) => m.waterKey === "critical");
  const below = muns.filter((m) => m.waterKey === "below");
  const farmers = top("farmers");
  const value = top("value");
  const jp = byId.get("jose-panganiban");
  const cap = byId.get("capalonga");
  const labo = byId.get("labo");
  const themeCount = {};
  for (const m of muns) for (const n of m.needs ?? []) for (const t of n.themes) themeCount[t] = (themeCount[t] ?? 0) + 1;
  const waterNeeds = themeCount.water ?? 0;
  const dengue = muns.reduce((s, m) => s + (m.health?.items ?? []).filter((x) => /dengue/i.test(x.illness)).reduce((a, x) => a + (x.cases ?? 0), 0), 0);

  return [
    {
      title: "A province under a State of Calamity",
      text: `<b>SP Resolution No. 803-2026</b> placed all ${muns.length} municipalities of Camarines Norte under a State of Calamity over the water crisis and the impacts of El Niño. The general situation: <b>low to no water supply</b>.`,
      metric: "water", sel: null, cam: { bearing: 18, pitch: 48 },
    },
    {
      title: `${critical.length} municipalities report critical water sources`,
      text: `${names(critical)} report <b>critical</b> water sources; ${names(below)} are <b>below normal</b>. Water status is the one measure the map fills as an area: it describes a place, not a head count.`,
      metric: "water", sel: null, cam: { bearing: -30, pitch: 55 },
    },
    {
      title: `${fmt.int(totals.farmers)} farmers and fisherfolk affected`,
      text: `Every municipality reports affected farmers. ${names(farmers.slice(0, 3))} carry the most: ${farmers.slice(0, 3).map((m) => fmt.int(m.metrics.farmers)).join(", ")}.`,
      metric: "farmers", sel: null, cam: { bearing: -10, pitch: 60 },
    },
    {
      title: `Capalonga: ${fmt.int(cap.metrics.individuals)} people, a ${fmt.pesoShort(cap.metrics.needsAmount)} plan`,
      text: `${fmt.int(cap.metrics.families)} families across ${cap.barangays.length} barangays. Capalonga is the only LGU to attach costs to its requests: cloud seeding, solar pumps, ₱5,000 aid for 6,000 farmers, fuel for 2,500 fisherfolk, water trucks.`,
      metric: "individuals", sel: "capalonga",
    },
    {
      title: `${fmt.pesoShort(totals.value)} in crop and fishery losses`,
      text: `${names(value)} put a peso value on their losses: ${value.map((m) => fmt.pesoShort(m.metrics.value)).join(", ")}. Rice, corn, high-value crops and fisheries are all hit.`,
      metric: "value", sel: null, cam: { bearing: 24, pitch: 58 },
    },
    {
      title: `Labo: ${fmt.int(labo.metrics.area)} hectares of farmland damaged`,
      text: `Partial damage across ${labo.barangays.filter((b) => b.partialHa).length} barangays, with ${fmt.int(labo.metrics.farmers)} farmers affected. Labo also reports high pork prices, low farm-gate prices and dengue.`,
      metric: "area", sel: "labo",
    },
    {
      title: `Jose Panganiban: ${fmt.int(jp.metrics.cases)} dengue cases`,
      text: `Both hospitals in the municipality are operating at <b>full bed capacity</b>. Four barangays are below normal or critical on water and are being supplied by water rationing. Across the province, ${fmt.int(dengue)} dengue cases are reported.`,
      metric: "cases", sel: "jose-panganiban",
    },
    {
      title: `${totals.needsItems} interventions requested`,
      text: `${waterNeeds} of them are about <b>water supply</b>: tankers, pumps, wells, rainwater harvesting and purification. The rest cover seeds and irrigation, fishing gear, health supplies, cash aid and fuel.`,
      metric: "needs", sel: null, cam: { bearing: -18, pitch: 50 },
    },
  ];
}

export function createStory(model, app) {
  const chapters = buildChapters(model);
  const el = $("#story");
  const prevBtn = $("#story-prev");
  let i = 0, t0 = 0, paused = false, raf = null, elapsed = 0, saved = null;

  function show(n) {
    i = Math.max(0, Math.min(chapters.length - 1, n));
    const c = chapters[i];
    $("#story-step").textContent = `Briefing · chapter ${i + 1} of ${chapters.length}`;
    $("#story-num").textContent = String(i + 1).padStart(2, "0");
    $("#story-title").innerHTML = c.title;
    $("#story-text").innerHTML = c.text;
    prevBtn.disabled = i === 0;
    $("#story-next").setAttribute("aria-label", i === chapters.length - 1 ? "Finish the briefing" : "Next chapter");
    el.style.animation = "none"; void el.offsetWidth; el.style.animation = "";
    app.setMetric(c.metric, { silent: true });
    const m = c.sel ? model.byId.get(c.sel) : null;
    app.selectMun(m, { fly: false, silent: true });
    if (m) app.map.flyToMun(m, { duration: 3000, bearing: i % 2 ? 22 : -22 });
    else {
      const cam = app.map.camFor(app.map.provinceBbox, c.cam);
      app.map.easeCamera({ ...cam, duration: 3200, curve: 1.2 });
    }
    elapsed = 0;
    t0 = performance.now();
  }
  function loop(now) {
    if (!paused) {
      const p = (elapsed + now - t0) / CHAPTER_MS;
      $("#story-bar").style.width = `${((i + Math.min(1, p)) / chapters.length) * 100}%`;
      if (p >= 1) {
        if (i === chapters.length - 1) return stop();
        show(i + 1);
      }
    }
    raf = requestAnimationFrame(loop);
  }
  function start() {
    if (!el.hidden) return;
    // remember where the reader was, to return them there afterwards
    saved = { metric: app.state.metric, sel: app.state.sel, selBgy: app.state.selBgy, cam: app.map.getCamera?.() };
    el.hidden = false;
    document.body.classList.add("is-story");
    paused = matchMedia("(prefers-reduced-motion: reduce)").matches; // no auto-advance when motion is reduced
    $("#story-pause").textContent = paused ? "Play" : "Pause";
    show(0);
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(loop);
    $("#story-next").focus();
  }
  function stop() {
    if (el.hidden) return;
    cancelAnimationFrame(raf);
    el.hidden = true;
    document.body.classList.remove("is-story");
    const s = saved;
    saved = null;
    if (!s) return app.selectMun(null);
    app.setMetric(s.metric, { silent: true });
    if (s.selBgy) app.selectBgy(s.selBgy, { fly: false, silent: true });
    else app.selectMun(s.sel, { fly: false, silent: true });
    if (s.cam) app.map.easeCamera({ ...s.cam, duration: 1400 });
    $("#btn-story").focus();
  }
  function togglePause() {
    if (paused) { t0 = performance.now(); paused = false; }
    else { elapsed += performance.now() - t0; paused = true; }
    $("#story-pause").textContent = paused ? "Play" : "Pause";
  }
  const next = () => (i === chapters.length - 1 ? stop() : show(i + 1));
  const prev = () => { if (i > 0) show(i - 1); };
  $("#story-next").addEventListener("click", next);
  prevBtn.addEventListener("click", prev);
  $("#story-pause").addEventListener("click", togglePause);
  $("#story-exit").addEventListener("click", stop);
  $("#btn-story").addEventListener("click", start);

  return { start, stop, togglePause, next, prev, get active() { return !el.hidden; } };
}

import { fmt, esc, WATER, flagsFor, sic } from "./data.js";

const $ = (s) => document.querySelector(s);
const plain = (h) => h.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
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
  // a figure the data checks question carries the same flag in prose as on the map
  const FLAG = '<svg class="lb__flag st__flag" viewBox="0 0 12 12" role="img" aria-label="flagged figure, see the data check"><path d="M2.5 11V1.5M2.5 2h6.5l-1.6 2.4L9 6.8H2.5"/></svg>';
  const num = (m, k, f = fmt.int) => `${f(m.metrics[k])}${flagsFor(m, k).length ? FLAG : ""}`;
  const words = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
  const say = (n) => words[n] ?? String(n);
  const cap1 = (t) => t[0].toUpperCase() + t.slice(1);
  // Jose Panganiban: the barangays its own rows mark below normal or critical
  const jpDry = jp.barangays.filter((b) => b.waterKey === "below" || b.waterKey === "critical");
  const fullBeds = /full bed capacity/i.test(jp.issues?.health?.value ?? "");
  const rationing = /rationing/i.test(jp.issues?.water?.value ?? "");
  // Capalonga: the costed list, largest first
  const capCosted = (cap.needs ?? []).filter((n) => n.amount).sort((a, b) => b.amount - a.amount);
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
      text: `Every municipality reports affected farmers. ${names(farmers.slice(0, 3))} carry the most: ${farmers.slice(0, 3).map((m) => num(m, "farmers")).join(", ")}.${totals.flaggedCount.farmers ? ` Without the ${say(totals.flaggedCount.farmers)} flagged figure${totals.flaggedCount.farmers === 1 ? "" : "s"}, the total is ${fmt.int(totals.clean.farmers)}; the dossier says why each is questioned.` : ""}`,
      metric: "farmers", sel: null, cam: { bearing: -10, pitch: 60 },
    },
    {
      title: `Capalonga: ${fmt.int(cap.metrics.individuals)} individuals, a ${fmt.pesoShort(cap.metrics.needsAmount)} plan`,
      text: `${num(cap, "families")} families across ${cap.barangays.length} barangays. Capalonga is the only LGU to put a cost on its requests: ${say(capCosted.length)} costed lines, ${fmt.pesoShort(cap.metrics.needsAmount)} in all. The largest: ${capCosted.slice(0, 2).map((n) => `“${sic(n.item)}” (${fmt.pesoShort(n.amount)})`).join(" and ")}.`,
      metric: "individuals", sel: "capalonga",
    },
    {
      title: `${fmt.pesoShort(totals.value)} in crop and fishery losses`,
      text: `${names(value)} put a peso value on their losses: ${value.map((m) => fmt.pesoShort(m.metrics.value)).join(", ")}. ${(() => { const c = [...new Set(muns.flatMap((m) => (m.crops ?? []).map((x) => x.crop.toLowerCase())))]; return c.length ? `The losses listed: ${c.length > 1 ? `${c.slice(0, -1).join(", ")} and ${c.at(-1)}` : c[0]}.` : ""; })()}`,
      metric: "value", sel: null, cam: { bearing: 24, pitch: 58 },
    },
    {
      title: `Labo: ${fmt.int(labo.metrics.area)} hectares of farmland damaged`,
      text: `Partial damage across ${labo.barangays.filter((b) => b.partialHa).length} barangays, with ${num(labo, "farmers")} farmers affected. Labo also reports high pork prices, low farm-gate prices and dengue.`,
      metric: "area", sel: "labo",
    },
    {
      title: `Jose Panganiban: ${fmt.int(jp.metrics.cases)} dengue cases`,
      text: `${fullBeds ? "Both hospitals in the municipality are operating at <b>full bed capacity</b>. " : ""}${cap1(say(jpDry.length))} barangay${jpDry.length === 1 ? " is" : "s are"} below normal or critical on water (${names(jpDry)})${rationing ? ", supplied through water rationing" : ""}. Across the province, ${fmt.int(dengue)} dengue cases are reported, over different periods.`,
      metric: "cases", sel: "jose-panganiban",
    },
    {
      title: `${totals.needsItems} request lines`,
      text: `The sheet lists ${totals.needsItems} request lines; some LGUs itemise and others write one line, so the count says how the lists were written, not how great the need is. ${waterNeeds} of the lines are about <b>water supply</b>: tankers, pumps, wells, rainwater harvesting and purification. The rest cover seeds and irrigation, fishing gear, health supplies, cash aid and fuel.`,
      metric: "needs", sel: null, cam: { bearing: -18, pitch: 50 },
    },
  ];
}

export function createStory(model, app) {
  const chapters = buildChapters(model);
  const el = $("#story");
  const prevBtn = $("#story-prev");
  // the progress line is also the way around: one segment per chapter, each a button
  const prog = $("#story-progress");
  prog.innerHTML = chapters.map((c, k) => `<button type="button" data-k="${k}" aria-label="Chapter ${k + 1}: ${esc(plain(c.title))}" title="${k + 1}. ${esc(plain(c.title))}"><i></i></button>`).join("");
  const segs = [...prog.children];
  prog.addEventListener("click", (e) => { const b = e.target.closest("[data-k]"); if (b) show(+b.dataset.k); });
  let i = 0, t0 = 0, paused = false, raf = null, elapsed = 0, saved = null;

  // every chapter has an address (#/briefing/3), so a chapter can be shared or reloaded
  function show(n) {
    i = Math.max(0, Math.min(chapters.length - 1, n));
    const c = chapters[i];
    const addr = `#/briefing/${i + 1}`;
    if (location.hash !== addr) history.replaceState(null, "", addr);
    document.title = `${plain(c.title)} · Briefing ${i + 1}/${chapters.length} · Tagtuyot`;
    $("#story-step").textContent = `Briefing · chapter ${i + 1} of ${chapters.length}`;
    $("#story-num").textContent = String(i + 1).padStart(2, "0");
    $("#story-title").innerHTML = c.title;
    $("#story-text").innerHTML = c.text;
    segs.forEach((s, k) => { s.firstChild.style.width = k < i ? "100%" : "0"; if (k === i) s.setAttribute("aria-current", "step"); else s.removeAttribute("aria-current"); });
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
      segs[i].firstChild.style.width = `${Math.min(1, p) * 100}%`;
      if (p >= 1) {
        if (i === chapters.length - 1) return stop();
        show(i + 1);
      }
    }
    raf = requestAnimationFrame(loop);
  }
  function start(n = 0, { fromUrl = false } = {}) {
    if (typeof n !== "number") n = 0; // when bound to a click, the first argument is the event
    if (!el.hidden) return show(n);
    // a new history entry, so Back leaves the briefing
    if (!fromUrl) history.pushState(null, "", `#/briefing/${n + 1}`);
    // remember where the reader was, to return them there afterwards
    saved = { metric: app.state.metric, sel: app.state.sel, selBgy: app.state.selBgy, cam: app.map.getCamera?.() };
    el.hidden = false;
    document.body.classList.add("is-story");
    // no auto-advance when motion is reduced, nor on a chapter opened from its address: a shared
    // chapter stays on screen until its reader moves on
    paused = fromUrl || matchMedia("(prefers-reduced-motion: reduce)").matches;
    $("#story-pause").textContent = paused ? "Play" : "Pause";
    show(n);
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(loop);
    $("#story-next").focus();
  }
  function stop({ fromUrl = false } = {}) {
    if (el.hidden) return;
    cancelAnimationFrame(raf);
    el.hidden = true;
    document.body.classList.remove("is-story");
    const s = saved;
    saved = null;
    if (!s) { app.selectMun(null); if (!fromUrl) app.writeHash?.(); return; }
    app.setMetric(s.metric, { silent: true });
    if (s.selBgy) app.selectBgy(s.selBgy, { fly: false, silent: true });
    else app.selectMun(s.sel, { fly: false, silent: true });
    if (s.cam) app.map.easeCamera({ ...s.cam, duration: 1400 });
    if (!fromUrl) app.writeHash?.();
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
  $("#story-exit").addEventListener("click", () => stop());
  $("#btn-story").addEventListener("click", () => start());

  return { start, stop, togglePause, next, prev, get active() { return !el.hidden; } };
}

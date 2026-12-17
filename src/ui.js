import { METRICS, METRIC, WATER, RAMP, fmt, esc, waterPill, munValue, bgyValue, hasBgyData, scaleFor, flagsFor, sic, tidyNum, abbrev } from "./data.js";

const $ = (s) => document.querySelector(s);

const SRC_TITLE = (ref) => `Source: “Camarines Norte” sheet, cell ${ref}`;
export const cellChip = (src, inline = false) =>
  src ? `<span class="cell${inline ? " cell--inline" : ""}" title="${esc(SRC_TITLE(src))}">${esc(String(src).split(",")[0].split(":")[0])}</span>` : "";

const THEME_ICON = {
  water: '<path d="M12 3c3.5 4.5 6 8 6 11a6 6 0 0 1-12 0c0-3 2.5-6.5 6-11z"/>',
  agri: '<path d="M12 21V9"/><path d="M12 13c-3 0-5-2-5-5 3 0 5 2 5 5zM12 11c0-3 2-5 5-5 0 3-2 5-5 5z"/>',
  fish: '<path d="M3 12c3-4 8-5 12-3l5-3v12l-5-3c-4 2-9 1-12-3z"/><circle cx="8" cy="11" r=".8"/>',
  health: '<path d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z"/>',
  livelihood: '<rect x="3" y="7" width="18" height="12" rx="2"/><path d="M8 7V5h8v2"/>',
  logistics: '<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="17.5" r="1.5"/><circle cx="17" cy="17.5" r="1.5"/>',
  other: '<circle cx="12" cy="12" r="3"/>',
};
const themeIcon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${THEME_ICON[k] || THEME_ICON.other}</svg>`;
const ISSUE_LABEL = { food: "Food security", water: "Water security", health: "Public health", safety: "Public safety", energy: "Energy security", others: "Others" };
export const FLAG = '<svg class="flag" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 11V1.5M2.5 2h6.5l-1.6 2.4L9 6.8H2.5"/></svg>';
const flagMark = (texts) => (texts.length ? `<span class="flagmark" title="${esc(texts.join(" "))}">${FLAG}<span class="sr-only"> Check: ${esc(texts.join(" "))}</span></span>` : "");
const ordinal = (n) => {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

export function createUI(model, app) {
  const { muns, totals, data } = model;
  const N = muns.length;
  const rep = totals.reportedBy;
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------------------------------------------------------------- header
  $("#asof").textContent = fmt.date(data.meta.asOf);
  document.querySelectorAll(".asof").forEach((e) => (e.textContent = fmt.date(data.meta.asOf)));
  $("#situation").textContent = data.meta.generalSituation.replace(/^Experience/, "Experiencing");

  // one polite status line for screen readers, instead of whole regions re-announcing
  const live = $("#live");
  let liveT;
  const announce = (text) => { clearTimeout(liveT); liveT = setTimeout(() => (live.textContent = text), 150); };

  // ---------------------------------------------------------------- index: headline figures that switch the map
  const IX = {
    farmers: { v: fmt.int(totals.farmers) },
    individuals: { v: fmt.int(totals.individuals) },
    families: { v: fmt.int(totals.families) },
    // illness totals mix diseases and reporting periods: say so where the number is
    cases: { v: fmt.int(totals.cases), u: `sum of ${rep.cases} of ${N} LGUs · ${fmt.int(muns.reduce((s, m) => s + (m.health?.items ?? []).filter((x) => /dengue/i.test(x.illness)).reduce((a, x) => a + (x.cases ?? 0), 0), 0))} dengue · periods differ` },
    water: { v: String(totals.critical), small: ` of ${N}`, u: "LGUs report critical water sources" },
    value: { v: fmt.pesoShort(totals.value) },
    area: { v: fmt.int(totals.area), small: " ha" },
    needs: { v: String(totals.needsItems), small: " lines", u: `lines from ${rep.needs} of ${N} LGUs · not a measure of need` },
  };
  // what a total is, exactly: the sum of the figures reported, and how many of them carry a flag
  // (a flagged figure may be too high as easily as too low, so no total is called a bound)
  const flagged = (id) => muns.filter((m) => flagsFor(m, id).length).length;
  const IXFLAG = `<svg class="ix__flag" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 11V1.5M2.5 2h6.5l-1.6 2.4L9 6.8H2.5"/></svg>`;
  const unit = (id) => {
    if (IX[id].u) return esc(IX[id].u);
    const f = flagged(id);
    const who = rep[id] === N ? `sum of all ${N} LGUs` : `sum of ${rep[id]} of ${N} LGUs`;
    if (!f) return esc(who);
    // how much of the sum rests on figures the checks question: the total without them
    const fmtT = METRIC[id].fmtShort ?? fmt.int;
    return `${esc(who)} · <span class="nw">${f} flagged${IXFLAG}</span> <span class="ix__clean">${esc(id === "value" ? fmtT(totals.clean[id]) : fmt.int(totals.clean[id]))} without the flagged</span>`;
  };
  const rail = $("#rail");
  rail.innerHTML = METRICS.map((m) => {
    const k = IX[m.id];
    return `<button type="button" class="ix" data-metric="${m.id}" aria-pressed="false" aria-keyshortcuts="${m.key}">
      <span class="ix__n" aria-hidden="true">${m.key}</span><span class="ix__l">${esc(m.label)}</span>
      <span class="ix__v">${k.v}${k.small ? `<small>${esc(k.small)}</small>` : ""}</span>
      <span class="ix__u">${unit(m.id)}</span></button>`;
  }).join("");
  // how many measures sit below the fold of the list (short screens), shown on its lower edge
  const more = $("#rail-more");
  // A short list always shows whole rows. Rows differ in height, so whichever row the view
  // starts on, the list is cut at the last row that fits whole and the band below takes up the
  // rest: the key under it never moves. The band says how many measures are below, or, at the
  // end of the list, offers the way back up.
  let availH = 0;
  const rowEdges = () => [...rail.children].map((b) => { const t = b.offsetTop - rail.offsetTop; return [t, t + b.offsetHeight]; });
  const scrollRail = (top, smooth) => rail.scrollTo({ top, behavior: smooth && !reduceMotion ? "smooth" : "auto" });
  const isStrip = () => getComputedStyle(rail).display === "flex";
  function railMore() {
    if (isStrip() || !availH) { more.hidden = true; return; }
    const end = rail.scrollTop + rail.clientHeight;
    const below = rowEdges().filter(([, b]) => b > end + 1).length;
    more.hidden = !below && rail.scrollTop < 2;
    more.firstElementChild.textContent = below ? `Scroll for ${below} more ↓` : "↑ Back to top";
  }
  function settle() {
    if (isStrip() || !availH) return railMore();
    const rows = rowEdges(), st = rail.scrollTop;
    let i = rows.findIndex(([, b]) => b > st + 1);
    if (i < 0) i = rows.length - 1;
    if (st - rows[i][0] > (rows[i][1] - rows[i][0]) / 2 && i < rows.length - 1) i++; // snap to the nearer row edge
    const t0 = rows[i][0];
    let h = 0;
    for (let k = i; k < rows.length && rows[k][1] - t0 <= availH + 1; k++) h = rows[k][1] - t0;
    rail.style.maxHeight = `${h}px`;
    more.style.minHeight = `${22 + Math.max(0, availH - h)}px`; // its own line plus the room the cut row leaves
    if (Math.abs(rail.scrollTop - t0) > 1) rail.scrollTop = t0;
    railMore();
  }
  function railFit() {
    rail.style.maxHeight = "";
    more.style.minHeight = "";
    if (isStrip()) { availH = 0; return railMore(); }
    more.hidden = false; // measure the room the list has with its band in place
    availH = rail.scrollHeight > rail.clientHeight + 4 ? rail.clientHeight : 0;
    if (!availH) return railMore();
    revealActive(false);
    settle();
  }
  // scroll just far enough to show the measure in force whole, starting on a row edge
  function revealActive(smooth) {
    if (isStrip() || !availH) return;
    const rows = rowEdges(), i = [...rail.children].findIndex((b) => b.classList.contains("is-active"));
    if (i < 0) return;
    const [top, bottom] = rows[i];
    if (top >= rail.scrollTop - 1 && bottom <= rail.scrollTop + rail.clientHeight + 1) return;
    scrollRail(rows.map(([t]) => t).find((t) => bottom - t <= availH + 1 && t <= top) ?? top, smooth);
  }
  let settleT;
  rail.addEventListener("scroll", () => { railMore(); clearTimeout(settleT); settleT = setTimeout(settle, 140); }, { passive: true });
  // the band also works as a button for a mouse: on to the next hidden row, or back to the top
  more.addEventListener("click", () => {
    const rows = rowEdges(), end = rail.scrollTop + rail.clientHeight, next = rows.find(([, b]) => b > end + 1);
    if (!next) return scrollRail(0, true);
    scrollRail(rows.map(([t]) => t).find((t) => t > rail.scrollTop && next[1] - t <= availH + 1) ?? next[0], true);
  });
  addEventListener("resize", () => requestAnimationFrame(railFit));
  requestAnimationFrame(railFit);
  // the key below the list changes height with the measure and the size key; the list refits
  // (the key's height never depends on the list's, so this cannot loop)
  let keyH = 0;
  new ResizeObserver(([e]) => { const h = Math.round(e.contentRect.height); if (h !== keyH) { keyH = h; requestAnimationFrame(railFit); } }).observe($("#legend"));
  $("#rail").addEventListener("click", (e) => {
    const b = e.target.closest("[data-metric]");
    if (b) app.setMetric(b.dataset.metric);
  });

  // ---------------------------------------------------------------- the key (same classes as the map and the ranking)
  function legendHTML(metric, { compact = false } = {}) {
    const mt = METRIC[metric];
    const sel = app.state.sel;
    const sc = scaleFor(model, metric, sel, app.state.scope);
    const flat = app.state.flat;
    const naRow = `<div class="legend__row"><span class="legend__sw legend__hatch"></span>Not reported (blank in the sheet)</div>`;
    if (mt.categorical) {
      const level = sc.level === "bgy" ? `${esc(sel.name)}’s barangays` : "each municipality";
      return `<div class="legend__title">${esc(mt.short)}</div>
        <div class="legend__cats">${["critical", "below", "normal"].map((k) => `<div class="legend__row"><span class="legend__sw" style="background:${WATER[k].color}"></span>${waterPill(k)}</div>`).join("")}${naRow}</div>
        ${compact ? "" : `<p class="legend__note">The fill shows the status reported for ${level}: a status, not a count, so it is the one measure drawn as an area.</p>`}`;
    }
    const cls = sc.cls;
    const fmtB = (v) => (mt.fmtShort ? mt.fmtShort(v) : fmt.int(v));
    const steps = RAMP.map((c, i) => `<div class="legend__step"><i style="background:${c}"></i><span>${i === 0 ? "to " : ""}${esc(fmtB(cls.breaks[i]))}</span></div>`).join("");
    const pool = sc.level === "bgy" ? sel.barangays.map((b) => bgyValue(b, metric)) : muns.map((m) => munValue(m, metric));
    const hasNa = pool.some((v) => v == null);
    const hasZero = pool.some((v) => v === 0);
    const hasFlags = sc.level === "mun" && muns.some((m) => flagsFor(m, metric).length);
    const enc = flat ? "Circle <b>area</b> is proportional to the value." : "Column <b>height</b> is proportional to the value; every column has the same footprint.";
    const scope = sc.level === "bgy" && !compact
      ? `<div class="legend__scope" role="group" aria-label="Barangay scale">
        <button type="button" data-scope="local" aria-pressed="${app.state.scope === "local"}">${esc(sel.name)} only</button>
        <button type="button" data-scope="province" aria-pressed="${app.state.scope === "province"}">Whole province</button></div>`
      : "";
    const where = sc.level === "bgy"
      ? `Barangays of ${esc(sel.name)}, on ${app.state.scope === "province" ? "one scale shared by every barangay in the province" : "this municipality’s own scale"}.`
      : sel ? `${esc(sel.name)} reports no barangay breakdown for this measure.` : mt.bgy ? "Open a municipality to see its barangays." : "Reported at municipal level only.";
    return `<div class="legend__title">${esc(mt.short)}</div>
      <div class="legend__steps" aria-label="Five equal steps">${steps}</div>
      <div class="legend__extra">
      ${hasZero ? `<div class="legend__row"><span class="legend__sw legend__zero"></span>Reported as zero</div>` : ""}
      ${hasNa ? naRow : ""}
      ${hasFlags ? `<div class="legend__row"><span class="legend__sw legend__flag">${FLAG}</span>Looks like a typing artefact</div>` : ""}
      </div>
      ${compact ? "" : `<div class="legend__size" aria-hidden="true"></div>`}
      ${scope}
      ${compact ? "" : `<p class="legend__note">${enc} ${where}</p>`}`;
  }
  function renderLegend(metric) {
    $("#legend").innerHTML = legendHTML(metric);
    const sl = $("#story-legend");
    if (sl) sl.innerHTML = legendHTML(metric, { compact: true });
    fitTicks();
    drawSizeKey();
  }
  // Break labels are measured, not guessed: if any two would touch, every other one goes; if
  // they still touch, only the two ends stay. Nothing is ever printed over its neighbour.
  function fitTicks() {
    for (const box of document.querySelectorAll(".legend__steps")) {
      const steps = [...box.children];
      const touch = () => {
        const r = steps.filter((s) => !s.classList.contains("is-thin")).map((s) => { const rg = document.createRange(); rg.selectNodeContents(s.querySelector("span")); return rg.getBoundingClientRect(); }).filter((x) => x.width);
        return r.some((x, i) => i && x.left < r[i - 1].right + 6);
      };
      steps.forEach((s) => s.classList.remove("is-thin"));
      if (!touch()) continue;
      steps.forEach((s, i) => s.classList.toggle("is-thin", i % 2 === 1));
      if (touch()) steps.forEach((s, i) => s.classList.toggle("is-thin", i !== 0 && i !== steps.length - 1));
    }
  }
  addEventListener("resize", () => requestAnimationFrame(fitTicks));
  // The size key: three of the class breaks drawn at the size the map draws them now (nested
  // circles in 2D, columns in 3D), so magnitude can be read off the map, not just the colour.
  function drawSizeKey() {
    const box = $("#legend .legend__size");
    if (!box) return;
    const metric = app.state.metric, sc = scaleFor(model, metric, app.state.sel, app.state.scope);
    if (sc.categorical || !app.map?.sizeFor) { box.innerHTML = ""; return; }
    const mt = METRIC[metric], fmtB = (v) => (mt.fmtShort ? mt.fmtShort(v) : fmt.int(v));
    const vals = [sc.cls.breaks[4], sc.cls.breaks[2], sc.cls.breaks[0]];
    const sizes = vals.map((v) => app.map.sizeFor(v));
    if (sizes.some((x) => !x)) { box.innerHTML = ""; return; }
    if (sizes[0].kind === "r") {
      let k = 1;
      if (sizes[0].px > 46) k = 46 / sizes[0].px; // never bigger than the key; then say so
      // each value is printed level with its circle's top, but never closer than a line of type
      // to the one above: when circles nest tightly the labels step down and a leader keeps
      // each one tied to its own circle
      const tops = sizes.map((s) => s.px * k);
      const R = tops[0];
      let ty = -Infinity;
      const lab = tops.map((r) => { const top = 2 * R + 2 - 2 * r; ty = Math.max(top, ty + 12); return { top, ty }; });
      const H = Math.max(2 * R + 4, lab.at(-1).ty + 6), W = 2 * R + 76;
      const circles = sizes.map((s, i) => {
        const r = tops[i], cy = 2 * R + 2 - r, { top, ty: y } = lab[i];
        return `<circle cx="${R + 2}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${RAMP[[4, 2, 0][i]]}" stroke="#17130f" stroke-width="1"/>
          <path d="M${R + 2} ${top.toFixed(1)}H${2 * R + 8}L${2 * R + 14} ${y.toFixed(1)}" fill="none" stroke="#17130f" stroke-width="0.7" stroke-dasharray="2 2"/>
          <text x="${2 * R + 18}" y="${(y + 3.5).toFixed(1)}">${esc(fmtB(vals[i]))}</text>`;
      }).join("");
      box.innerHTML = `<svg width="${W}" height="${H.toFixed(0)}" viewBox="0 0 ${W} ${H.toFixed(0)}">${circles}</svg><span>${k < 1 ? "Scaled to fit; the ratios hold." : "Circle sizes as drawn on the map now."}</span>`;
    } else {
      let k = 1;
      if (sizes[0].px > 84) k = 84 / sizes[0].px;
      const H = sizes[0].px * k + 16, cw = Math.max(7, Math.min(16, sizes[0].w * k || 10));
      // columns sit far enough apart that their values never run together ("1,000 ha600 ha")
      const labW = Math.max(...vals.map((v) => fmtB(v).length)) * 6.4;
      const gapX = Math.max(46, Math.ceil(labW + 12)), x0 = Math.max(6, labW / 2 - cw / 2 + 1), svgW = Math.ceil(x0 + 2 * gapX + cw / 2 + Math.max(cw / 2, labW / 2) + 2);
      const cols = sizes.map((s, i) => {
        const h = Math.max(1, s.px * k), x = x0 + i * gapX;
        return `<rect x="${x}" y="${(H - 14 - h).toFixed(1)}" width="${cw}" height="${h.toFixed(1)}" fill="${RAMP[[4, 2, 0][i]]}" stroke="#17130f" stroke-width="0.8"/>
          <text x="${x + cw / 2}" y="${H - 2}" text-anchor="middle">${esc(fmtB(vals[i]))}</text>`;
      }).join("");
      box.innerHTML = `<svg width="${svgW}" height="${H.toFixed(0)}" viewBox="0 0 ${svgW} ${H.toFixed(0)}">${cols}</svg><span>${k < 1 ? "Scaled to fit; the ratios hold." : "As tall as at the map’s centre."} Nearer columns look taller.</span>`;
    }
  }
  $("#legend").addEventListener("click", (e) => {
    const b = e.target.closest("[data-scope]");
    if (b) app.setScope(b.dataset.scope);
  });

  // ---------------------------------------------------------------- ranking strip
  function rankRows(metric) {
    return muns.map((m) => ({ m, v: munValue(m, metric) })).sort((a, b) => (b.v ?? -1) - (a.v ?? -1) || a.m.name.localeCompare(b.m.name));
  }
  function valueLabel(mt, m, v, short = true) {
    if (mt.categorical) return WATER[m.waterKey].label;
    if (v == null) return "Not reported";
    return short ? mt.fmtShort(v) : mt.fmt(v);
  }
  function renderRank(metric) {
    const mt = METRIC[metric];
    const el = $("#rank");
    const rows = rankRows(metric);
    const sc = scaleFor(model, metric, null);
    const max = mt.categorical ? 3 : sc.max || 1;
    const sel = app.state.sel;
    el.classList.toggle("has-sel", !!sel);
    const reported = rows.filter((r) => r.v != null).length;
    el.innerHTML = `<div class="rank__head"><h2>Ranked · <b>${esc(mt.short)}</b></h2><span>${reported} of ${N} municipalities report this</span></div>
      <div class="rank__bars${mt.categorical ? " is-cat" : ""}">${rows
        .map(({ m, v }, i) => {
          // a status is not a quantity: water gets equal tiles grouped by status, not bar heights;
          // a blank is not a big number: not-reported is a low hatched stub set apart at the end
          const h = v == null ? 0 : mt.categorical ? 46 : v === 0 ? 0 : Math.max(3, (v / max) * 100);
          const firstNa = (v == null && i > 0 && rows[i - 1].v != null) || (mt.categorical && v != null && i > 0 && rows[i - 1].m.waterKey !== m.waterKey);
          // a status (or a blank) shared by neighbours is printed once, over its whole group;
          // the repeats stay in each button's name for screen readers
          const grouped = mt.categorical || v == null;
          const lead = !grouped || i === 0 || firstNa;
          const valCls = grouped ? (lead ? " is-lead" : " is-rep") : "";
          const color = mt.categorical ? WATER[m.waterKey].color : v == null || v === 0 ? "" : sc.cls.color(v);
          const label = valueLabel(mt, m, v);
          const flags = flagsFor(m, metric);
          // the button is named by what it shows (value, then place), so a voice command that
          // reads the screen matches it; a shortened name on screen is spelled out for readers
          const short = abbrev(m.name);
          return `<button type="button" class="rb${sel === m ? " is-sel" : ""}${firstNa ? " rb--gap" : ""}" data-id="${m.id}" aria-pressed="${sel === m}">
            <span class="rb__track"><span class="rb__col${v == null ? " is-na" : ""}${v === 0 ? " is-zero" : ""}" style="height:${h}%;${color ? `background:${color}` : ""}" aria-hidden="true"></span>
            <span class="rb__val${v == null ? " is-na" : ""}${valCls}" style="bottom:${h}%">${v == null ? "not reported" : esc(label)}${flags.length ? `${FLAG}<span class="sr-only"> (flagged: ${esc(flags[0])})</span>` : ""}</span></span>
            <span class="rb__lbl"><span class="rb__full">${esc(m.name)}</span>${short !== m.name ? `<span class="rb__short" aria-hidden="true">${esc(short)}</span><span class="rb__sr sr-only">${esc(m.name)}</span>` : ""}</span></button>`;
        })
        .join("")}</div>`;
    fitRank();
  }
  // a name that does not fit its column switches to the map's abbreviation (S.L. Ruiz), never
  // to a cut-off "San Lorenzo …"
  function fitRank() {
    for (const l of document.querySelectorAll("#rank .rb__lbl")) {
      l.classList.remove("is-short");
      if (l.querySelector(".rb__short") && l.scrollWidth > l.clientWidth + 1) l.classList.add("is-short");
    }
  }
  addEventListener("resize", () => requestAnimationFrame(fitRank));
  $("#rank").addEventListener("click", (e) => {
    const b = e.target.closest(".rb");
    if (b) app.selectMun(model.byId.get(b.dataset.id));
  });
  $("#rank").addEventListener("mouseover", (e) => {
    const b = e.target.closest(".rb");
    app.map.hoverMun(b ? model.byId.get(b.dataset.id).psgc : null);
  });
  $("#rank").addEventListener("mouseleave", () => app.map.hoverMun(null));

  // ---------------------------------------------------------------- panel (dossier)
  const panel = $("#panel");
  const body = $("#panel-body");

  function stat(label, f, formatter, metric, m) {
    const v = f?.value ?? null;
    const active = metric && app.state.metric === metric;
    const flags = metric ? flagsFor(m, metric) : [];
    const tag = metric ? "button" : "div";
    return `<${tag} ${metric ? `type="button" data-metric="${metric}" aria-pressed="${active}"` : ""} class="stat${metric ? " stat--click" : ""}${active ? " is-active" : ""}${flags.length ? " is-flagged" : ""}">
      ${cellChip(f?.src)}
      <span class="stat__v${v == null ? " is-na" : ""}">${v == null ? "Not reported" : esc(formatter(v))}${flagMark(flags)}</span>
      <span class="stat__l">${esc(label)}</span></${tag}>`;
  }
  const sec = (title, em = "") => `<h3 class="p-sec__h"><span>${title}</span>${em ? `<em>${em}</em>` : ""}</h3>`;

  function bars(items, fmtv = fmt.int) {
    const max = Math.max(...items.map((x) => x.v ?? 0)) || 1;
    return `<div class="bars">${items
      .map((x) => `<div class="bar"><span class="bar__l">${esc(x.l)}</span><span class="bar__v">${x.v == null ? "—" : esc(fmtv(x.v))}${x.src ? cellChip(x.src, true) : ""}</span><span class="bar__t" aria-hidden="true"><i style="width:${((x.v ?? 0) / max) * 100}%"></i></span></div>`)
      .join("")}</div>`;
  }

  function needsList(needs) {
    if (!needs?.length) return `<div class="empty">No needs listed in the sheet.</div>`;
    let html = "", s = null;
    for (const n of needs) {
      if (n.section && n.section !== s) { s = n.section; html += `<div class="need__sec">${esc(s)}</div>`; }
      const q = n.item.match(/^(\d[\d,.k]*\s+(?:units?|sets?|bags?|kits?|boxes?|pcs?)?)\s*(.*)$/i);
      const item = q ? `<span class="need__q">${esc(q[1])}</span> ${sic(q[2])}` : sic(n.item);
      html += `<div class="need"><span class="need__ico">${themeIcon(n.themes[0])}</span><span>${item}</span><span class="need__amt">${n.amount ? fmt.pesoShort(n.amount) : ""}</span></div>`;
    }
    const total = needs.reduce((s2, n) => s2 + (n.amount || 0), 0);
    if (total) html += `<div class="needs__total"><span>Costed request ${cellChip(needs[0].src, true)}</span><b>${fmt.peso0(total)}</b></div>`;
    return `<div class="needs">${html}</div>`;
  }

  // a compact ranked list, shown where the ranking strip is not (phones, short landscape screens)
  function rankList(metric) {
    const mt = METRIC[metric];
    const sc = scaleFor(model, metric, null);
    return `<ol class="rl">${rankRows(metric).map(({ m, v }) => {
      const w = v == null ? 0 : mt.categorical ? (v / 3) * 100 : (v / (sc.max || 1)) * 100;
      const color = mt.categorical ? WATER[m.waterKey].color : v ? sc.cls.color(v) : "transparent";
      return `<li><button type="button" class="rl__b" data-id="${m.id}"><span class="rl__n">${esc(m.name)}</span><span class="rl__v${v == null ? " is-na" : ""}">${esc(valueLabel(mt, m, v))}${flagsFor(m, metric).length ? FLAG : ""}</span><span class="rl__t" aria-hidden="true"><i style="width:${w}%;background:${color}"></i></span></button></li>`;
    }).join("")}</ol>`;
  }

  function aboutNotes() {
    const flagged = muns.filter((m) => Object.keys(m.flags).length);
    return `<ul class="notes">
      <li>Source: OCD Region V, “${esc(data.meta.source.title)}”, Camarines Norte sheet, as of ${esc(fmt.date(data.meta.asOf))}. Every figure carries the sheet cell it was read from (the small underlined tags).</li>
      <li>Blank cells are shown as <i>not reported</i> and hatched on the map, never as zero.</li>
      <li>Province totals are the sum of the figures municipalities reported; the count under each says how many reported and how many of those figures carry a flag. They are not bounds: a blank may hide people, and a flagged figure may be too high. Farmers, individuals and families are separate, overlapping counts, made differently by each LGU: they cannot be added together.</li>
      ${flagged.length ? `<li>Flagged figures ${FLAG} look like typing artefacts and are shown exactly as reported: ${flagged.map((m) => `<b>${esc(m.name)}</b> (${esc(Object.keys(m.flags).map((k) => METRIC[k].label.toLowerCase()).join(", "))})`).join(", ")}.</li>` : ""}
      ${data.meta.consistencyNotes.map((c) => `<li>${esc(c.municipality)}: reported ${fmt.int(c.reported)} ${esc(c.field)}, but its barangay rows add up to ${fmt.int(c.barangaySum)}.</li>`).join("")}
      <li>Boundaries: NAMRIA and PSA via OCHA COD-AB (CC BY-IGO), prepared by <a href="https://github.com/faeldon/philippines-json-maps" target="_blank" rel="noopener">philippines-json-maps</a>. Land: Natural Earth. Optional relief: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">AWS Terrain Tiles</a>. Optional satellite: Esri World Imagery. Type: Fraunces, Archivo, IBM Plex Mono (SIL OFL).</li>
    </ul>`;
  }

  // ----- province overview
  function renderProvince() {
    const decl = data.meta.provincialDeclaration;
    const metric = app.state.metric;
    const water = ["critical", "below", "normal", "none"].flatMap((k) => muns.filter((m) => m.waterKey === k));
    const ill = new Map();
    for (const m of muns) for (const it of m.health?.items ?? []) {
      const k = /dengue/i.test(it.illness) ? "Dengue" : /gastro/i.test(it.illness) ? "Gastroenteritis" : it.illness;
      ill.set(k, (ill.get(k) ?? 0) + (it.cases ?? 0));
    }
    const illRows = [...ill].sort((a, b) => b[1] - a[1]).map(([l, v]) => ({ l, v }));
    const themes = data.meta.themes;
    const matrixRows = muns.filter((m) => m.needs?.length).sort((a, b) => b.needs.length - a.needs.length);
    const cnt = (m, t) => m.needs.filter((n) => n.themes.includes(t)).length;
    const usedThemes = themes.filter((t) => muns.some((m) => (m.needs ?? []).some((n) => n.themes.includes(t.id))));
    const maxCnt = Math.max(...matrixRows.flatMap((m) => usedThemes.map((t) => cnt(m, t.id))));
    const valueBy = muns.filter((m) => m.metrics.value != null);

    body.innerHTML = `
      <nav class="crumbs" aria-label="Breadcrumb"><span aria-current="page">Province overview</span></nav>
      <p class="p-sit" aria-hidden="true">${esc(data.meta.generalSituation.replace(/^Experience/, "Experiencing"))}</p>
      <h2 class="p-title" id="panel-title" tabindex="-1">Camarines <em>Norte</em></h2>
      <div class="p-sub"><span>${esc(data.meta.region)}</span><span>as of ${esc(fmt.date(data.meta.asOf))}</span></div>
      <p class="p-lede">${(() => {
        // water leads: in a drought it is the first question
        const by = (k) => muns.filter((m) => m.waterKey === k);
        const crit = by("critical"), below = by("below"), normal = by("normal"), none = by("none");
        const list = (a) => a.map((m) => esc(m.name)).join(", ").replace(/, ([^,]*)$/, " and $1");
        return `<b>${crit.length} of ${N}</b> municipalities report <b>critical</b> water sources: ${list(crit)}. ${below.length} more are below normal${normal.length ? `, ${normal.length === 1 ? `only ${esc(normal[0].name)} reports` : `${normal.length} report`} normal` : ""}${none.length ? `, and ${none.length} gave no status` : ""}.`;
      })()} Every municipality reports farmers and fisherfolk hit, <b>${fmt.int(totals.farmers)}</b> in all; ${valueBy.length} put a value on crop and fishery losses: <b>${fmt.pesoShort(totals.value)}</b>.</p>
      <div class="p-sec"><div class="banner"><b>Province-wide State of Calamity.</b> ${esc(decl.value)} ${cellChip(decl.src, true)}</div></div>

      <section class="p-sec only-compact" aria-label="Ranking">${sec("Ranked", esc(METRIC[metric].short))}${rankList(metric)}</section>

      <section class="p-sec">${sec("Water sources", `${totals.critical} critical`)}
        <ul class="waterboard">${water.map((m) => `<li><button type="button" class="wb" data-id="${m.id}"><span>${esc(m.name)}</span>${waterPill(m.waterKey)}</button></li>`).join("")}</ul></section>

      <section class="p-sec">${sec("Health", `${fmt.int(totals.cases)} cases from ${rep.cases} LGUs`)}
        ${bars(illRows)}
        <p class="p-small">Reporting periods differ by municipality (July to early November 2026).</p></section>

      <section class="p-sec">${sec("What LGUs ask for", `${totals.needsItems} lines`)}
        <table class="matrix"><caption class="sr-only">Number of requested items per theme, by municipality</caption>
        <thead><tr><th scope="col"><span class="sr-only">Municipality</span></th>${usedThemes.map((t) => `<th scope="col" class="rot"><span>${esc(t.label)}</span></th>`).join("")}</tr></thead>
        <tbody>${matrixRows.map((m) => `<tr><th scope="row"><button type="button" data-id="${m.id}">${esc(m.name)}</button></th>${usedThemes.map((t) => {
          const c = cnt(m, t.id);
          const s = c ? 7 + (c / maxCnt) * 13 : 0;
          return `<td>${c ? `<span class="dot" style="width:${s}px;height:${s}px;opacity:${0.45 + (0.55 * c) / maxCnt}" aria-hidden="true"></span>` : '<span class="dot dot--0" aria-hidden="true"></span>'}<span class="sr-only">${c}</span></td>`;
        }).join("")}</tr>`).join("")}</tbody></table>
        <p class="p-small">Dot size is the number of request lines in that theme (lines, not need: some LGUs itemise, some write one line). Only Capalonga attached costs: <b>${fmt.peso0(totals.needsAmount)}</b>.</p></section>

      <section class="p-sec">${sec("About this data")}${aboutNotes()}</section>`;
  }

  // ----- municipality dossier
  const state = { sort: null };
  function renderMun(m) {
    const mt = app.state.metric;
    const decl = m.declaration?.value;
    const crops = m.crops?.length ? m.crops : null;
    const issues = Object.entries(m.issues ?? {}).filter(([, v]) => v?.value);
    const bmetric = METRIC[mt].bgy && hasBgyData(m, mt) ? mt : ["farmers", "individuals", "families", "cases", "area"].find((k) => hasBgyData(m, k));
    // the table follows the map's measure unless the reader has chosen a sort for this municipality
    if (!state.sort || state.sort.mun !== m.id || (!state.sort.user && state.sort.metric !== mt)) state.sort = { mun: m.id, metric: mt, key: bmetric ?? "name", dir: bmetric ? -1 : 1, user: false };
    const sortKey = state.sort;
    const cols = ["water", "farmers", "individuals", "families", "cases", "area"].filter((k) => hasBgyData(m, k));
    const rows = m.barangays.slice().sort((a, b) => {
      if (sortKey.key === "name") return a.name.localeCompare(b.name) * sortKey.dir;
      const va = bgyValue(a, sortKey.key), vb = bgyValue(b, sortKey.key);
      if (va == null || vb == null) return va == null && vb == null ? a.name.localeCompare(b.name) : va == null ? 1 : -1;
      return (va - vb) * sortKey.dir || a.name.localeCompare(b.name);
    });
    const bmax = sortKey.key !== "name" ? Math.max(...m.barangays.map((b) => bgyValue(b, sortKey.key) ?? 0)) || 1 : 1;
    const colLabel = { farmers: "Farmers", individuals: "Individuals", families: "Families", cases: "Cases", area: "Ha, partial damage", water: "Water" };
    const healthItems = m.health?.items?.filter((x) => x.cases != null) ?? [];
    const allFlags = Object.entries(m.flags);

    // where it stands, for the measure on the map (in place of a decorative folio number)
    let standing;
    const v = munValue(m, mt);
    if (METRIC[mt].categorical) standing = `Water sources: ${WATER[m.waterKey].label.toLowerCase()}`;
    else if (v == null) standing = `${METRIC[mt].label}: not reported`;
    else {
      const higher = muns.filter((x) => (munValue(x, mt) ?? -1) > v).length;
      standing = `${ordinal(higher + 1)} of ${rep[mt]} · ${METRIC[mt].label.toLowerCase()}`;
    }
    const sortTh = (key, label, num) => {
      const on = sortKey.key === key;
      return `<th scope="col" class="${num ? "num" : ""}${on ? " is-sorted" : ""}" aria-sort="${on ? (sortKey.dir < 0 ? "descending" : "ascending") : "none"}"><button type="button" data-sort="${key}">${label}<span aria-hidden="true">${on ? (sortKey.dir < 0 ? " ↓" : " ↑") : ""}</span></button></th>`;
    };

    body.innerHTML = `
      <nav class="crumbs" aria-label="Breadcrumb"><button type="button" data-act="home">Camarines Norte</button><span aria-hidden="true">/</span><span aria-current="page">${esc(m.name)}</span><span class="standing">${esc(standing)}</span></nav>
      <h2 class="p-title" id="panel-title" tabindex="-1">${esc(m.name)}</h2>
      <div class="p-sub">${waterPill(m.waterKey, m.waterKey !== "none" ? `Water: ${WATER[m.waterKey].label}` : "Water: not reported")}${m.affectedBarangays ? `<span>${fmt.int(m.affectedBarangays.value)} barangays affected</span>` : ""}</div>
      <div id="bcard" class="bcard-slot"></div>
      ${decl ? `<div class="p-sec"><div class="banner"><b>State of Calamity:</b> ${esc(decl)}${cellChip(m.declaration.src, true)}</div></div>` : ""}

      <section class="p-sec">${sec("Impact", "select a figure to map it")}
        <div class="stats">
          ${stat("Farmers & fisherfolk", m.farmers, fmt.int, "farmers", m)}
          ${stat("Individuals", m.individuals, fmt.int, "individuals", m)}
          ${stat("Families", m.families, fmt.int, "families", m)}
          ${stat("Illness cases", m.health?.total, fmt.int, "cases", m)}
          ${stat("Value lost", m.value, fmt.pesoShort, "value", m)}
          ${stat("Area affected", m.area, fmt.ha, "area", m)}
          ${m.volume ? stat("Volume lost", m.volume, (x) => x) : ""}
        </div>
        ${allFlags.length ? `<div class="checks"><div class="checks__h">${FLAG} Check these figures</div>${[...new Set(allFlags.flatMap(([, t]) => t))].map((t) => `<p>${esc(t)}</p>`).join("")}</div>` : ""}
        ${m.areaNote ? `<p class="p-small">${esc(m.areaNote.value.split("\n")[0])}${cellChip(m.areaNote.src, true)}</p>` : ""}
      </section>

      ${crops ? `<section class="p-sec">${sec("Agricultural losses", "by commodity")}
        ${bars(crops.map((c) => ({ l: `${c.crop}${c.area ? ` · ${tidyNum(c.area)}` : ""}${c.volume ? ` · ${tidyNum(c.volume)}` : ""}`, v: c.value, src: c.src })), fmt.pesoShort)}</section>` : ""}

      ${healthItems.length ? `<section class="p-sec">${sec("Health", esc(m.health.period ?? ""))}
        ${bars(healthItems.map((x) => ({ l: x.illness, v: x.cases, src: x.src })))}
        ${m.healthNote ? `<p class="p-small">“${esc(m.healthNote.value.replace(/\s+/g, " ").trim())}${m.healthNote.truncated ? `…”<span class="sic" title="The cell ends here in the source sheet">[text cut off in the sheet]</span>` : "”"}${cellChip(m.healthNote.src, true)}</p>` : ""}</section>` : ""}

      ${issues.length ? `<section class="p-sec">${sec("Issues &amp; concerns")}<div class="issues">
        ${issues.map(([k, iv]) => `<div class="issue"><div class="issue__k">${esc(ISSUE_LABEL[k] ?? k)}${cellChip(iv.src, true)}</div><div class="issue__t">${esc(iv.value.replace(/\s*\n\s*/g, " "))}</div></div>`).join("")}</div></section>` : ""}

      ${m.actions?.filter(Boolean).length ? `<section class="p-sec">${sec("Actions taken")}<ul class="timeline">
        ${m.actions.filter(Boolean).map((a) => `<li>${esc(a.value)}</li>`).join("")}</ul></section>` : ""}

      <section class="p-sec">${sec("Requests to the region", `${m.needs?.length ?? 0} line${m.needs?.length === 1 ? "" : "s"}`)}${needsList(m.needs)}</section>

      <section class="p-sec">${sec("Barangays", `${m.barangays.length} listed`)}
        ${cols.length ? `<table class="btable"><caption class="sr-only">Barangays of ${esc(m.name)}; select a name to show it on the map</caption><thead><tr>${sortTh("name", "Barangay", false)}${cols.map((c) => sortTh(c, colLabel[c], true)).join("")}</tr></thead>
        <tbody>${rows.map((b) => `<tr data-psgc="${b.psgc}" class="${app.state.selBgy === b ? "is-sel" : ""}"><th scope="row">${b.psgc ? `<button type="button" class="rowbtn" data-psgc="${b.psgc}" aria-pressed="${app.state.selBgy === b}">${esc(b.name)}</button>` : esc(b.name)}</th>${cols.map((c) => {
          const bv = bgyValue(b, c);
          if (c === "water") return `<td class="${bv == null ? "na" : "n"}">${bv == null ? "—" : esc(WATER[b.waterKey].label + (b.waterPct ? ` ${b.waterPct.value}%` : ""))}</td>`;
          if (bv == null) return `<td class="na"><span aria-hidden="true">—</span><span class="sr-only">not reported</span></td>`;
          const bar = c === sortKey.key ? `<span class="minibar" style="width:${Math.max(2, (bv / bmax) * 36)}px" aria-hidden="true"></span>` : "";
          return `<td class="n">${bar}${c === "area" ? fmt.dec1(bv) : fmt.int(bv)}</td>`;
        }).join("")}</tr>`).join("")}</tbody></table>`
        : `<div class="empty">No barangay-level figures are reported for ${esc(m.name)}.</div>`}
      </section>

      ${(m.notes?.length || data.meta.consistencyNotes.some((c) => c.municipality === m.name)) ? `<section class="p-sec">${sec("Data notes")}<ul class="notes">
        ${(m.notes ?? []).map((n) => `<li>${esc(n)}</li>`).join("")}
        ${data.meta.consistencyNotes.filter((c) => c.municipality === m.name).map((c) => `<li>Reported ${fmt.int(c.reported)} ${esc(c.field)}; the barangay rows add up to ${fmt.int(c.barangaySum)}.</li>`).join("")}
      </ul></section>` : ""}`;
  }

  body.addEventListener("click", (e) => {
    const t = e.target;
    if (t.closest('[data-act="home"]')) return app.selectMun(null);
    if (t.closest('[data-act="clear-bgy"]')) { app.clearBgy(); return focusTitle(); }
    const st = t.closest("[data-metric]");
    if (st) return app.setMetric(st.dataset.metric);
    const wb = t.closest("[data-id]");
    if (wb) return app.selectMun(model.byId.get(wb.dataset.id));
    const th = t.closest("[data-sort]");
    if (th) {
      const k = th.dataset.sort;
      state.sort = { ...state.sort, key: k, dir: state.sort.key === k ? -state.sort.dir : k === "name" ? 1 : -1, user: true };
      renderPanel();
      body.querySelector(`[data-sort="${k}"]`)?.focus();
      return announce(`Barangays sorted by ${th.textContent.replace(/[↑↓]/g, "").trim()}, ${state.sort.dir < 0 ? "largest first" : k === "name" ? "A to Z" : "smallest first"}`);
    }
    const tr = t.closest("[data-psgc]");
    if (tr) {
      const b = model.bgyByPsgc.get(+tr.dataset.psgc);
      if (b) app.selectBgy(b);
    }
  });
  body.addEventListener("mouseover", (e) => {
    const tr = e.target.closest("tr[data-psgc]");
    app.map.hoverBgy(tr ? +tr.dataset.psgc || null : null);
  });

  function renderPanel() {
    const m = app.state.sel;
    const scroll = body.scrollTop;
    const same = body.dataset.for === (m?.id ?? "province");
    const focusSort = document.activeElement?.closest?.("#panel-body [data-sort]")?.dataset.sort;
    if (m) renderMun(m); else renderProvince();
    fillBgyCard();
    body.dataset.for = m?.id ?? "province";
    if (same) {
      body.scrollTop = scroll;
      body.querySelectorAll(":scope > *").forEach((c) => (c.style.animation = "none"));
    } else body.scrollTop = 0;
    if (focusSort) body.querySelector(`[data-sort="${focusSort}"]`)?.focus();
  }
  // The barangay profile: what the sheet says about one barangay, at the top of its
  // municipality's dossier, with where it stands among its neighbours on each figure.
  const BFIELDS = [["farmers", "Farmers & fisherfolk"], ["individuals", "Individuals"], ["families", "Families"], ["cases", "Illness cases"], ["area", "Partial damage"]];
  function bgyCard(b) {
    const m = b.mun;
    const facts = BFIELDS.map(([k, label]) => {
      const v = bgyValue(b, k);
      if (v == null) return "";
      const f = b[METRIC[k].bgy];
      const peers = m.barangays.map((x) => bgyValue(x, k)).filter((x) => x != null);
      const higher = peers.filter((x) => x > v).length;
      const share = peers.reduce((a, x) => a + x, 0);
      return `<div class="bcard__f${app.state.metric === k ? " is-on" : ""}">${cellChip(f?.src)}<b>${k === "area" ? `${fmt.dec1(v)}<small> ha</small>` : fmt.int(v)}</b><span>${esc(label)}</span><i>${ordinal(higher + 1)} of ${peers.length} in ${esc(m.name)}</i>${share ? `<i>${(v / share) * 100 < 1 ? "&lt;1" : Math.round((v / share) * 100)}% of ${esc(m.name)}’s barangay total</i>` : ""}</div>`;
    }).join("");
    const offshore = m.away?.bgys.includes(b);
    const water = b.waterKey !== "none" ? waterPill(b.waterKey, `Water: ${WATER[b.waterKey].label}${b.waterPct ? ` · ${b.waterPct.value}%` : ""}`) : "";
    return `<section class="bcard" aria-labelledby="bcard-h">
      <div class="bcard__top"><span class="bcard__k">Barangay${offshore ? ` · island, ${m.away.km} km offshore` : ""}</span><button type="button" class="bcard__x" data-act="clear-bgy" aria-label="Close ${esc(b.name)} and show all of ${esc(m.name)}">Close <span aria-hidden="true">×</span></button></div>
      <h3 class="bcard__h" id="bcard-h" tabindex="-1">${esc(b.name)}</h3>
      ${water ? `<div class="p-sub">${water}</div>` : ""}
      ${facts ? `<div class="bcard__fs">${facts}</div>` : `<p class="p-small">The sheet lists ${esc(b.name)} but reports no figures for it.</p>`}
    </section>`;
  }
  function fillBgyCard() {
    updatePeek();
    const slot = body.querySelector("#bcard");
    if (!slot) return;
    const b = app.state.selBgy;
    slot.innerHTML = b && b.mun === app.state.sel ? bgyCard(b) : "";
  }
  function scrollToBgy(b) {
    fillBgyCard();
    body.querySelectorAll("tr.is-sel").forEach((r) => { r.classList.remove("is-sel"); r.querySelector(".rowbtn")?.setAttribute("aria-pressed", "false"); });
    const tr = body.querySelector(`tr[data-psgc="${b.psgc}"]`);
    if (tr) {
      tr.classList.add("is-sel");
      tr.querySelector(".rowbtn")?.setAttribute("aria-pressed", "true");
    }
    // the profile is the answer to "what about this barangay?": bring it into view
    body.querySelector(".bcard")?.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
  }

  // ---------------------------------------------------------------- phone sheet: drag or tap between three heights
  const grip = $("#panel-grip");
  const STOPS = [0.22, 0.36, 0.88];
  // the docked index's height, so map furniture (scale bar, north arrow) can sit just above it
  const ixEl = document.getElementById("index");
  new ResizeObserver(() => document.documentElement.style.setProperty("--dock", `${ixEl.offsetHeight}px`)).observe(ixEl);
  let sheetStop = 1;
  function setSheet(i, { animate = true } = {}) {
    sheetStop = Math.max(0, Math.min(STOPS.length - 1, i));
    document.documentElement.classList.toggle("is-sheet-full", sheetStop === STOPS.length - 1);
    // folded down to its lip, the sheet shows its title, not a row cut in half
    if (sheetStop === 0) body.scrollTo({ top: 0, behavior: animate && !reduceMotion ? "smooth" : "auto" });
    panel.style.transition = animate ? "" : "none";
    document.getElementById("index").style.transition = panel.style.transition;
    document.documentElement.style.setProperty("--sheet-h", `${STOPS[sheetStop] * 100}dvh`);
    grip.setAttribute("aria-expanded", String(sheetStop === STOPS.length - 1));
    grip.setAttribute("aria-label", sheetStop === STOPS.length - 1 ? "Collapse the dossier" : "Expand the dossier");
    clearTimeout(setSheet.t);
    setSheet.t = setTimeout(() => app.map?.resize?.(), animate ? 480 : 0);
  }
  let dragged = false;
  grip.addEventListener("click", () => { if (dragged) { dragged = false; return; } setSheet(sheetStop === STOPS.length - 1 ? 0 : sheetStop + 1); });
  grip.addEventListener("pointerdown", (e) => {
    const y0 = e.clientY, h0 = panel.offsetHeight;
    let moved = false;
    grip.setPointerCapture(e.pointerId);
    const mv = (ev) => {
      const dy = ev.clientY - y0;
      if (Math.abs(dy) > 5) moved = true;
      if (!moved) return;
      panel.style.transition = "none";
      document.getElementById("index").style.transition = "none";
      document.documentElement.style.setProperty("--sheet-h", `${Math.max(innerHeight * 0.2, Math.min(innerHeight * 0.9, h0 - dy))}px`);
    };
    const up = () => {
      grip.removeEventListener("pointermove", mv);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", up);
      if (!moved) return;
      dragged = true;
      const frac = panel.offsetHeight / innerHeight;
      setSheet(STOPS.reduce((best, s, k) => (Math.abs(s - frac) < Math.abs(STOPS[best] - frac) ? k : best), 0));
    };
    grip.addEventListener("pointermove", mv);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
  });

  // ---------------------------------------------------------------- tooltip
  const tip = $("#tip");
  function showTip(hit, ev) {
    if (!ev || (!hit.mun && !hit.bgy) || ev.pointerType === "touch") { tip.classList.remove("is-on"); return; }
    const mt = METRIC[app.state.metric];
    let html = "";
    if (hit.bgy) {
      const b = model.bgyByPsgc.get(hit.bgy);
      const name = b?.name ?? app.map.bgyName?.get(hit.bgy) ?? "Barangay";
      const mun = model.byPsgc.get(hit.mun);
      html = `<div class="tip__h">${esc(name)}</div><div class="tip__s">Barangay · ${esc(mun?.name)}</div>`;
      if (!b) html += `<div class="tip__r">Not listed in the sheet</div>`;
      else {
        const rows = ["farmers", "individuals", "families", "cases", "area", "water"].map((k) => [k, bgyValue(b, k)]).filter(([, v]) => v != null);
        if (!rows.length) html += `<div class="tip__r">No figures reported</div>`;
        for (const [k, v] of rows) html += `<div class="tip__r${k === mt.id ? " is-key" : ""}"><span>${esc(METRIC[k].label)}</span><b>${esc(k === "water" ? WATER[b.waterKey].label : METRIC[k].fmt(v))}</b></div>`;
      }
    } else {
      const m = model.byPsgc.get(hit.mun);
      html = `<div class="tip__h">${esc(m.name)}</div><div class="tip__s">Municipality · ${m.barangays.length} barangays listed</div>`;
      for (const k of [mt.id, ...["farmers", "individuals", "cases", "value", "water"].filter((x) => x !== mt.id)]) {
        const v = munValue(m, k);
        const label = k === "water" ? (m.waterKey === "none" ? "not reported" : WATER[m.waterKey].label) : v == null ? "not reported" : METRIC[k].fmt(v);
        html += `<div class="tip__r${k === mt.id ? " is-key" : ""}${v == null ? " is-na" : ""}"><span>${esc(METRIC[k].label)}</span><b>${esc(label)}${flagsFor(m, k).length ? FLAG : ""}</b></div>`;
      }
      const f = flagsFor(m, mt.id);
      if (f.length) html += `<div class="tip__flag">${FLAG}<span>${esc(f[0])}</span></div>`;
      html += `<div class="tip__hint">${app.state.sel === m ? "Shown in the dossier" : "Click to open the dossier"}</div>`;
    }
    tip.innerHTML = html;
    const pad = 16, w = tip.offsetWidth, h = tip.offsetHeight;
    let x = ev.clientX + pad, y = ev.clientY + pad;
    if (x + w > innerWidth - 8) x = ev.clientX - w - pad;
    if (y + h > innerHeight - 8) y = ev.clientY - h - pad;
    tip.style.left = x + "px";
    tip.style.top = y + "px";
    tip.classList.add("is-on");
  }

  // ---------------------------------------------------------------- dialogs: focus kept inside, returned on close
  let lastFocus = null;
  function trap(box, e) {
    if (e.key !== "Tab") return;
    const f = [...box.querySelectorAll('button, [href], input, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled && x.offsetParent);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
    else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
  }
  const restore = () => { const el = lastFocus; lastFocus = null; if (el?.isConnected && el !== document.body) el.focus(); };
  // ---------------------------------------------------------------- mid-width drawer
  // Between phone and desktop the map keeps the width; the dossier slides over it on demand.
  const drawerMQ = matchMedia("(min-width: 761px) and (max-width: 1180px) and (min-height: 501px)");
  const peek = $("#peek");
  const drawerOpen = () => document.documentElement.classList.contains("is-drawer");
  function updatePeek() {
    const m = app.state.sel, b = app.state.selBgy, mt = METRIC[app.state.metric];
    let html;
    if (b && b.mun === m) html = `<b>${esc(b.name)}</b><small>barangay of ${esc(m.name)}</small>`;
    else if (m) {
      const v = munValue(m, mt.id);
      const what = mt.categorical ? `water: ${WATER[m.waterKey].label.toLowerCase()}` : `${mt.label.toLowerCase()}: ${v == null ? "not reported" : mt.fmtShort(v)}`;
      html = `<b>${esc(m.name)}</b><small>${esc(what)}</small>`;
    } else html = `<b>Camarines Norte</b><small>province overview</small>`;
    $("#peek-t").innerHTML = html;
    peek.setAttribute("aria-label", `Open the dossier: ${$("#peek-t").textContent}`);
  }
  function openDrawer({ focus = true } = {}) {
    if (!drawerMQ.matches) return;
    document.documentElement.classList.add("is-drawer");
    peek.setAttribute("aria-expanded", "true");
    if (focus) setTimeout(() => $("#panel-title")?.focus({ preventScroll: true }), 60);
    setTimeout(() => app.map.relabel?.(), 520); // labels step out from under the drawer
  }
  function closeDrawer({ focus = true } = {}) {
    if (!drawerOpen()) return;
    document.documentElement.classList.remove("is-drawer");
    peek.setAttribute("aria-expanded", "false");
    if (focus) peek.focus();
    setTimeout(() => app.map.relabel?.(), 520);
  }
  peek.addEventListener("click", () => openDrawer());
  $("#panel-close").addEventListener("click", () => closeDrawer());
  $("#panel").addEventListener("keydown", (e) => { if (e.key === "Escape" && drawerOpen()) { e.stopPropagation(); closeDrawer(); } });
  drawerMQ.addEventListener("change", () => { if (!drawerMQ.matches) closeDrawer({ focus: false }); });

  // focus goes to the dossier's title, or to the card that opens it when it is in its drawer
  const focusTitle = () => (drawerMQ.matches && !drawerOpen() ? peek.focus() : $("#panel-title")?.focus({ preventScroll: true }));

  // ---------------------------------------------------------------- search palette
  const pal = $("#palette"), pin = $("#palette-input"), plist = $("#palette-list");
  const entries = [
    ...muns.map((m) => ({ type: "mun", m, name: m.name, sub: "Municipality", alias: m.name.replace(/^Santa /, "Sta ").replace(/^Santo /, "Sto ") })),
    ...muns.flatMap((m) => m.barangays.filter((b) => b.psgc).map((b) => ({ type: "bgy", b, m, name: b.name, sub: `Barangay · ${m.name}`, alias: `${b.sheetName} ${b.name.replace(/^Santa /, "Sta ").replace(/^Santo /, "Sto ")}` }))),
  ];
  let palIdx = 0, palRes = [];
  const norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  function palRender() {
    const q = norm(pin.value.trim());
    palRes = (q ? entries.filter((e) => norm(e.name).includes(q) || norm(e.sub).includes(q) || norm(e.alias ?? "").includes(q)) : entries.filter((e) => e.type === "mun"))
      .sort((a, b) => (norm(a.name).startsWith(q) ? 0 : 1) - (norm(b.name).startsWith(q) ? 0 : 1) || (a.type === "mun" ? 0 : 1) - (b.type === "mun" ? 0 : 1))
      .slice(0, 40);
    palIdx = Math.min(palIdx, Math.max(0, palRes.length - 1));
    const hl = (s) => {
      if (!q) return esc(s);
      const i = norm(s).indexOf(q);
      return i < 0 ? esc(s) : esc(s.slice(0, i)) + "<mark>" + esc(s.slice(i, i + q.length)) + "</mark>" + esc(s.slice(i + q.length));
    };
    plist.innerHTML = palRes.length
      ? palRes.map((e, i) => `<li role="option" id="opt-${i}" aria-selected="${i === palIdx}" data-i="${i}" class="${i === palIdx ? "is-active" : ""}"><span>${hl(e.name)}</span><small>${esc(e.sub)}</small></li>`).join("")
      : `<li class="palette__none" role="presentation">Nothing by that name in the sheet</li>`;
    if (palRes.length) pin.setAttribute("aria-activedescendant", `opt-${palIdx}`); else pin.removeAttribute("aria-activedescendant");
    plist.querySelector(".is-active")?.scrollIntoView({ block: "nearest" });
    $("#palette-count").textContent = palRes.length ? `${palRes.length} result${palRes.length === 1 ? "" : "s"}` : "No results";
  }
  function palGo(e) {
    if (!e) return;
    closePalette({ refocus: false });
    lastFocus = null;
    if (e.type === "mun") app.selectMun(e.m);
    else app.selectBgy(e.b);
    focusTitle();
  }
  function openPalette() {
    lastFocus = document.activeElement;
    pal.hidden = false;
    pin.value = "";
    palIdx = 0;
    palRender();
    pin.focus();
  }
  function closePalette({ refocus = true } = {}) { pal.hidden = true; pin.blur(); if (refocus) restore(); }
  pin.addEventListener("input", () => { palIdx = 0; palRender(); });
  pin.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { palIdx = Math.min(palRes.length - 1, palIdx + 1); palRender(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { palIdx = Math.max(0, palIdx - 1); palRender(); e.preventDefault(); }
    else if (e.key === "Enter") palGo(palRes[palIdx]);
  });
  pal.addEventListener("keydown", (e) => {
    trap(pal, e);
    if (e.key === "Escape") { e.stopPropagation(); closePalette(); }
  });
  plist.addEventListener("click", (e) => { const li = e.target.closest("li[data-i]"); if (li) palGo(palRes[+li.dataset.i]); });
  pal.addEventListener("click", (e) => { if (e.target === pal) closePalette(); });
  $("#btn-search").addEventListener("click", openPalette);

  // ---------------------------------------------------------------- table modal + downloads
  const tm = $("#table-modal");
  // The ledger: every figure in one sortable table, by municipality or by barangay.
  // columns run in the index's order, under the same names
  const TCOLS = [
    ["Farmers & fisherfolk", "farmers", fmt.int],
    ["Individuals", "individuals", fmt.int],
    ["Families", "families", fmt.int],
    ["Illness cases", "cases", fmt.int],
    ["Value lost (₱)", "value", (v) => fmt.int(Math.round(v))],
    ["Area affected (ha)", "area", fmt.dec1],
    ["Request lines", "needs", fmt.int],
  ];
  const BCOLS = [
    ["Farmers & fisherfolk", "farmers", fmt.int],
    ["Individuals", "individuals", fmt.int],
    ["Families", "families", fmt.int],
    ["Illness cases", "cases", fmt.int],
    ["Partial damage (ha)", "area", fmt.dec1],
  ];
  const ledger = { level: "mun", key: null, dir: -1 };
  const NA = '<span aria-hidden="true">—</span><span class="sr-only">not reported</span>';
  function ledgerSort(rows, val, name) {
    if (!ledger.key) return rows;
    const get = ledger.key === "name" ? name : ledger.key === "water" ? (r) => (r.waterKey === "none" ? null : WATER[r.waterKey].rank) : (r) => val(r, ledger.key);
    // blanks always sink to the bottom, whichever way the column is sorted
    return [...rows].sort((a, b) => {
      const x = get(a), y = get(b);
      if (x == null && y == null) return name(a).localeCompare(name(b));
      if (x == null) return 1;
      if (y == null) return -1;
      const c = typeof x === "string" ? x.localeCompare(y) : x - y;
      return (c || name(a).localeCompare(name(b))) * (ledger.key === "name" ? -ledger.dir : ledger.dir);
    });
  }
  function lth(key, label, cls = "") {
    const on = ledger.key === key;
    return `<th scope="col" class="${cls}${on ? " is-sorted" : ""}" aria-sort="${on ? ((key === "name" ? -ledger.dir : ledger.dir) < 0 ? "descending" : "ascending") : "none"}"><button type="button" data-lsort="${key}">${label}<span aria-hidden="true">${on ? ((key === "name" ? -ledger.dir : ledger.dir) < 0 ? " ↓" : " ↑") : ""}</span></button></th>`;
  }
  function renderLedger() {
    document.querySelectorAll(".ledger__level button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.level === ledger.level)));
    let html;
    if (ledger.level === "mun") {
      const rows = ledgerSort(muns, (m, k) => m.metrics[k], (m) => m.name);
      html = `<table class="dtable"><caption class="sr-only">Every municipality’s reported figures. Select a column heading to sort; select a name to open its dossier.</caption><thead><tr>${lth("name", "Municipality")}${lth("water", "Water sources", "txt")}${TCOLS.map((c) => lth(c[1], c[0])).join("")}<th scope="col" class="txt">State of Calamity</th></tr></thead>
      <tbody>${rows.map((m) => `<tr><th scope="row"><button type="button" data-id="${m.id}">${esc(m.name)}</button></th><td class="txt">${waterPill(m.waterKey)}</td>${TCOLS.map(([, k, ff]) => { const v = m.metrics[k]; const f = flagsFor(m, k); return `<td class="${v == null ? "na" : ""}${f.length ? " is-flagged" : ""}">${v == null ? NA : esc(ff(v))}${flagMark(f)}</td>`; }).join("")}<td class="txt small">${esc(m.declaration?.value ?? "Covered by SP Res. 803-2026")}</td></tr>`).join("")}</tbody>
      <tfoot><tr><th scope="row">Reported total</th><td class="txt">${totals.critical} critical</td>${TCOLS.map(([, k, ff]) => `<td>${esc(ff(muns.reduce((s2, m) => s2 + (m.metrics[k] ?? 0), 0)))}<small>${rep[k]} of ${N}</small>${totals.flaggedCount[k] ? `<small class="clean">${esc(ff(totals.clean[k]))} without ${totals.flaggedCount[k]} flagged</small>` : ""}</td>`).join("")}<td></td></tr></tfoot></table>
      <p class="p-small">“—” means the sheet has no value for that field. Totals are the sum of the figures reported (the count under each says how many), not bounds, and the head-count columns overlap: do not add them together. ${FLAG} marks figures that look like typing artefacts; they are shown exactly as reported. Blanks stay at the bottom whichever way a column is sorted.</p>`;
    } else {
      const all = muns.flatMap((m) => m.barangays.map((b) => b));
      const rows = ledgerSort(all, (b, k) => bgyValue(b, k), (b) => b.name);
      const sums = Object.fromEntries(BCOLS.map(([, k]) => [k, all.reduce((s2, b) => s2 + (bgyValue(b, k) ?? 0), 0)]));
      const cnt = Object.fromEntries(BCOLS.map(([, k]) => [k, all.filter((b) => bgyValue(b, k) != null).length]));
      html = `<table class="dtable dtable--bgy"><caption class="sr-only">Every barangay’s reported figures. Select a column heading to sort; select a name to show it on the map.</caption><thead><tr>${lth("name", "Barangay")}<th scope="col" class="txt">Municipality</th>${lth("water", "Water sources", "txt")}${BCOLS.map((c) => lth(c[1], c[0])).join("")}</tr></thead>
      <tbody>${rows.map((b) => `<tr><th scope="row">${b.psgc ? `<button type="button" data-bgy="${b.psgc}">${esc(b.name)}</button>` : esc(b.name)}</th><td class="txt small2">${esc(b.mun.name)}</td><td class="txt">${b.waterKey === "none" ? `<span class="na">${NA}</span>` : waterPill(b.waterKey)}</td>${BCOLS.map(([, k, ff]) => { const v = bgyValue(b, k); return `<td class="${v == null ? "na" : ""}">${v == null ? NA : esc(ff(v))}</td>`; }).join("")}</tr>`).join("")}</tbody>
      <tfoot><tr><th scope="row">Sum of barangay rows</th><td></td><td></td>${BCOLS.map(([, k, ff]) => `<td>${esc(ff(sums[k]))}<small>${cnt[k]} of ${all.length} rows</small></td>`).join("")}</tr></tfoot></table>
      <p class="p-small">${all.length} barangay rows as listed in the sheet. Barangay rows do not always add up to their municipality’s figure; where they do not, the municipality carries a flag. Partial damage is the only area measure reported by barangay.</p>`;
    }
    $("#table-body").innerHTML = html;
  }
  function openTable() {
    lastFocus = document.activeElement;
    tm.hidden = false;
    renderLedger();
    $("#table-close").focus();
  }
  function closeTable() { tm.hidden = true; restore(); }
  tm.addEventListener("click", (e) => {
    if (e.target === tm || e.target.closest("#table-close")) return closeTable();
    const lv = e.target.closest("[data-level]");
    if (lv) { ledger.level = lv.dataset.level; if (ledger.key === "value" || ledger.key === "needs") ledger.key = null; return renderLedger(); }
    const so = e.target.closest("[data-lsort]");
    if (so) {
      const k = so.dataset.lsort;
      ledger.dir = ledger.key === k ? -ledger.dir : -1;
      ledger.key = k;
      renderLedger();
      return $(`#table-body [data-lsort="${k}"]`)?.focus();
    }
    const b = e.target.closest("button[data-id]");
    if (b) { tm.hidden = true; lastFocus = null; app.selectMun(model.byId.get(b.dataset.id)); focusTitle(); }
    const bb = e.target.closest("button[data-bgy]");
    if (bb) { tm.hidden = true; lastFocus = null; app.selectBgy(model.bgyByPsgc.get(+bb.dataset.bgy)); focusTitle(); }
  });
  tm.addEventListener("keydown", (e) => {
    trap(tm, e);
    if (e.key === "Escape") { e.stopPropagation(); closeTable(); }
  });
  $("#btn-table").addEventListener("click", openTable);
  const download = (name, text, type) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  // the JSON download is the published data file itself, byte for byte
  $("#dl-json").addEventListener("click", () => download("camarines-norte-elnino.json", model.rawData, "application/json"));
  $("#dl-csv").addEventListener("click", () => {
    const num = (v, d = 0) => (v == null || v === "" ? "" : typeof v === "number" ? String(Math.round(v * 10 ** d) / 10 ** d) : v);
    const q = (v) => (v == null ? "" : /[",\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    // every figure keeps its address in the source sheet, so any row can be checked by hand;
    // municipal "area affected" and barangay "partial damage" are different measures, so they
    // get separate columns rather than sharing one
    const head = ["level", "municipality", "barangay", "psgc", "farmers_fisherfolk", "individuals", "families", "illness_cases", "illness_period", "area_affected_ha", "area_note", "partial_damage_ha", "value_lost_php", "water_status", "state_of_calamity", "request_lines", "requests_costed_php", "data_check", "source_cells"];
    const cells = (o, keys) => keys.map(([k, f]) => (o[f]?.src ? `${k}=${o[f].src}` : "")).filter(Boolean).join("; ");
    const lines = [head.join(",")];
    for (const m of muns) {
      const checks = [...new Set(Object.values(m.flags).flat())].join(" ");
      const src = [cells(m, [["families", "families"], ["individuals", "individuals"], ["farmers", "farmers"], ["area", "area"], ["value", "value"], ["water", "water"], ["calamity", "declaration"]]), m.health?.total?.src ? `cases=${m.health.total.src}` : "", m.needs?.[0]?.src ? `requests=${m.needs[0].src}` : ""].filter(Boolean).join("; ");
      lines.push(["municipality", m.name, "", m.psgc, num(m.metrics.farmers), num(m.metrics.individuals), num(m.metrics.families), num(m.metrics.cases), m.health?.period ?? "", num(m.metrics.area, 2), m.area?.note ?? "", "", num(m.metrics.value, 2), m.water?.value, m.declaration?.value, num(m.metrics.needs), num(m.metrics.needsAmount, 2), checks, src].map(q).join(","));
      for (const b of m.barangays) lines.push(["barangay", m.name, b.name, b.psgc, num(b.farmers?.value), num(b.individuals?.value), num(b.families?.value), num(b.cases?.value), "", "", "", num(b.partialHa?.value, 2), "", b.water?.value, "", "", "", "", cells(b, [["families", "families"], ["individuals", "individuals"], ["farmers", "farmers"], ["cases", "cases"], ["partial_ha", "partialHa"], ["water", "water"]])].map(q).join(","));
    }
    // a byte-order mark so spreadsheet apps read the ñ correctly
    download("camarines-norte-elnino.csv", "\ufeff" + lines.join("\r\n"), "text/csv;charset=utf-8");
  });

  return {
    hideTip() { tip.classList.remove("is-on"); },
    renderPanel,
    scrollToBgy,
    showTip,
    drawSizeKey,
    openPalette,
    closePalette,
    announce,
    focusTitle,
    get paletteOpen() { return !pal.hidden; },
    get tableOpen() { return !tm.hidden; },
    get drawerOpen() { return drawerOpen(); },
    openDrawer,
    closeDrawer,
    closeTable,
    openTable,
    setSheet,
    setMetric(metric) {
      renderLegend(metric);
      renderRank(metric);
      updatePeek();
      railFit();
      document.querySelectorAll("#rail [data-metric]").forEach((b) => {
        const on = b.dataset.metric === metric;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-pressed", String(on));
        // the measure in force is always in view: the phone strip scrolls sideways to it, a
        // short list scrolls just far enough to show it whole
        if (on && rail.scrollWidth > rail.clientWidth + 4) {
          const x = b.offsetLeft - rail.clientWidth / 2 + b.offsetWidth / 2;
          rail.scrollTo({ left: Math.max(0, x), behavior: reduceMotion ? "auto" : "smooth" });
        }
      });
      revealActive(true);
    },
    refreshLegend() { renderLegend(app.state.metric); railFit(); },
    refreshSelection() {
      renderLegend(app.state.metric);
      railFit();
      renderRank(app.state.metric);
      renderPanel();
    },
  };
}

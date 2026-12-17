import { METRICS, METRIC, WATER, RAMP, fmt, esc, icon, waterPill, munValue, bgyValue, hasBgyData } from "./data.js";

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
const themeIcon = (k) => `<svg viewBox="0 0 24 24">${THEME_ICON[k] || THEME_ICON.other}</svg>`;
const ISSUE_LABEL = { food: "Food security", water: "Water security", health: "Public health", safety: "Public safety", energy: "Energy security", others: "Others" };

export function createUI(model, app) {
  const { muns, totals, data } = model;

  // ---------------------------------------------------------------- header
  $("#asof").textContent = fmt.date(data.meta.asOf);
  document.querySelectorAll(".asof").forEach((e) => (e.textContent = fmt.date(data.meta.asOf)));
  $("#situation").textContent = data.meta.generalSituation.replace(/^Experience/, "Experiencing");

  // ---------------------------------------------------------------- index: headline figures that switch the map
  const reportedBy = (id) => muns.filter((m) => munValue(m, id) != null).length;
  const IX = {
    farmers: { v: totals.farmers, kind: "int" },
    individuals: { v: totals.individuals, kind: "int" },
    families: { v: totals.families, kind: "int" },
    cases: { v: totals.cases, kind: "int" },
    water: { v: totals.critical, kind: "int", small: `/${muns.length}`, u: "LGUs with critical sources" },
    value: { v: totals.value, kind: "money" },
    area: { v: totals.area, kind: "int", small: " ha" },
    needs: { v: totals.needsItems, kind: "int", small: " items", u: `from ${reportedBy("needs")} of ${muns.length} LGUs` },
  };
  const fmtKind = (kind, v) => (kind === "money" ? fmt.pesoShort(v) : fmt.int(v));
  $("#rail").innerHTML = METRICS.map((m) => {
    const k = IX[m.id];
    const u = k.u ?? `reported by ${reportedBy(m.id)} of ${muns.length} LGUs`;
    return `<button class="ix" role="listitem" data-metric="${m.id}" title="${esc(m.short)} (key ${m.key})">
      <span class="ix__n">0${m.key}</span><span class="ix__l">${esc(m.label)}</span>
      <span class="ix__v" data-count="${k.v}" data-kind="${k.kind}">${fmtKind(k.kind, 0)}${k.small ? `<small>${esc(k.small)}</small>` : ""}</span>
      <span class="ix__u">${esc(u)}</span></button>`;
  }).join("");
  $("#rail").addEventListener("click", (e) => {
    const b = e.target.closest("[data-metric]");
    if (b) app.setMetric(b.dataset.metric);
  });
  function countUp() {
    document.querySelectorAll("[data-count]").forEach((el, i) => {
      const to = +el.dataset.count, kind = el.dataset.kind;
      const small = el.querySelector("small")?.outerHTML ?? "";
      const t0 = performance.now() + i * 90, dur = 1700;
      const tick = (now) => {
        const p = Math.max(0, Math.min(1, (now - t0) / dur));
        el.innerHTML = fmtKind(kind, to * (1 - Math.pow(1 - p, 4))) + small;
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }

  // ---------------------------------------------------------------- legend
  function renderLegend(metric) {
    const mt = METRIC[metric];
    const el = $("#legend");
    const sel = app.state.sel;
    const naRow = `<div class="legend__row"><span class="legend__sw legend__hatch"></span>Not reported in the sheet</div>`;
    if (mt.categorical) {
      el.innerHTML = `<div class="legend__title">${esc(mt.short)}</div>
        ${["critical", "below", "normal"].map((k) => `<div class="legend__row">${waterPill(k)}</div>`).join("")}
        ${naRow}<div class="legend__note">Block height follows severity. Rings pulse over the critical municipalities.</div>`;
      return;
    }
    const vals = muns.map((m) => munValue(m, metric)).filter((v) => v != null);
    const max = Math.max(...vals, 0);
    const bgyNote = sel
      ? hasBgyData(sel, metric)
        ? `Columns show ${esc(sel.name)}’s barangays, on one province-wide scale.`
        : `${esc(sel.name)} reports no barangay breakdown for this metric.`
      : METRIC[metric].bgy
        ? "Taller and darker means more. Select a municipality to split it into its barangays."
        : "Taller and darker means more. Reported at municipal level only.";
    el.innerHTML = `<div class="legend__title">${esc(mt.short)}</div>
      <div class="legend__ramp">${RAMP.map((c) => `<i style="background:${c}"></i>`).join("")}</div>
      <div class="legend__ticks"><span>0</span><span class="num">${esc(mt.fmtShort(max / 2))}</span><span class="num">${esc(mt.fmtShort(max))}</span></div>
      ${vals.length < muns.length ? naRow : ""}
      <div class="legend__note">${bgyNote}</div>`;
  }

  // ---------------------------------------------------------------- ranking strip
  function renderRank(metric) {
    const mt = METRIC[metric];
    const el = $("#rank");
    const rows = muns.map((m) => ({ m, v: munValue(m, metric) })).sort((a, b) => (b.v ?? -1) - (a.v ?? -1));
    const max = Math.max(...rows.map((r) => r.v ?? 0)) || 1;
    const sel = app.state.sel;
    el.classList.toggle("has-sel", !!sel);
    const reported = rows.filter((r) => r.v != null).length;
    el.innerHTML = `<div class="rank__head"><span>Ranked · <b>${esc(mt.short)}</b></span><span>${reported} of ${muns.length} municipalities report this</span></div>
      <div class="rank__bars">${rows
        .map(({ m, v }) => {
          const h = v == null ? 10 : Math.max(3, (v / max) * 100);
          const color = mt.categorical ? WATER[m.waterKey].color : RAMP[Math.min(RAMP.length - 1, 1 + Math.round(((v ?? 0) / max) * (RAMP.length - 2)))];
          const label = mt.categorical ? WATER[m.waterKey].label : v == null ? "n/r" : mt.fmtShort(v);
          return `<button class="rb${sel === m ? " is-sel" : ""}" data-id="${m.id}" title="${esc(m.name)}: ${esc(label)}">
            <span class="rb__track"><span class="rb__col${v == null ? " is-na" : ""}" style="height:${h}%;${v == null ? "" : `background:${color}`}"><span class="rb__val">${esc(label)}</span></span></span>
            <span class="rb__lbl">${esc(m.name)}</span></button>`;
        })
        .join("")}</div>`;
  }
  $("#rank").addEventListener("click", (e) => {
    const b = e.target.closest(".rb");
    if (b) app.selectMun(model.byId.get(b.dataset.id));
  });
  $("#rank").addEventListener("mouseover", (e) => {
    const b = e.target.closest(".rb");
    app.map.hoverMun(b ? model.byId.get(b.dataset.id).psgc : null);
  });
  $("#rank").addEventListener("mouseleave", () => app.map.hoverMun(null));

  // ---------------------------------------------------------------- panel
  const panel = $("#panel");
  const body = $("#panel-body");
  $("#panel-grip").addEventListener("click", () => panel.classList.toggle("is-expanded"));

  function stat(label, f, formatter, metric) {
    const v = f?.value ?? null;
    const active = metric && app.state.metric === metric;
    return `<div class="stat${metric ? " stat--click" : ""}${active ? " is-active" : ""}" ${metric ? `data-metric="${metric}"` : ""}>
      ${cellChip(f?.src)}
      <div class="stat__v${v == null ? " is-na" : ""}">${v == null ? "Not reported" : esc(formatter(v))}</div>
      <div class="stat__l">${esc(label)}${f?.note ? ` <span title="${esc(f.note)}" style="cursor:help">ⓘ</span>` : ""}</div></div>`;
  }

  let secN = 0;
  const sec = (title, em = "") => `<div class="p-sec__h"><span class="sec-n">§${++secN}</span><span>${title}</span>${em ? `<em>${em}</em>` : ""}</div>`;

  function bars(items, fmtv = fmt.int) {
    const max = Math.max(...items.map((x) => x.v ?? 0)) || 1;
    return `<div class="bars">${items
      .map((x) => `<div class="bar"><span class="bar__l" title="${esc(x.l)}">${esc(x.l)}</span><span class="bar__v">${x.v == null ? "—" : esc(fmtv(x.v))}${x.src ? cellChip(x.src, true) : ""}</span><span class="bar__t"><i style="width:${((x.v ?? 0) / max) * 100}%"></i></span></div>`)
      .join("")}</div>`;
  }

  function needsList(needs) {
    if (!needs?.length) return `<div class="empty">No needs listed in the sheet.</div>`;
    let html = "", sec = null;
    for (const n of needs) {
      if (n.section && n.section !== sec) { sec = n.section; html += `<div class="need__sec">${esc(sec)}</div>`; }
      const q = n.item.match(/^(\d[\d,.k]*\s+(?:units?|sets?|bags?|kits?|boxes?|pcs?)?)\s*(.*)$/i);
      const item = q ? `<span class="need__q">${esc(q[1])}</span> ${esc(q[2])}` : esc(n.item);
      html += `<div class="need"><span class="need__ico">${themeIcon(n.themes[0])}</span><span>${item}</span><span class="need__amt">${n.amount ? fmt.pesoShort(n.amount) : ""}</span></div>`;
    }
    const total = needs.reduce((s, n) => s + (n.amount || 0), 0);
    if (total) html += `<div class="needs__total"><span>Costed request ${cellChip(needs[0].src, true)}</span><b>${fmt.peso(total)}</b></div>`;
    return `<div class="needs">${html}</div>`;
  }

  // ----- province overview
  function renderProvince() {
    const decl = data.meta.provincialDeclaration;
    const water = ["critical", "below", "normal", "none"].flatMap((k) => muns.filter((m) => m.waterKey === k));
    // health across province
    const ill = new Map();
    for (const m of muns) for (const it of m.health?.items ?? []) {
      const k = /dengue/i.test(it.illness) ? "Dengue" : /gastro/i.test(it.illness) ? "Gastroenteritis" : it.illness;
      ill.set(k, (ill.get(k) ?? 0) + (it.cases ?? 0));
    }
    const illRows = [...ill].sort((a, b) => b[1] - a[1]).map(([l, v]) => ({ l, v }));
    // needs matrix
    const themes = data.meta.themes;
    const matrixRows = muns.filter((m) => m.needs?.length).sort((a, b) => b.needs.length - a.needs.length);
    const cnt = (m, t) => m.needs.filter((n) => n.themes.includes(t)).length;
    const maxCnt = Math.max(...matrixRows.flatMap((m) => themes.map((t) => cnt(m, t.id))));
    const themeTotals = themes.map((t) => ({ t, n: muns.reduce((s, m) => s + (m.needs ?? []).filter((n) => n.themes.includes(t.id)).length, 0) })).filter((x) => x.n);

    secN = 0;
    const topFarm = muns.slice().sort((a, b) => (b.metrics.farmers ?? 0) - (a.metrics.farmers ?? 0))[0];
    body.innerHTML = `
      <div class="crumbs"><span>Province overview</span><span class="folio">Nº 00 / ${muns.length}</span></div>
      <h2 class="p-title">Camarines <em>Norte</em></h2>
      <div class="p-sub"><span>${esc(data.meta.region)}</span><span>·</span><span>as of ${esc(fmt.date(data.meta.asOf))}</span></div>
      <p class="p-lede">All ${muns.length} municipalities are under a State of Calamity. <b>${totals.critical}</b> report critical water sources, <b>${fmt.int(totals.farmers)}</b> farmers and fisherfolk are affected, and <b>${fmt.pesoShort(totals.value)}</b> in crops and fisheries has been lost. ${esc(topFarm.name)} counts the most affected farmers.</p>
      <div class="p-sec"><div class="banner"><b>State of Calamity, province-wide.</b> ${esc(decl.value.replace(/^SP Resolution No\. 803-2026 declares/, "SP Resolution No. 803-2026 declares"))} ${cellChip(decl.src, true)}</div></div>

      <div class="p-sec">${sec("Water sources", `${totals.critical} critical`)}
        <div class="waterboard">${water.map((m) => `<div class="wb" data-id="${m.id}"><span>${esc(m.name)}</span>${waterPill(m.waterKey, m.waterKey === "none" ? "n/r" : null)}</div>`).join("")}</div></div>

      <div class="p-sec">${sec("Health", `${fmt.int(totals.cases)} cases, ${reportedBy("cases")} LGUs`)}
        ${bars(illRows)}
        <p class="p-small">Reporting periods differ by municipality (July to early November 2026).</p></div>

      <div class="p-sec">${sec("What LGUs ask for", `${totals.needsItems} items`)}
        <table class="matrix"><thead><tr><th></th>${themes.filter((t) => themeTotals.some((x) => x.t.id === t.id)).map((t) => `<th class="rot" title="${esc(t.label)}"><span>${esc(t.label)}</span></th>`).join("")}</tr></thead>
        <tbody>${matrixRows.map((m) => `<tr><td data-id="${m.id}">${esc(m.name)}</td>${themes.filter((t) => themeTotals.some((x) => x.t.id === t.id)).map((t) => {
          const c = cnt(m, t.id);
          const s = c ? 7 + (c / maxCnt) * 13 : 0;
          return `<td title="${esc(m.name)} · ${esc(t.label)}: ${c} item${c === 1 ? "" : "s"}">${c ? `<span class="dot" style="width:${s}px;height:${s}px;opacity:${0.45 + 0.55 * c / maxCnt}"></span>` : '<span class="dot dot--0"></span>'}</td>`;
        }).join("")}</tr>`).join("")}</tbody></table>
        <p class="p-small">Dot size is the number of requested items in that theme. Only Capalonga attached costs: <b>${fmt.peso(totals.needsAmount)}</b>.</p></div>

      <div class="p-sec">${sec("About this data")}
        <ul class="notes">
          <li>Source: OCD Region V, “${esc(data.meta.source.title)}”. Every figure carries the sheet cell it was read from (the small underlined tags); hover one to see it.</li>
          <li>Blank cells are shown as <i>not reported</i>, never as zero. Municipalities report different fields, so totals cover only those that reported.</li>
          ${data.meta.consistencyNotes.map((c) => `<li>${esc(c.municipality)}: reported ${fmt.int(c.reported)} ${esc(c.field)}, but its barangay rows add up to ${fmt.int(c.barangaySum)}.</li>`).join("")}
        </ul></div>`;
  }

  // ----- municipality dossier
  function renderMun(m) {
    const mt = app.state.metric;
    const decl = m.declaration?.value;
    const crops = m.crops?.length ? m.crops : null;
    const issues = Object.entries(m.issues ?? {}).filter(([, v]) => v?.value);
    const bmetric = METRIC[mt].bgy && hasBgyData(m, mt) ? mt : ["farmers", "individuals", "families", "cases", "area"].find((k) => hasBgyData(m, k));
    const sortKey = state.sort?.mun === m.id ? state.sort : { mun: m.id, key: bmetric ?? "name", dir: -1 };
    state.sort = sortKey;
    const cols = ["farmers", "individuals", "families", "cases", "area", "water"].filter((k) => hasBgyData(m, k));
    const rows = m.barangays.slice().sort((a, b) => {
      if (sortKey.key === "name") return a.name.localeCompare(b.name) * -sortKey.dir;
      const va = bgyValue(a, sortKey.key), vb = bgyValue(b, sortKey.key);
      if (va == null || vb == null) return va == null && vb == null ? a.name.localeCompare(b.name) : va == null ? 1 : -1;
      return (va - vb) * sortKey.dir;
    });
    const bmax = sortKey.key !== "name" ? Math.max(...m.barangays.map((b) => bgyValue(b, sortKey.key) ?? 0)) || 1 : 1;
    const colLabel = { farmers: "Farmers", individuals: "People", families: "Families", cases: "Cases", area: "Ha", water: "Water" };

    const healthItems = m.health?.items?.filter((x) => x.cases != null) ?? [];
    secN = 0;
    const folio = String(muns.indexOf(m) + 1).padStart(2, "0");
    body.innerHTML = `
      <div class="crumbs"><button data-act="home">Camarines Norte</button><span>/</span><span>${esc(m.name)}</span><span class="folio">Nº ${folio} / ${muns.length}</span></div>
      <h2 class="p-title">${esc(m.name)}</h2>
      <div class="p-sub">${waterPill(m.waterKey, m.water?.value ? `Water: ${m.water.value}` : "Water: not reported")}
        <span>PSGC ${m.psgc}</span>${m.affectedBarangays ? `<span>· ${fmt.int(m.affectedBarangays.value)} barangays affected</span>` : ""}</div>
      <div class="p-sec"><div class="banner"><b>State of Calamity:</b> ${decl ? esc(decl) + cellChip(m.declaration.src, true) : "no resolution listed for this LGU; covered by the province-wide SP Resolution No. 803-2026."}</div></div>

      <div class="p-sec">${sec("Impact", "select a figure to map it")}
        <div class="stats">
          ${stat("Farmers & fisherfolk", m.farmers, fmt.int, "farmers")}
          ${stat("Individuals", m.individuals, fmt.int, "individuals")}
          ${stat("Families / households", m.families, fmt.int, "families")}
          ${stat("Illness cases", m.health?.total, fmt.int, "cases")}
          ${stat("Value lost", m.value, fmt.pesoShort, "value")}
          ${stat("Area affected", m.area, fmt.ha, "area")}
          ${m.volume ? stat("Volume lost", m.volume, (v) => v) : ""}
        </div>
        ${m.areaNote ? `<p class="p-small">${esc(m.areaNote.value.split("\n")[0])}${cellChip(m.areaNote.src, true)}</p>` : ""}
      </div>

      ${crops ? `<div class="p-sec">${sec("Agricultural losses", "by commodity")}
        ${bars(crops.map((c) => ({ l: `${c.crop}${c.area ? ` · ${c.area}` : ""}${c.volume ? ` · ${c.volume}` : ""}`, v: c.value, src: c.src })), fmt.pesoShort)}</div>` : ""}

      ${healthItems.length ? `<div class="p-sec">${sec("Health", esc(m.health.period ?? ""))}
        ${bars(healthItems.map((x) => ({ l: x.illness, v: x.cases, src: x.src })))}
        ${m.healthNote ? `<p class="p-small">${esc(m.healthNote.value.replace(/\s+/g, " "))}…${cellChip(m.healthNote.src, true)}</p>` : ""}</div>` : ""}

      ${issues.length ? `<div class="p-sec">${sec("Issues &amp; concerns")}<div class="issues">
        ${issues.map(([k, v]) => `<div class="issue"><div class="issue__k">${esc(ISSUE_LABEL[k] ?? k)}${cellChip(v.src, true)}</div><div class="issue__t">${esc(v.value.replace(/\s*\n\s*/g, " "))}</div></div>`).join("")}</div></div>` : ""}

      ${m.actions?.filter(Boolean).length ? `<div class="p-sec">${sec("Actions taken")}<ul class="timeline">
        ${m.actions.filter(Boolean).map((a) => `<li>${esc(a.value)}</li>`).join("")}</ul></div>` : ""}

      <div class="p-sec">${sec("Needs from the region", `${m.needs?.length ?? 0} items`)}${needsList(m.needs)}</div>

      <div class="p-sec">${sec("Barangays", `${m.barangays.length} listed`)}
        ${cols.length ? `<table class="btable"><thead><tr><th data-sort="name" class="${sortKey.key === "name" ? "is-sorted" : ""}">Barangay</th>${cols.map((c) => `<th data-sort="${c}" class="${sortKey.key === c ? "is-sorted" : ""}" style="text-align:right">${colLabel[c]}${sortKey.key === c ? (sortKey.dir < 0 ? " ↓" : " ↑") : ""}</th>`).join("")}</tr></thead>
        <tbody>${rows.map((b) => `<tr data-psgc="${b.psgc}" class="${app.state.selBgy === b ? "is-sel" : ""}"><td>${esc(b.name)}</td>${cols.map((c) => {
          const v = bgyValue(b, c);
          if (c === "water") return `<td class="${v == null ? "na" : "n"}">${v == null ? "—" : esc(WATER[b.waterKey].label + (b.waterPct ? ` ${b.waterPct.value}%` : ""))}</td>`;
          if (v == null) return `<td class="na">—</td>`;
          const bar = c === sortKey.key ? `<span class="minibar" style="width:${Math.max(2, (v / bmax) * 36)}px"></span>` : "";
          return `<td class="n">${bar}${c === "area" ? fmt.compact(Math.round(v * 10) / 10) : fmt.int(v)}</td>`;
        }).join("")}</tr>`).join("")}</tbody></table>`
        : `<div class="empty">No barangay-level figures are reported for ${esc(m.name)}.</div>`}
      </div>

      ${(m.notes?.length || data.meta.consistencyNotes.some((c) => c.municipality === m.name)) ? `<div class="p-sec">${sec("Data notes")}<ul class="notes">
        ${(m.notes ?? []).map((n) => `<li>${esc(n)}</li>`).join("")}
        ${data.meta.consistencyNotes.filter((c) => c.municipality === m.name).map((c) => `<li>Reported ${fmt.int(c.reported)} ${esc(c.field)}; the barangay rows add up to ${fmt.int(c.barangaySum)}.</li>`).join("")}
      </ul></div>` : ""}`;
  }
  const state = { sort: null };

  body.addEventListener("click", (e) => {
    const t = e.target;
    if (t.closest('[data-act="home"]')) return app.selectMun(null);
    const st = t.closest("[data-metric]");
    if (st) return app.setMetric(st.dataset.metric);
    const wb = t.closest("[data-id]");
    if (wb) return app.selectMun(model.byId.get(wb.dataset.id));
    const th = t.closest("th[data-sort]");
    if (th) {
      const key = th.dataset.sort;
      state.sort = { ...state.sort, key, dir: state.sort.key === key ? -state.sort.dir : -1 };
      return renderPanel();
    }
    const tr = t.closest("tr[data-psgc]");
    if (tr) {
      const b = model.bgyByPsgc.get(+tr.dataset.psgc);
      if (b) app.selectBgy(b);
    }
  });
  body.addEventListener("mouseover", (e) => {
    const tr = e.target.closest("tr[data-psgc]");
    app.map.hoverBgy(tr ? +tr.dataset.psgc : null);
  });

  function renderPanel() {
    const m = app.state.sel;
    const scroll = body.scrollTop;
    const same = body.dataset.for === (m?.id ?? "province");
    if (m) renderMun(m); else renderProvince();
    body.dataset.for = m?.id ?? "province";
    if (same) {
      body.scrollTop = scroll;
      body.querySelectorAll(":scope > *").forEach((c) => (c.style.animation = "none"));
    } else body.scrollTop = 0;
  }
  function scrollToBgy(b) {
    const tr = body.querySelector(`tr[data-psgc="${b.psgc}"]`);
    body.querySelectorAll("tr.is-sel").forEach((r) => r.classList.remove("is-sel"));
    if (tr) { tr.classList.add("is-sel"); tr.scrollIntoView({ block: "center", behavior: "smooth" }); }
  }

  // ---------------------------------------------------------------- tooltip
  const tip = $("#tip");
  function showTip(hit, ev) {
    if (!ev || (!hit.mun && !hit.bgy)) { tip.classList.remove("is-on"); return; }
    const mt = METRIC[app.state.metric];
    let html = "";
    if (hit.bgy) {
      const b = model.bgyByPsgc.get(hit.bgy);
      const f = model.bgy.features.find((x) => x.properties.psgc === hit.bgy);
      const name = b?.name ?? f?.properties.name;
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
        const label = k === "water" ? WATER[m.waterKey].label : v == null ? "not reported" : METRIC[k].fmt(v);
        html += `<div class="tip__r${k === mt.id ? " is-key" : ""}"><span>${esc(METRIC[k].label)}</span><b>${esc(label)}</b></div>`;
      }
      html += `<div class="tip__hint">${app.state.sel === m ? "Open in the dossier" : "Click to open the dossier"}</div>`;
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
      ? palRes.map((e, i) => `<li role="option" data-i="${i}" class="${i === palIdx ? "is-active" : ""}"><span>${hl(e.name)}</span><small>${esc(e.sub)}</small></li>`).join("")
      : `<li style="cursor:default;color:var(--ink-3);font-style:italic">Nothing by that name in the sheet</li>`;
    plist.querySelector(".is-active")?.scrollIntoView({ block: "nearest" });
  }
  function palGo(e) {
    if (!e) return;
    closePalette();
    if (e.type === "mun") app.selectMun(e.m);
    else app.selectBgy(e.b);
  }
  function openPalette() { pal.hidden = false; pin.value = ""; palIdx = 0; palRender(); pin.focus(); }
  function closePalette() { pal.hidden = true; pin.blur(); }
  pin.addEventListener("input", () => { palIdx = 0; palRender(); });
  pin.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { palIdx = Math.min(palRes.length - 1, palIdx + 1); palRender(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { palIdx = Math.max(0, palIdx - 1); palRender(); e.preventDefault(); }
    else if (e.key === "Enter") palGo(palRes[palIdx]);
    else if (e.key === "Escape") closePalette();
  });
  plist.addEventListener("click", (e) => { const li = e.target.closest("li[data-i]"); if (li) palGo(palRes[+li.dataset.i]); });
  pal.addEventListener("click", (e) => { if (e.target === pal) closePalette(); });
  $("#btn-search").addEventListener("click", openPalette);

  // ---------------------------------------------------------------- table modal + downloads
  const tm = $("#table-modal");
  const TCOLS = [
    ["Families", (m) => m.metrics.families, fmt.int],
    ["Individuals", (m) => m.metrics.individuals, fmt.int],
    ["Farmers & fisherfolk", (m) => m.metrics.farmers, fmt.int],
    ["Illness cases", (m) => m.metrics.cases, fmt.int],
    ["Area (ha)", (m) => m.metrics.area, (v) => fmt.compact(Math.round(v * 100) / 100)],
    ["Value lost", (m) => m.metrics.value, fmt.peso],
    ["Needs", (m) => m.metrics.needs, fmt.int],
  ];
  function openTable() {
    tm.hidden = false;
    $("#table-body").innerHTML = `<table class="dtable"><thead><tr><th>Municipality</th><th style="text-align:left">State of Calamity</th><th style="text-align:left">Water sources</th>${TCOLS.map((c) => `<th>${c[0]}</th>`).join("")}</tr></thead>
      <tbody>${muns.map((m) => `<tr data-id="${m.id}"><td>${esc(m.name)}</td><td class="txt">${esc(m.declaration?.value ?? "—")}</td><td class="txt">${waterPill(m.waterKey)}</td>${TCOLS.map(([, f, ff]) => { const v = f(m); return `<td class="${v == null ? "na" : ""}">${v == null ? "—" : esc(ff(v))}</td>`; }).join("")}</tr>`).join("")}</tbody>
      <tfoot><tr><td>Total reported</td><td></td><td class="txt">${totals.critical} critical</td>${TCOLS.map(([, f, ff]) => `<td>${esc(ff(muns.reduce((s, m) => s + (f(m) ?? 0), 0)))}</td>`).join("")}</tr></tfoot></table>
      <p class="p-small">“—” means the sheet has no value for that field. Totals add only the municipalities that reported.</p>`;
  }
  tm.addEventListener("click", (e) => {
    if (e.target === tm || e.target.closest("#table-close")) tm.hidden = true;
    const tr = e.target.closest("tr[data-id]");
    if (tr) { tm.hidden = true; app.selectMun(model.byId.get(tr.dataset.id)); }
  });
  $("#btn-table").addEventListener("click", openTable);
  const download = (name, text, type) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $("#dl-json").addEventListener("click", () => download("camarines-norte-elnino.json", JSON.stringify(data, null, 1), "application/json"));
  $("#dl-csv").addEventListener("click", () => {
    const q = (v) => (v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const head = ["level", "municipality", "barangay", "psgc", "families", "individuals", "farmers_fisherfolk", "illness_cases", "area_ha", "value_lost_php", "water_status", "state_of_calamity"];
    const lines = [head.join(",")];
    for (const m of muns) {
      lines.push(["municipality", m.name, "", m.psgc, m.metrics.families, m.metrics.individuals, m.metrics.farmers, m.metrics.cases, m.metrics.area, m.metrics.value, m.water?.value, m.declaration?.value].map(q).join(","));
      for (const b of m.barangays) lines.push(["barangay", m.name, b.name, b.psgc, b.families?.value, b.individuals?.value, b.farmers?.value, b.cases?.value, b.partialHa?.value, "", b.water?.value, ""].map(q).join(","));
    }
    download("camarines-norte-elnino.csv", lines.join("\n"), "text/csv");
  });

  return {
    hideTip() { tip.classList.remove("is-on"); },
    countUp,
    renderPanel,
    scrollToBgy,
    showTip,
    openPalette,
    closePalette,
    get paletteOpen() { return !pal.hidden; },
    get tableOpen() { return !tm.hidden; },
    closeTable() { tm.hidden = true; },
    openTable,
    setMetric(metric) {
      document.querySelectorAll("[data-metric]").forEach((b) => b.classList.toggle("is-active", b.dataset.metric === metric));
      renderLegend(metric);
      renderRank(metric);
    },
    refreshSelection() {
      renderLegend(app.state.metric);
      renderRank(app.state.metric);
      renderPanel();
    },
  };
}

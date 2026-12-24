// Side by side: two or three municipalities on every measure the sheet reports, each bar drawn
// on the province's own scale (the same one the map uses), so a bar means the same thing here as
// it does there. The pair has an address (#/compare/labo,daet) and can be shared.
import { METRICS, METRIC, WATER, fmt, esc, munValue, scaleFor, flagsFor, waterPill, ranked } from "./data.js";
import { createDialog } from "./dialog.js";

const $ = (s) => document.querySelector(s);
const MAX = 3;

export function createCompare(model, app, { flagMark, cellChip }) {
  const { muns, byId } = model;
  const el = $("#compare"), body = $("#compare-body");
  let ids = [];
  let quiet = false; // closed by Back or Forward: the address is already right
  const dlg = createDialog(el, { onClose: () => { if (!quiet) app.writeHash(); } });
  const SRC = { farmers: (m) => m.farmers?.src, individuals: (m) => m.individuals?.src, families: (m) => m.families?.src, cases: (m) => m.health?.total?.src, value: (m) => m.value?.src, area: (m) => m.area?.src, water: (m) => m.water?.src };

  // how far apart the largest and the smallest are; never worked out from a questioned figure
  function gap(ms, k) {
    const mt = METRIC[k];
    const got = ms.filter((m) => munValue(m, k) != null);
    if (got.length < 2) return got.length ? `Only ${esc(got[0].name)} reports this` : "Not reported by any of them";
    if (mt.categorical) return new Set(got.map((m) => m.waterKey)).size > 1 ? "Different status" : got.length < ms.length ? "Same status where reported" : "Same status";
    if (got.some((m) => flagsFor(m, k).length)) return "No ratio: a figure here is flagged";
    const s = [...got].sort((a, b) => munValue(b, k) - munValue(a, k)), hi = s[0], lo = s.at(-1);
    const a = munValue(hi, k), b = munValue(lo, k);
    if (a === b) return "The same figure";
    if (!b) return `${esc(lo.name)} reports zero`;
    const r = a / b;
    return `${esc(hi.name)}: <b>${r >= 10 ? fmt.int(r) : fmt.dec1(r)}×</b> ${esc(lo.name)}`;
  }
  function cell(m, k) {
    const mt = METRIC[k], v = munValue(m, k);
    if (mt.categorical) return `<div class="cmp__c">${waterPill(m.waterKey)}${cellChip(SRC[k]?.(m), true)}</div>`;
    const sc = scaleFor(model, k, null);
    return `<div class="cmp__c${v == null ? " is-na" : ""}"><span class="cmp__v">${v == null ? "Not reported" : esc((mt.fmtLabel ?? mt.fmtShort)(v))}${flagMark(flagsFor(m, k))}${v == null ? "" : cellChip(SRC[k]?.(m), true)}</span>
      <span class="cmp__t" aria-hidden="true">${v ? `<i style="width:${Math.max(1, (v / sc.max) * 100)}%;background:${sc.cls.color(v)}"></i>` : ""}</span></div>`;
  }
  const themes = (m) => model.data.meta.themes.map((t) => [t.label, (m.needs ?? []).filter((n) => n.themes.includes(t.id)).length]).filter(([, n]) => n).map(([l, n]) => `${esc(l)} <b>${n}</b>`).join("<br>");
  const ISSUE = { food: "Food security", water: "Water security", health: "Public health", safety: "Public safety", energy: "Energy security", others: "Others" };
  const issues = (m) => Object.entries(m.issues ?? {}).filter(([, v]) => v?.value).map(([k]) => ISSUE[k] ?? k).join("<br>");
  const text = (label, f, note = "") => (ms) => `<div class="cmp__row cmp__row--text"><div class="cmp__k"><b>${label}</b>${note ? `<small>${note}</small>` : ""}</div>${ms.map((m) => `<div class="cmp__c">${f(m) || '<i class="cmp__none">None in the sheet</i>'}</div>`).join("")}</div>`;

  function render() {
    const ms = ids.map((id) => byId.get(id));
    el.style.setProperty("--n", ms.length);
    const focus = document.activeElement?.dataset?.slot;
    const names = [...muns].sort((a, b) => a.name.localeCompare(b.name));
    body.innerHTML = `
      <div class="cmp__row cmp__head"><div class="cmp__k">${ms.length < MAX ? `<button type="button" class="act cmp__add" data-add>+ Add a third</button>` : ""}</div>
        ${ms.map((m, i) => `<div class="cmp__c"><span class="cmp__pick"><select data-slot="${i}" aria-label="Place ${i + 1}">${names.map((x) => `<option value="${x.id}"${x === m ? " selected" : ""}${x !== m && ids.includes(x.id) ? " disabled" : ""}>${esc(x.name)}</option>`).join("")}</select></span>
          <span class="cmp__links"><button type="button" data-open="${m.id}">Open<span class="sr-only"> ${esc(m.name)}</span></button>${ms.length > 2 ? `<button type="button" data-drop="${i}">Remove<span class="sr-only"> ${esc(m.name)}</span></button>` : ""}</span></div>`).join("")}</div>
      ${METRICS.map((mt) => `<div class="cmp__row${app.state.metric === mt.id ? " is-on" : ""}"><div class="cmp__k"><button type="button" data-metric="${mt.id}" title="Show this measure on the map">${esc(mt.label)}</button><small>${gap(ms, mt.id)}</small></div>${ms.map((m) => cell(m, mt.id)).join("")}</div>`).join("")}
      ${text("Asks for", themes, "request lines by theme; a line can count in two")(ms)}
      ${text("Issues raised", issues)(ms)}
      ${text("Actions logged", (m) => { const n = (m.actions ?? []).filter(Boolean).length; return n ? `${n} in the sheet` : ""; })(ms)}
      <p class="p-small">Bars share the map’s scale: a full bar is the largest figure any municipality reports. These are raw counts; the sheet gives no population to divide them by, so a larger municipality can report more without being hit harder.</p>`;
    if (focus != null) body.querySelector(`[data-slot="${focus}"]`)?.focus();
    const addr = `#/compare/${ids.join(",")}`;
    if (location.hash !== addr) history.replaceState(null, "", addr);
    document.title = `${ms.map((m) => m.name).join(" and ")}, side by side · Tagtuyot`;
  }
  // never an empty form: what the reader named, then what they have open, then the ranking's top
  function open(list = [], { fromUrl = false } = {}) {
    if (app.story?.active) app.story.stop({ fromUrl: true });
    const want = [...list.filter((id) => byId.has(id)), ...(list.length ? [] : [app.state.sel?.id]), ...(list.length > 1 ? [] : ranked(model, app.state.metric).map((m) => m.id))].filter(Boolean);
    ids = [...new Set(want)].slice(0, Math.max(2, Math.min(MAX, list.length)));
    if (ids.length < 2) ids = [...new Set([...ids, ...muns.map((m) => m.id)])].slice(0, 2);
    if (!fromUrl && !dlg.open) history.pushState(null, "", `#/compare/${ids.join(",")}`);
    if (!dlg.open) dlg.show();
    render();
    // the second place is the open question: start there
    body.querySelector('[data-slot="1"]')?.focus();
  }
  body.addEventListener("change", (e) => {
    const s = e.target.closest("[data-slot]");
    if (!s) return;
    ids[+s.dataset.slot] = s.value;
    render();
    app.ui.announce(`Comparing ${ids.map((id) => byId.get(id).name).join(" and ")}.`);
  });
  body.addEventListener("click", (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    if ("add" in t.dataset) { ids.push(ranked(model, app.state.metric).find((m) => !ids.includes(m.id)).id); render(); body.querySelector('[data-slot="2"]')?.focus(); }
    else if (t.dataset.drop) { ids.splice(+t.dataset.drop, 1); render(); body.querySelector('[data-slot="1"]')?.focus(); }
    else if (t.dataset.open) { dlg.close({ refocus: false }); app.selectMun(byId.get(t.dataset.open)); app.ui.focusTitle(); }
    else if (t.dataset.metric) { dlg.close({ refocus: false }); if (app.state.sel) app.selectMun(null, { silent: true }); app.setMetric(t.dataset.metric); app.ui.focusTitle(); }
  });
  $("#compare-share").addEventListener("click", () => app.share());
  return { open, closeQuietly() { quiet = true; dlg.close(); quiet = false; }, get isOpen() { return dlg.open; } };
}

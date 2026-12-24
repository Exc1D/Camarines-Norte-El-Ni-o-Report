// One box for everything: places, measures, questions, actions, and the words of the sheet itself
// (requests, issues, actions taken, illnesses). Forgives accents, "Sta" for "Santa" and small slips.
import { METRICS, METRIC, WATER, fmt, esc, munValue } from "./data.js";
import { trap, giveBack } from "./dialog.js";

const $ = (s) => document.querySelector(s);
const norm = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const short = (n) => n.replace(/^Santa /, "Sta ").replace(/^Santo /, "Sto ");

// edit distance, stopped early once it cannot come in under the limit
function near(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...row) > max) return max + 1;
    prev = row;
  }
  return prev[b.length];
}

export function createSearch(model, app, { questions, actions, onGo }) {
  const { muns } = model;
  const pal = $("#palette"), pin = $("#palette-input"), list = $("#palette-list");
  const places = [
    ...muns.map((m) => ({ g: "Places", type: "mun", name: m.name, key: `${m.name} ${short(m.name)} municipality`, sub: () => { const mt = METRIC[app.state.metric], v = munValue(m, mt.id); return `Municipality · ${mt.categorical ? `water ${WATER[m.waterKey].label.toLowerCase()}` : v == null ? "not reported" : mt.id === "needs" ? mt.fmt(v) : mt.fmtShort(v)}`; }, go: () => app.selectMun(m) })),
    ...muns.flatMap((m) => m.barangays.filter((b) => b.psgc).map((b) => ({ g: "Places", type: "bgy", name: b.name, key: `${b.name} ${b.sheetName} ${short(b.name)} barangay ${m.name}`, sub: `Barangay · ${m.name}`, go: () => app.selectBgy(b) }))),
  ];
  const measures = METRICS.map((m) => ({ g: "Measures", name: m.label, key: `${m.label} ${m.short} map measure`, sub: `Map it · key ${m.key}`, go: () => app.setMetric(m.id), stay: true }));
  const asks = questions.map((q) => ({ g: "Questions", name: q.text, key: q.text, sub: "Answer on the map", go: q.go, stay: true }));
  const acts = actions.map((a) => ({ g: "Do", name: a.name, key: `${a.name} ${a.words ?? ""}`, sub: a.key ? `Key ${a.key}` : "", go: a.go, stay: true }));
  const line = (m, kind, sec, text) => ({ g: "In the sheet", type: "text", name: String(text).replace(/\s+/g, " ").trim(), key: String(text).replace(/\s+/g, " "), sub: `${kind} · ${m.name}`, go: () => { if (app.state.sel !== m) app.selectMun(m); app.ui.goSection(sec, text); }, stay: true });
  const sheet = muns.flatMap((m) => [
    ...(m.needs ?? []).map((n) => line(m, "Request", "Requests", n.item)),
    ...Object.values(m.issues ?? {}).filter((v) => v?.value).map((v) => line(m, "Issue", "Issues", v.value)),
    ...(m.actions ?? []).filter(Boolean).map((a) => line(m, "Action taken", "Actions", a.value)),
    ...(m.health?.items ?? []).map((x) => line(m, `Health${x.cases != null ? ` · ${fmt.int(x.cases)} cases` : ""}`, "Health", x.illness)),
    ...(m.crops ?? []).map((c) => line(m, "Loss", "Losses", c.crop)),
  ]);
  for (const e of [...places, ...measures, ...asks, ...acts, ...sheet]) e.k = norm(e.key);

  let idx = 0, res = [];
  function find(q) {
    if (!q) return [...asks, ...places.filter((e) => e.type === "mun"), ...acts];
    const words = q.split(/\s+/).filter(Boolean);
    const hit = (e) => words.every((w) => e.k.includes(w));
    const rank = (e) => (norm(e.name).startsWith(q) ? 0 : new RegExp(`\\b${words[0].replace(/[^a-z0-9]/g, "\\$&")}`).test(e.k) ? 1 : 2);
    const top = (a, n) => a.filter(hit).map((e, i) => [rank(e), e.type === "bgy" ? 1 : 0, i, e]).sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2]).slice(0, n).map((x) => x[3]);
    const out = [...top(places, 30), ...top(measures, 8), ...top(asks, 5), ...top(acts, 6), ...(q.length > 2 ? top(sheet, 14) : [])];
    if (out.length || q.length < 4) return out;
    // nothing by that spelling: the closest names, if any is close
    const max = q.length > 6 ? 2 : 1;
    return places.map((e) => [Math.min(near(q, norm(e.name), max), near(q, norm(short(e.name)), max)), e]).filter(([d]) => d <= max).sort((a, b) => a[0] - b[0]).slice(0, 6).map(([, e]) => ({ ...e, g: "Did you mean" }));
  }
  // the words that matched, underlined; a long line is cut to the part around the first of them
  function mark(text, q, cut) {
    let s = text;
    const words = q ? (norm(text).includes(q) ? [q] : q.split(/\s+/)) : [];
    if (cut && s.length > 96) {
      const at = Math.max(0, Math.min(...words.map((w) => norm(s).indexOf(w)).filter((i) => i >= 0), s.length));
      const from = at < 60 ? 0 : s.lastIndexOf(" ", at - 24) + 1;
      s = `${from ? "…" : ""}${s.slice(from, from + 92).trimEnd()}${from + 92 < s.length ? "…" : ""}`;
    }
    const n = norm(s), on = new Uint8Array(s.length);
    if (n.length === s.length) for (const w of words) { const i = w ? n.indexOf(w) : -1; if (i >= 0) on.fill(1, i, i + w.length); }
    let out = "", open = false;
    for (let i = 0; i < s.length; i++) { if (!!on[i] !== open) { out += open ? "</mark>" : "<mark>"; open = !open; } out += esc(s[i]); }
    return out + (open ? "</mark>" : "");
  }
  function render() {
    const q = norm(pin.value.trim());
    res = find(q);
    idx = Math.min(idx, Math.max(0, res.length - 1));
    let g = "";
    list.innerHTML = res.length
      ? res.map((e, i) => {
        const head = e.g !== g ? `<li class="palette__g" role="presentation">${(g = e.g)}</li>` : "";
        return `${head}<li role="option" id="opt-${i}" aria-selected="${i === idx}" data-i="${i}" class="${i === idx ? "is-active" : ""}${e.type === "text" ? " is-text" : ""}"><span>${mark(e.name, q, e.type === "text")}</span><small>${esc(typeof e.sub === "function" ? e.sub() : e.sub)}</small></li>`;
      }).join("")
      : `<li class="palette__none" role="presentation">Nothing like that in the sheet. Try a place, a measure or a word such as “pump”, “dengue” or “rice”.</li>`;
    $("#palette-count").textContent = !q ? "" : res.length ? `${res.length} result${res.length === 1 ? "" : "s"}` : "No results";
    active(idx, true);
  }
  function active(i, first = false) {
    list.querySelector(".is-active")?.setAttribute("aria-selected", "false");
    list.querySelector(".is-active")?.classList.remove("is-active");
    idx = i;
    const li = document.getElementById(`opt-${i}`);
    if (!li) return pin.removeAttribute("aria-activedescendant");
    li.classList.add("is-active");
    li.setAttribute("aria-selected", "true");
    pin.setAttribute("aria-activedescendant", li.id);
    if (first && i === 0) list.scrollTop = 0; else li.scrollIntoView({ block: "nearest" });
  }
  let back = null;
  function close({ refocus = true } = {}) {
    pal.hidden = true;
    pin.blur();
    if (refocus) giveBack(back);
    back = null;
  }
  function go(e) {
    if (!e) return;
    close({ refocus: !!e.stay });
    if (app.story?.active) app.story.stop({ fromUrl: true }); // the reader has asked for something else
    e.go();
    if (!e.stay) onGo();
  }
  function open() {
    back = document.activeElement;
    pal.hidden = false;
    pin.value = "";
    idx = 0;
    render();
    pin.focus();
  }
  pin.addEventListener("input", () => { idx = 0; render(); });
  pin.addEventListener("keydown", (e) => {
    const n = res.length;
    if (e.key === "ArrowDown" && n) { active((idx + 1) % n); e.preventDefault(); }
    else if (e.key === "ArrowUp" && n) { active((idx - 1 + n) % n); e.preventDefault(); }
    else if (e.key === "Enter") { e.preventDefault(); go(res[idx]); }
  });
  pal.addEventListener("keydown", (e) => {
    trap(pal, e);
    if (e.key === "Escape") { e.stopPropagation(); close(); }
  });
  list.addEventListener("mousemove", (e) => { const li = e.target.closest("li[data-i]"); if (li && +li.dataset.i !== idx) active(+li.dataset.i); });
  list.addEventListener("click", (e) => { const li = e.target.closest("li[data-i]"); if (li) go(res[+li.dataset.i]); });
  pal.addEventListener("click", (e) => { if (e.target === pal) close(); });
  $("#btn-search").addEventListener("click", open);
  return { open, close, get isOpen() { return !pal.hidden; } };
}

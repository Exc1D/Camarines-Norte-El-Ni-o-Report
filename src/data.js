// Data loading, metric definitions and formatting.
const base = import.meta.env.BASE_URL;
export const url = (p) => `${base}data/${p}`;

const FILES = {
  data: "elnino.json",
  mun: "municipalities.geojson",
  bgy: "barangays.geojson",
  munPts: "municipality-points.geojson",
  bgyPts: "barangay-points.geojson",
  provinceLines: "province-lines.geojson",
  context: "context.geojson",
  world: "world.geojson",
  borders: "borders.geojson",
  graticule: "graticule.geojson",
};

// Streams every file and reports real progress (decoded bytes against the build manifest).
// onFile(key, json) fires as each file lands, so the loader can draw the coastline early.
export async function loadAll({ onProgress = () => {}, onFile = () => {}, skip = [] } = {}) {
  const sizes = await fetch(url("manifest.json")).then((r) => r.json()).catch(() => ({}));
  const total = Object.entries(FILES).filter(([k]) => !skip.includes(k)).reduce((s, [, f]) => s + (sizes[f] ?? 50000), 0);
  const got = {};
  const report = () => onProgress(Math.min(1, Object.values(got).reduce((a, b) => a + b, 0) / total));
  const order = ["provinceLines", ...Object.keys(FILES).filter((k) => k !== "provinceLines")].filter((k) => !skip.includes(k));
  const out = {};
  await Promise.all(
    order.map(async (key) => {
      const name = FILES[key];
      const res = await fetch(url(name));
      if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
      let text;
      if (res.body?.getReader) {
        const reader = res.body.getReader();
        const chunks = [];
        let n = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          n += value.length;
          got[key] = Math.min(n, sizes[name] ?? n);
          report();
        }
        text = new TextDecoder().decode(concat(chunks, n));
      } else text = await res.text();
      got[key] = sizes[name] ?? text.length;
      report();
      out[key] = JSON.parse(text);
      if (key === "data") out.rawData = text; // the export is the published file, byte for byte
      onFile(key, out[key]);
    })
  );
  return enrich(out);
}
function concat(chunks, n) {
  const a = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) { a.set(c, o); o += c.length; }
  return a;
}
export const dataUrl = url;

// ------------------------------------------------------------------ formatting
const nf0 = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 2 });
export const fmt = {
  int: (v) => (v == null ? "—" : nf0.format(v)),
  ha: (v) => (v == null ? "—" : `${nf1.format(v)} ha`),
  peso: (v) => (v == null ? "—" : `₱${nf2.format(v)}`),
  peso0: (v) => (v == null ? "—" : `₱${nf0.format(v)}`),
  dec1: (v) => (v == null ? "—" : nf1.format(v)),
  pesoShort: (v) => {
    if (v == null) return "—";
    if (v >= 1e9) return `₱${nf2.format(v / 1e9)}B`;
    if (v >= 1e6) return `₱${nf1.format(v / 1e6)}M`;
    if (v >= 1e3) return `₱${nf0.format(v / 1e3)}K`;
    return `₱${nf0.format(v)}`;
  },
  compact: (v) => {
    if (v == null) return "—";
    if (v >= 1e6) return `${nf1.format(v / 1e6)}M`;
    if (v >= 1e4) return `${nf1.format(v / 1e3)}K`;
    return nf0.format(v);
  },
  date: (iso) => (iso ? new Date(iso + "T00:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "—"),
};
// figures typed inside text ("3,286.80 MT", "241 MT") read at one precision
const nf4 = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 4 });
export const tidyNum = (t) => String(t ?? "").replace(/\d[\d,]*(?:\.\d+)?/g, (d) => { const v = +d.replace(/,/g, ""); return Number.isFinite(v) ? nf4.format(v) : d; });
// map-style abbreviations for tight spaces (Sta. for Santa, S. for San, initials for given names)
export function abbrev(name) {
  return name
    .replace(/^Santa /, "Sta. ")
    .replace(/^San Lorenzo /, "S.L. ")
    .replace(/^San /, "S. ")
    .replace(/^Jose /, "J. ");
}
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ------------------------------------------------------------------ water status
// Status colours: a dark red, an amber and a blue differ in hue *and* lightness (so they survive
// colour-blindness and greyscale), and none of them is in the umber ramp used for counts.
// `color` fills the map; `ink` is the readable text version on paper.
export const WATER = {
  critical: { rank: 3, label: "Critical", color: "#9e1b14", ink: "#8f1811", cls: "critical" },
  below: { rank: 2, label: "Below normal", color: "#e3a43a", ink: "#7d5200", cls: "below" },
  normal: { rank: 1, label: "Normal", color: "#7fa7c9", ink: "#285e8a", cls: "normal" },
  none: { rank: 0, label: "Not reported", color: "#e8e1d3", ink: "#6e6457", cls: "none" },
};
export function waterKey(s) {
  if (!s) return "none";
  const t = s.toLowerCase();
  if (t.includes("critical")) return "critical";
  if (t.includes("below")) return "below";
  if (t.includes("normal")) return "normal";
  return "none";
}
const ICON_PATHS = {
  critical: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
  below: '<path d="M12 3c3.5 4.5 6 8 6 11a6 6 0 0 1-12 0c0-3 2.5-6.5 6-11z"/><path d="M8 15h8"/>',
  normal: '<path d="M12 3c3.5 4.5 6 8 6 11a6 6 0 0 1-12 0c0-3 2.5-6.5 6-11z"/><path d="m9 14 2 2 4-4"/>',
  none: '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
};
export const waterPill = (key, text) =>
  `<span class="status status--${WATER[key].cls}"><svg viewBox="0 0 24 24">${ICON_PATHS[key]}</svg>${esc(text || WATER[key].label)}</span>`;

// ------------------------------------------------------------------ metrics
// Sequential classes on paper: sand -> umber, more = darker, one hue family. Counts are shown in
// five equal steps with round breaks; the map, the key and the ranking use the same five colours.
export const RAMP = ["#ecd6a4", "#d6aa62", "#b37b3c", "#7f5326", "#452c14"];
export const NA_FILL = "#e8e1d3";

// The top break is the next round number at or above the largest value (5,252 -> 6,000), split
// into five equal steps, so the darkest class is always in use and every break reads cleanly.
const NICE = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
function niceCeil(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  return NICE.find((n) => n * p >= v - 1e-9) * p;
}
export function classes(max) {
  const top = niceCeil(Math.max(max, 1e-9));
  const step = top / RAMP.length;
  const breaks = RAMP.map((_, i) => step * (i + 1));
  return {
    step,
    breaks,
    top,
    index: (v) => Math.min(RAMP.length - 1, Math.max(0, Math.ceil(v / step - 1e-9) - 1)),
    color(v) { return RAMP[this.index(v)]; },
  };
}

const I = {
  farmers: '<path d="M12 21c-4-3-7-6.5-7-11a7 7 0 0 1 14 0c0 4.5-3 8-7 11z"/><path d="M12 7v7M9 10l3-3 3 3"/>',
  people: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.4"/><path d="M15.5 14.2c3 .3 5.5 2.6 5.5 5.8"/>',
  family: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>',
  health: '<path d="M20.5 8.5c0 5.5-8.5 11-8.5 11s-8.5-5.5-8.5-11A4.5 4.5 0 0 1 12 6a4.5 4.5 0 0 1 8.5 2.5z"/><path d="M8 12h2l1.5-3 2 5 1.5-2H17"/>',
  water: '<path d="M12 3c3.5 4.5 6 8 6 11a6 6 0 0 1-12 0c0-3 2.5-6.5 6-11z"/>',
  value: '<path d="M7 20V4h6a4.5 4.5 0 0 1 0 9H7"/><path d="M4 8h14M4 11h14"/>',
  area: '<path d="M3 20 8 6l5 9 3-5 5 10z"/>',
  needs: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
};
export const icon = (k) => `<svg viewBox="0 0 24 24">${I[k]}</svg>`;

// Water status leads: in a drought it is the first question, so it opens the atlas and is key 1.
export const DEFAULT_METRIC = "water";
export const METRICS = [
  { id: "water", key: "1", label: "Water sources", short: "Status of water sources", icon: "water", categorical: true, bgy: "water" },
  { id: "farmers", key: "2", label: "Farmers & fisherfolk", short: "Farmers & fisherfolk affected", icon: "farmers", fmt: fmt.int, fmtShort: fmt.compact, fmtLabel: fmt.int, bgy: "farmers" },
  { id: "individuals", key: "3", label: "Individuals affected", short: "Individuals affected", icon: "people", fmt: fmt.int, fmtShort: fmt.compact, fmtLabel: fmt.int, bgy: "individuals" },
  { id: "families", key: "4", label: "Families affected", short: "Families / households affected", icon: "family", fmt: fmt.int, fmtShort: fmt.compact, fmtLabel: fmt.int, bgy: "families" },
  { id: "cases", key: "5", label: "Illness cases", short: "Illness cases in the sheet (all causes listed)", icon: "health", fmt: fmt.int, fmtShort: fmt.compact, fmtLabel: fmt.int, bgy: "cases" },
  { id: "value", key: "6", label: "Crop value lost", short: "Value of agricultural & fishery losses", icon: "value", fmt: fmt.peso, fmtShort: fmt.pesoShort },
  { id: "area", key: "7", label: "Farmland affected", short: "Agricultural area affected (ha)", icon: "area", fmt: fmt.ha, fmtShort: (v) => (v == null ? "—" : `${fmt.compact(v)} ha`), fmtLabel: fmt.ha, bgy: "partialHa" },
  { id: "needs", key: "8", label: "Requests listed", short: "Request lines sent to the region (a count of lines, not of need)", icon: "needs", fmt: (v) => (v == null ? "—" : `${v} line${v === 1 ? "" : "s"}`), fmtShort: (v) => (v == null ? "—" : String(v)) },
];
export const METRIC = Object.fromEntries(METRICS.map((m) => [m.id, m]));

// ------------------------------------------------------------------ derived model
function enrich(all) {
  const { data, bgy } = all;
  const muns = data.municipalities;
  const byPsgc = new Map();
  const bgyByPsgc = new Map();
  for (const m of muns) {
    m.waterKey = waterKey(m.water?.value);
    m.metrics.water = m.waterKey === "none" ? null : WATER[m.waterKey].rank;
    m.metrics.needs = m.needs?.length || null;
    byPsgc.set(m.psgc, m);
    for (const b of m.barangays) {
      Object.defineProperty(b, "mun", { value: m, enumerable: false, configurable: true });
      b.waterKey = waterKey(b.water?.value);
      if (b.psgc) bgyByPsgc.set(b.psgc, b);
    }
  }
  // attach geometry centroid per barangay (for fly-to) - approximate via bbox center
  for (const f of bgy.features) {
    const b = bgyByPsgc.get(f.properties.psgc);
    const bb = bbox(f.geometry);
    f.properties.bbox = bb;
    if (b) b.bbox = bb;
  }
  const ptsByMun = new Map();
  for (const f of all.bgyPts?.features ?? []) {
    const k = f.properties.mun;
    if (!ptsByMun.has(k)) ptsByMun.set(k, []);
    ptsByMun.get(k).push(f);
  }
  for (const f of all.mun.features) {
    const m = byPsgc.get(f.properties.psgc);
    if (!m) continue;
    m.bbox = bbox(f.geometry);
    Object.assign(m, frameOf(f.geometry, ptsByMun.get(m.psgc) ?? [], bgyByPsgc));
  }
  for (const m of muns) m.flags = qualityFlags(m);
  const totals = {};
  for (const mt of METRICS) totals[mt.id] = muns.reduce((s, m) => s + (m.metrics[mt.id] ?? 0), 0);
  // the same sums with every flagged figure left out, so a reader can see how much of a total
  // rests on figures the checks question
  totals.clean = {};
  totals.flaggedCount = {};
  for (const mt of METRICS) {
    const ok = muns.filter((m) => m.metrics[mt.id] != null && !m.flags[mt.id]?.length);
    totals.clean[mt.id] = ok.reduce((s, m) => s + m.metrics[mt.id], 0);
    totals.flaggedCount[mt.id] = muns.filter((m) => m.metrics[mt.id] != null && m.flags[mt.id]?.length).length;
  }
  totals.critical = muns.filter((m) => m.waterKey === "critical").length;
  totals.needsAmount = muns.reduce((s, m) => s + (m.metrics.needsAmount ?? 0), 0);
  totals.needsItems = muns.reduce((s, m) => s + (m.needs?.length ?? 0), 0);
  totals.reportedBy = Object.fromEntries(METRICS.map((mt) => [mt.id, muns.filter((m) => m.metrics[mt.id] != null).length]));
  return { ...all, muns, byPsgc, bgyByPsgc, byId: new Map(muns.map((m) => [m.id, m])), totals };
}

// ------------------------------------------------------------------ data-quality flags
// Read-only checks on what the sheet says. They never change a figure; they tell the reader where
// a figure looks like a typing artefact: a zero next to thousands of affected farmers, or one
// number repeated across columns that count different things.
const HEADCOUNT = [["farmers", "farmers and fisherfolk"], ["individuals", "individuals"], ["families", "families"]];
function qualityFlags(m) {
  const flags = {};
  const add = (k, text) => (flags[k] ??= []).push(text);
  const v = Object.fromEntries(HEADCOUNT.map(([k]) => [k, m.metrics[k] ?? null]));
  for (const [k, label] of HEADCOUNT) {
    if (v[k] === 0 && v.farmers > 0 && k !== "farmers")
      add(k, `Entered as 0 while ${fmt.int(v.farmers)} farmers and fisherfolk are affected: possibly a blank cell typed as zero.`);
  }
  const groups = new Map();
  for (const [k] of HEADCOUNT) if (v[k] > 0) groups.set(v[k], [...(groups.get(v[k]) ?? []), k]);
  for (const [val, ks] of groups) {
    if (ks.length < 2) continue;
    const names = ks.map((k) => HEADCOUNT.find((h) => h[0] === k)[1]);
    const list = names.length === 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
    for (const k of ks) add(k, `${list[0].toUpperCase() + list.slice(1)} are all ${fmt.int(val)}: the same figure in columns that count different things, possibly copied across.`);
  }
  // the municipal total should be the sum of its own barangay rows; when it is not, say what they
  // do add up to, and whether that sum is another column's figure (a sign of a shifted column)
  for (const [k, label] of HEADCOUNT) {
    const f = METRIC[k]?.bgy;
    const rows = f ? m.barangays.map((b) => b[f]?.value).filter((x) => typeof x === "number") : [];
    if (!rows.length || v[k] == null) continue;
    const sum = rows.reduce((a, b) => a + b, 0);
    if (Math.abs(sum - v[k]) < 0.5) continue;
    const twin = HEADCOUNT.find(([o]) => o !== k && v[o] != null && Math.abs(v[o] - sum) < 0.5);
    add(k, `The barangay rows add up to ${fmt.int(sum)}, not ${fmt.int(v[k])}${twin ? `; ${fmt.int(sum)} is the ${twin[1]} figure, so a column may have shifted` : ""}.`);
  }
  return flags;
}
// Quoting the sheet exactly, typing slips included, marked the way an editor would.
const SIC = /\b(Asssistance|pimping|submercible|Tucks)\b|(\bki)$/g;
export const sic = (text) => esc(text).replace(SIC, (w) => `${w}<span class="sic" title="as written in the sheet">[sic]</span>`);
export const flagsFor = (m, metricId) => m.flags?.[metricId] ?? [];

export function munValue(m, metricId) {
  return m.metrics[metricId] ?? null;
}
export function bgyValue(b, metricId) {
  const f = METRIC[metricId].bgy;
  if (!f) return null;
  if (metricId === "water") return b.waterKey === "none" ? null : WATER[b.waterKey].rank;
  return b[f]?.value ?? null;
}
export function hasBgyData(m, metricId) {
  return m.barangays.some((b) => bgyValue(b, metricId) != null);
}

// ------------------------------------------------------------------ island-aware framing
// A municipality's full outline can include islands far offshore (Vinzons reaches out to the
// Calaguas group, Paracale to Macolabo). Framing that whole box shrinks the mainland, where nearly
// every barangay is, to a corner. So the camera frames the core: the largest land mass plus every
// barangay point near the others. A barangay counts as outlying only if it is both far from the
// rest (over 4.2 times the median distance from their median point) and off the main land mass;
// outliers are kept as `away`, so the map can point to them from the edge of the view.
function frameOf(geom, pts, bgyByPsgc) {
  const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.type === "MultiPolygon" ? geom.coordinates : [];
  if (!pts.length || !polys.length) return { frame: bbox(geom), away: null };
  const ring = (p) => p[0];
  const area = (r) => { let s = 0; for (let i = 0; i < r.length - 1; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return Math.abs(s / 2); };
  const boxOf = (cs) => cs.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
  const inBox = (b, [x, y], e = 0) => x >= b[0] - e && x <= b[2] + e && y >= b[1] - e && y <= b[3] + e;
  const main = polys.reduce((a, p) => (area(ring(p)) > area(ring(a)) ? p : a));
  const mainBox = boxOf(ring(main));
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const xy = pts.map((f) => f.geometry.coordinates);
  const cx = med(xy.map((p) => p[0])), cy = med(xy.map((p) => p[1])), k = Math.cos((cy * Math.PI) / 180);
  const dist = xy.map(([x, y]) => Math.hypot((x - cx) * k, y - cy));
  const md = med(dist) || 1e-6;
  const isAway = xy.map((p, i) => dist[i] > 4.2 * md && !inBox(mainBox, p, 0.01));
  const core = xy.filter((_, i) => !isAway[i]);
  const keep = polys.filter((p) => p === main || core.some((q) => inBox(boxOf(ring(p)), q)));
  const frame = boxOf([...keep.map(ring).flat(), ...core]);
  const awayPts = pts.filter((_, i) => isAway[i]);
  if (!awayPts.length) return { frame, away: null };
  const ab = boxOf(awayPts.map((f) => f.geometry.coordinates));
  const bgys = awayPts.map((f) => bgyByPsgc.get(f.properties.psgc)).filter(Boolean);
  const center = [(ab[0] + ab[2]) / 2, (ab[1] + ab[3]) / 2];
  // how far the group lies from the nearest core barangay, for the pointer's caption
  const km = Math.round(Math.min(...core.map(([x, y]) => Math.hypot((x - center[0]) * k, y - center[1]))) * 111.2);
  return { frame, away: { box: ab, center, bgys, km } };
}

export function bbox(g) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const walk = (c) => {
    if (typeof c[0] === "number") {
      if (c[0] < x0) x0 = c[0]; if (c[0] > x1) x1 = c[0];
      if (c[1] < y0) y0 = c[1]; if (c[1] > y1) y1 = c[1];
    } else c.forEach(walk);
  };
  walk(g.coordinates);
  return [x0, y0, x1, y1];
}


// ------------------------------------------------------------------ the scale in force
// One function decides the scale for the map, the key and the ranking, so they always agree.
// Barangays are drawn on their own municipality's scale by default ("local"), or on one scale
// across the province ("province") so municipalities can be compared barangay for barangay.
export function scaleFor(model, metric, sel, scope = "local") {
  const mt = METRIC[metric];
  const bgyLevel = !!sel && hasBgyData(sel, metric);
  if (mt.categorical) return { level: bgyLevel ? "bgy" : "mun", categorical: true };
  if (bgyLevel) {
    const pool = scope === "province" ? model.muns.flatMap((m) => m.barangays) : sel.barangays;
    const max = Math.max(...pool.map((b) => bgyValue(b, metric) ?? 0));
    return { level: "bgy", scope, max, cls: classes(max) };
  }
  const max = Math.max(...model.muns.map((m) => munValue(m, metric) ?? 0));
  return { level: "mun", max, cls: classes(max) };
}

// ------------------------------------------------------------------ isolating one class of the key
// Every row of the key is a filter. A place falls in exactly one bucket: a water status, one of
// the five classes ("0" to "4"), a reported zero or a blank ("na"). "flag" cuts across them: the
// figures the data checks question. The map, the ranking and the key all ask this one function.
export function inBucket(only, sc, metric, place) {
  if (only == null) return true;
  if (only === "flag") return !!flagsFor(place, metric).length;
  return bucketOf(sc, metric, place) === only;
}
export function bucketOf(sc, metric, place) {
  if (sc.categorical) return place.waterKey === "none" ? "na" : place.waterKey;
  const v = place.metrics ? munValue(place, metric) : bgyValue(place, metric);
  return v == null ? "na" : v === 0 ? "zero" : String(sc.cls.index(v));
}
/** Every place on show, split by whether the isolated bucket holds it. */
export function placesIn(model, metric, sel, scope, only) {
  const sc = scaleFor(model, metric, sel, scope);
  const pool = sc.level === "bgy" ? sel.barangays : model.muns;
  return { sc, pool, hits: pool.filter((p) => inBucket(only, sc, metric, p)) };
}

// the ranking's order, shared by the strip, the lists, the arrows and the previous/next buttons:
// largest first, blanks last, ties by name
export const ranked = (model, metric) =>
  [...model.muns].sort((a, z) => (munValue(z, metric) ?? -1) - (munValue(a, metric) ?? -1) || a.name.localeCompare(z.name));

/** The barangay (and municipality) polygon a position falls in; answered here, in the browser. */
export function placeAt(model, [x, y]) {
  const inRing = (r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
  const inGeom = (g) => (g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []).some((p) => inRing(p[0]) && !p.slice(1).some(inRing));
  const b = model.bgy.features.find((f) => inGeom(f.geometry));
  const m = b ? null : model.mun.features.find((f) => inGeom(f.geometry));
  const mun = model.byPsgc.get(b ? b.properties.mun : m?.properties.psgc) ?? null;
  return { mun, bgy: b ? model.bgyByPsgc.get(b.properties.psgc) ?? null : null, name: b?.properties.name ?? null };
}

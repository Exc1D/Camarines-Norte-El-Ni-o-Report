// Data loading, metric definitions and formatting.
const base = import.meta.env.BASE_URL;
export const url = (p) => `${base}data/${p}`;

const FILES = {
  data: "elnino.json",
  mun: "municipalities.geojson",
  munSolids: "mun-solids.geojson",
  bgy: "barangays.geojson",
  munPts: "municipality-points.geojson",
  province: "province.geojson",
  provinceLines: "province-lines.geojson",
  context: "context.geojson",
  world: "world.geojson",
  borders: "borders.geojson",
  coast: "coast.geojson",
  graticule: "graticule.geojson",
};

// Streams every file and reports real progress (decoded bytes against the build manifest).
// onFile(key, json) fires as each file lands, so the loader can draw the coastline early.
export async function loadAll({ onProgress = () => {}, onFile = () => {} } = {}) {
  const sizes = await fetch(url("manifest.json")).then((r) => r.json()).catch(() => ({}));
  const total = Object.values(FILES).reduce((s, f) => s + (sizes[f] ?? 50000), 0);
  const got = {};
  const report = () => onProgress(Math.min(1, Object.values(got).reduce((a, b) => a + b, 0) / total));
  const order = ["provinceLines", ...Object.keys(FILES).filter((k) => k !== "provinceLines")];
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
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ------------------------------------------------------------------ water status
export const WATER = {
  critical: { rank: 3, label: "Critical", color: "#b3221a", cls: "critical" },
  below: { rank: 2, label: "Below normal", color: "#d8941c", cls: "below" },
  normal: { rank: 1, label: "Normal", color: "#3f7a5a", cls: "normal" },
  none: { rank: 0, label: "Not reported", color: "#cfc6b6", cls: "none" },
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
// Sequential ramp on paper: straw -> burnt sienna -> oxblood. More = darker, one hue family.
export const RAMP = ["#f1e0bd", "#e9c486", "#df9f58", "#cf7334", "#b54b21", "#882a16", "#521a0e"];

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

export const METRICS = [
  { id: "farmers", key: "1", label: "Farmers & fisherfolk", short: "Farmers & fisherfolk affected", icon: "farmers", fmt: fmt.int, fmtShort: fmt.compact, bgy: "farmers" },
  { id: "individuals", key: "2", label: "People affected", short: "Individuals affected", icon: "people", fmt: fmt.int, fmtShort: fmt.compact, bgy: "individuals" },
  { id: "families", key: "3", label: "Families affected", short: "Families / households affected", icon: "family", fmt: fmt.int, fmtShort: fmt.compact, bgy: "families" },
  { id: "cases", key: "4", label: "Illness cases", short: "El Niño-related illness cases", icon: "health", fmt: fmt.int, fmtShort: fmt.compact, bgy: "cases" },
  { id: "water", key: "5", label: "Water sources", short: "Status of water sources", icon: "water", categorical: true, bgy: "water" },
  { id: "value", key: "6", label: "Crop value lost", short: "Value of agricultural & fishery losses", icon: "value", fmt: fmt.peso, fmtShort: fmt.pesoShort },
  { id: "area", key: "7", label: "Farmland affected", short: "Agricultural area affected (ha)", icon: "area", fmt: fmt.ha, fmtShort: (v) => (v == null ? "—" : `${fmt.compact(v)} ha`), bgy: "partialHa" },
  { id: "needs", key: "8", label: "Needs requested", short: "Interventions requested from the region", icon: "needs", fmt: (v) => (v == null ? "—" : `${v} item${v === 1 ? "" : "s"}`), fmtShort: (v) => (v == null ? "—" : String(v)) },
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
      b.mun = m;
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
  for (const f of all.mun.features) {
    const m = byPsgc.get(f.properties.psgc);
    if (m) m.bbox = bbox(f.geometry);
  }
  const totals = {};
  for (const mt of METRICS) totals[mt.id] = muns.reduce((s, m) => s + (m.metrics[mt.id] ?? 0), 0);
  totals.critical = muns.filter((m) => m.waterKey === "critical").length;
  totals.needsAmount = muns.reduce((s, m) => s + (m.metrics.needsAmount ?? 0), 0);
  totals.needsItems = muns.reduce((s, m) => s + (m.needs?.length ?? 0), 0);
  return { ...all, muns, byPsgc, bgyByPsgc, byId: new Map(muns.map((m) => [m.id, m])), totals };
}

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

export function rampColor(t) {
  t = Math.max(0, Math.min(1, t));
  const n = RAMP.length - 1;
  const i = Math.min(n - 1, Math.floor(t * n));
  const f = t * n - i;
  const a = hex(RAMP[i]), b = hex(RAMP[i + 1]);
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(",")})`;
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

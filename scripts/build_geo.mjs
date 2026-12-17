// Build the map geometry in public/data from the PSGC boundary files in data/geo-src.
// Boundaries: faeldon/philippines-json-maps (MIT), from NAMRIA/PSA via OCHA COD-AB (CC BY-IGO).
//
// Design rule: one coastline per place. Detailed PSGC provinces are used around Camarines Norte;
// the coarse Natural Earth land is erased wherever detail exists, so two coastlines never
// overlap (overlapping coastlines are what made "shards" show around the shore).
import mapshaper from "mapshaper";
import { readdirSync, mkdirSync, writeFileSync, readFileSync, statSync } from "node:fs";

const SRC = "data/geo-src";
const OUT = "public/data";
mkdirSync(OUT, { recursive: true });

const run = (cmd) => mapshaper.runCommands(cmd);
const bgyFiles = readdirSync(SRC).filter((f) => f.startsWith("bgysubmuns-municity-5016")).map((f) => `${SRC}/${f}`);
const regions = `${SRC}/region-v-provinces.json ${SRC}/region-iva-provinces.json ${SRC}/region-ivb-provinces.json`;
const NOT_PALAWAN = `-filter 'adm2_en != "Palawan"'`;

// Municipalities of Camarines Norte + label anchor points
await run(
  `-i ${SRC}/cn-municipalities.json -each 'psgc=adm3_psgc, name=adm3_en' -filter-fields psgc,name,area_km2 -clean ` +
  `-o precision=0.00001 ${OUT}/municipalities.geojson format=geojson`
);
await run(
  `-i ${SRC}/cn-municipalities.json -each 'psgc=adm3_psgc, name=adm3_en' -filter-fields psgc,name ` +
  `-points inner -o precision=0.00001 ${OUT}/municipality-points.geojson format=geojson`
);
// Solids for the 3D model: a lightly simplified footprint (clean walls instead of a striped,
// light-catching coastline), exploded so each islet can be kept low. The mainland of a municipality
// carries its full height; islets smaller than a fifth of the mainland stay as coloured slabs,
// otherwise a tiny island far offshore would become a tall, thin spike.
await run(
  `-i ${SRC}/cn-municipalities.json -each 'psgc=adm3_psgc, name=adm3_en' -filter-fields psgc,name -clean ` +
  `-simplify 22% weighted keep-shapes -explode ` +
  `-o precision=0.00001 ${OUT}/mun-solids.tmp.geojson format=geojson`
);
{
  const fc = JSON.parse(readFileSync(`${OUT}/mun-solids.tmp.geojson`, "utf8"));
  const area = (ring) => {
    let a = 0;
    const k = Math.cos((ring[0][1] * Math.PI) / 180);
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] * k) * ring[i][1] - (ring[i][0] * k) * ring[j][1];
    return Math.abs(a / 2);
  };
  const largest = {};
  for (const f of fc.features) {
    f._a = area(f.geometry.coordinates[0]);
    largest[f.properties.psgc] = Math.max(largest[f.properties.psgc] ?? 0, f._a);
  }
  for (const f of fc.features) {
    f.properties.part = f._a >= largest[f.properties.psgc] * 0.2 ? "main" : "islet";
    delete f._a;
  }
  writeFileSync(`${OUT}/mun-solids.geojson`, JSON.stringify(fc));
  const { unlinkSync } = await import("node:fs");
  unlinkSync(`${OUT}/mun-solids.tmp.geojson`);
  console.log("solids:", fc.features.filter((f) => f.properties.part === "main").length, "main,", fc.features.filter((f) => f.properties.part === "islet").length, "islets");
}
// Province outline (ground fill + glow) and its coastline as lines (for the traced reveal)
await run(
  `-i ${SRC}/cn-municipalities.json -clean -dissolve ` +
  `-o precision=0.00001 geojson-type=FeatureCollection ${OUT}/province.geojson format=geojson`
);
await run(
  `-i ${SRC}/cn-municipalities.json -clean -dissolve -lines ` +
  `-o precision=0.00001 geojson-type=FeatureCollection ${OUT}/province-lines.geojson format=geojson`
);
// Barangays
await run(
  `-i ${bgyFiles.join(" ")} combine-files -merge-layers -filter 'geo_level=="Bgy"' ` +
  `-each 'psgc=adm4_psgc, mun=adm3_psgc, name=adm4_en' -filter-fields psgc,mun,name,area_km2 -clean ` +
  `-o precision=0.00001 ${OUT}/barangays.geojson format=geojson`
);
// Neighbouring provinces (Bicol, CALABARZON, MIMAROPA without Palawan), detailed coastlines
await run(
  `-i ${regions} combine-files -merge-layers ${NOT_PALAWAN} -filter 'adm2_psgc!=501600000' ` +
  `-each 'name=adm2_en' -filter-fields name -clean -simplify 45% keep-shapes ` +
  `-o precision=0.0001 ${OUT}/context.geojson format=geojson`
);
// Province borders: shared edges only (no coastlines), including Camarines Norte's land border
await run(
  `-i ${regions} combine-files -merge-layers ${NOT_PALAWAN} -clean -simplify 45% keep-shapes -innerlines ` +
  `-o precision=0.0001 geojson-type=FeatureCollection ${OUT}/borders.geojson format=geojson`
);
// Neighbours' coastline only (their outer edge), drawn stronger than the dashed borders
await run(
  `-i ${OUT}/context.geojson -dissolve -lines ` +
  `-o precision=0.0001 geojson-type=FeatureCollection ${OUT}/coast.geojson format=geojson`
);
// World land (Natural Earth, public domain) with the detailed area cut out and slivers removed
await run(
  `-i node_modules/world-atlas/land-50m.json name=land ` +
  `-i ${regions} combine-files -merge-layers ${NOT_PALAWAN} name=mask ` +
  `-dissolve target=mask ` +
  `-erase mask target=land ` +
  `-filter-islands min-area=150km2 target=land ` +
  `-filter-slivers target=land ` +
  `-simplify 30% keep-shapes target=land ` +
  `-o target=land precision=0.01 geojson-type=FeatureCollection ${OUT}/world.geojson format=geojson`
);
// Sea mask for the optional relief layer: drawn above the hillshade so the shading stops at the
// shoreline (the elevation tiles include bathymetry, which reads as smudges on open water).
await run(
  `-i ${OUT}/context.geojson ${OUT}/world.geojson ${OUT}/province.geojson combine-files -merge-layers force name=land ` +
  `-dissolve target=land -rectangle bbox=117,9,129,19 name=sea + ` +
  `-erase land target=sea ` +
  `-o target=sea precision=0.0001 geojson-type=FeatureCollection ${OUT}/sea.geojson format=geojson`
);
// A quiet graticule around the region (every half degree)
const lines = [];
for (let x = 116; x <= 130; x += 0.5) lines.push([[x, 6], [x, 20]]);
for (let y = 6; y <= 20; y += 0.5) lines.push([[116, y], [130, y]]);
writeFileSync(
  `${OUT}/graticule.geojson`,
  JSON.stringify({
    type: "FeatureCollection",
    features: lines.map((c) => ({ type: "Feature", properties: { major: Number.isInteger(c[0][0] === c[1][0] ? c[0][0] : c[0][1]) ? 1 : 0 }, geometry: { type: "LineString", coordinates: c } })),
  })
);
// Decoded sizes, so the loading screen can report real progress
const sizes = Object.fromEntries(readdirSync(OUT).filter((f) => /\.(geo)?json$/.test(f) && f !== "manifest.json").map((f) => [f, statSync(`${OUT}/${f}`).size]));
writeFileSync(`${OUT}/manifest.json`, JSON.stringify(sizes));
console.log("geometry written to", OUT, sizes);

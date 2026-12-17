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
// Barangay anchor points: where each barangay's column stands and its label hangs
await run(
  `-i ${bgyFiles.join(" ")} combine-files -merge-layers -filter 'geo_level=="Bgy"' ` +
  `-each 'psgc=adm4_psgc, mun=adm3_psgc' -filter-fields psgc,mun -points inner ` +
  `-o precision=0.00001 ${OUT}/barangay-points.geojson format=geojson`
);
// Neighbouring provinces (Bicol, CALABARZON, MIMAROPA without Palawan), dissolved into one land
// mass: drawn as a single fill whose outline is the neighbours' coastline (no separate coast file).
await run(
  `-i ${regions} combine-files -merge-layers ${NOT_PALAWAN} -filter 'adm2_psgc!=501600000' ` +
  `-clean -simplify 30% keep-shapes -filter-islands min-area=0.4km2 -dissolve -filter-fields ` +
  `-o precision=0.0002 geojson-type=FeatureCollection ${OUT}/context.geojson format=geojson`
);
// Province borders: shared edges only (no coastlines), including Camarines Norte's land border
await run(
  `-i ${regions} combine-files -merge-layers ${NOT_PALAWAN} -clean -simplify 30% keep-shapes -innerlines ` +
  `-o precision=0.0002 geojson-type=FeatureCollection ${OUT}/borders.geojson format=geojson`
);
// World land (Natural Earth, public domain) with the detailed area cut out and slivers removed
await run(
  `-i node_modules/world-atlas/land-50m.json name=land ` +
  `-i ${regions} combine-files -merge-layers ${NOT_PALAWAN} name=mask ` +
  `-dissolve target=mask ` +
  `-erase mask target=land ` +
  `-filter-islands min-area=150km2 target=land ` +
  `-filter-slivers target=land ` +
  `-clip bbox=112,3,134,23 target=land ` +
  `-simplify 30% keep-shapes target=land ` +
  `-o target=land precision=0.01 geojson-type=FeatureCollection ${OUT}/world.geojson format=geojson`
);
// Sea mask for the optional relief layer: drawn above the hillshade so the shading stops at the
// shoreline (the elevation tiles include bathymetry, which reads as smudges on open water).
await run(
  `-i ${OUT}/context.geojson ${OUT}/world.geojson ${OUT}/province.geojson combine-files -merge-layers force name=land ` +
  `-dissolve target=land -rectangle bbox=119,11,127,17 name=sea + ` +
  `-erase land target=sea ` +
  `-o target=sea precision=0.0001 geojson-type=FeatureCollection ${OUT}/sea.geojson format=geojson`
);
// A quiet graticule around the region (every half degree)
const lines = [];
for (let x = 118; x <= 128; x += 0.5) lines.push([[x, 9], [x, 19]]);
for (let y = 9; y <= 19; y += 0.5) lines.push([[118, y], [128, y]]);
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

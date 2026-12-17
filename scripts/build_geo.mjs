// Build the map geometry in public/data from the PSGC boundary files in data/geo-src.
// Boundaries: faeldon/philippines-json-maps (MIT), from NAMRIA/PSA via OCHA COD-AB (CC BY-IGO).
import mapshaper from "mapshaper";
import { readdirSync, mkdirSync } from "node:fs";

const SRC = "data/geo-src";
const OUT = "public/data";
mkdirSync(OUT, { recursive: true });

const run = (cmd) => mapshaper.runCommands(cmd);
const bgyFiles = readdirSync(SRC).filter((f) => f.startsWith("bgysubmuns-municity-5016")).map((f) => `${SRC}/${f}`);

// Municipalities of Camarines Norte + label anchor points
await run(
  `-i ${SRC}/cn-municipalities.json -each 'psgc=adm3_psgc, name=adm3_en' -filter-fields psgc,name,area_km2 -clean ` +
  `-o precision=0.00001 ${OUT}/municipalities.geojson format=geojson`
);
await run(
  `-i ${SRC}/cn-municipalities.json -each 'psgc=adm3_psgc, name=adm3_en' -filter-fields psgc,name ` +
  `-points inner -o precision=0.00001 ${OUT}/municipality-points.geojson format=geojson`
);
// Province outline (for the glow) and all barangays
await run(
  `-i ${SRC}/cn-municipalities.json -clean -dissolve -o precision=0.00001 geojson-type=FeatureCollection ${OUT}/province.geojson format=geojson`
);
await run(
  `-i ${bgyFiles.join(" ")} combine-files -merge-layers -filter 'geo_level=="Bgy"' ` +
  `-each 'psgc=adm4_psgc, mun=adm3_psgc, name=adm4_en' -filter-fields psgc,mun,name,area_km2 -clean ` +
  `-o precision=0.00001 ${OUT}/barangays.geojson format=geojson`
);
// Surrounding provinces (Bicol + CALABARZON) for context
await run(
  `-i ${SRC}/region-v-provinces.json ${SRC}/region-iva-provinces.json combine-files -merge-layers ` +
  `-filter 'adm2_psgc!=501600000' -each 'name=adm2_en' -filter-fields name ` +
  `-simplify 12% keep-shapes -o precision=0.0001 ${OUT}/context.geojson format=geojson`
);
// World land for the globe intro: Natural Earth (public domain) via world-atlas
await run(
  `-i node_modules/world-atlas/land-50m.json -simplify 25% keep-shapes ` +
  `-o precision=0.01 geojson-type=FeatureCollection ${OUT}/world.geojson format=geojson`
);
console.log("geometry written to", OUT);

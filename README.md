# Tagtuyot · El Niño 2026 in Camarines Norte

An interactive 3D map of El Niño impacts in Camarines Norte, built from the OCD Region V workbook
*General Situation in regard with El Niño Impacts* (Camarines Norte sheet, as of November 16, 2026).

*Tagtuyot* is Filipino for drought. The site is designed as a civil-defence field atlas left out in
the sun: bone paper, carbon ink and one vermilion sun. The map is a paper relief model. The 12
municipalities stand as blocks whose height and colour follow the selected metric. Select one and
its block splits into its barangays, with a full dossier beside the map.

While the data loads, the province's real coastline is drawn in ink in step with the download.
It is drawn exactly where the map will place it, so when the loading sheet lifts the line stays put.
The sun lands in the masthead, the sheet tilts into 3D and the blocks rise from the centre outward.
Nothing streams in afterwards. Relief shading and satellite imagery load only if you switch them on.

## Design system

- **Type**: Fraunces (headlines, reading text), Archivo condensed (figures), IBM Plex Mono
  (references, coordinates, labels).
- **Colour**: paper `#efe8da`, ink `#17130f` and the sun `#e0461d`, used only as an accent. The data
  ramp runs straw → burnt sienna → oxblood (more is darker). Water status has its own reserved colours,
  always shown with an icon and a word.
- **Surfaces**: printed sheets with hairline rules and square corners, crop marks on the loader, and
  a rubber stamp for the State of Calamity.
- **Model rules**: no block is ever extruded to zero height (zero-height prisms flicker against the
  ground), and no flat fill sits under the blocks in 3D. Islets keep their municipality's colour but
  stay low, so a small offshore island never becomes a tall spike. Relief shading is masked at the
  shoreline, because the elevation tiles include bathymetry.

## What you can do

- **Eight metrics**: farmers & fisherfolk, people, families, illness cases, water-source status,
  crop value lost, farmland affected, needs requested. Use keys `1`–`8` or the index on the left,
  which shows each province-wide figure and how many of the 12 LGUs reported it.
- **Drill down** from province → municipality → barangay. Every municipality reported in the sheet
  has a dossier: State of Calamity resolution, impact figures, crop losses, health, issues by
  sector, actions taken, needs (with costs where given) and a sortable barangay table.
- **Play the briefing** (`P`): an 8-chapter guided tour. All of its numbers are computed from the
  data, not typed in by hand.
- **Search** (`/` or `Ctrl/⌘ K`) any of the 12 municipalities and 280 listed barangays. It also finds
  the sheet's own spellings ("Sta Rosa Norte", "Kanluran").
- **Table view** (`T`) with **CSV / JSON download** of the cleaned data.
- **Shareable links**: the URL keeps the view, e.g. `#/jose-panganiban?m=cases`.
- `←`/`→` steps through municipalities, `Esc` backs out, and the 2D/3D, relief and satellite
  toggles are on the map.
- Works on phones: the panel becomes a bottom sheet. Reduced-motion settings are respected.

## Honest by construction

The sheet is a hand-made report, so the pipeline is explicit rather than clever:

- **Every figure carries its source cell.** The small tags (`K8`, `F280`, …) show where a number was
  read, so anyone can check it against the workbook.
- **Blank is not zero.** Missing values are shown as *not reported* and drawn hatched on the map.
  Totals add only the municipalities that reported.
- **Data quirks are documented, not hidden.** Examples:
  - Mercedes' summary sits on an unlabelled row.
  - San Lorenzo Ruiz, San Vicente and Talisay type municipal facts on a barangay row.
  - Labo's corn loss is typed "9,832.800.00".
  - Capalonga reports 5,252 farmers, but its barangay rows add up to 5,165.
  - These appear as notes in the dossiers.
- **Barangays matched to official PSGC codes.** Sheet spellings ("Sta Cruz", "Bagong Silang 1",
  "Silangan/Kanluran") are mapped to official names. The build fails if any barangay doesn't match.

## Project layout

```
data/raw/            the source workbook (.xlsx)
data/geo-src/        PSGC boundary files (municipalities + barangays, Camarines Norte)
scripts/build_data.py  workbook → public/data/elnino.json (cell-referenced, cleaned)
scripts/build_geo.mjs  boundaries → public/data/*.geojson (mapshaper), plus manifest.json (file sizes
                       for the loader's progress)
src/                 app: map.js (MapLibre), ui.js, story.js, data.js, style.css
```

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/
```

To refresh the data after the workbook changes, replace the file in `data/raw/`, then:

```bash
pip install -r requirements.txt
npm run data       # rebuilds public/data/*
```

If the sheet's layout changes (rows move), update the per-municipality specs in
`scripts/build_data.py`. Each spec names the cells it reads.

## Deploy

`.github/workflows/deploy.yml` builds the site and publishes it to GitHub Pages on every push to
`main`. Enable it under **Settings → Pages → Source: GitHub Actions**. The build uses relative
paths, so it also works from any static host or sub-folder.

## Credits

- **Data**: Office of Civil Defense – Region V.
- **Boundaries**: NAMRIA and PSA via OCHA COD-AB (CC BY-IGO), packaged by
  [faeldon/philippines-json-maps](https://github.com/faeldon/philippines-json-maps) (MIT).
- **Relief (optional)**: [Mapzen / AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/).
- **Land**: Natural Earth via world-atlas.
- **Optional satellite layer**: Esri World Imagery.
- **Type**: Fraunces, Archivo and IBM Plex Mono (SIL Open Font License), via Fontsource.
- **Built with**: [MapLibre GL JS](https://maplibre.org/), [Vite](https://vite.dev/) and
  [mapshaper](https://github.com/mbloch/mapshaper).

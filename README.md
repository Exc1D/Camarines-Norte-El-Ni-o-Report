# Tagtuyot · El Niño 2026 in Camarines Norte

**Live: [tagtuyot.vercel.app](https://tagtuyot.vercel.app/)**

An interactive 3D map of El Niño impacts in Camarines Norte, built from the OCD Region V workbook
*General Situation in regard with El Niño Impacts* (Camarines Norte sheet, as of November 16, 2026).

*Tagtuyot* is Filipino for drought. The site is designed as a civil-defence field atlas left out in
the sun: bone paper, carbon ink and one vermilion sun. While the data loads, the province's real
coastline is drawn in ink in step with the download, exactly where the map will place it; the sun
then lands in the masthead and becomes the logo. The full intro plays once per session. Repeat
visits, shared links and reduced-motion settings get a short version, and a click, `Esc`, `Enter`
or `Space` skips it.

## Design system

- **Type**: Fraunces (headlines, reading text), Archivo condensed (figures), IBM Plex Mono
  (references, labels). All three are self-hosted subsets (`src/fonts/`, about 210 KB in all,
  ₱ included), built by `scripts/build_fonts.py`.
- **Colour**: paper `#efe8da`, ink `#17130f` and the sun `#e0461d`, used only as an accent. Counts use
  five stepped classes from straw to umber (more is darker). The steps are equal and start at a
  round number, so the darkest class is always in use. Water status has its own reserved colours,
  always shown with an icon and a word. Text meets WCAG AA contrast.
- **Surfaces**: printed sheets with hairline rules and square corners. The map keeps cartographic
  furniture: a scale bar, a north arrow that resets the bearing, and margin notes.

## How the map encodes the numbers

- **3D**: every municipality (or barangay) gets a column with **the same footprint**, so only the
  height carries the value. A large municipality no longer looks worse just for being large.
- **2D** (the default on phones): proportional circles; the **area** of a circle is proportional
  to the value.
- **The ground stays neutral paper**, and places that did not report are hatched. Colouring land by
  a raw count would again reward area.
- **Water status** is a property of a place, not a count, so it alone is drawn as a flat fill.
- The **map, key and ranking share one scale** (`scaleFor` in `src/data.js`). Barangays are drawn on
  their municipality's own scale, or on one province-wide scale (the key has the switch).
- **Every data label is placed; none is silently dropped** (`src/labels.js`). Each label tries
  positions around its mark and takes the cheapest one. The cost counts collisions with other
  labels, the panels and other marks, plus crossing leaders, plus distance. A label set away from
  its mark gets a leader line that ends in a dot on its place. On a small map (phones, landscape
  phones) a label that could only sit far from its place becomes a numbered pin on the place
  itself, keyed to the ranking list beside the map. `tests/labels.mjs` checks that every place
  keeps its label or pin after each way of opening a place and coming back. On the overview,
  places that did not report are hatched rather than labelled, so blanks never outnumber figures.
  In 3D every column's footprint is ruled in ink, and a selected barangay's column stands whole in
  front of the others, which turn translucent.
- **No WebGL?** The same map is drawn flat in SVG (`src/flatmap.js`), with the same circles, classes,
  labels, water fills and clicks.

## What you can do

- **Eight metrics**, led by **water-source status**, the first question in a drought: the atlas
  opens on it, and it is key `1`. Then farmers & fisherfolk, individuals, families, illness cases (every cause the sheet lists),
  crop value lost, farmland affected, request lines (a count of lines in the sheet, not a measure of need). Use keys `1`–`8` or the index on the left,
  which shows each province-wide figure and how many of the 12 LGUs reported it.
  All eight fit on screen. Each row carries a strip of the twelve municipalities, west to east, so
  one place can be followed down every measure: hover it anywhere and it lights up in all of them.
- **Ask the map**: six ready questions ("Where is water critical?") in the province dossier, each
  answered on the map in one click.
- **The key is a filter**: click a class, a status, *Not reported* or the flag to keep only those
  places on the map and in the ranking. The others keep their inked footprints. `Esc` lets go.
- **Compare** (`C`) two or three municipalities on every measure, on the map's own scale. A ratio is
  given only when neither figure is flagged. A comparison has an address (`#/compare/labo,daet`).
- **Request explorer**: click a theme or a dot in "What LGUs ask for" to read the lines behind it.
- **Find my barangay**: matches the reader's position to a barangay. It is read only when asked for,
  matched in the browser and never sent anywhere.
- **Full map** (`F`), zoom buttons (`+`/`−`), and a help sheet (`?`) with every key.
- **Drill down** from province → municipality → barangay. Every municipality reported in the sheet
  has a dossier: State of Calamity resolution, impact figures, crop losses, health, issues by
  sector, actions taken, needs (with costs where given) and a sortable barangay table.
- **Play the briefing** (`P`): an 8-chapter guided tour; its progress line jumps to any chapter. All of its numbers are computed from the
  data, not typed in by hand.
  Section tabs stay in reach, and arrows step to the next municipality in the ranking.
- **Search** (`/` or `Ctrl/⌘ K`) any of the 12 municipalities and 280 listed barangays, the measures,
  the questions, the actions, and the words of the sheet itself ("pump", "dengue", "seeds"). It knows
  the sheet's own spellings ("Sta Rosa Norte", "Kanluran") and forgives small slips ("daett").
- **Table view** (`T`) with a name filter, bars in the sorted column, and **CSV / JSON download** of the cleaned data. The CSV keeps each
  figure's source cell and keeps municipal area affected apart from barangay partial damage.
- **Shareable links**: the URL keeps the view, e.g. `#/jose-panganiban?m=cases&s=province`
  or `#/?m=water&k=critical` (one class of the key). Links
  to a place always carry their measure, so they show what their sender saw. An address without
  `m=` keeps the measure in force (the home page opens on water sources). Briefing chapters have
  addresses too (`#/briefing/7`) and open paused.
- `←`/`→` steps through municipalities in the ranking's order, `Esc` backs out, and the 2D/3D, relief and satellite
  toggles are on the map.
- **Back and Forward work**: opening a place adds a history entry; changing the measure does not.
- **Data checks**: figures that look like typing artefacts (a 0 entered beside 1,866 farmers, the same
  number copied across columns that count different things, a municipal total that its own
  barangay rows do not add up to) carry a flag and an explanation, on the map, in the index, in the
  dossier and in the briefing's prose. Slips quoted from the sheet are marked [sic].
- **Island-aware camera**: municipalities with far islands (Vinzons' Calaguas barangays, Paracale's
  Macolabo) are framed on their core, and a pointer at the edge of the view names the offshore
  barangays, says how far out they are, carries their share of the figure and takes you there.
- Works on phones: the dossier becomes a bottom sheet you can drag between three heights.
  Landscape phones get a side-by-side layout. Keyboard and screen-reader use are supported
  throughout: labelled controls, a live region, focus that returns where it came from, and
  dialogs that keep focus inside them.

## Honest by construction

The sheet is a hand-made report, so the pipeline is explicit rather than clever:

- **Every figure carries its source cell.** The small tags (`K8`, `F280`, …) show where a number was
  read, so anyone can check it against the workbook.
- **Blank is not zero.** Missing values are shown as *not reported* and drawn hatched on the map.
  Totals are the sum of the figures reported; the index says how many LGUs that is, how many
  of those figures are flagged, and what the total is without them (the ledger and the briefing
  say the same). They are not called bounds: a flagged figure may be too high.
- **Data quirks are documented, not hidden.** Examples:
  - Mercedes' summary sits on an unlabelled row.
  - San Lorenzo Ruiz, San Vicente and Talisay type municipal facts on a barangay row.
  - Labo's corn loss is typed "9,832.800.00".
  - Capalonga reports 5,252 farmers, but its barangay rows add up to 5,165, its families figure
    (flagged automatically).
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
scripts/build_fonts.py source fonts → subset woff2 in src/fonts/ (fontTools)
src/                 app: main.js (boot, URL state, keys), map.js (MapLibre, loaded on demand),
                     flatmap.js (SVG fallback), labels.js (label placement), layout.js (free map
                     area), ui.js (panels, table), search.js (one
                     box for places, measures and the sheet's words), compare.js (side by side),
                     dialog.js (focus in modal sheets), story.js (briefing), data.js (model,
                     scales, data checks), style.css (print), explore.css (everything interactive)
tests/               labels.mjs (every place keeps its label), interactions.mjs (every control above);
                     both run against `npm run build && npx vite preview --port 4173`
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

Vercel builds and serves the site (`vercel.json`): every push to `main` goes to production at
[tagtuyot.vercel.app](https://tagtuyot.vercel.app/), and every other branch gets a preview URL.
Hashed assets are cached for a year; the data files are revalidated on every visit, so a data
update shows at once.

The old GitHub Pages address now only redirects (`redirect/`, `.github/workflows/deploy.yml`),
carrying the place and measure of any link already shared. The build uses relative paths, so
`dist/` also works from any other static host or sub-folder.

## Credits

- **Data**: Office of Civil Defense – Region V.
- **Boundaries**: NAMRIA and PSA via OCHA COD-AB (CC BY-IGO), packaged by
  [faeldon/philippines-json-maps](https://github.com/faeldon/philippines-json-maps) (MIT).
- **Relief (optional)**: [Mapzen / AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/).
- **Land**: Natural Earth via world-atlas.
- **Optional satellite layer**: Esri World Imagery.
- **Type**: Fraunces, Archivo and IBM Plex Mono (SIL Open Font License), from Google Fonts' sources.
- **Built with**: [MapLibre GL JS](https://maplibre.org/), [Vite](https://vite.dev/) and
  [mapshaper](https://github.com/mbloch/mapshaper).

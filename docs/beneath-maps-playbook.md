# Playbook for the Beneath maps

How to make another 3D map of the earthquakes, plates and volcanoes under a place, using what was learned on [Beneath Japan](/projects/beneath-japan/) and [Beneath Eastern Indonesia](/projects/beneath-eastern-indonesia/). The numbers and decisions behind those two are in their own notes: [Japan, USGS layers](beneath-japan-usgs-2026-12-22.md), [Japan, volcanoes and cards](beneath-japan-volcanoes-2026-12-22.md) and [Eastern Indonesia](beneath-eastern-indonesia-2026-12-22.md).

## Steps

### 1. Survey the place

```sh
python scripts/survey-place.py WEST EAST SOUTH NORTH SLAB2_DIR
```

It counts earthquakes, default depths, fault models, volcanoes, eruptions and Slab2 plates from the public catalogs. For the two finished maps it gives the numbers that are on their pages.

A place fits this design when it has at least one Slab2 plate, earthquakes well below 70 km and a large earthquake with a fault model. Without a plate at depth the block is mostly empty, so the place needs a different catalog and a different story. See [Places](#places).

Keep the output. Steps 2 and 3 need its arcs, plates and counts.

**Done when** the owner has picked the place, the window and the one earthquake that gets its own chapter, and has said whether a tsunami model is wanted.

### 2. Copy the Indonesia folder

Copy `projects/beneath-eastern-indonesia/`, not the Japan one. It draws any number of plates, keeps most of the place in `region.mjs` and downloads its own sources. Work in a Git worktree on a new branch, and keep downloads in a folder outside the repository.

`region.mjs` holds the window, floor, plates, volcanic arcs and second names of volcanoes. Everything after `export default` has to stay plain JSON, because Python reads it too. Set the floor below the deepest plate, or `prepare.py` stops. Keep `terrain` and `texture` in the shape of the window in kilometers, which gets narrower away from the equator. Indonesia has one terrain cell for about 2.3 km. A thin piece of a plate at the edge of the window can stay out of `plates`.

The place is also written into these files:

| File | What to change |
|---|---|
| `fetch_sources.py` | The window, typed in again on the `W,E,S,N=` line, and the years if they change |
| `prepare_cards.py` | The date in `retrieved` near the end |
| `data.mjs` | The ids of the featured earthquakes (`PALU`, `MORO`) and the names in `named` |
| `map.mjs` | The `palu` period in `spans`, the labels in `places`, the label spots in `plateNames`, the country cut from short place names in `placeText`, the point of the first section in `offsetFor`, and `RUPTURE_END` and `RUPTURE_SHOWN` |
| `scene.mjs` | `PALU`, whose fault loads first, so the featured earthquake must have a patch file |
| `story.mjs` | Every chapter |
| `index.html` | Title, description, addresses in the head, headings, period buttons, the end of the slip slider, credits and map notes |

Some numbers fit the size of the Indonesia block, 1,890 by 2,110 km, and look wrong on a smaller or larger one:

- `OUT` in `scene.mjs` and the matching `offset: 1450` near the end of `map.mjs`, a cut so far out that it misses the block.
- `CUT_OFF` in `map.mjs` and the `cutpos` slider in `index.html`, which end at 1,040 km.
- The camera sizes in `cutShot`, `MAP_SHOT` and the opening `map.jump`, all in `map.mjs`.

A featured period runs from the day before the earthquake to a month after it, in steps of six hours.

**Done when** a search of the `.mjs`, `.py`, `.html` and `.css` files, ignoring case, finds no Indonesian place, `PALU`, `MORO` or old window. The data files still have the old names until step 3.

### 3. Build the data

The scripts need numpy, scipy, pillow and contourpy. DATA is the outside folder and SLAB2 the unpacked [Slab2 release](https://www.sciencebase.gov/catalog/item/5aa1b00ee4b0b1c392e86467). PB2002 holds `boundaries.json` and `plates.json`, which are `PB2002_boundaries.json` and `PB2002_plates.json` from [fraxen/tectonicplates](https://github.com/fraxen/tectonicplates/tree/master/GeoJSON) renamed. Slab2 and PB2002 are worldwide, so the copies made for Japan serve every place.

1. `fetch_sources.py DATA`
2. `prepare.py DATA SLAB2`
3. `prepare_layers.py DATA SLAB2 PB2002`
4. `fetch_events.py DATA`
5. `prepare_events.py DATA`
6. `prepare_cards.py DATA`

`prepare_events.py` prints how long the slip lasts in each fault model. Set `RUPTURE_END` above the longest.

**Done when** the earthquakes, volcanoes and eruptions match the survey, and a second run of the four prepare scripts leaves `git status` unchanged. The two fetch scripts write a new retrieval time, so they do change it. The survey counts every fault model, and the page leaves out those without a patch file.

### 4. Check the data against its source

Compare what the page draws with something the scripts did not use:

- ShakeMap grids against the coastline, so that none is upside down.
- The highest ShakeMap value on land against the published maximum, in both directions.
- Fault diagrams against the USGS nodal planes, if the tensor code changed.
- Earthquakes below 70 km against the plate tops, as a share within 50 km.
- Packed places against the packed longitude, latitude, depth and magnitude.

The results for Japan and Indonesia are in their notes. A new place should come close to them.

**Done when** each check is a row with a result in the new note.

### 5. Write the chapters

One idea for each chapter, in this order: the whole block, the plate, a cut square to the trench, the volcanoes above it, the featured earthquake, then what is odd about the place. Calculate every number in the text from the loaded data, so a rebuild cannot leave it wrong. A few numbers in the map notes of `index.html` are typed in, so check those by hand.

**Done when** the text of every chapter and every volcano card has been printed and read in full. On the Japan map that reading found errors that no test had caught.

### 6. Check the page

- Each chapter at 1440 by 900, with nothing to scroll in `#chapter` or `#panel`, then 320, 390, 768 and 1024 pixels.
- Selection by mouse, tap, keyboard and list, from 3D, the section and the map.
- Leaving a chapter while it plays.
- Reduced motion, and a still map that has stopped drawing.
- Frame time while the years play, against the live Japan page on the same computer.

Python's web server can send `.mjs` files as plain text on Windows, and then no module loads. This one does not. Run it in the root of the repository:

```sh
python -c "import http.server as h; h.SimpleHTTPRequestHandler.extensions_map['.mjs'] = 'text/javascript'; h.test(h.SimpleHTTPRequestHandler, port=8169, bind='127.0.0.1')"
```

**Done when** the repository checks in `AGENTS.md` and `node --test tests/*.test.mjs` pass and the console is clean.

### 7. Add it to the site

A new map also changes `3d/index.html`, `projects/index.html`, `sitemap.xml`, `README.md` and `tests/portfolio-links.test.mjs`. It needs a card image of 1440 by 904 pixels with WebP copies 480 and 960 pixels wide, and a dated note in `docs/` with decisions, checks, data traps and rebuild steps.

## Traps in the sources

**USGS catalog**

- Exactly 10, 33 or 35 km is usually a default depth, not a measurement. Say so on the card.
- Leave out records that are not reviewed. One query returned a magnitude 3.4 despite the limit.
- Older rows have `?` where an accented letter was. `prepare_cards.py` repairs what newer rows spell in full. The Japan copy also has a list made by hand.
- Famous earthquakes have a title where the place should be.

**ShakeMap and PAGER**

- The packed grid and the published maximum disagree both ways. The grid was at most 1.5 lower in Japan and 1.9 in Indonesia. For two Indonesian earthquakes it was more than 1 higher, and `prepare_events.py` then uses the grid.
- PAGER can rest on an older ShakeMap than the one shown.
- PAGER counts people in each level of shaking. It does not count victims.

**Fault models**

- Read the patches. The `maximum-slip` field of older models holds something else.
- The model can start far from the catalog depth. Say so when the gap is 8 km or more.
- A fault product can lack the patch file. The survey script lists that for the largest eight.

**Slab2**

- It was built partly from the same earthquakes, so a good fit is not independent proof.
- It ends near the trench. The ocean side of a plate is a sketch and is hatched on the map.
- Its names come from places. Take plate names from USGS event summaries and Bird (2003).
- It has an uncertainty for every point, and the maps do not show it yet.

**Smithsonian volcano list**

- A blank end date does not mean still erupting. Only `>` on the end year does.
- Where only a month or year is known, the list gives its midpoint and an uncertainty in days.
- The list may use the name of an old caldera. Show the familiar name first.
- Link to the Smithsonian page and copy no photos. The site refuses automated reads.

**Tsunami**

- USGS publishes no wave model. `prepare_tsunami.py` in the Japan folder makes one from the fault slip, with the 2011 event, start time and buoys written in. The Indonesia page has no code to show a wave, so that part also comes from Japan.
- A wave goes on the page only when it matches deep-ocean buoys, with the comparison beside it. Without buoys, name the tsunami in the text and leave it out.

**Flat grid**

- The block scales longitude at one latitude. That is about 2% off at the edges of Indonesia, 12% in Japan and 15% in Kamchatka. Say how much in the map notes. A real map projection would remove the error, but the relief and plate grids then have to be reprojected in the prepare scripts. Whether 15% is acceptable is the owner's decision.

**Longitude 180**

- The prepare scripts turn longitudes above 180 into negative ones, and USGS returns them that way. A window across the line, as Tonga needs, stops `prepare.py`. Before Tonga, make all the prepare scripts count from 0 to 360 and check the page, too.

## What the pages say

- US units first, metric beside.
- No casualty figures.
- No suggestion that earthquakes cause eruptions. They share a timeline and nothing more.
- A model is called a model, with its limit next to it.
- Smoke, glow and other symbols follow the timeline. Nothing moves while it stands still.

## Places

Counts for 2000 through 2025, from the survey on December 22, 2026.

| Place | Window: W, E, S, N | Magnitude 4.5+ | 70 km or deeper | 300 km or deeper | Deepest, km | Magnitude 7+ | Fault models | Volcanoes | Eruptions |
|---|---|---|---|---|---|---|---|---|---|
| Japan (built) | 128, 147, 29, 46 | 12,311 | 1,424 | 350 | 645 | 27 | 13 | 98 | 64 at 16 |
| Eastern Indonesia (built) | 117, 134, -12, 7 | 16,113 | 6,298 | 863 | 676 | 36 | 14 | 50 | 73 at 19 |
| Kamchatka and the Sea of Okhotsk | 144, 166, 45, 58 | 6,302 | 1,144 | 148 | 656 | 18 | 12 | 92 | 93 at 22 |
| Tonga, Fiji and Samoa | 176, 192, -26, -13 | 15,138 | 7,890 | 5,814 | 701 | 20 | 8 | 32 | 29 at 10 |
| Chile | -77, -62, -39, -17 | 8,486 | 3,566 | 117 | 627 | 16 | 11 | 70 | 27 at 5 |
| Central America and southern Mexico | -106, -82, 7, 21 | 5,195 | 1,001 | 0 | 284 | 18 | 16 | 77 | 126 at 18 |
| New Britain and the Solomon Islands | 145, 163, -12, -2 | 11,560 | 2,878 | 147 | 632 | 29 | 22 | 42 | 64 at 9 |
| Vanuatu | 162, 174, -24, -10 | 10,982 | 2,491 | 116 | 677 | 42 | 18 | 15 | 33 at 7 |
| Philippines | 117, 129, 4, 20 | 8,233 | 2,234 | 211 | 678 | 16 | 8 | 22 | 40 at 5 |
| Western Indonesia | 93, 117, -12, 7 | 9,009 | 978 | 91 | 651 | 24 | 17 | 53 | 113 at 21 |
| Peru and Ecuador | -82, -68, -16, 2 | 2,720 | 969 | 51 | 648 | 18 | 9 | 32 | 37 at 7 |
| Alaska Peninsula | -168, -146, 51, 64 | 1,368 | 222 | 0 | 221 | 9 | 9 | 44 | 22 at 6 |
| New Zealand | 165, 180, -48, -34 | 2,090 | 597 | 18 | 584 | 6 | 4 | 16 | 13 at 4 |
| Hindu Kush and Pamir | 66, 78, 33, 41 | 2,712 | 1,189 | 2 | 401 | 4 | 4 | 0 | 0 at 0 |

- **Kamchatka** has the magnitude 8.8 earthquake of July 29, 2025, one of 8.3 at 598 km in 2013 and 22 volcanoes that erupted. The 2013 fault model has no patch file. On December 22, 2026, all six scripts ran for this window with only `region.mjs` and the `W,E,S,N=` line changed. The 2025 fault model slips for 259 seconds, so the clock and its slider need new ends. The page itself was not tried.
- **Tonga** has the most deep earthquakes by far, more than 16 times as many as Japan at 300 km or deeper, and the 2022 eruption of Hunga Tonga-Hunga Ha'apai. Its window crosses longitude 180.
- **Chile** has three large earthquakes with fault models and buoy records, in 2010, 2014 and 2015, and one plate that is easy to explain.

Deep-ocean buoys switch to fast sampling during a tsunami. Such records exist for the days of 2025 Kamchatka (seven of seven stations checked), 2010 Maule, 2014 Iquique, 2015 Illapel, 2009 Samoa and 2021 Chignik. No wave has been modeled for any of them.

Hawaii, Iceland, Cascadia and southern Italy do not fit this design. At magnitude 4.5 they have between 72 and 630 earthquakes, and only Italy has any below 70 km. They would need a local catalog of small earthquakes.

## Shared code

Japan and Indonesia have separate copies of the drawing code. A third copy means every fix is made three times. Decide before the third map whether `map.mjs`, `scene.mjs`, `shaders.mjs` and `map.css` move to one folder that every place loads.

## Ideas to try

- **A real map projection,** so that distances are right across the whole block. It helps Japan now and every place farther from the equator.
- **Plate uncertainty in the section.** A band around the plate top from the Slab2 uncertainty grids. For the Pacific plate from Japan to Kamchatka the median is 14 to 20 km, depending on depth.
- **Seismic waves through the block.** P and S fronts spreading from the selected earthquake, with travel times from a standard Earth model. [Earthquake 3D Monitor](https://github.com/tanuu5/earthquake-monitor-3d) shows how clear this can be with constant speeds.
- **A link to the exact view.** The address now keeps only the chapter. It could keep the earthquake, camera, cut and period.
- **A cut drawn on the map.** Two clicks in place of two sliders, as in Earthquake 3D Monitor and [Seismic Explorer](https://seismic-explorer.concord.org/).
- **Better depths.** The [ISC-EHB](https://www.isc.ac.uk/isc-ehb/) catalog grades its depths and could replace many default ones through 2021. It is not complete by magnitude, so it can only add to the USGS catalog. Check its terms first.
- **A list of sources with checksums.** Address, date, size and SHA-256 for each download, as [Minnesota Subsurface Explorer](https://github.com/iamrickee/subsurface-explorer) does.

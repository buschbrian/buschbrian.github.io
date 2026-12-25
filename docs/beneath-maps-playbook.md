# Playbook for the Beneath maps

How to make another 3D map of the earthquakes, plates and volcanoes under a place, using what was learned on [Beneath Japan](/projects/beneath-japan/), [Beneath Eastern Indonesia](/projects/beneath-eastern-indonesia/), [Beneath the Solomon Sea](/projects/beneath-solomon-sea/), [Beneath Tonga](/projects/beneath-tonga/) and [Beneath Alaska](/projects/beneath-alaska/). The numbers and decisions behind them are in their own notes: [Japan, USGS layers](beneath-japan-usgs-2026-12-22.md), [Japan, volcanoes and cards](beneath-japan-volcanoes-2026-12-22.md), [Eastern Indonesia](beneath-eastern-indonesia-2026-12-22.md), [the Solomon Sea](beneath-solomon-sea-2026-12-22.md), [Tonga](beneath-tonga-2026-12-22.md) and [Alaska](beneath-alaska-2026-12-22.md).

## Steps

### 1. Survey the place

```sh
python scripts/survey-place.py WEST EAST SOUTH NORTH SLAB2_DIR
```

It counts earthquakes, default depths, fault models, volcanoes, eruptions and Slab2 plates from the public catalogs. For Japan and Indonesia it gives the numbers that are on their pages.

A place fits this design when it has at least one Slab2 plate, earthquakes well below 70 km and a large earthquake with a fault model. Without a plate at depth the block is mostly empty, so the place needs a different catalog and a different story. See [Places](#places).

Look for a Slab2 supplement as well: a file such as `sol_slab2_sup_02.23.18.csv` next to the depth grid means that the plate turns past vertical there, and step 3 then needs one more script. Four places in Slab2 have one: the Solomon Islands, Kermadec with Tonga, Izu-Bonin and the Mariana Islands. The one for Kermadec runs only from 30° to 43° S, so the Tonga map does without it.

Keep the output. Steps 2 and 3 need its arcs, plates and counts.

**Done when** the owner has picked the place, the window and the one earthquake that gets its own chapter, and has said whether a tsunami model is wanted.

### 2. Start the page folder

Work in a Git worktree on a new branch, and keep downloads in a folder outside the repository. Copy `region.mjs`, `story.mjs` and `index.html` from the finished map that is most like the new place. The code that draws the map is in `assets/js/beneath/` and the scripts that build the data are in `scripts/beneath/`. Neither is copied.

| File | What it holds |
|---|---|
| `region.mjs` | Everything that belongs to the place: window, floor, plates and their colors, volcanic arcs, second names of volcanoes, named earthquakes, the featured earthquake and its period, camera sizes and labels |
| `story.mjs` | The chapters and the numbers in them |
| `index.html` | Title, description, addresses in the head, headings, period buttons, credits and map notes |

Everything after `export default` in `region.mjs` has to stay plain JSON, because Python reads it too. A few of its fields need care:

- `floor` goes below the deepest plate, or `prepare.py` stops.
- `terrain` and `texture` keep the shape of the window in kilometers, which gets narrower away from the equator. Both finished maps have one terrain cell for about 2.3 km.
- `ocean` lists the Bird (2003) plates that feed the slab, for the hatched sketch on the ocean side.
- `view.out` is a cut so far out that it misses the block. The other sizes in `view` are camera distances.
- `slip.shown` is the last second on the slider and `slip.end` has to be longer than the slip in every fault model. `prepare_events.py` prints that.
- `solid` names a slab that turns past vertical. Leave it out for the others.
- `window` counts on past 180 where it crosses that line, so 185 is 175° W. The labels in `view` count the same way.
- `townNames` is optional. It gives a town in full when no row of the catalog does.
- A thin piece of a plate at the edge of the window can stay out of `plates`, with a sentence in the map notes.

These are optional, and Alaska uses all of them. Without them a map works as the first ones do:

- `projection` set to `laea` draws the map in an equal-area projection around the middle of the window. Use it far from the equator. See [Flat grid](#traps-in-the-sources).
- `least` is the smallest magnitude, 4.5 if it is left out. Go lower only where a local network makes the catalog nearly complete, and say in the map notes where it is not. The magnitude buttons in `index.html` have to match.
- `breaks` and `ramp` set the depth classes and colors in km, for a place whose earthquakes are all shallow or all deep.
- `history` lists USGS ids of great earthquakes from before 2000, in order of date. They are in no count and show only while selected. Where the ShakeMap has a rupture area, the page can draw it.
- `faults` is the path of a fault shapefile inside the `faults` folder of DATA. Each survey has its own classes, so read them and change the filter in `prepare_layers.py`.

A chapter in `story.mjs` can also have its own `labels`, for a place that only that chapter talks about.

**Done when** a search of the new folder, ignoring case, finds no name, id or window from the place it was copied from.

### 3. Build the data

The scripts need numpy, scipy, pillow and contourpy. DATA is the outside folder and SLAB2 the unpacked [Slab2 release](https://www.sciencebase.gov/catalog/item/5aa1b00ee4b0b1c392e86467). PB2002 holds `boundaries.json` and `plates.json`, which are `PB2002_boundaries.json` and `PB2002_plates.json` from [fraxen/tectonicplates](https://github.com/fraxen/tectonicplates/tree/master/GeoJSON) renamed. Slab2 and PB2002 are worldwide, so the copies made for Japan serve every place.

Run these from the root of the repository. PLACE is the page folder, such as `projects/beneath-solomon-sea`.

1. `python scripts/beneath/fetch_sources.py PLACE DATA`
2. `python scripts/beneath/prepare.py PLACE DATA SLAB2`
3. `python scripts/beneath/prepare_layers.py PLACE DATA SLAB2 PB2002`
4. `python scripts/beneath/prepare_solid.py PLACE DATA SLAB2`, only for a place with `solid`
5. `python scripts/beneath/fetch_events.py PLACE DATA`
6. `python scripts/beneath/prepare_events.py PLACE DATA`
7. `python scripts/beneath/prepare_cards.py PLACE DATA`

`prepare_events.py` prints how long the slip lasts in each fault model. Set `slip.end` above the longest.

**Done when** the earthquakes, volcanoes and eruptions match the survey, and a second run of the prepare scripts leaves `git status` unchanged. The two fetch scripts write a new retrieval time, so they do change it. The survey counts every fault model, and the page leaves out those without a patch file.

### 4. Check the data against its source

Compare what the page draws with something the scripts did not use:

- ShakeMap grids against the coastline, so that none is upside down. Where the land is only small islands this test is weak. Then compare the strongest shaking with the epicenter, as read and flipped.
- The highest ShakeMap value on land against the published maximum, in both directions.
- Fault diagrams against the USGS nodal planes, if the tensor code changed.
- Earthquakes below 70 km against the plate tops, as a share within 50 km. In a thick, old plate the deep ones can be inside it and far from its top, so count those inside the plate as drawn, too.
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

### 7. Make the video

`scripts/beneath/film.mjs` plays a film of the page one frame at a time, and `scripts/beneath/films/<slug>.mjs` holds the camera keys, captions and moments of each place. The page itself is not changed. Numbers in the captions come from the loaded data, as in the chapters.

1. Open the page at 1600 by 900 with reduced motion off, and wait until it stands still.
2. Run `window.film = await (await import("/scripts/beneath/film.mjs")).openFilm("<slug>")` in the page.
3. For a place with its own `ramp`, give the film `depths`, or the depth key is wrong. Ask for a ShakeMap when the film starts, or its first frames come without it.
4. `film.skip(seconds)` jumps ahead. Look at one frame of every scene first and correct the keys.
5. Reload, then repeat `film.step()` and a screenshot `film.frames` times. A film of 46 seconds has 1,380 frames and takes about 2 GB as PNG files. Recording took about 10 minutes for each film. The browser can close on the way, so move the frames out in small batches. `film.skip()` goes back to where it stopped.
6. Put them together:

```sh
ffmpeg -framerate 30 -i %04d.png -c:v libx264 -preset veryslow -tune animation -crf 28 -pix_fmt yuv420p -movflags +faststart -an <slug>-overview.mp4
```

Copy the videos page of the Solomon Sea, with a poster of 1600 by 900 pixels.

**Done when** the finished file has been checked by eye at every scene and its length, size and frame count are in the note.

### 8. Add it to the site

A new map gets a card and a box on the map in `projects/beneath/index.html`, and a link in the header menu of every Beneath map and the plate globe. Add the place to `scripts/beneath/locator.py`, run it again, make the WebP copies and correct the count of earthquakes on the page. The map also changes the Beneath card in `3d/index.html`, and `projects/index.html`, `sitemap.xml`, `README.md` and `tests/portfolio-links.test.mjs`. It needs a card image of 1440 by 904 pixels with WebP copies 480 and 960 pixels wide, and a dated note in `docs/` with decisions, checks, data traps and rebuild steps.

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
- It has an uncertainty for every point. The maps do not draw it. One chapter of the Tonga map gives it as a number, because there it is larger than the gap between the plate and the earthquakes below it.
- A depth grid holds one depth for each place, so it stops where a slab turns past vertical. The rest is in a supplement of separate points, one line for each depth. Without it the Solomon Sea slab would end far above its deepest earthquakes. `prepare_solid.py` joins the two into one surface, by distance along the slab and depth, and fills a box of cells with the distance to it. The page draws the solid and the face of any cut from that box.
- The supplement leaves gaps, such as up to about 50 km below the end of the grid, and has no thickness for close to half of its points. Say in the map notes what was filled in.
- For a slab close to vertical, "above" and "below" mean little. Give the shortest distance in any direction. Do not give the depth of the slab under a volcano where the slab does not pass below it.

**Smithsonian volcano list**

- A blank end date does not mean still erupting. Only `>` on the end year does.
- Where only a month or year is known, the list gives its midpoint and an uncertainty in days.
- The list may use the name of an old caldera. Show the familiar name first.
- Link to the Smithsonian page and copy no photos. The site refuses automated reads.

**Tsunami**

- USGS publishes no wave model. `prepare_tsunami.py` in the Japan folder makes one from the fault slip, with the 2011 event, start time and buoys written in. The Indonesia page has no code to show a wave, so that part also comes from Japan.
- A wave goes on the page only when it matches deep-ocean buoys, with the comparison beside it. Without buoys, name the tsunami in the text and leave it out.

**Flat grid**

- The block scales longitude at one latitude. That is about 1.5% off at the edges of the Solomon Sea map, 2% in Indonesia, 12% in Japan and 15% in Kamchatka. Say how much in the map notes. For Alaska it would have been about 20%, so that map uses a Lambert azimuthal equal-area projection, with an error below 1%. `Frame` in `scripts/beneath/window.py` and `at` and `geo` in `data.mjs` hold the same math. The files then store kilometers of the projection, written as degrees of the flat grid, so the drawing code did not have to change. True north no longer points straight up everywhere, and the fault diagrams are turned to match. `prepare_solid.py` and `prepare_tsunami.py` cannot do this yet.

**Longitude 180**

- USGS returns longitudes on both sides of the line, and the plate polygons are split there. `turner` in `scripts/beneath/window.py` moves every longitude into the numbers of the window, and the page turns them back only to print them. `prepare_solid.py` does not use it yet, so a place that needs both, such as Kermadec, has to add that first.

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
| Tonga, Fiji and Samoa (built) | 176, 192, -26, -13 | 15,138 | 7,890 | 5,814 | 701 | 20 | 8 | 32 | 29 at 10 |
| Chile | -77, -62, -39, -17 | 8,486 | 3,566 | 117 | 627 | 16 | 11 | 70 | 27 at 5 |
| Central America and southern Mexico | -106, -82, 7, 21 | 5,195 | 1,001 | 0 | 284 | 18 | 16 | 77 | 126 at 18 |
| New Britain and the Solomon Islands (built) | 144, 163, -12, -2 | 11,782 | 2,963 | 147 | 632 | 29 | 22 | 45 | 65 at 10 |
| Vanuatu | 162, 174, -24, -10 | 10,982 | 2,491 | 116 | 677 | 42 | 18 | 15 | 33 at 7 |
| Philippines | 117, 129, 4, 20 | 8,233 | 2,234 | 211 | 678 | 16 | 8 | 22 | 40 at 5 |
| Western Indonesia | 93, 117, -12, 7 | 9,009 | 978 | 91 | 651 | 24 | 17 | 53 | 113 at 21 |
| Peru and Ecuador | -82, -68, -16, 2 | 2,720 | 969 | 51 | 648 | 18 | 9 | 32 | 37 at 7 |
| Alaska Peninsula (built, with a larger window and from magnitude 2.5) | -168, -146, 51, 64 | 1,368 | 222 | 0 | 221 | 9 | 9 | 44 | 22 at 6 |
| New Zealand | 165, 180, -48, -34 | 2,090 | 597 | 18 | 584 | 6 | 4 | 16 | 13 at 4 |
| Hindu Kush and Pamir | 66, 78, 33, 41 | 2,712 | 1,189 | 2 | 401 | 4 | 4 | 0 | 0 at 0 |

- **Kamchatka** has the magnitude 8.8 earthquake of July 29, 2025, one of 8.3 at 598 km in 2013 and 22 volcanoes that erupted. The 2013 fault model has no patch file. On December 22, 2026, all six scripts ran for this window with only `region.mjs` and the `W,E,S,N=` line changed. The 2025 fault model slips for 259 seconds, so the clock and its slider need new ends. The page itself was not tried.
- **Chile** has three large earthquakes with fault models and buoy records, in 2010, 2014 and 2015, and one plate that is easy to explain.

Deep-ocean buoys switch to fast sampling during a tsunami. Such records exist for the days of 2025 Kamchatka (seven of seven stations checked), 2010 Maule, 2014 Iquique, 2015 Illapel, 2009 Samoa and 2021 Chignik. No wave has been modeled for any of them.

Hawaii, Iceland, Cascadia and southern Italy do not fit this design. At magnitude 4.5 they have between 72 and 630 earthquakes, and only Italy has any below 70 km. They would need a local catalog of small earthquakes.

## Shared code

Indonesia, the Solomon Sea, Tonga and Alaska load the same code from `assets/js/beneath/`. A change there reaches all four pages, so compare the other maps before and after with the same screenshots. Japan still has its own copy, because the tsunami is written into it. To move it over, the tsunami layer would first have to become an optional part of the shared code, as `solid` is.

## Ideas to try

- **The map projection for Japan.** The shared code has one now, and Japan would gain the most from it. It first has to move to the shared code.
- **Plate uncertainty in the section.** A band around the plate top from the Slab2 uncertainty grids. For the Pacific plate from Japan to Kamchatka the median is 14 to 20 km, depending on depth.
- **Seismic waves through the block.** P and S fronts spreading from the selected earthquake, with travel times from a standard Earth model. [Earthquake 3D Monitor](https://github.com/tanuu5/earthquake-monitor-3d) shows how clear this can be with constant speeds.
- **A link to the exact view.** The address now keeps only the chapter. It could keep the earthquake, camera, cut and period.
- **A cut drawn on the map.** Two clicks in place of two sliders, as in Earthquake 3D Monitor and [Seismic Explorer](https://seismic-explorer.concord.org/).
- **Better depths.** The [ISC-EHB](https://www.isc.ac.uk/isc-ehb/) catalog grades its depths and could replace many default ones through 2021. It is not complete by magnitude, so it can only add to the USGS catalog. Check its terms first.
- **A list of sources with checksums.** Address, date, size and SHA-256 for each download, as [Minnesota Subsurface Explorer](https://github.com/iamrickee/subsurface-explorer) does.

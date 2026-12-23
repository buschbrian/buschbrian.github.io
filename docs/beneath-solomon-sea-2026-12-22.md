# Beneath the Solomon Sea, December 22, 2026

This note records the decisions and checks behind [Beneath the Solomon Sea](/projects/beneath-solomon-sea/). It is the third map of the series, and the steps are in the [playbook](beneath-maps-playbook.md).

## Decisions

- **Why this area.** In eastern Indonesia the difficulty was several slabs, one of them sinking both ways. Here it is one slab that turns a corner of about a right angle and leans back past vertical. A depth grid cannot hold that, so the drawing code had to learn a new kind of slab.
- **Shared code.** The code of the Indonesia map moved to `assets/js/beneath/` and `scripts/beneath/`, and both pages load it. What belongs to a place is in its `region.mjs` and `story.mjs`. Beneath Japan keeps its own copy, because its tsunami is written into the code.
- **The slab as a solid.** `prepare_solid.py` joins the Slab2 grid with the lines that Slab2 gives for the overturned part, and fills a box of cells of 0.1° by 10 km with the distance to that surface. The page draws the slab and the face of any cut from the same box, so they cannot disagree.
- **Straight distances.** The cards give the shortest distance from an earthquake to the top of the slab. In Indonesia the distance runs straight up or down.
- **One color.** Slab2 calls the slab Solomon Islands. USGS event pages name the Solomon Sea plate in the west and the Australian and Woodlark plates farther east. The map draws one slab and says so in the map notes.
- **Window.** It starts at 144° E and not at 145°, so that Manam is on the map.
- **No tsunami.** The ones in 2000 and 2007 are named in the map notes and not modeled.
- **Video.** `scripts/beneath/film.mjs` plays the page frame by frame. This map and the Indonesia map each have one silent film of 46 seconds, 1,380 frames at 1600 by 900. The files are 8.8 and 9.9 MB.

## Results of the checks

| Check | Result |
|---|---|
| Earthquakes of magnitude 4.5 or more | 11,782 reviewed, 147 of them at 300 km or deeper |
| Earthquakes of magnitude 6 or more | 334, of which 291 have a ShakeMap, 325 have a moment tensor and 22 have a usable fault model |
| Earthquakes below 70 km that are within 50 km of the slab top, in any direction | 88% of 2,963 |
| Earthquakes at 300 km or deeper that are inside the slab as drawn | 139 of 147 |
| Joined surface against the Slab2 points | Median 0.4 km apart, 95% within 1.8 km, at most 33.5 km |
| Part of the surface that is past vertical | 16%. The steepest Slab2 point dips 118.6°, which is 29° past vertical. The joined surface is smoother and leans 27° at most. The page and the film give the Slab2 value |
| Direction of the ShakeMap grids | The coastline fits as read in 133 maps and better upside down in 6. In 156 there is too little coast to tell. That is 295 grids, and 291 of them have shaking that the page shows. See below |
| Highest USGS intensity on land against the packed grid | Median 0.15 lower in the grid, at most 1.2 lower, for `us10002mw0`. In none is the grid more than 1 higher |
| Volcanoes | 45, with 65 eruptions at 10 of them from 2000 through 2025 |
| Second run of the prepare scripts | No file changed |
| Eastern Indonesia before and after the shared code | 28 screenshots, no pixel and no text different |
| Drawing speed while the years play, 1440 by 900 | 58 frames a second on the build computer |

The six ShakeMaps that fit better upside down are `usp000a34b`, `usp000awhd`, `usp000hef3`, `usp000j9ge`, `us10002mhg` and `us1000d8k9`. They have only small islands. In all six the strongest shaking is within 0.03° of the latitude of the epicenter as read, and turning the grid moves it by 0.05° or less, so this test does not settle them either. Over all maps where the two directions differ by more than 0.05°, the strongest shaking is nearer the epicenter as read in 27 and flipped in 1. All of them come in the same formats and are read the same way, so the page shows them as read.

## Data traps

- The lines of the supplement start up to about 50 km below the end of the grid. A smooth surface bridges the gap, which is 2,689 of 32,508 cells of the joined sheet.
- Slab2 has no thickness for about 45% of the points on the lines. Those take the thickness of the nearest part that has one.
- Seven earthquakes at 500 to 549 km near 159° E are at least 146 km from the slab. The map leaves them where they are and has a chapter about them.
- Of the 11,782 depths, 2,735 are exactly 10 km, 1,029 exactly 33 km and 933 exactly 35 km. Most of those are defaults.
- The magnitude type can have an underscore, as in `ms_20`. `prepare.py` cuts it there.
- The fault model of `us70003kyy` has a slip of 28.6 m, which is a lot for its magnitude. The page shows what USGS published.
- For the 2007 earthquake the catalog depth is 24 km and the fault model starts at 10 km.
- Some eruptions have a date known only to the month or year.

## Rebuild

Follow step 3 of the [playbook](beneath-maps-playbook.md#3-build-the-data) with `projects/beneath-solomon-sea` as PLACE, including `prepare_solid.py`.

## Not done

- The browser closed during the last checks. The video pages, the listings with the new card, the header with its new link on a phone and the text height of the chapters at 1440 by 900 after the last edits have not been looked at.
- The Slab2 uncertainty of the overturned part is not shown.
- In both films the last word of the caption in the earthquake scene falls on a second line. The caption box in `film.mjs` is wider now, but the scene was not recorded again because the browser kept closing.
- The home page does not list this map.

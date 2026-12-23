# Beneath Tonga, December 22, 2026

This note records the decisions and checks behind [Beneath Tonga](/projects/beneath-tonga/). It is the fourth map of the series, and the steps are in the [playbook](beneath-maps-playbook.md).

## Decisions

- **Why this area.** Of the 8,444 reviewed earthquakes of magnitude 4.5 or more that began 300 km down or deeper anywhere from 2000 through 2025, 5,814 are in this window. That is 69%.
- **Longitude 180.** The window runs from 176° to 192°, so 185 is 175° W. `scripts/beneath/window.py` moves every source into those numbers, and the page turns them back only to print them.
- **Featured earthquake.** The one of magnitude 8.2 on August 19, 2018, at 600 km. The 2009 Samoa earthquake has its own chapter.
- **No supplement.** The Slab2 supplement for Kermadec covers 30° to 43° S and has no point in this window, so the slab comes from the depth grid alone.
- **Names.** Slab2 calls the slab Kermadec. The map calls it the Pacific plate, as USGS event pages do.
- **No tsunami.** The one in 2009 is named and not modeled.
- **Changes to the shared code.** Longitudes above 180 print as west. The view of a great earthquake moves back far enough to show a deep one. A volcano whose arc is called a group no longer gets the word "arc". `townNames` in `region.mjs` gives a town in full when no row of the catalog does.
- **Video.** One silent film of 46 seconds, 1,380 frames at 1600 by 900. The file is 5.1 MB.

## Results of the checks

| Check | Result |
|---|---|
| Earthquakes, volcanoes and eruptions against the survey | All match: 15,138 of magnitude 4.5 or more, 7,890 at 70 km or deeper, 32 volcanoes, and 29 eruptions at 10 of them. 18 automatic records were left out |
| Packed places against the source files | None of 15,138 differs |
| Earthquakes of magnitude 6 or more | 300, of which 122 have a shaking map, 293 have a moment tensor and 8 have a fault model |
| Earthquakes at 70 km or deeper within 50 km of the slab top | 32% straight up or down, 56% in any direction. See below |
| The same earthquakes inside the slab as drawn | About 91% |
| Direction of the ShakeMap grids | The coastline settles none of 145, because the land is small islands. The strongest shaking is nearer the epicenter as read in 51 and flipped in 6, and 88 do not tell |
| Highest USGS intensity on land against the packed grid | Median 0.27 lower in the grid. The range is 0.5 higher to 3.1 lower, for `us7000e579` |
| Fault patches | All eight models sit at their epicenters |
| Second run of the prepare scripts | No file changed |
| Eastern Indonesia and the Solomon Sea, rebuilt with the changed scripts | No file changed |
| The same two pages before and after the change to the shared code | Ten chapters each, no pixel and no text different |
| Chapter text at 1440 by 900 | Nothing to scroll in any of the ten. The panel scrolls by up to 111 px in some, as on the Solomon Sea map |
| Page at 320, 390, 768 and 1024 pixels | Nothing wider than the screen |
| Drawing speed while the years play, 1440 by 900 | 162 frames a second on the build computer |
| Console | No messages |

The low share within 50 km is real. The plate is old and about 115 km thick here, and the deep earthquakes are in its middle, at a median of 75 km below the top from 300 km down. The page therefore says "inside the plate" and not "near its top".

## Data traps

- 142 of the deep earthquakes are below the plate as drawn, and 106 of those are near 19.3° S. The median gap is 20 km. Slab2 gives its depth there an uncertainty of about 37 km, so the chapter says that the gap may be about the model.
- Of the 15,138 depths, 3,681 are exactly 10 km, 602 exactly 33 km and 884 exactly 35 km. Most of those are defaults.
- An analyst assigned the depth of 107 of the 300 earthquakes of magnitude 6 or more.
- For the 2018 earthquake the catalog depth is 600 km and the fault model starts at 563 km. PAGER counts about 180 people in shaking of V, and the ShakeMap has IV as the strongest on land.
- The fault model of `usp000fu3q` reaches 27° S, past the south edge of the block.
- Only two of the volcanic arcs lie over the slab. The Samoan volcanoes and those of the northeast Lau Basin do not, so their cards give no depth to the plate.

## Rebuild

Follow step 3 of the [playbook](beneath-maps-playbook.md#3-build-the-data) with `projects/beneath-tonga` as PLACE, without `prepare_solid.py`.

## Not done

- `prepare_solid.py` does not use `window.py` yet.
- The Slab2 uncertainty is given as one number and not drawn.
- The home page does not list this map.

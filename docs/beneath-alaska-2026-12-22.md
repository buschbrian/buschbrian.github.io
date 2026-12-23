# Beneath Alaska, December 22, 2026

This note records the decisions and checks behind [Beneath Alaska](/projects/beneath-alaska/). It is the fifth map of the series, and the steps are in the [playbook](beneath-maps-playbook.md).

## Decisions

- **Window.** About 171° W to 141° W and 51° to 65.5° N. It is a rectangle in kilometers, so the corners differ from these. It holds the area that broke in 1964, Anchorage, the Denali Fault and the volcanoes from the eastern Aleutians to the Wrangell Mountains. The western Aleutians are left out.
- **Map projection.** The flat grid of the other maps would be about 20% wrong at the edges here. This map uses a Lambert azimuthal equal-area projection around 58.25° N, 156° W.
- **Earthquakes from magnitude 2.5.** At 4.5 the block has 1,627 earthquakes, too few to show the plate. From 2.5 it has 67,930. The catalog is not complete to that limit in the west and out at sea, and the map notes say so.
- **Depth colors.** The other maps color to 450 km and deeper. Here only 155 earthquakes began at 200 km or deeper, so the classes change at 30, 60, 100 and 150 km.
- **Earthquakes before 2000.** 1938, 1946 and 1964. They show only while selected and are in no count. For 1964 the page draws the rupture area that USGS used for its ShakeMap, after Doser and others (2006). It has no slip values.
- **Faults.** Quaternary faults from Alaska DGGS Miscellaneous Publication 141. Class B features, folds, seismic zones and the megathrust are left out.
- **Featured earthquake.** The one of magnitude 7.9 on the Denali Fault, November 3, 2002.
- **Wrangell volcanoes.** They get no distance to a plate, because Slab2 says little about what lies below them.
- **Names.** Slab2 calls the slab Alaska-Aleutian. The map calls it the Pacific plate and says in the notes that the Yakutat block goes down with it.
- **No tsunami.** Those of 1946, 1964 and 2021 are named and not modeled.
- **Video.** One silent film of 58 seconds, 1,728 frames at 1600 by 900. The file is 11.1 MB.

## Results of the checks

| Check | Result |
|---|---|
| Packed earthquakes against the source files | Location, magnitude and time agree for all 67,930. The largest shift is under 1 m. Depth differs for 44, which the catalog puts above sea level and the map puts at 0 |
| Left out | 352 not reviewed, 1 below the magnitude limit, 15,179 outside the window |
| Projection | Distances off by less than 0.3%, and turning a place there and back gives the same place |
| Earthquakes at 30 km or deeper inside the plate as drawn | 94% of 29,860 |
| Earthquakes of magnitude 6 or more | 43, of which 30 have a shaking map, 42 have a moment tensor and 9 have a fault model |
| Direction of the 33 ShakeMap grids | The coastline fits 16 as read and 1 flipped, and 16 have too little coast. The odd one is the 2002 Denali earthquake, far inland. Its shaking averages 7.8 along the fault as read and 3.4 flipped, so it is the right way up |
| Highest USGS intensity on land against the packed grid | Median 0.21 lower in the grid. The range is 0.4 higher to 0.5 lower |
| Denali Fault against the top of the USGS fault model for 2002 | Within about 3 km. One patch is 8.6 km |
| Volcanoes and eruptions | 52 volcanoes, and 24 eruptions at 8 of them |
| Second run of the prepare scripts | No file changed |
| Eastern Indonesia, the Solomon Sea and Tonga, rebuilt with the changed scripts | No file changed |
| The same three pages before and after the change to the shared code | Ten chapters each, no pixel and no text different |
| Chapter text at 1440 by 900 | Nothing to scroll in any of the eleven. The panel scrolls by up to 71 px in some |
| Page at 320, 390, 768 and 1024 pixels | Nothing wider than the screen |
| Drawing speed while the years play, 1440 by 900 | 129 frames a second on integrated Intel graphics, the same as the Tonga map right after it. The volcano chapter had 56. See below |
| Drawing speed of the Tonga map with the old and the new shared code | 129 and 128 to 129 frames a second |
| Leaving a chapter or the years while they play | The next chapter starts clean |
| Keyboard, volcano cards, Depth ×2, and the shaking of 1938 and 1946 | All work |
| Finished video | 57.6 seconds, 1,728 frames, checked by eye in every scene |
| Console | No messages |

An earlier measurement on the same day gave 36 to 41 frames a second for this map and 32 to 42 for the Tonga map. Why both were slower then is not known. The two maps were alike each time. They were not compared with the live Japan page.

## Data traps

- One record, `us20008ia2`, came back from a query for 2.5 and above with a preferred magnitude of 0.7. `prepare.py` now drops and lists such records.
- Of the 67,930 depths, 5,618 are exactly 10 km, 2,724 exactly 35 km and 311 exactly 33 km.
- An analyst assigned the depth of 12 of the 43 earthquakes of magnitude 6 or more.
- For `ak021d1u1nos` the published intensity is 6.0 and the grid reaches 7.0. The page uses the grid.
- Sources differ on how far the pipeline crossing moved in 2002. A USGS fact sheet gives 14 ft (4.3 m) and a later study almost 20 ft (6 m). A USGS report on the ground there has 18 ft (5.5 m). The chapter gives the range.
- The model for 2002 has up to 15 m of slip at depth. Geologists measured about 9 m at the surface.
- The ShakeMap rupture for 1964 is a MultiPolygon with several rings in one part.
- A cut through Cook Inlet at a right angle to the volcanoes (125°) made the earthquakes look as if they were outside the plate. At 110° through 60.2° N, 152° W, 99% of those near the cut are inside it.

## Rebuild

Follow step 3 of the [playbook](beneath-maps-playbook.md#3-build-the-data) with `projects/beneath-alaska` as PLACE, without `prepare_solid.py`. First unpack the shapefiles of [DGGS MP 141](https://doi.org/10.14509/23944) into `faults/mp141` in DATA.

## Not done

- `prepare_solid.py` does not know the projection.
- The Yakutat block is not drawn apart from the Pacific plate.
- The home page does not list this map.

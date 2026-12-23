# The Grand Wash flood, December 23, 2026

The [Grand Wash review and prompts](grand-wash-review.md) cover the next solver tests, weather checks and visual comparisons.

This note records the decisions and checks behind [the 3D scene](/projects/grand-wash-flood/). To work on it, start with `projects/grand-wash-flood/pipeline/README.md`.

## Update, December 23, 2026: the whole trail and corrected water

Later the same day the scene gained a view of the whole trail, with its own 1 m model. [The trail flood note](grand-wash-trail-flood.md) has the details. It also found that the 1 m runs behind the trailhead and canyon views had let about a quarter to a third of their water out at the edge of the map, so the water in those views was replaced. The rain factor of 0.5 is unchanged. The text below is left as it was written. These statements in it are replaced:

| Below | Now |
|---|---|
| "Half the radar rain": the parking area stays dry | It is mostly dry at 12:35. In the model a thin sheet crosses part of it from about 12:47 to 1:16, over at most 39 percent of the lot, at 1:08 |
| "Half the radar rain": at 0.65 up to 0.07 m reaches the parking area | That comparison used runs that lost water. It has not been run again, and a factor lower than 0.5 may now fit better |
| "Truck depth": 1.0 m at 12:35 | 1.2 m, which fits the video less well |
| "What the run gives": water arrives at the highway about 12:16 | That is the 6 m model. In the trail's 1 m model the main rise passes the last cut above the highway about 12:34, and water is on the highway from 12:38 |
| "What the run gives": the trucks, 0.8 m at 12:30, 1.05 m at 12:45, 1.35 m at 1:07 | 0.9 m, 1.2 m and 1.6 m |
| "What the run gives": the parking area is dry | See the first row |

The rain factor was chosen partly from the trailhead runs that lost water. No run with a lower factor has been made since. The public data is still `v2`, without these changes, until `v3` is uploaded.

## Decisions

- **Half the radar rain.** The flood uses run `a50`: radar rain times 0.5, 3 mm an hour soaking in, roughness 0.035. Hikers' videos show the parking area dry while trucks on the road below stand in water and a waterfall comes off the cliff. The highway was reported impassable by 12:30 p.m. At 0.75 the parking area flooded, so that run was dropped. At 0.65 up to 0.07 m reaches the parking area, so the videos do not rule it out. The run is a scenario that fits the clues, not a calibration.
- **Two sizes of model.** A 6 m model of the whole drainage feeds 1 m models at the trailhead and in the canyon. The 6 m cells blend the parking area with the wash beside it, which caused part of the early flooding there.
- **The solver changes the answer.** The 6 m model can run with or without smoothing of the flow between cells. Without it, water sloshes in the steepest one-cell channels, so the 1 m models take in its flow averaged over 10 minutes. With it, the same rain gives about half the peak at the highway (47 cubic meters a second, not 90), and the flow there passes 15 at 1:00 p.m., not 12:33. The scene uses the run without smoothing, because smoothing chokes the passages that are one cell wide on the 6 m grid. Its earlier flood at the highway is also closer to the report of 12:30. This is the weakest part of the flood and the first thing to improve. Add `smooth` to `flood_basin.py` to compare.
- **The video camera.** Angles in one video's frames put it beside the Cassidy Arch trail, near 480656 to 480692 E, 4235060 to 4235115 N (EPSG:26912), 400 to 500 m from the parking area. The first trailhead view starts there.
- **The trucks.** From that spot, only one stretch of road has a sheer wall 33 m behind it and 8 to 11 m up. It is near 481035 E, 4235156 N. The kinds of vehicle and their exact places are by eye.
- **The vehicles.** They are open models of made-up makes, scaled to the length of a usual vehicle of each kind. Paint colors, mud, rain and the covers on the two pickup beds in the water are drawn in. The author pages on Sketchfab state the licenses; the files came from public GitHub projects that share them, because Sketchfab asks for a sign-in to download.
- **Videos are reference only.** No footage or frame is in the scene, the repository or the storage. The two main ones are [the trailhead](https://www.youtube.com/watch?v=vegPOVoeij8) and [inside the wash](https://www.youtube.com/watch?v=AvQbhAm3W44). Neither has a clock time.
- **Wet walls.** Wet sandstone in these canyons turns nearly black, in streaks. `rock.js` works out how wet the walls are from the scene's rain record. The rates of wetting and drying are by eye.
- **Haze.** Radar gives only 1 to 4 mm an hour at the trailhead around 12:35, but the video shows thick haze. The scene follows the video and holds the haze for 40 minutes after rain.
- **The end of the storm.** The radar data stops at 1:56 p.m. and the time bar runs to 2:19, so the cloud holds still for the last 23 minutes.
- **Truck depth.** The trucks look shallower in the video than the model's 1.0 m at 12:35. The scene keeps the model's depth.
- **Radar cannot see the lowest rain.** The Cedar City beam passes about 4 km above sea level here. The rain under the cloud, the cloud base and the small billows are drawn in.
- **Data in Cloudflare R2.** The site is over the 1 GB that GitHub states for Pages, so the page loads its 66 MB from the public bucket that Grosvenor Arch and The Subway use. The source data and model results are in a private bucket.
- **three.js.** The scene uses the copy in `projects/30-day-map-challenge-explorer/three/`. Its plants were copied from the mule deer scene, most recently on December 23, and changed for this light and place, so they are separate files.

## What the run gives

| Place | Result |
|---|---|
| Highway | Water arrives about 12:16 p.m. and passes 15 cubic meters a second by 12:33 |
| Parked trucks | About 0.8 m deep at 12:30, 1.05 m at 12:45 and 1.35 m at the 1:07 peak |
| Parking area | Dry. Its road entrance gets 0.4 to 0.6 m at 1:07 |

## Sources

| Data | Source and license |
|---|---|
| Cloud tops, lightning | NOAA GOES-17, public domain |
| Rain and hail aloft | NOAA NEXRAD, Cedar City (KICX), public domain |
| Rain for the flood | NOAA MRMS, public domain |
| Ground, lidar, aerial photos | USGS 3DEP and The National Map, public domain |
| Balloon sounding | Grand Junction, from the Iowa Environmental Mesonet |
| Canyon photos | [Capitol Reef NP01](https://commons.wikimedia.org/wiki/File:Capitol_Reef_NP01.jpg) and [NP11](https://commons.wikimedia.org/wiki/File:Capitol_Reef_NP11.jpg) by Nikater, public domain |
| Rock layers and dip | USGS Professional Paper 363, plate 1, and the National Park Service geology report of 2006. The heights of the contacts are estimates from the lidar |
| Road surface | [National Park Service](https://web.archive.org/web/20220607172926/https://www.nps.gov/care/planyourvisit/scenicdrive.htm), archived June 7, 2022, which calls it a dirt spur road |
| Road and trail lines | OpenStreetMap contributors, ODbL |
| Close-up rock and ground textures | Poly Haven, CC0. The scans are named in `pack_rock_scans.py` and `pack_ground_scans.py` |
| Pickup, SUV, wagon and hatchback | [Generic passenger car pack](https://sketchfab.com/3d-models/generic-passenger-car-pack-20f9af9b8a404d5cb022ac6fe87f21f5) by Comrade1280, CC BY 4.0. Rescaled, simplified and repainted |
| Small SUV | [MMC Generic Small SUV Car](https://sketchfab.com/3d-models/mmc-generic-small-suv-car-5db696c6ed5d4bdc87905c1040fa072a) by MMC Works, CC BY 4.0. Interior and hidden parts removed, repainted |
| Van | [Shvan '92 - Low poly model](https://sketchfab.com/3d-models/shvan-92-low-poly-model-09d718c9cf72401b8534d265a06a803f) by Daniel Zhabotinsky, CC BY 4.0. Badges, plates and interior removed, repainted |

## Results of the checks

- **Fresh copy on Windows.** The tracked files alone, in a new folder with a space in its name, pulled all 1.4 GB and built the page data again. All 37 files matched their checksums.
- **Fresh copy on Linux (WSL).** With Python 3.13, 36 of the 37 files matched. The other file is a PNG that Linux compressed differently; its pixels are identical. The working files were copied over for this test, so `bucket.py pull` from the private bucket has not run on Linux.
- **The flood.** The drainage model and both 1 m models ran again and gave the same numbers as the published run.
- **The first version of the page.** All three views opened from the public bucket at 320, 768, 1024 and 1440 pixels, with no console errors. The keyboard works the controls. If a view fails to load, the page says so and it can be selected again.
- **Speed of the first version.** The first trailhead view ran at about 17 frames a second on a laptop's built-in Intel graphics, at reduced resolution.
- **Speed after the changes.** On a MacBook Pro with an M6 chip at 1440 by 900, every view ran at 55 to 60 frames a second. The time to draw one frame, first version against new version, was 19.8 and 20.3 ms at the trailhead, 21.2 and 20.0 ms in the canyon and 8.6 and 9.7 ms for the storm. The new version was not tested on Intel graphics or on a real phone.
- **Not rerun.** `dem.py`, `basin.py`, `rain_ext.py`, `points.py`, `wide_fetch.py`, `storm_fetch.py`, `camfit_search.py` and `camfit_second.py`. Their results are in storage.

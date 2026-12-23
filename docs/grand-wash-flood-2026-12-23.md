# The Grand Wash flood, December 23, 2026

This note records the decisions and checks behind [the 3D scene](/projects/grand-wash-flood/). To work on it, start with `projects/grand-wash-flood/pipeline/README.md`.

## Decisions

- **Half the radar rain.** The flood uses run `a50`: radar rain times 0.5, 3 mm an hour soaking in, roughness 0.035. Hikers' videos show the parking area dry while trucks on the road below stand in water and a waterfall comes off the cliff. The highway was reported impassable by 12:30 p.m. At 0.75 the parking area flooded, so that run was dropped. At 0.65 up to 0.07 m reaches the parking area, so the videos do not rule it out. The run is a scenario that fits the clues, not a calibration.
- **Two sizes of model.** A 6 m model of the whole drainage feeds 1 m models at the trailhead and in the canyon. The 6 m cells blend the parking area with the wash beside it, which caused part of the early flooding there.
- **The video camera.** Angles in one video's frames put it beside the Cassidy Arch trail, near 480656 to 480692 E, 4235060 to 4235115 N (EPSG:26912), 400 to 500 m from the parking area. The first trailhead view starts there.
- **The trucks.** From that spot, only one stretch of road has a sheer wall 33 m behind it and 8 to 11 m up. It is near 481035 E, 4235156 N. The kinds of vehicle and their exact places are by eye.
- **Videos are reference only.** No footage or frame is in the scene, the repository or the storage. The two main ones are [the trailhead](https://www.youtube.com/watch?v=vegPOVoeij8) and [inside the wash](https://www.youtube.com/watch?v=AvQbhAm3W44). Neither has a clock time.
- **Radar cannot see the lowest rain.** The Cedar City beam passes about 4 km above sea level here. The rain under the cloud, the cloud base and the small billows are drawn in.
- **Data in Cloudflare R2.** The site is over the 1 GB that GitHub states for Pages, so the page loads its 61 MB from the public bucket that Grosvenor Arch and The Subway use. The source data and model results are in a private bucket.
- **three.js.** The scene uses the copy in `projects/30-day-map-challenge-explorer/three/`. Its plants began as a copy of the mule deer scene's and have changed since, so they are separate files.

## What the run gives

| Place | Result |
|---|---|
| Highway | Water arrives about 12:16 p.m. and passes 15 cubic meters a second by 12:33 |
| Parked trucks | About 0.8 m deep at 12:30, 1.07 m at 12:45 and 1.35 m at the 1:06 peak |
| Parking area | Dry. Its road entrance gets 0.3 to 0.6 m at 1:06 |

## Sources

| Data | Source and license |
|---|---|
| Cloud tops, lightning | NOAA GOES-17, public domain |
| Rain and hail aloft | NOAA NEXRAD, Cedar City (KICX), public domain |
| Rain for the flood | NOAA MRMS, public domain |
| Ground, lidar, aerial photos | USGS 3DEP and The National Map, public domain |
| Balloon sounding | Grand Junction, from the Iowa Environmental Mesonet |
| Canyon photos | [Capitol Reef NP01](https://commons.wikimedia.org/wiki/File:Capitol_Reef_NP01.jpg) and [NP11](https://commons.wikimedia.org/wiki/File:Capitol_Reef_NP11.jpg) by Nikater, public domain |
| Trailhead rock photos | Four by bobistraveling on Wikimedia Commons, CC BY 2.0, cropped, evened out in light, recolored and tiled. Linked on the page |
| Road and trail lines | OpenStreetMap contributors, ODbL |
| Close-up rock textures | Poly Haven, CC0 |

## Results of the checks

CHECKS

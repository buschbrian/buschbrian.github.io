# South for the winter, December 22, 2026

This note records the decisions and checks behind [the 3D scene](/projects/mule-deer-migration/), [the note](/notes/south-for-the-winter/), the print and the film.

## Decisions

- **Start from the 2024 map.** That map was a tilted view. Six corners of Utah tie it to the ground, with a largest miss of 0.49 pixels. The scene opens from the camera that drew it, 864 km up.
- **Life-size deer, small figures on the map.** At the four stops the deer are at true size. On the wide map each trip under way is a small figure, about a thousand times life size, with a soft light under it. It was a point of light until December 23. `herd.js` builds the figures from the same body and walk as the life-size deer. They walk while their trip moves and graze where it slows. Their steps are for show, because the map plays more than two days each second.
- **Track brightness.** Walked paths were all equally bright, and the busy ones ran together. Now a path is brighter where more trips of that season pass within about 600 meters, on a log scale, and only the last few days of each trip shine. A small arch marks each open crossing.
- **One model, built in code.** `body.js` makes the body and 150,000 hairs. `body.js` also holds the skeleton, `gait.js` the walk and `deer.js` the shading. The coat comes from Brian's photo of a doe. The scene and the note use the same model. In December the coat was reworked: hair grows in locks that share a tone, the head, neck, ears and legs were corrected against the photo, and undersides are darker because the sun sits behind the camera. A generated picture was used as a guide by eye; no generated image is in the page. On December 23 the body was shaped again, with shoulder blades, a lower back, a jaw and 14 muscles that swell and slide under the skin as the legs work. The face got real lids and a wider skull. The coat is meant to look wild: locks part and stick up, worn places show paler underfur, the legs are dusty and one ear has a nick. The four deer share the worn places and marks.
- **Four deer, one trip.** Only the near deer follows a tracked trip. Three more are drawn in behind it, one of them young and one grazing. They use the same hairs, fewer of each, and logs, shrubs and stones that would lie across their path are left out. They add about 10 to 14 percent to each frame, and planning their paths adds about 1.4 seconds to opening, on the same laptop.
- **Plants, built in code.** `twigs.js` draws sprays of juniper, pine, sagebrush, rabbitbrush and grass, and `plants.js` hangs them on grown branches. Colors were matched by eye to Brian's photos. No plant model, texture or library was added. Tree positions and heights come from USGS lidar, and the shrubs, grass, stones, needle litter and fallen logs are placed by code, not surveyed.
- **Distant pines are pictures.** The renderer sharpened needles thinner than a pixel into flat leaves. When the scene opens, it draws five detailed pines from eight sides, and the pines more than 30 meters from the stop show those pictures. From the air the simple pines return, because an upright picture looks thin from above. The same method made distant junipers look smeared, so they keep the simple shapes.
- **Workers.** `body.js` and `twigs.js` take a few seconds, so they run in workers beside the map download. Workers cannot use an import map, so `body.js` imports three.js by its path.
- **Dates are estimates.** Each published route has a first and a last date. The scene spreads the days evenly between them.
- **The fence.** The fenced stretch is miles 36 to 48.6. Of 167 tracked trips that met US 89 east of Kanab, 41 did so west of the fence, all of them before mile 55. The columns count crossings, not trips. The planned fence is dated April 2026 on each page because work can start at any time.
- **The crossing.** The fourth stop is the East New crossing at milepost 40.5. Its size comes from Cramer and Hamlin (2019): a corrugated steel arch 8.5 feet high, 15 feet 7 inches wide and 52 feet long. Its place and the ground beside it come from USGS lidar. The deer's path through it is drawn in, not tracked.
- **Fence details.** Posts, wire and braces follow UDOT's Type G drawings, checked against photos. The drawings are a standard, not a record of what was built. The 24 meter distance from the road is an estimate, because the lidar cannot show a wire fence.
- **Evening light.** The sun is 21 degrees up at the stops and 28 in the ground image, from the same direction. At 17 degrees, tree shadow covered the lead deer at the junipers.
- **Walk.** `gait.js` works out each leg from the ground under it. We found no published walking measurements for deer, so stride timing and joint ranges were compared with studies of sheep, goats, horses, cattle and giraffes. Some of those were read only as abstracts or search excerpts. The hip still swings through about 41 degrees, more than the 16 to 32 degrees given for sheep, horses and cattle. Tests hold hoof slides under 2 cm for one deer, walking and stopping. In the scene, where the deer also turn, the largest slide measured over a whole step was 7.3 cm.
- **three.js.** The scene uses the copy in `projects/30-day-map-challenge-explorer/three/`. Do not add a second copy.
- **Film.** The film is silent, 91 seconds long and 20 MB at 1600 by 900. It was made again on December 23 with the rebuilt scene, the crossing, the new deer and the small figures on the map. The three seconds that show the first version of the scene come from the earlier film, because that version is not kept. Moving grass needs a higher bit rate than the other films. The 1920 by 1080 copy for social posts is not in the repository.

## Results of the checks

| Check | Result |
|---|---|
| `old_map_camera.py` and `scene_data.py` run again | Same `paper.json`, `scene.json` and `heights.bin` |
| Counts on the pages against the data | Held by `tests/mule-deer-migration.test.mjs` |
| Film | 2,731 frames |
| Widths | No sideways scroll at 320, 500, 768, 1024 and 1440 pixels. No real phone was tested. |
| Speed before the lidar version | About 18 to 28 frames a second at the stops at 1440 by 810 on Intel Iris Xe graphics, with other programs running. No other graphics card was tested. |
| Speed now | 6 to 10 ms a frame at the stops and about 4 ms on the map, at 1512 by 860 on an Apple M6. A later run on the same laptop, while it was busier, took 11 to 22 ms at the stops. The version before the new deer took 11 to 21 ms in that same run. At 2646 by 1505, that run took 20 to 35 ms. Not tested on slower graphics. |
| Opening before the lidar version | About 8.5 seconds on the same laptop from a local server, with other programs running |

## Rebuild

The scripts are in `projects/mule-deer-migration/pipeline/`. They read and write a working folder outside the repository. Set `MULE_DEER` to its path. `scene_data.py` also reads a water mask from the Utah wall map project. Set `UTAH_WALL_MAP` to that path.

1. `elevation.py` and `imagery.py` download the terrain and the aerial photos.
2. `scene_data.py` makes `scene.json`, `heights.bin` and the ground image.
3. `stops.py` makes the 10 m ground for the first three stops, and `lidar.py` then adds the 1 m ground, the trees and the crossing. `coat.py` makes the coat from the photo.
4. `old_map_camera.py` makes `paper.json`.
5. `film.js` sets each film frame on the page opened with `?still&test`, draws the captions over it and posts it to a local address. The program that saves the frames and the FFmpeg commands that join them, with fades of 12 frames, are not kept.

The steps that made `corridors.webp` and the WebP copies of the ground images are not kept as scripts. The route and corridor files come from Ungulate Migrations of the Western United States, Volume 2.

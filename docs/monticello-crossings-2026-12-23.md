# Under US 191, December 23, 2026

This note records the decisions, sources and checks behind [the Monticello scene](/projects/monticello-crossings/). It uses the deer, plants, fence, road and sky built for [the US 89 scene](/projects/mule-deer-migration/), on new ground.

## Decisions

- **The counts lead.** US 89 has published routes of collared deer. The US 191 herd has a published corridor but no public routes, so this scene does not show tracked trips. It has something US 89 lacks, which is weekly camera counts at two crossings a mile and a half apart, one built for deer and one built for water.
- **Weeks read from a chart.** The report prints totals for the whole study and shows the weeks only as bars. `counts.py` measures the bars, about 2 deer to the pixel at the arch and 1 at the culvert. The weekly sums come to 22,860 seen and 22,437 through at the arch, and 5,868 and 2,797 at the culvert. Those are 0.4 to 1.2 percent under the printed totals, so the page gives the printed totals and uses the weekly values only for the timeline. The columns and labels on the map add up the weekly values.
- **One figure for 50 passes.** Each small deer reaches its crossing in the week it was counted. Its path is drawn in: a least-cost route through the corridor that DWR mapped from 140 collared deer. The report does not say which way deer were going, so about half are drawn each way.
- **"Did not go through."** The report sorts the rest into deer that turned back at the entrance and deer that moved past. At the old culvert 1,747 of the 3,070 turned back. The scene draws all of them turning at the mouth, and the page says they were not all turned back.
- **The 2019 work.** The fence south of mile 66 and the elk crossing came at the end of the count or after it. They are on the map because the elk stop needs them. That fence is drawn faintly, and the elk crossing carries its year. Smaller marks show the other crossings in DWR's layer: the 2019 arch at milepost 65.1 and two at Devil's Canyon with no year given.
- **Three stops at life size.** The walks are drawn in. At the arch the deer head west, toward the mountains, as they would in spring. At the culvert one deer stands at the mouth and turns back, two hang back and one goes through. That shows what the cameras saw, not the share: just under half of the passes there went through. At the elk crossing a small group of cows walks through.
- **New parts, shared with US 89.** `elk.js` shapes a cow elk from the doe's body and walk, 1.4 times as tall and about 4.5 feet at the shoulder. `plants.js` grows Gambel oak. `road.js` takes sizes for a crossing, with a pipe and, in `box.js`, a concrete box beside the steel arch. `close.js` takes a second kind of animal, walks that stop or turn back, and road settings for each stop. US 89 asks for none of these, and 12 frames of its scene match the version before this work pixel for pixel.
- **Oaks and junipers.** The lidar gives the place, height and width of each tall plant. Which are Gambel oaks is a guess from their color in the aerial photo.
- **Counts only.** Records of animals hit on this road are left out of the scene, its data and this note on purpose.

## Sizes

| Crossing | Milepost | Built | Height | Width | Length | Source |
|---|---|---|---|---|---|---|
| Steel arch | 68.2 | 2016 | 10 ft | 15 ft | 94 ft at the floor, 59 ft at the crown | Cramer (November 2019) |
| Old culvert | 66.7 | Not given | 7 ft | 7.5 ft | 81 ft | Cramer (November 2019) |
| Elk crossing | 63.7 | 2019 | 14.5 ft | 26 ft | 54 ft | Watershed Restoration Initiative, project 5032 |

The scene takes the 81 feet as the length at the floor, with ends cut to the slope. The report says crews poured a concrete floor in the old culvert and put a wing fence on its west side before the count, and both are drawn. The floor height of the elk crossing, the pipe-arch shape of the culvert, the reach of the wing fence, the guardrail lengths and the distance from the road to the fence are estimates. The lidar was flown in 2018, before the elk crossing was built, so the ground there is cut to fit it.

## Where the sources disagree

- The arch is 15 feet wide in the report and 15.5 in DWR's crossing layer. The scene uses the report. The layer also gives its height as 105, which looks like 10.5 with the point missing.
- Mileposts for the same crossing differ by about 0.1 mile between the report, the project pages and the DWR layer, and by up to 0.2 mile from where UDOT's own mileposts put it. The table gives the report's or the project's.

The DWR layer has no point for the old culvert. Its point at milepost 66.7 is a larger arch built there in 2019. The lidar shows a wash meeting the road about 72 meters south of that point, so the life-size stop puts the culvert there. That place is an estimate. On the wide map the two are too close to tell apart, and one mark stands for both.

## Sources

- Cramer, P. (November 2019). *US 191 Monticello Wildlife Mitigation Monitoring, Final Report*, for the Utah Department of Transportation: <https://www.wildlifeconnectivity.org/s/US-191-Monticello-Wildlife-Mitigation-Research-Final-Report-November-2019.pdf>
- Utah's Watershed Restoration Initiative, projects 3220 (2016) and 5032 (2019): <https://wri.utah.gov/wri/reports/ProjectSummaryReport.html?id=5032>
- Utah Division of Wildlife Resources, ArcGIS layers `migration_corridors` and `Wildlife_Crossing_3_view`, at `services.arcgis.com/ZzrwjTRez6FJiOq4`
- UDOT, ArcGIS layers `Mile_Point_Tenth_Measures_Open_Data_LM` and `UDOT_WilflifeCrossingGrant` (the list that names miles 72 to 89), at `services.arcgis.com/pA2nEVnB6tquxgOW`
- USGS 3DEP elevation, USGS National Map imagery, USDA NAIP, and USGS lidar `UT_Southern_B2_2018`

## Results of the checks

| Check | Result |
|---|---|
| Counts, places, sizes and wording against the data | Held by `tests/monticello-crossings.test.mjs` |
| US 89 scene | 12 of 12 frames identical to `ab8c3db1`, at 1200 by 800 |
| Widths | No sideways scroll at 320, 390, 768, 1024 and 1440 pixels, in Chrome's phone and tablet sizes. No real phone was tested. |
| Speed | 60 frames a second on the map and at the elk crossing, at 1440 by 900 on an Apple M6. Not tested on slower graphics. |
| Opening | About 8 seconds on the same laptop from a local server. The page downloads 8.8 MB. |

## Rebuild

The scripts are in `projects/monticello-crossings/pipeline/`. They read and write a working folder outside the repository. Set `MONTICELLO` to its path.

1. Save the three ArcGIS layers as GeoJSON in `dwr/`: `corridors.json`, `crossings.json` and `mileposts.json`.
2. `fetch.py dem` and `fetch.py photo` download the terrain and the aerial photos.
3. `scene_data.py` makes `scene.json`, `heights.bin`, `corridors.webp` and the ground images.
4. `counts.py ARCH.png CULVERT.png` makes `counts.json` from Figures 2 and 3 of the report.
5. `lidar_fetch.py NAME` and `stops.py NAME` run once each for `arch`, `culvert` and `elk`. Then `stops.py join` makes `close.json`.

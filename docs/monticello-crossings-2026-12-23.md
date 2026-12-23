# Under US 191, December 23, 2026

This note records the decisions, sources and checks behind [the Monticello scene](/projects/monticello-crossings/). It uses the deer, plants, fence, road and sky built for [the US 89 scene](/projects/mule-deer-migration/), on new ground.

## Decisions

- **The counts lead.** US 89 has published routes of collared deer. The US 191 herd has a published corridor but no public routes, so this scene does not show tracked trips. It has something US 89 lacks, which is weekly camera counts at two crossings a mile and a half apart, one built for deer and one built for water.
- **Weeks read from a chart.** The report prints totals for the whole study and shows the weeks only as bars. `counts.py` measures the bars, about 2 deer to the pixel at the arch and 1 at the culvert. The weekly sums come to 22,862 seen and 22,439 through at the arch, and 5,866 and 2,797 at the culvert. Those are 0.4 to 1.2 percent under the printed totals, so the page gives the printed totals and uses the weekly values only for the timeline. The columns and labels on the map add up the weekly values.
- **One figure for 25 passes.** Each small deer reaches its crossing in the week it was counted. Its path is drawn in: a least-cost route through the corridor that DWR mapped from 140 collared deer. The report does not say which way deer were going, so half are drawn each way.
- **"Did not go through."** The report sorts the rest into deer that turned back at the entrance and deer that moved past. At the old culvert 1,747 of the 3,070 turned back. The scene draws all of them turning at the mouth, and the page says they were not all turned back.
- **The 2019 work is drawn faintly.** The fence south of mile 66 and the elk crossing came at the end of the count or after it. They are on the map because the elk stop needs them.
- **Three stops at life size.** The walks are drawn in. At the arch the deer head west, toward the mountains, as they would in spring. At the culvert one deer stands at the mouth and turns back, two hang back and one goes through, close to the share in the count. At the elk crossing a small group of cows walks through.
- **Oaks and junipers.** The lidar gives the place, height and width of each tall plant. Which are Gambel oaks is a guess from their color in the aerial photo.
- **Counts only.** Records of animals hit on this road are left out of the scene, its data and this note on purpose.

## Sizes

| Crossing | Milepost | Built | Height | Width | Length | Source |
|---|---|---|---|---|---|---|
| Steel arch | 68.2 | 2016 | 10 ft | 15 ft | 94 ft at the floor, 59 ft at the crown | Cramer (November 2019) |
| Old culvert | 66.7 | Not given | 7 ft | 7.5 ft | 81 ft | Cramer (November 2019) |
| Elk crossing | 63.7 | 2019 | 14.5 ft | 26 ft | 54 ft | Watershed Restoration Initiative, project 5032 |

The floor of the elk crossing and the shape of the old culvert are estimates. The lidar was flown in 2018, before the elk crossing was built, so the ground there is cut to fit it.

## Where the sources disagree

- The arch is 15 feet wide in the report and 15.5 in DWR's crossing layer. The scene uses the report. The layer also gives its height as 105, which looks like 10.5 with the point missing.
- The report counts 22,947 passes at the arch. A later state project page says "over 19,000". The scene uses the report.
- The old culvert sits about 72 meters south of its point in the DWR layer, where the wash meets the road in the lidar. The scene uses the lidar.
- Mileposts for the same crossing differ by up to 0.2 mile between the report, the project pages and the DWR layer.

## Sources

- Cramer, P. (November 2019). *US 191 Monticello Wildlife Mitigation Monitoring, Final Report*, for the Utah Department of Transportation: <https://www.wildlifeconnectivity.org/s/US-191-Monticello-Wildlife-Mitigation-Research-Final-Report-November-2019.pdf>
- Utah's Watershed Restoration Initiative, projects 3220 (2016) and 5032 (2019): <https://wri.utah.gov/wri/reports/ProjectSummaryReport.html?id=5032>
- Utah Division of Wildlife Resources, ArcGIS layers `migration_corridors` and `Wildlife_Crossing_3_view`, at `services.arcgis.com/ZzrwjTRez6FJiOq4`
- UDOT, ArcGIS layers `Mile_Point_Tenth_Measures_Open_Data_LM` and `UDOT_WilflifeCrossingGrant` (the list that names miles 72 to 89), at `services.arcgis.com/pA2nEVnB6tquxgOW`
- USGS 3DEP elevation, USGS National Map imagery, USDA NAIP, and USGS lidar `UT_Southern_B2_2018`

## Rebuild

The scripts are in `projects/monticello-crossings/pipeline/`. They read and write a working folder outside the repository. Set `MONTICELLO` to its path.

1. Save the three ArcGIS layers as GeoJSON in `dwr/`: `corridors.json`, `crossings.json` and `mileposts.json`.
2. `fetch.py dem` and `fetch.py photo` download the terrain and the aerial photos.
3. `scene_data.py` makes `scene.json`, `heights.bin`, `corridors.webp` and the ground images.
4. `counts.py ARCH.png CULVERT.png` makes `counts.json` from Figures 2 and 3 of the report.
5. `lidar_fetch.py NAME` and `stops.py NAME` run once each for `arch`, `culvert` and `elk`. Then `stops.py join` makes `close.json`.

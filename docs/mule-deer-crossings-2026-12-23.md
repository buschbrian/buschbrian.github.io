# Where new crossings would serve the most tracked deer on US 89, December 23, 2026

This record covers a model of US 89 between miles 30 and 63, from east of the deer fence to the edge of Kanab. It ranks places to study first. It does not choose sites. The three places appear in the 3D scene under "More crossings" and in the note. Crash records are not used, so it shows where collared deer cross and says nothing about where drivers hit them.

![Two charts along US 89: collared deer, and the crossings that open structures do not serve. Both have a sharp peak near mile 54](screenshots/mule-deer-crossings.png)

## Result

| Mile | Need it would serve | Picked in test runs | Picked first | Collared deer within half a mile | Crossings in 2018, 2019, 2020 | What is there |
|---|---|---|---|---|---|---|
| 54.0 | 14% | 99% | 81% | 10 | 13, 16, 14 | Johnson Wash Bridge at mile 54.2. Private land on both sides. |
| 36.1 | 7% | 91% | 10% | 7 | 9, 3, 1 | The east end of the fence. BLM land on both sides. The road sits up to 2.1 m above the ground, about 1 m less than the open arches needed. |
| 37.9 | 7% | 94% | 9% | 13 | 5, 12, 9 | Inside the fence, between the Buckskin and Telegraph crossings. BLM land on both sides. The road sits up to 2.6 m above the ground. |

- **Mile 54 comes first, unless deer already use the bridge there as well as the one at Buckskin.** The model gives Johnson Wash Bridge no credit, because no count of deer under it was found. If deer used it as well as they use the Buckskin bridge, mile 54 would drop out and the picks become miles 36.1, 37.9 and 40.0. The tracks are too coarse to tell. A camera or a site visit at the bridge should come before any other step.
- **The bridge resembles one that works.** Deer crossed near it in every season of every year. The National Bridge Inventory lists Johnson Wash Bridge and the Buckskin bridge at mile 37 as nearly the same: both are concrete frames from 1958, with one span of 15.5 and 15.3 m and the same 12.9 m deck. Cramer and Hamlin (2019) found that 89% of mule deer movements at Buckskin were successful crossings.
- **The bridge is lower than Buckskin.** Lidar puts its deck about 4.0 m (13 feet) above the wash, against about 7 m at Buckskin. The deck takes up some of that, so someone needs to measure the opening.
- **Miles 36 and 38 are one area to study together.** Deer walk around the end of the fence at mile 36. Tracked crossings there fell from 9 in 2018 to 1 in 2020. A cattle fence on the Buckskin bridge turned deer away in spring 2018, but only 2 of the 9 were that spring, and no source says whether the fence was still up in fall.
- **Rebuilding the Telegraph culvert may be worth more than the model shows.** Cramer and Hamlin call that wash the most important crossing area before the fence. Deer have since moved to the crossings on either side.

The Division of Wildlife Resources said in April 2026 that 7.2 more miles of fence, one new underpass and two upgraded culverts are planned here. Measured from the west end of the fence, 7.2 miles would take in mile 54. That extent is inferred, not published. No public source found gives the places of the crossings or says whether work has begun.

## Method

1. **Need.** Where 53 collared deer crossed US 89 from 2018 to 2020, smoothed by a quarter mile. Each deer counts once, however often it crossed.
2. **Service.** A crossing serves the need around it, falling to nothing a mile away. Cramer and Hamlin found that deer on this road adjusted to crossings within a mile of their usual path. The seven open crossings serve need in proportion to how often deer got through them, measured against the best of the seven.
3. **Picks.** Sites are chosen one at a time. Each serves the most need still left.
4. **Building.** USGS lidar at 1 m gives the height of the road above the ground beside it. The two 8.5 foot arches already on this road needed about 3.1 m. Bridges come from the National Bridge Inventory and land from the BLM.
5. **Test runs.** The picks were repeated 1,000 times with deer drawn again at random, smoothing from 0.15 to 0.5 miles and a service distance from 0.5 to 1.5 miles. The table counts runs with a pick within half a mile.

Miles follow UDOT's road measure. Posted signs read about 0.1 lower.

## Checks

| Check | Result |
|---|---|
| Sites picked from half the deer, scored on the other half, 300 times | In a typical draw the three sites serve 25% of the need, and the best possible three serve 27%. Mile 54 was among the three in 99% of draws. |
| Sites picked from 2018 and 2019, scored on 2020 | The same three places. They serve 29% of the need, and the best possible three serve 33%. All 27 deer that crossed in 2020 had also crossed earlier, so this shows that deer keep their routes, not that other deer would use them. |
| Ten other settings, listed under `other` in `crossings.json` | Mile 54 came first in all ten. |
| Tracked crossings near each open crossing, against deer counted there by cameras from 2013 to 2018 | They rank the seven crossings in nearly the same order (rank correlation 0.82), though seven is a small number. |
| Bridge deck above the wash at Buckskin | About 7 m from lidar. Cramer and Hamlin give that opening as 30 feet (9.1 m) high, so the lidar method may read low. |

## Limits

- **Use of Johnson Wash Bridge is unknown.** The first pick depends on it.
- **Few deer.** Ten collared deer make up the peak at mile 54. All 53 come from one herd, and uncollared deer may cross elsewhere.
- **Tracks between fixes are estimates.** A crossing can be off by a few hundred meters.
- **New fence changes the picture.** The planned fence would move crossings, and the model does not predict how.
- **Only what is listed here was considered.** Crashes, side roads, driveways, drainage, utilities, elk, cost and landowners' views were not.

## Sources

- Deer tracks: USGS, [Ungulate Migrations of the Western United States, volume 2](https://www.sciencebase.gov/catalog/item/61fd7f6ed34e622189cf3fb9), already used in the scene
- Terrain: USGS 1 m lidar surveys `UT_StatewideKane_2020_A20` and `AZ_Fredonia_QL1_2016`
- Bridges: US Department of Transportation, [National Bridge Inventory](https://services.arcgis.com/xOi1kZaI0eWDREZv/arcgis/rest/services/NTAD_National_Bridge_Inventory/FeatureServer)
- Land: BLM, [Surface Management Agency](https://gis.blm.gov/arcgis/rest/services/lands/BLM_Natl_SMA_LimitedScale/MapServer)
- Crossing sizes, camera counts and history: Cramer and Hamlin (2019), [UT-19.19](https://rosap.ntl.bts.gov/view/dot/63544)
- Road measure: UDOT [tenth-mile points](https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/Mile_Point_Tenth_Measures_Open_Data_LM/FeatureServer) and [milepost signs](https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/Physical_Location_of_Reference_Post_Open_Data_RP/FeatureServer)
- Planned work: [Utah Division of Wildlife Resources, April 2026](https://wildlife.utah.gov/blog/2026/04/14/conservation-in-action-in-southern-utah-strategically-placed-wildlife-crossings-save-wildlife-and-keep-people-safe)

## Rebuild

Set `MULE_DEER` to the working folder, then run these in `projects/mule-deer-migration/pipeline/` with `uv run`:

1. `crossings_fetch.py` downloads the public layers, the tracks and the terrain. It keeps files that are already there.
2. `crossings.py` writes `data/crossings.json`.
3. `crossings_chart.py` draws the chart.

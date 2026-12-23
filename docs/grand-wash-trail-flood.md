# The flood along the whole Grand Wash trail, December 23, 2026

This note covers the 1 m flood model behind the trail view: what it can and cannot say, what it gives at Highway 24, and the solver test that the [review](grand-wash-review.md) asked for in prompts 1 and 2. Everything here is modeled unless a source is named.

## Limits first

- **The storm is still run `a50`.** Radar rain times 0.5 is a scenario that fits the clues, not a calibration. If the rain was different, every number below moves with it.
- **No one measured this flood.** No gauge recorded Grand Wash, and none near the mouth of the wash recorded the Fremont River that day.
- **The Fremont's own storm flow is unknown.** The model gives it a steady 1.2 cubic meters a second, about the daily mean that day (43.4 cubic feet a second) at [USGS 09330000](https://waterdata.usgs.gov/monitoring-location/09330000/), far upstream near Bicknell. Creeks join below that gauge and farms take water out. In the long-term June record the river is lower downstream at 09330230 near Caineville (median 30 cubic feet a second on June 23, 1968 to 2011) than at Bicknell (55, 1977 to 2026), so nothing was added. If the river was also in flood, the highway had more water than this shows.
- **The river's bed is the 2020 water surface.** Lidar does not see under water, so the model's river sits on top of the river that was there, a few tenths of a meter too high.
- **The ground does not move.** The model has no mud, driftwood or erosion. The debris that closed the road is not in it.
- **Speeds are the weakest output.** The solver leaves out part of the physics of fast water, and it caps the flow at 1.2 times the wave speed.

## How it is built

| Part | What it is |
|---|---|
| Ground | USGS lidar on 1 m cells. `flood_zone.py` keeps the 422,000 cells low enough to flood |
| Water at the trailhead | The three inflows that `flood_local.py` uses, averaged over 10 minutes |
| Side canyons | What each 100 m reach of the 6 m model gained from its sides and from rain, less what soaked in, put in where most of it came in: 41 places, 31,900 m³ |
| Highway 24 | The road is a dam in the lidar. Two box culverts, 70 by 70 inches each, pass under it |
| Roughness, time step | 0.045 and 0.45, as in `flood_local.py` |
| Averaging between cells | None. The test below says why |

The culvert sizes come from the Utah Department of Transportation's culvert inventory (records 41436 and 41437, route 24, milepost 83.76, surveyed July 26, 2010). The inventory gives no units; inches is inferred. The floors, at 1,585.0 and 1,584.4 m, are read from the lidar. How much the boxes pass is an estimate: the least of a weir at the inlet, a full inlet with a coefficient of 0.6 and a full barrel. That is about 17 m³/s with water at the road's crown and 23 at the peak. The main run has both boxes clean. The 2010 survey noted 25 and 10 percent sediment, so clean is the generous case.

## The water account

For the whole run, from 11:55 a.m. to 2:21 p.m., 344,640 m³ goes in: 302,250 at the trailhead, 31,880 from the sides and 10,510 down the river. With 6,480 already in the river, that equals 292,790 out and 58,330 still on the ground. The residual is 0.

Against the 6 m model, up to 2:21 p.m.:

| Cut across the wash | 6 m model, m³ | 1 m model, m³ | Peak, m³/s | Passes 15 m³/s |
|---|---|---|---|---|
| Below the upper trailhead | 295,800 | 299,700 | 83 and 79 | 12:16 and 12:17 |
| Into the Narrows | 300,400 | 302,000 | 83 and 81 | 12:23 and 12:25 |
| Out of the Narrows | 300,800 | 301,100 | 83 and 81 | 12:26 and 12:28 |
| Last cut above Highway 24 | 295,300 | 295,300 | 84 and 81 | 12:32 and 12:34 |

Peaks here are 10-minute means. The volumes agree within 1.4 percent, which is expected, because the 1 m model takes its water from the 6 m one. This shows that no water is lost or made on the way, not that the flood was this size.

## What flooded at Highway 24

`trail_facts.json` has every place, with depths every 5 minutes. The clean boxes are the run on the page.

| Place | First water | Deepest | Top speed, m/s |
|---|---|---|---|
| Road at the upper trailhead, by the trucks | 12:06 | 1.60 m at 1:07 | 4.5 |
| Narrows, upper end | 12:15 | 2.88 m at 1:15 | 4.3 |
| Narrows, tightest part | 12:04 | 2.80 m at 1:16 | 6.5 |
| Narrows, lower end | 12:07 | 2.22 m at 1:17 | 4.4 |
| Wash above Highway 24 | 12:07 | 1.61 m at 1:23 | 3.6 |
| Highway 24 over the culverts | 12:39 | 0.55 m at 1:23 | 3.5 |
| Fremont River where the wash comes in | In the river before the flood | 2.02 m at 1:23 | 2.4 |
| Lower parking, southeast of the wash | 12:39 | 0.53 m at 1:23 | 3.3 |
| Lower parking, northwest of the wash | 12:36 | 0.98 m at 1:23 | 1.6 |

"First water" is the first time the depth passes 8 cm. Thin water from the side canyons wets parts of the wash from about 12:04, ahead of the flood itself. The main rise passes the upper trailhead about 12:17 and the last cut above Highway 24 about 12:34, and water is on the highway from 12:38.

Both lower parking areas on the map are on the canyon side of the highway, one on each side of the wash. At the worst minute, 82 percent of each is wet. The one northwest of the wash is lower, goes under first and gets deeper.

| Highway 24 | Clean boxes | Boxes 85 percent blocked |
|---|---|---|
| Water over 0.1 m deep | 12:38 to 2:06, 83.5 minutes. Longest 176 m, at 1:22 | 12:33 to the end of the run at 2:21, 108 minutes. Longest 196 m, at 1:19 |
| Water over 0.3 m deep | 12:49 to 1:50, 48.5 minutes. Longest 60 m, at 1:23 | 12:35 to the end of the run at 2:21, 95.5 minutes. Longest 68 m, at 1:24 |
| Water over 0.6 m deep | 1:23 to 1:23, 0.5 minutes. Longest 8 m, at 1:23 | 1:06 to 1:31, 5 minutes. Longest 16 m, at 1:23 |
| Deepest on the road | 0.66 m at 1:23 | 0.73 m at 1:23 |
| Reaches the road by 2:20, m³ | 295,294 | 295,365 |
| Goes through the boxes, m³ | 141,883 | 23,520 |
| Crosses over the road, m³ | 150,379 | 266,801 |

With the boxes blocked, 85 percent of their opening is closed. That share is a guess, to show how much the boxes matter, and is not a record of what happened. The rest of the water was on the ground beside the road at 2:20. The minutes count the time that at least one 4 m piece of the road was that deep; the length is the most at one time.

## Held against the evidence

| Evidence | The model | Verdict |
|---|---|---|
| "State Road 24 flooded and was deemed impassable near mile marker 83" ([FOX 13](https://www.fox13now.com/news/local-news/flash-flood-warning-issued-for-capitol-reef-np-surrounding-areas)) | The road floods with the boxes clean or clogged. The culvert is at milepost 83.76 | Agrees |
| "SR24 was closed to clear debris" ([The Byway](https://utahbyway.com/2022/06/post/flash-flooding-at-capitol-reef/)) | Water crosses the road for more than an hour | Agrees that it flooded. The debris cannot be tested |
| The sheriff was told at 12:18 p.m. of flooding "that could potentially cause trouble on SR24" (The Byway) | Water is on the road by the upper trailhead at 12:06. Highway 24 is dry at 12:18 | Fits, because the call does not say the highway was under water yet |
| State Route 24 on a list of closures in a story from 12:51 p.m., updated 2:11 ([KJZZ](https://kjzz.com/news/local/capitol-reef-national-park-issues-flash-flood-warning)) | At 12:51 the road has about 0.2 m on it over the culverts, and about 30 m of it is under more than 0.1 m. By 2:11 none is | Fits. The list may be from the update |
| The flood "happened late in the morning" ([Salt Lake Tribune](https://www.sltrib.com/news/environment/2022/07/02/flash-floods-are-desert/)) | First water at the trailhead at 12:06 | Does not agree, with the model or with the 12:18 call |
| "a depth of seven feet", 2.1 m (Tribune) | 2.9 m at the upper end of the Narrows, and 3.9 m in the deepest pool near the trail, just above them. The highway has at most 0.73 m, with the boxes clean or blocked | Possible in the Narrows. The Tribune does not say where, so it cannot be tested |
| The flood of July 10, 1998: about 12 ft deep and 230 ft wide (3.7 by 70 m) where the canyon opens near Highway 24, with 3 ft over the road from overflowing culverts ([NPS log](https://npshistory.com/morningreport/incidents/care.htm)) | About 30 to 45 m across and 1.4 to 1.7 m deep, from 160 to 60 m above the road, at each place's peak | A different and larger flood. It shows only that the place can carry more |

No source found says what happened to cars or people at the lower parking area. The build notes give 12:30 p.m. for the highway being impassable. This pass found the wording but no source for that minute.

## Where the numbers come from

| Numbers | Source |
|---|---|
| Places, Highway 24, culvert cases | `trail_facts.json`, packed by `pack_trail_facts.py` from `nest_trail_a50.npz` and `nest_trail_a50clog.npz` |
| Water account and the four cuts | `nest_trail_a50.npz` and `books_a50.npz` |
| Width and depth above the road, deepest pool | Peak depths in `nest_trail_a50.npz` |
| Truck and parking depths | `nest_lot_a50.npz` (published) and `nest_lot_a50trail.npz` (corrected) |
| Made-up cases | The printout of `flood_test.py` |
| Whole drainage | `flood_basin.py` runs `a50` and `a50avg` |

## A fault in the published 1 m runs, now corrected

The first version of `flood_local.py` put the main inflow 12 m from the edge of its map and let water leave at every edge. Part of the inflow ran straight back out.

| Run | Fed in, m³ | Reaches the scene, m³ | Lost at the edge |
|---|---|---|---|
| `nest_lot_a50`, main inflow at the trailhead | 280,000 | 175,000 | 37% |
| `nest_wash_a50`, the canyon view | 296,000 | 220,000 | 26% |

The trailhead and canyon views published in `v2` therefore show water that is too shallow for run `a50`. On the page in this version their water comes from the whole-trail run, through `flood_from_trail.py`, and the corrected files replace the old ones. The public data stays `v2` until `v3` is uploaded. Four cuts 10 to 55 m below the main inlet carry 99.8 to 100.0 percent of what is fed there. The rain, soaking in, roughness and truck places are the same as before.

`flood_local.py` now closes the edge beside each inlet and stops if more than 2 percent is lost there. Its trailhead model was then run once on `a50`: none of the 302,257 m³ fed in was lost beside the inlet, the three trucks were within 0.02 m of the corrected values below at those four times, and at most 39 percent of the lot's outline was wet, at 1:08. The canyon model has not been run since the change.

| Depth at | Run | 12:30 | 12:35 | 12:45 | 1:06 |
|---|---|---|---|---|---|
| Truck 1 (30, 163) | Published v2 | 0.80 | 1.04 | 1.08 | 1.36 |
| | Corrected | 0.89 | 1.19 | 1.21 | 1.58 |
| Truck 2 (34.6, 159) | Published v2 | 0.78 | 1.02 | 1.06 | 1.34 |
| | Corrected | 0.88 | 1.18 | 1.21 | 1.56 |
| Truck 3 (40.2, 154) | Published v2 | 0.73 | 0.97 | 1.01 | 1.30 |
| | Corrected | 0.84 | 1.14 | 1.17 | 1.53 |

Depths are in meters from the model's 1 m cells, places in the trailhead scene's own frame. The page draws them from a packed copy that differs by up to 0.04 m at these times.

In the upper parking area the published run stayed dry in the middle, with up to 11 percent of the lot's outline (from `pack_trailhead.py`) wet, near the road entrance. In the corrected run a thin sheet crosses it. More than a tenth of the outline is under over 5 cm from 12:47 to 1:16, and at most 39 percent, at 1:08, with a median depth of 0.10 m where it is wet and about two thirds of that under 0.15 m. In the packed copy the page draws, the most is 32 percent. Between the parked cars it is up to 0.14 m deep. At 12:35 the middle is dry.

What this does to the fit with the videos and reports:

- **Truck depth fits worse.** The trucks already looked shallower in the video than the 1.0 m of the published run. The corrected run has 1.2 m at 12:35.
- **The parking area fits, with a limit.** The videos show it dry while the trucks stand in water. The corrected run does that until about 12:47, but not at the peak. The videos have no clock time, so nobody can say whether they show a time before or after the peak.
- **The checks at the highway do not change.** They use the 6 m model, which did not have this fault.
- **Less rain might now fit better.** The rain factor of 0.5 was chosen partly from the published trailhead runs, which had lost water. A lower factor may fit the trucks and the parking area better. It was not run.

## The solver test

### Every difference between the two kinds of run

| Setting | 6 m, sharp (used) | 6 m, `smooth` | 1 m, `flood_local.py` as published | 1 m, whole trail |
|---|---|---|---|---|
| Share of a face's flow taken from the faces beside it | 0 | 0.2 | 0.2 | 0 |
| Time step factor | 0.6 | 0.5 | 0.45 | 0.45 |
| Longest step | 1 s | 1 s | 0.25 s | 0.25 s |
| Most flow, in depth times wave speed | 1.5 | 1.2 | 1.2 | 1.2 |
| Roughness | 0.035 | 0.035 | 0.045 | 0.045 |
| Rain and soaking in | Yes | Yes | No | In the side inflows |

The solver also changes flow in these places: the cap above; a cut when a cell would give more water than it holds; no flow where water is under 0.1 mm deep; and depths held at zero after soaking in. `flood_local.py` as published averages its inflow over 10 minutes, drops negative values, moves the canyon's inflow 8 minutes later and empties its edge cells. `score.py` smooths over about 5 minutes.

### Made-up cases, where the answer is known

`flood_test.py` runs these in about two minutes. "Swing" is how far the flow wanders around its mean.

| Case, with the right answer | Sharp | Sharp + averaging | Smooth | Smooth − averaging |
|---|---|---|---|---|
| Level pool: no flow | No flow | No flow | No flow | No flow |
| Straight channel one cell wide, 3% slope, 40 m³/s: 1.20 m | 0.89 m, swing 69 | 1.31 m, swing 33 | 1.47 m, swing 0 | 1.47 m, swing 0 |
| Same, but in steps, as a diagonal path is on a grid: 1.20 m | 1.30 m, swing 75 | **11.9 m**, swing 1 | **14.2 m**, swing 1 | 1.47 m, swing 0 |
| Same, 1% slope: 1.66 m | 1.67 m, swing 2 | **16.0 m** | **16.0 m** | 1.66 m, swing 1 |
| Wetting front, 24,000 m³: residual | 0 | 0 | 0 | 0 |
| Same: front after 10 minutes | 1,866 m | 1,830 m | 1,770 m | 2,022 m |

On 1 m cells, a channel 8 m wide with 60 m³/s should be 1.84 m deep. Along the grid the model gives 1.80 m with any averaging. At 45 degrees it gives 1.74 m with none and 3.73 m with 0.2.

The cause is confirmed. Where a channel turns a corner on the grid, the faces beside each face are rock with no flow, and averaging takes 20 percent of the flow away at every step. The sloshing has another cause, the higher cap: with the cap at 1.2 and the shorter step it is gone without any averaging.

### The whole drainage

`flood_basin.py 0.5 a50avg 6 0.001 3 0.035 avg=0.2 books` changes only the averaging. The time step factor stays at 0.6 and the cap at 1.5. Peaks and times are from 10-minute means.

| At the mouth of the wash | Averaging 0 (`a50`) | Averaging 0.2 only |
|---|---|---|
| Peak | 83 m³/s at 1:13 | 55 m³/s at 1:32 |
| Highest half minute | 127 m³/s | 55 m³/s |
| Passes 15 m³/s | 12:32 | 12:55 |
| Out by 2:21 p.m. | 294,600 m³ | 213,300 m³ |
| Out in the whole run | 342,300 m³ | 302,300 m³ |
| Soaked in | 205,800 m³ | 208,100 m³ |
| Still on the ground at the end | 57,500 m³ | 95,100 m³ |
| Rain, less all of the above | -2 m³ | -1 m³ |

Averaging alone explains most of the gap between about 90 and 47 m³/s in the build notes. It does not lose water. It holds it back in deep false pools where one-cell channels turn, and the flood arrives later and lower. So the higher peak is the better supported of the two, for this rain. The sharp run's sloshing is real too, and the 10-minute means remove it.

One step was not run: the whole drainage with no averaging and the cap at 1.2. The made-up cases suggest it would keep the peak and lose the sloshing. It is the next test to run before anyone changes the published setting.

### Checks on older notes

- **The default is unchanged.** `flood_basin.py 0.5 … 0.001 3 0.035` gives `work/flood_a50.npz` again: every depth frame, the peak map and the arrival map are identical.
- **Two printed sections are wrong.** The line called "narrows" crosses a bend of the wash twice, so its flow cancels: 177 m³ in the whole flood, when about 300,000 pass. The line called "below the lot" catches only part of the wash, 123,000 m³. Use the 100 m cuts in `books_a50.npz`. The figures for the mouth are sound.
- **The 8-minute shift holds up.** At the canyon model's inlet (481754.5 E, 4235916.5 N) the 6 m model passes 302,800 m³ by 2:21 p.m., peaks at 83 m³/s about 1:03 and passes 15 at 12:21. The three inflows moved 8 minutes later give 295,100 m³, 88 at 1:13 and 12:21. Six or seven minutes fits the whole curve slightly better.

## Run it again

```sh
flood_zone.py
flood_basin.py 0.5 a50chk 6 0.001 3 0.035 books   # then rename books_a50chk.npz to books_a50.npz
flood_trail.py a50 6
flood_trail.py a50 6 culvert=0.15 out=a50clog
flood_from_trail.py a50                            # then pack the other two views, as pipeline/README.md says
pack_trail_water.py a50
pack_trail_facts.py a50 a50clog
pack_trail_stream.py                               # last
```

On the MacBook Pro, busy with other work, `flood_basin.py` took about 4 minutes and `flood_trail.py` about 10, both on 6 threads. `avg`, `cfl` and `limit` after `flood_basin.py` change one setting at a time.

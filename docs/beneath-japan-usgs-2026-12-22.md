# USGS event data in Beneath Japan, December 22, 2026

This note records the decisions and checks behind the shaking, fault slip and tsunami layers in [Beneath Japan](/projects/beneath-japan/).

## Decisions

- **Depth from the USGS event pages.** The map used to end at a link to each event page. The earthquake card now brings in what those pages hold: the ShakeMap, the PAGER estimate of people in the shaking, and the finite fault model.
- **Shaking stays on land.** The colors show ShakeMap intensity on land only, and the lines continue over the sea. The rest of the land turns gray so that every color on it is shaking.
- **No casualty figures.** PAGER numbers are shown as people in each level of shaking, rounded to two figures.
- **No ranking by alert level, felt reports or tsunami flags.** USGS did not record those the same way over the whole period.
- **US units first.** Metric values stand beside them. The data files stay metric.
- **The tsunami is a model for this page.** USGS does not publish one. It is on the page because it matches four deep-ocean buoys, and the page shows that comparison next to the map.
- **No flooding.** The coast is a wall in the model. The page says that heights along the shore are not reliable.
- **Small faults are drawn over the earthquakes around them.** Off northeast Japan the aftershocks of 2011 would hide them.

## Results of the checks

| Check | Result |
|---|---|
| Earthquakes of magnitude 6 or more | 276, of which 195 have a ShakeMap, 88 have a PAGER estimate (in two of them it counts nobody) and 12 have a usable fault model |
| Direction of the ShakeMap grids | The coastline fits as read in 146 of the 154 maps with enough coast to tell |
| Highest USGS intensity on land against the packed grid | Median 0.19 lower in the grid, at most 1.52 lower |
| Seafloor movement against the USGS file for the same slip model | Up 5.32 m and 5.28 m, east 20.45 m and 20.04 m, north 14.55 m and 14.85 m |
| Buoy 21418, 552 km out | 1.88 m measured at 32.6 minutes, 1.76 m modeled at 31.8 |
| Buoy 21401, 988 km out | 0.68 m measured at 66.6 minutes, 0.88 m modeled at 63.8 |
| Buoy 21413, 1,244 km out | 0.79 m measured at 80.6 minutes, 1.01 m modeled at 80.5 |
| Buoy 21419, 1,308 km out | 0.56 m measured at 89.6 minutes, 0.76 m modeled at 86.8 |

## Data traps

- The `maximum-slip` field of older fault models holds something else. For Tohoku it says 19.2 m, and the largest patch moved 55 m. The script reads the patches.
- Some fault models start much deeper than the catalog depth. For the March 2022 earthquake off Fukushima the model starts at 63 km and the catalog says 41 km. The card says so when the gap is 8 km or more.
- The magnitude 7.1 earthquake of October 25, 2013, `usc000kn4n`, has a fault product without the patch file that the script needs, so its card has no fault slip.

## Rebuild

The scripts are in `projects/beneath-japan/`. Each takes a working folder outside the repository.

1. `fetch_events.py` downloads the USGS products, about 209 MB.
2. `prepare_events.py` writes `events.json` and `shake.bin`.
3. `prepare_tsunami.py` writes `tsunami.json` and the two `tsunami` pictures. It also needs `gmrt_wide/wide.asc`, a GMRT grid of 128–158° E and 26–48° N, and `dart/`, the 2011 files of the four buoys from the NOAA National Data Buoy Center. It runs for several minutes, and a second run gives the same files.

## Not done

The overview film on [the videos page](/projects/beneath-japan/videos/) was replaced later the same day. It shows the tsunami, and the shaking and slip of the 2016 Kumamoto earthquake. See [its note](beneath-japan-film-2026-12-22.md). The 30-second film was replaced later the same day and shows the tsunami, the shaking and fault slip of the 2016 Kumamoto earthquake, and the fault types. The page says what each film shows.

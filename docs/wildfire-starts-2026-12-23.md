# Thirty-three fire seasons in 3D, December 23, 2026

This note records the decisions and checks behind [the 3D scene](/projects/wildfire-starts/). It uses the same fire records as the [Day 4 maps](/notes/utah-wildfire-starts-by-cause/).

## Decisions

- **Height is time.** Each start lights up on the ground where the fire was, then rises as time passes. Places where people start fires every year become columns. A lightning storm becomes a flat sheet.
- **Five views share one set of controls.** They are 33 years, one season, the calendar, one storm and burned land. The view changes how much time fits in the height, and the lights move from one arrangement to the next.
- **The same records and colors as the posted maps.** The scene keeps the 41,117 records inside the UGRC boundary, yellow for natural causes and red for people. The 3,235 records with no cause are blue-gray and start switched off.
- **The glow on the ground is the posted density measure.** It is a Gaussian kernel with a 5 km standard deviation, from 3 to 80 starts per 1,000 km² per year on a log scale. It follows the time in view.
- **The storm is August 17, 2024.** It had 43 natural starts, the most in one day since 2013, and NOAA's public radar archive covers it. The 3D radar mosaic is one picture for every 10 minutes on a 3 km grid. The lightning layer gives strikes per minute in cells about 1 km wide, and those convert to whole numbers of strikes.
- **What is drawn.** The second of each strike, its spot inside the cell and the crooked path of each bolt are drawn. The page says this. It also says that a strike near a fire does not prove that it started the fire.
- **Burned land.** The shapes are the MTBS fires of 1992 through 2024 in Utah, cut at the state line. MTBS maps large fires only, so the scene does not show every burned acre.
- **Names.** A fire has a name in the scene only if it burned 1,000 acres or more. A small fire can carry the name of a person or a home.
- **Flashes.** The light in the cloud fades in and out over several frames. With reduced motion turned on, the bolts are hidden and the views change without moving.
- **Data in Cloudflare R2.** The heights, the ground pictures and the radar are 9 MB and load from the public bucket that the Moab scene uses. The other 0.7 MB is in `data/`.

## Sources

| Data | Source |
|---|---|
| Fire records | FPA FOD, 7th edition, from the Forest Service map service `EDW_FireOccurrenceCurrentEdition_01` |
| Burned areas | MTBS, from the Forest Service map service `EDW_MTBS_01` |
| Radar and lightning | NOAA MRMS archive on Amazon Web Services |
| Elevation | USGS 3D Elevation Program, 1 arc-second |
| Ground color | NASA Blue Marble |
| State line, highways, towns, lakes | UGRC, U.S. Census Bureau, Natural Earth |

The archive page of the Forest Service did not accept downloads from the script. The map service holds the same edition.

## Results of the checks

| Check | Result |
|---|---|
| Records in Utah | 41,117, the same as the posted maps |
| Natural, people, no cause | 22,377, 15,505 and 3,235, the same as the posted maps |
| Acres for each cause | Within 0.1% of the posted values |
| Lightning minutes in the archive | 1,312 of 1,321 |
| Strikes in Utah, 4 a.m. to 2 a.m. | 15,545 |
| Starts with a strike within 2 km earlier that day | 37 of 43. For comparison, 34% of Utah's land was within 2 km of a strike at some time that day |
| Smallest area with half of the starts, on 5 km cells | 4.9% of Utah for people, 9.4% for natural causes |
| Burned at least once, twice, three times, four times | 16,573, 3,073, 855 and 238 km² |

The yearly counts for natural causes in 1997 and 2005 differ by one from the table behind the posted animation. The totals agree. The cause is not known.

`tests/wildfire-starts.test.mjs` repeats the counts, the days, the acres, the strikes and the burned areas from the packed files.

## Rebuild

The scripts are in `projects/wildfire-starts/pipeline/`. They need Python with numpy, scipy, numba, rasterio, pyproj, shapely, pyogrio and Pillow, and the GDAL command line tools. The source files go in a working folder outside the repository.

1. `python fetch.py WORK` gets the source files. Name a part, such as `radar`, to get only that part.
2. `python build.py WORK` writes `local/web/`, which Git ignores, and `data/`. The storm takes about 40 seconds.
3. `python bucket.py push v2` uploads `local/web/` as a new version, then updates `scene.js` and `manifest.json`. Commit both. `python bucket.py pull` gets the published files on another computer, with no sign-in.

On a local server, add `?local` to the address to use `local/web/`. `?view=storm` opens a view, and `?view=season&year=2012` opens a season. The bucket accepts requests from the site and from local ports 8000 and 8765.

`plan.json` holds the map frame, the towns and the hours of the storm.

The card image is a screenshot of the scene. The address option `?shot` hides the controls.

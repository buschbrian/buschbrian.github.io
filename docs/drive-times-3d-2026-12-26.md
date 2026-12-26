# Drive times to five parks, in hours, December 26, 2026

This note records the rebuild of Day 13: [the 3D scene](/projects/utah-park-drive-times-3d/), [the 2D map](/notes/utah-park-drive-times/map/) and Day 13 in the 30-day explorer.

## Why

The first 3D scene laid flat colors over the real terrain. Height said nothing about the subject, so it was the 2D map at an angle. On a phone, the 2D map started below its own title and form, and a chosen town only filled a table.

## The idea

In the 3D scene, height is drive time. Each step is one 15-minute ring. With all five parks, the height is the time to the farthest one, so the land makes a bowl with its floor between Richfield and Salina. The drive time is a sheet of light that rises through it. Most Utahns live on a few steps along the Wasatch Front, so the jump from 17% at 4 hours to 63% at 4 h 30 min can be seen.

## Decisions

- **The posted figures stay.** Shares, town times and rings are the ones from November. No share is counted again from a grid.
- **Steps, not slopes.** The solve gives 15-minute rings, so the land has steps.
- **Drawn drives are not the source of the times.** They are likely routes on OpenStreetMap roads, and both pages say so.
- **Over 5 hours is flat.** With all five parks, the visitor centers of Zion and Canyonlands are there too, because each is more than 5 hours from another park.
- **The explorer keeps its flat view.** It opens from the posted map, which has the same colors. Its color now shows the terrain, the panel no longer covers Canyonlands, and it links to the new scene.
- **The posted still and the walkthrough video stay.** The video shows the first version of the map, and its caption says so.

## Two projections

The 3D scene and the explorer use an Albers projection centered on 40° N, 112° W, in kilometers. The 2D map uses one centered on 39.5° N, 111.5° W, in meters. Positions differ by about 50 km, so each has its own file of roads and routes.

## Checks

- The modeled time of the drawn route is within 5 minutes of the posted ring for 423 of 443 pairs of town and park. The largest gap is 10 minutes, from Tremonton to Capitol Reef.
- The 2020 residents add up to 3,271,616.
- The repacked areas of the 2D map are within 1 m of the old ones, and all 96 towns keep their times.
- `tests/drive-times-data.test.mjs` and `tests/drive-times-page.test.mjs` repeat the main checks.

## Limits

- Where two roads take almost the same time, the drawn one may not be the one behind the posted time. Cedar City to Bryce Canyon is drawn on SR 20.
- About 2% of the 1 km cells move one step so that the edges look clean. Islands and holes under 14 km² are left out of the 3D drawing.
- Tested in Chrome on a Mac with phone sizes in the same browser, not on a real phone, in Safari or in Firefox.

## Rebuild

The commands and sources are in `projects/utah-park-drive-times-3d/pipeline/README.md` and at the top of `notes/utah-park-drive-times/map/build.py`.

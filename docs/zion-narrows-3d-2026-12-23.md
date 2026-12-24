# The Narrows in 3D, rebuilt, December 23, 2026

This note records the decisions and checks behind [the Narrows scene](/projects/zion-narrows-3d/), the 3D version of the [Day 14 map](/notes/zion-narrows-lidar/). The first version drew 4.3 million lidar points as dots. Up close, the walls came apart into dots, and from the river there was not much canyon to see. The new version is a place to stand in. The points are still there, behind a switch.

## Decisions

- **The rock is a surface through the lidar points.** The usual elevation grid holds one height for each square, so it cannot hold an overhang, and the Narrows is made of overhangs. A closed surface through the points keeps them.
- **Tight walls get a second look.** Only a few laser pulses reach the foot of the walls, and the first sort left many of those points out. The first surface then closed the slot into tunnels. Two later steps fix that. One adds the sparse points on the walls and at the water. The other uses the pulses themselves: each return came down a clear line from the aircraft, so no rock may stand in that line. Where the surface crossed one, the walls are joined from the foot to the next points above.
- **The surface is solved in 32 pieces that overlap by 45 m.** With a margin of 14 m, neighbors filled the same gap in the lidar in different ways, and one wall had a tall hole in it. The wider margin fixed that. The next step closes any edge that still does not meet its neighbor. Then `patch.py` looks from 1,164 places along the walk for openings in the high walls and stretches rock across them. A patch stays only if it looks right from every one of those places.
- **The sun is real, and the bounced light is worked out in advance.** Direct sun comes from shadow maps for the date and time. Most of the canyon is lit by sun that has come off another wall, so that light is traced for 184 places of the sun and stored on the surface as 15 patterns.
- **What is measured and what is drawn stay apart.** The shape, the plants' places, the river's level and the sun are measured or computed. The beds and cracks in the rock, the leaves, the river bed, the waves and the loose stones are drawn. The page says so.
- **One chart holds the whole walk.** It shows where and when the sun reaches the water on the chosen date, and it is also the control for place and time.
- **The walk loads as you go.** The page opens on a rough copy of the canyon, then loads the whole canyon at a coarse level and the 150 m parts near the visitor. [The loading note](scene-loading-2026-12-24.md) has the times.
- **Data in Cloudflare R2.** The rock, the plants, the points and the photographs are 87 MB and load from the public bucket that the Moab and wildfire scenes use. The other 2 MB is in `data/`.
- **The explorer is not changed.** Day 14 in the 30-day explorer still draws the points.

## Limits

- **The feet of the walls are partly filled in.** Under leaning walls, few or no pulses reached the bottom. The script joins the wall straight from the water to the next points above. The scene's sentence about what is measured covers the shape in general, not each of these places.
- **Some high walls are smoother than the rock.** A few places high on the walls were hidden from the aircraft. The surface runs straight across them, with 125 patches where it had an opening. About a dozen small openings are left, and the page draws them as rock in deep shade. The largest is high on the wall by `?place=684`.
- **Small spikes at the water line.** In a few places, such as near `?place=1700`, a thin sliver of rock stands at the foot of a wall. Two changes to the step that lowers the river bed made them smaller and fewer. A third made them taller and was not kept.
- **The view past Orderville Canyon is a guess near the water.** Only a few pulses got down in the first 30 m past the end of the walk, so the two walls there were read from cross-sections by eye. The walk stops before it.
- **The miles are the ones in the note.** They follow the park's distances between the named places, so a mile on the page is not always 1,609 m along the drawn river.
- **A black picture, once.** The canvas went black one time at 320 pixels during testing. The exposure step now ignores values that are not numbers. The cause was not found, and it has not come back.

## Results of the checks

| Check | Result |
|---|---|
| Places on the walk where a visitor can stand | All 2,395, one every 2 m |
| River level | Falls all the way down |
| Miles at the four named places | The same as in the note |
| Sun height at noon on June 21 and December 21 | Within 0.05 degrees of the almanac |
| Open edges in the rock away from the joins between parts | 2,065 of 258,636 edge points. It was 125 before the patches, and a patch's edge sits just behind the rock around it |
| Edges more than 0.3 m from the next part, before and after the joins were fixed | 968 of 158,291 points, then none of 159,852 |
| Openings over 1 square degree and wider than 2 m, counted once for each place that sees them | 368 before `patch.py`, 134 after, all drawn in shade |
| Time for one picture, Apple M6, 1440 by 900 | About 20 ms. The scene lowers its resolution when a computer is slower |
| Widths checked | 320, 390, 768, 1024 and 1440 pixels |
| A part that does not load | Asked for again every 4 seconds. If the first files fail, the page says so and offers another try |

`tests/zion-narrows-3d.test.mjs` repeats the first four checks from the packed files. It also checks the rock when `local/web/` is there, and the sizes given on the page.

## Rebuild

The steps and the sources are in [the pipeline's README](../projects/zion-narrows-3d/pipeline/README.md). Then `python bucket.py push v1`, or the next number, uploads the large files as a new version.

The card image is a screenshot of the scene at `?place=1262&time=975&shot`. The address option `?shot` hides the controls.

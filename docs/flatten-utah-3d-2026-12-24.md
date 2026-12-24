# 79 ways to flatten Utah in 3D, December 24, 2026

This note records the decisions and checks behind [the 3D scene](/projects/flatten-utah-3d/) for the [Day 22 posters](/notes/79-ways-to-flatten-utah/). It replaces a page that opened Day 22 of the 30-day explorer. There, a lens covered much of the map, and color was the only sign of how far a projection was off.

## The idea

A projection’s scale factor `k` stretches a distance, and a height `h` above the ellipsoid shrinks it by `R / (R + h)`. The two cancel at `h = R (k - 1)`. So every projection is a surface with a height, and the error at a place is the gap between that surface and the ground: one foot per mile for each 1,207 m, or about 3,960 feet. The scene draws the surface as paper.

With the curve of the Earth drawn at the same stretch, the paper comes out straight across the line it is built on. That is the picture in most textbooks, here worked out from the real definitions.

## Decisions

- **Five systems in one row.** UTM, State Plane 1983, and the statewide, regional and low-distortion zones of 2022. The Navajo Nation system on the second poster is left out.
- **The sheets move.** Every corner has its height in all five systems, so the paper of one can settle into the next.
- **The ground reads the paper.** The paper is also drawn from above into a height picture. The ground takes its color from that, so the colors, the paper and the figures can’t disagree.
- **The cut has bands.** Its colors show what the error would be at each height between the paper and the ground.
- **Poster colors.** Teal, brown and the steps are the posters’. The three kinds of projection have no colors here, because teal already means a short mile. The lines on the paper show the direction instead.
- **Heights are 12 times too tall.** Close views of a zone use 4 or 7 times.
- **The explorer keeps its lens.** Day 22 there is the same as before, with a new link to this page.

## Leaning paper

The line a zone is built on is often far away from the zone. For 51 of the 79 it is outside, by up to 269 miles. The paper is level only at that line, so it leans over the zone. A plane fitted to the paper and one fitted to the ground lean the same way in 77 percent of the zones, and in 88 percent of the 50 where the paper climbs more than 5 m per km. Over Boulder Mountain (SR-12) the paper climbs 72 m per km and the ground 65.

That the zones were designed to lean is my reading of the numbers. I have not found it stated by the designers.

## Checks

Feet per mile on a 1 km grid, as on the posters:

| System | Posted | Rebuilt | Within 1 foot, posted | Rebuilt |
|---|---|---|---|---|
| UTM zone 12N | −5.2 to +2.0 | −5.22 to +2.01 | 17% | 17.1% |
| State Plane 1983 | −3.5 to −0.1 | −3.42 to −0.11 | 9% | 9.2% |
| 2022 statewide | −2.9 to +2.3 | −2.88 to +2.33 | 51% | 51.1% |
| 2022 regional | −1.9 to +0.9 | −1.89 to +0.92 | 97% | 97.1% |
| 2022 low-distortion | −1.4 to +0.5 | −1.39 to +0.54 | 99.8% | 99.8% |

`tests/flatten-utah.test.mjs` repeats this from the packed files that the page draws, and checks the zone counts, the areas and the figures in the text.

| View | Picture |
|---|---|
| UTM, cut open | [Bands between the paper and the ground](screenshots/flatten-utah-utm-cut.jpg) |
| Regional zones on a flat Earth | [Eleven sheets](screenshots/flatten-utah-regional.jpg) |
| SR-12 over Boulder Mountain | [A leaning sheet](screenshots/flatten-utah-boulder.jpg) |

## Limits

- One geoid height, −16 m, stands for all of Utah, as on the posters.
- Ground cells are 200 m, or 400 m on small screens. Zone outlines are simplified. The largest difference is 520 m for the regional zones, 94 m for State Plane and 57 m for the low-distortion zones. About 1.5% of the regional outline is off by more than 200 m.
- Lakes that are dry for years are drawn as land.
- The page was tested in Chrome on a Mac with an M6 chip and with phone sizes in the same browser, not on a real phone.

## Rebuild

`pipeline/fetch.py`, then `check.py` and `build.py`, take less than a minute together. The commands are at the top of each file. The data is 4.5 MB. The page loads no other terrain.

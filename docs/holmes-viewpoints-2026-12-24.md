# Where Holmes stood, December 24, 2026

The [Day 6 map](/notes/holmes-zion-panorama/) estimates where W. H. Holmes stood for his 1882 view of Zion by matching skylines. This is a test of that idea on a plate whose title names the place: the three sheets of the "Panorama from Point Sublime" in the same atlas.

## Result

| Method | Point Sublime | Zion |
|---|---|---|
| Skyline alone, with place, direction and scale unknown | Best places 4 to 23 km away | Not repeated here |
| Bearings of named summits | 34 m from the nearer of the two mapped positions of the point | A place 840 m west of the 3D page, where hills hide the view |
| Bearings and heights, from places that see every summit | Best places within about 100 m of each other, on the point | About 640 m northwest of the 3D page, with a poor fit |
| The largest miss, when the plate is laid down to make it as small as possible | 1.0 degree | 2.3 degrees |

"The 3D page" is the viewpoint of [the Zion scene](/projects/holmes-zion-3d/). It is about 120 m from the one published in the Day 6 note.

- **The bearings lead to Point Sublime.** Resampling the summits keeps the answer within about 350 m in 95 percent of trials. Three other solvers with random starts gave places 30 to 38 m from the mapped point.
- **The skyline alone was not enough there.** The horizon is nearly flat, so many places fit it. Holmes also spaced some features one or two degrees off, which a rigid match cannot allow for. The scripts for this test were lost in a restart, so its numbers cannot be checked again.
- **Most of the drawing is close.** Half of the 20 summits lie within 0.2 degrees of their true bearings. Isis Temple and Bill Williams Mountain are the farthest off, by 1.8 and 1.6 degrees.
- **Holmes stretched heights at Point Sublime too.** The best stretch is about 1.0 on the east sheet, 1.27 on the south and 1.47 on the west. The 1.25 used for Zion is in the same range.
- **No single place explains the Zion plate.** Some 2,300 spots on a 50 m grid see all eight summits. The best fits put most of the error on Smithsonian Butte and Eagle Crags, the two ends of the picture and its nearest large features. Holmes may have moved them to frame the view, or joined sketches from more than one spot. Some summits may also be named wrongly here. The test cannot tell which.
- **The Zion viewpoint is less certain than the note says.** The note gives a few hundred meters. Leaving out Eagle Crags alone moves the best spot 2.5 km, so this test does not offer a better place.

## Pictures

Each plate is above the terrain seen from the place that the bearings give, at true heights. Red circles mark the same summits in both.

![The east sheet above the same view in the terrain model.](screenshots/holmes-sublime-east.jpg)
![The south sheet above the same view in the terrain model.](screenshots/holmes-sublime-south.jpg)
![The west sheet above the same view in the terrain model.](screenshots/holmes-sublime-west.jpg)

## Method

`scripts/holmes-viewpoints/` holds the scripts. `marks.py` lists the summits, `resect.py` uses bearings alone, `sight.py` adds the line of sight, and `both.py` adds heights. `resect.py` tries every point of a 200 m grid over 40 by 30 km and has no first guess. `sight.py` and `both.py` search a smaller box around each place.

I read the summits off the scans with the help of a terrain view drawn from Point Sublime, so the choice of summits was not blind. That matters most for the line of sight, since every summit was known to be in view from the point. Their positions come from the terrain model. Buttes were kept only within 50 m of a mapped name. The Zion summits had no such rule, and Crater Hill, Wire Valley Knoll, Cougar Mountain and The Watchman are less certain than the others.

Two earlier methods failed at Point Sublime and are not kept: the skyline match in the table and a match of all the ridge lines.

```sh
for area in sublime zion; do for part in near far; do python ground.py SOURCE $area $part; done; done
python resect.py
python resect.py zion
python sight.py SOURCE sublime
python sight.py SOURCE zion
python both.py SOURCE sublime
python both.py SOURCE zion
python picture.py SOURCE OUT
```

## Sources

- W. H. Holmes, "Panorama from Point Sublime", Atlas Sheets XV to XVII, and "The Temples and Towers of the Virgen", Atlas Sheet IV, in C. E. Dutton, *Tertiary History of the Grand Cañon District*, 1882. Scans: Library of Congress, Geography and Map Division, [g4332gm.gnp00002](https://www.loc.gov/resource/g4332gm.gnp00002/?sp=16), images 5 and 16 to 18
- USGS 3D Elevation Program, 1/3 and 1 arc-second
- USGS Geographic Names Information System

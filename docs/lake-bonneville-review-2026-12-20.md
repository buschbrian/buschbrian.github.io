# Lake Bonneville web review, 2026-12-20

The goal is to match the C++ atlas in an interactive Three.js page.
The web page includes the lake, the basin, Deep Time, a guided tour and local water histories.
The branch is `codex/lake-bonneville-web` in `buschbrian/buschbrian.github.io`.
The tested renderer is `17adff8`. Its parent `0d8c4e5` has the earlier lighting and outlet.
The first web map is `d230417`.

## Open the map on another computer

From a clean portfolio checkout, read `AGENTS.md` and check `git status --short --branch`.
Before the PR merges, use the following commands from the repository root.

```sh
git fetch origin
git switch codex/lake-bonneville-web
git log -1 --oneline
python3 -m http.server 8872 --bind 127.0.0.1
```

On Windows, use `python` in place of `python3`. After the merge, use the updated `master` branch.
Open `http://127.0.0.1:8872/projects/lake-bonneville/` in a browser with WebGL 2.
The site uses root-relative paths. Serve the full checkout. The page uses the Three.js files in the map challenge explorer.
The exported grids are in Git. Previewing the site requires no build, C++ checkout or Blender installation.

## Start at the outlet

Click **Flood** to watch the lake drop. Click **Provo** to return to the basin.
In the guided tour, watch seconds 42 to 52. The camera approaches Red Rock Pass and pulls back toward the Snake River.
To pause at a reference frame, run `window.bonneville.seekTour(42)` in Chrome DevTools after the map loads.
Use **End tour** to return to the map.

| Tour time | Reference at 1440 × 900 | What to compare |
| --- | --- | --- |
| 35 s | [Highstand](screenshots/bonneville-highstand-35.jpg) | Lake depth colors, ridge contrast and distant terrain |
| 42 s | [Red Rock Pass](screenshots/bonneville-zenda-42.jpg) | The lake edge, the Zenda area and the transition to Marsh Creek |
| 49 s | [Flood route](screenshots/bonneville-flood-49.jpg) | The route to the Snake River and the orange highstand outline |
| 85 s | [Deep Time](screenshots/bonneville-deep-85.jpg) | The flood band, haze and shadow on the terrain |

The native reference checkout was `lake-bonneville-cpp` at `0efed77`.
If the original frames are available, compare `shots/tour-v2/f00840.png` and `f02040.png` at 35 and 85 seconds.
The web camera takes a closer path at the outlet. Compare the geography there.

## Priorities for the next pass

1. **Check the outlet geography first.** Compare the Zenda marker and the start of the flow with the
   [Janecke and Oaks study](https://digitalcommons.usu.edu/geology_facpub/79/) and the
   [Idaho State University flood account](https://www.isu.edu/digitalgeologyidaho/bonneville/).
   The old straight segments crossed ridges. The current route uses a valley floor and modern USGS stream lines.
   These include artificial paths through American Falls Reservoir. The precise ancient channel, width and travel time remain uncertain.
   Check the junction with the receding lake at 42, 49 and 51 seconds before changing the animation.
2. **Check the rendering on a second GPU.** Compare the western horizon at 85 seconds and the shadow during a cutaway.
   Look for flicker on narrow ridges during the camera move. Test **Flood** in portrait mode on a physical phone.
   Keep the pass and the downstream direction readable. The current phone checks used Chrome emulation.
3. **Measure loading before adding more detail.** Chrome reported about 24.6 MB for the page on the local server.
   If the first view is slow, measure the cost of loading the western terrain and outlet separately.
   Retest the first **Flood** click and the tour after any change to loading.
4. **Decide when to list the page.** The PR adds a direct URL. When the map is ready to feature, add links from
   the Projects and 3D maps pages on the current default branch. Check their scene counts and descriptions.

## Data and code

All paths below start at `projects/lake-bonneville/`.

- `lake.js` controls playback, selections and local histories. `tour.js` holds camera keys.
- `scene.js` draws the basin, labels and outlet. `deep.js` draws the western terrain and the time sculpture.
  `light.js` applies haze, tone mapping and the changing shadow of the sculpture.
- `model.js` reads the 270 m lake grid. The lake model stops at the outlet.
  Keep the illustrative flood route out of area, volume and local inundation calculations.
- `export.py` reads the frozen input pack and native checkout. `relief.py` computes lighting for a fixed northwest sun.
  The surrounding terrain uses a 1.08 km grid.
- `outlet.py` reads the 90 m terrain and two USGS GeoJSON files. Its header lists the query settings.
  The source rasters, pack, native frames and raw stream downloads are separate from the portfolio.
  Save the input files and check their versions before generating new grids. A fresh USGS query can change the route.

## Verification at 17adff8

The 73 reference levels matched the expected wet cell counts. The largest absolute volume difference was below 0.016%.
The reference comparison used the separate model data. The portfolio tests alone do not repeat that comparison.

The 90-second tour completed in Chrome. The final shoreline and label changes were checked at individual tour frames.
Checks covered 320, 768, 1024 and 1440 CSS pixels, keyboard navigation, reduced motion, cutaway and place selection.
Repeat the visual checks after renderer changes. From the portfolio root, run the site checks below.

```sh
node --check assets/js/site.js
npx --yes html-validate@11.6.2 "**/*.html"
git diff --check
```

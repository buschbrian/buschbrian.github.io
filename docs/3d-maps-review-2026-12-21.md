# 3D maps review, 2026-12-21

This review covers the 21 scenes on the 3D maps page, the 30 Day Map Challenge explorer and the local Lake Bonneville files.
It asks what each one would gain from the methods used in the
[Lake Bonneville rebuild](lake-bonneville-rebuild-2026-12-21.md).

Each page was opened in Chrome at 1440 × 900 on Intel Iris Xe graphics, from a local server.
Frame time is the middle value of 90 frames during a scripted drag. Under 17 ms feels smooth.
A value near 6 ms is the refresh rate of the screen, so it shows only that the page kept up.
Each page was opened once and judged from its first view. "No quick gain seen" does not mean a full review.
Download is an estimate of what GitHub Pages sends. GitHub Pages compresses `.bin` and `.json` files, so this is
less than the size on disk. No page showed an error from its own code.

## Best next steps, in order

### 1. Rebuild "If the lake came back" with the Bonneville engine

This is the largest gain on the site. It is the same kind of map as Lake Bonneville, and the older of the two.

- The lake is a flat pastel shape. The Bonneville water shows depth, shallows and the lake bed.
- The shore has visible steps. One texture of lake planes gives a smooth shore at every level.
- The panel covers Farmington Bay and the south end of the lake.
- "Promontory Point" prints over "Fremont Island", and "Spiral Jetty" touches "North Arm".
- The page sends about 30 MB. Packed the new way, the elevation grid goes from about 11 MB to 1.8 MB at 0.1 m,
  and the whole page would be near 10 MB.

Keep the flood rules, the walls and the posted figures as they are.

### 2. Fix the shared explorer once, for ten pages

Ten pages and the 30 Day Map Challenge explorer load the same terrain and the same frame.

- **Terrain download.** Each page sends 16.3 MB of shared terrain before its own data.
  The heights are stored as 32-bit decimals. As whole meters, packed, they take 2.8 MB. The relief picture as WebP takes
  about 2.2 MB. That removes about 11 MB from every page.
- **Blur.** Depth of field is on by default. It blurs data at the front and back of the map: ski runs, reservoir
  tubes, trees in the Narrows. Turn it off by default on single map pages and keep the button.
- **Panel.** The panel covers part of the subject on most pages. Aim the camera at the open part of the window,
  as the Bonneville page does.
- **Labels.** Hide the lower priority label when two would touch, and never place one under the panel.
- **Size note.** The opening pages give the size on disk, up to 73 MB. The estimated download is 23 to 56% smaller.

### 3. Give the ski runs and the reservoirs a stronger first view

- **Ski runs.** The runs are the subject, but they are hard to find in the first view. Start closer, draw the lines
  wider with a pale edge, and calm the snow and rock texture under them.
- **Western reservoirs.** The tubes are small and gray-blue on dark gray land, and the panel covers the lower Colorado River.
  A lighter land, taller tubes and a start over one basin would help. This is also the slowest page at 34 ms per frame.

### 4. Make a film of the new Lake Bonneville tour

The page now draws the tour better than the frames saved from the C++ app. The method for films from a web map is already
worked out. This needs no new data.

## Every scene

| Scene | Download | Frame | Finding |
| --- | --- | --- | --- |
| Lake Bonneville | 21 MB | 12 to 24 ms | Rebuilt today |
| If the lake came back | 30 MB | 17 ms | Rebuild. See step 1 |
| Western reservoir storage | 17 MB | 34 ms | Weak first view and slowest. See step 3 |
| Utah ski runs | 23 MB | 18 ms | Runs are hard to see. See step 3 |
| 79 ways to flatten Utah | 19 MB | 27 ms | Clear and striking. Gains from step 2 |
| Where a raindrop ends up | 21 MB | 21 ms | Good. Gains from step 2 |
| Drive times to five parks | 17 MB | 19 ms | Panel cuts off "Canyonlands". Gains from step 2 |
| Forty years of ground | 20 MB | 19 ms | Good. Gains from step 2 |
| Holmes's Zion | 20 MB | 12 ms | Good idea. Blur hides the ink lines it is about. Gains from step 2 |
| Canyon Overlook | 39 MB | 15 ms | Good. The 11 MB elevation grid can be packed |
| The Narrows | 56 MB | 18 ms | Good up close. Send a coarse set of points first, then the rest |
| Great Salt Lake sculpture | 8 MB | 8 ms | No quick gain seen |
| The Subway | 8 MB preview | 13 ms | No quick gain seen. The full model loads only on the live site, because its storage accepts no other address |
| Park sound | 1 MB | 6 ms | No quick gain seen |
| Scent Strata | 1 MB | 6 ms | No quick gain seen |
| Where Utah gets dark | 3 MB | 9 ms | New today. No quick gain seen |
| Beneath Japan | 4 MB | 6 ms | Rebuilt today. No quick gain seen |
| Wasatch avalanche paths | 12 MB | 12 ms | Updated today. No quick gain seen |
| Grosvenor Arch | Not measured | Not measured | Only the opening page was checked. The model loads only on the live site, because its storage accepts no other address |
| Two ways into the Subway | Not measured | Not measured | The two routes are thin lines under the photo pins and hard to follow. Wider lines would help. The test browser stopped responding during the drag, cause unknown |
| The Lines Moved Too | 2 MB | 6 ms | No quick gain seen |
| 30 Day Map Challenge explorer | 18 MB | 12 ms | Gains from step 2 |

## Local Lake Bonneville files

- **C++ app** (`lake-bonneville-cpp`). Its water model is still the reference, and the test on this site checks against it.
  The web page now has the newer drawing, so new drawing work belongs there.
- **Python pipeline** (`D:\GIS\bonneville`). Still the source of the 270 m grid, the 90 m terrain and the rebound.
  The 360 m ring for the new light is in `data\ring`.
- **Known limits of the model.** Volumes run 2 to 4% above published estimates and central shorelines about 9 m high.
  Rebound is instant and elastic. A better drawing does not change these. A model that lets the ground respond over time
  would be a research project of its own.

## Methods worth reusing

- **Pack grids.** `save_grid` in `projects/lake-bonneville/export.py` and `unpack` in `model.js`. About 4 to 6 times
  smaller than the raw files, with no loss beyond the chosen rounding.
- **Tree of terrain squares.** `terrain.js`. Detail near the camera, one draw call, no visible seams.
- **Smaller copies of each grid.** `heights` in `scene.js`. Stops ragged shores and flicker from far away.
- **Compile early.** `prepare` in `scene.js`. The pause when Deep Time opens went from 1,085 ms to 60 ms.

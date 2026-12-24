# Eight more live days in the 30-day explorer, December 23, 2026

Several challenge maps had a separate 3D page but were still flat cards in [the explorer](/projects/30-day-map-challenge-explorer/). This change opens them as live days, and adds Day 3, which also has [a new page of its own](drought-block-2026-12-23.md). The explorer goes from 11 live days to 19.

## The new days

| Day | What it shows | Data |
|---|---|---|
| 3 | Weekly drought maps since 2000 as a solid block | From `projects/drought-block/data/` |
| 4 | 37,882 wildfire starts rising over Utah | From `projects/wildfire-starts/data/` |
| 10 | Earthquakes and two sinking plates under Japan | From `projects/beneath-japan/` |
| 11 | Sound in five national parks, on five blocks at one scale | From `projects/park-sound/`, plus five shade pictures of 0.35 MB |
| 17 | Sun and shade in the Left Fork on November 12, 2026 | From the Day 17 3D page, plus `day17.json` |
| 19 | The Grand Staircase by rock or plants, with a 200-foot band | From `projects/scent-strata/`, plus `day19.json` |
| 26 | Water raised above four rivers | From `projects/four-rivers/data/` |
| 28 | Cliff edges near Moab, with measured drops | From the public bucket of `projects/moab-exposure/` |

Each day has one main idea and links to its full scene. The link comes from `full` in `assets/days.json`.

## Added next: Day 27

Day 27, the San Rafael Swell, opened after [its 3D page](san-rafael-swell-3d-2026-12-23.md) was published, which makes 20 live days. It reads a 0.78 MB grid, `assets/explore/day27.bin`, averaged to 100 m from that page's own files by `scripts/map-challenge-explorer/day27_grid.py`. Heights in the hover notes are those averages. The layers above today's ground are estimates, as on the full page.

## Decisions

- **One set of numbers.** The days read the same files as the full scenes, so the counts and measurements agree.
- **Day 17.** The ground shade is worked out in the browser on a 12.5 m mesh. The posted model used finer terrain. The minutes in the panel are the posted totals. The bar and the walker's sun or shade were read off the posted chart, because no file holds them minute by minute. The bar has 64 minutes of sun on the way out, and the posted total is 68.
- **Day 19.** The full scene colors the ground by plants. The rock bands here are new: five dipping surfaces fitted to Utah Geological Survey and National Park Service maps through Macrostrat (CC BY 4.0). They match the mapped bedrock in 78% of cells and are within one band in 99.8%.
- **Day 28.** The glow starts at a drop of 164 feet, as on the posted map. The whole map uses 20 m cells, and a chosen edge uses 1 m lidar. The drawn rim is smoothed a little, but the drops are measured on the grid before smoothing.
- **Graphics memory.** Only the last four days seen keep their buffers and textures on the graphics card. Three.js sends the others again when they are next drawn.
- **Labels.** A day opened a second time could leave its labels in the top left corner. The labels are now placed again. Labels also stay clear of the title.
- **Opening view.** The cards stand left of center on a wide screen, so the longer list of live days does not cover them.
- **Tours.** "Dry years" and "Sound, smell, feeling" are new. Two older tours have one more stop each. A new day returns to the state its caption describes, whatever an earlier visit left there.

## Limits

Opening every day in one visit uses more than 1 GB of memory in the browser. Computers handle that, but a phone may not.

## Rebuild

`scripts/map-challenge-explorer/day11_shade.py` and `day19_rock.py` make the small files for those days.

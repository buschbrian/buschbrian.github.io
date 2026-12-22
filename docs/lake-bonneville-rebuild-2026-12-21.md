# Lake Bonneville rebuild, 2026-12-21

This note follows [the first web review](lake-bonneville-review-2026-12-20.md).
The water model, the lake levels and the sources are the same. The drawing is new.
The branch is `lake-bonneville-rebuild`.

## What changed

| | Before | Now |
| --- | --- | --- |
| Map area at 1440 × 900 | 559 px tall | 701 px tall, with the story on a card over the map |
| Views | Lake, Basin, Deep Time | Lake, Basin, Weight, Deep Time |
| Basin relief | 270 m light | 90 m light and 90 m shore detail up close |
| Land around the basin | 1.08 km light | 360 m light out to about 560 km east and west, then 1.08 km |
| Water | One color ramp by depth | Light through the water to the lake bed, with soft shallows |
| Old shorelines | Highstand | Stansbury, Bonneville, Provo and Gilbert |
| Tour | 90 s | 110 s, with a chapter on the weight of the lake |
| Page weight on a local server | 24.6 MB | 22.7 MB, and the last 8 MB arrive after the map appears |
| Time to a finished map, local server | 4.3 s (median of 3) | 2.8 s (median of 3) |

## Reference views

Run `window.bonneville.seekTour(35)` in the browser console after the map loads.
The old Deep Time view was at 85 s. It is now at 104 s.

| Tour time | Before | Now |
| --- | --- | --- |
| 35 s | [Highstand](screenshots/bonneville-highstand-35.jpg) | [Highstand](screenshots/bonneville-rebuild-highstand-35.jpg) |
| 42 s | [Red Rock Pass](screenshots/bonneville-zenda-42.jpg) | [Red Rock Pass](screenshots/bonneville-rebuild-pass-42.jpg) |
| 49 s | [Flood route](screenshots/bonneville-flood-49.jpg) | [Flood route](screenshots/bonneville-rebuild-flood-49.jpg) |
| 80 s | None | [Weight](screenshots/bonneville-rebuild-weight-80.jpg) |
| 104 s | [Deep Time](screenshots/bonneville-deep-85.jpg) | [Deep Time](screenshots/bonneville-rebuild-deep-104.jpg) |

## Decisions

1. **One texture holds every shoreline.** For each 270 m cell the page works out the flat lake level whose
   shore would pass through it after the land rose. The graphics card compares that level with the current one.
   The old page drew the shore from the connection grid, which is right for counting but shows its 270 m cells up close.
2. **Terrain is a tree of squares.** Near squares are small and far squares are large. The whole West is one draw call.
   `terrain.js` chooses the squares and `shaders.js` hides the seams.
3. **Lossless for numbers, lossy for looks.** Grids that feed area, volume or a local history are packed without loss (`.gz`).
   Only pictures of light use lossy WebP. The 90 m shore detail is lossless, but no number uses it.
4. **The Weight view is new.** It lifts the basin off a sheet that shows the modeled sag, stretched 800 times.
   The first review had this effect only as a sentence. The lines on the sheet are 10 m apart.
5. **Relief stays at three times.** The outlet route is still an illustration and stays out of every number.
6. **Below sea level is not sea.** The shader names three dry areas so that Death Valley, the Salton Trough and the
   Delta islands do not turn blue.
7. **Water motion stops after 20 seconds** without input. Reduced motion keeps it still.

## Files

All paths start at `projects/lake-bonneville/`.

- `model.js` reads the grids and answers every question about levels, area, volume and place.
- `scene.js` sets up the map, the camera, the labels and picking. `shaders.js` colors the land, the water and the sky.
- `terrain.js` is the tree of squares. `solid.js` is Deep Time. `tour.js` holds the camera keys.
- `export.py` builds the data from the frozen model pack. `relief.py` works out the light.
  `ring.py` fetches the 360 m terrain. `outlet.py` draws the flood route.
- `outlet.py` was changed to write `route.gz` but was not run again, because the raw stream files are not on this computer.
  The route in `route.gz` is copied from the old file and is identical.

## Checks

- `tests/lake-bonneville.test.mjs` compares all 73 levels with the native model. Wet cells match exactly.
  Volume is within 0.05%.
- Ground, uplift, connection, threshold and surrounding heights are equal, value by value, to the grids on `master`.
- The full tour ran twice in Chrome on Intel Iris Xe graphics at 1440 × 900. An earlier build ran at 41 to 82 frames
  per second by chapter. The final code ran at 66 to 93, and its longest frame was 67 ms.
- Checked at 320, 390, 768, 1024, 1440 and 1920 px, with a keyboard, with reduced motion, and with the cutaway and places.
- Not checked: a physical phone, a second graphics card, Safari or Firefox. At 320 px the Deep Time scale was moved
  below the compass at the end, and that last move was not looked at in a browser.

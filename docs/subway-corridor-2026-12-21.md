# Subway corridor and 3D navigation pilot, December 21, 2026

This note records how far the free camera on [the Subway scene](/projects/zion-subway/) can leave the route of the video, and how the shared navigation module was checked on the two pilot pages.

## How the corridor was measured

I served the repository with `python -m http.server` and opened `projects/zion-subway/` in Chrome at 1440 × 900 CSS pixels with the full 2,000,000-splat model. A temporary hook in `app.js` (not committed) moved the camera a set distance from the route without turning the view. Distances are in meters: model units × `meters_per_unit` (7.427).

I checked stops 1 (open water), 4 (the tube) and 6 (the narrow bend) looking upstream, then samples 90, 190 and 370 between stops looking back, to the side, up and down.

Looking upstream at the stops:

| Offset from the route | Stop 1 | Stop 4 | Stop 6 |
|---|---|---|---|
| 1 m to the side | Holds | Holds | Holds |
| 1.5 m to the side | Not checked | Holds with 2 m up | Holds |
| 2 m to the side | Holds | Wall fills the edge | Loose splats on the near wall |
| 3 m to the side | Holds | Inside the wall | Inside the wall |
| 1 m up | Holds | Holds | Holds |
| 2 m up | Holds | Overhang closer, holds | Holds |
| 3 m up | Holds | Into the overhang | Holds, some loose splats |
| 0.5 m down | Not checked | Holds | Holds |
| 1 m down | Not checked | Streaked floor | Under the rock surface |

Between stops, at 1.5 m to each side, 2 m up and 0.5 m down, looking back, to the side, up and down:

- **Sample 190:** the rock reads as rock but softer at every offset. Looking up and down from 2 m up holds.
- **Sample 370:** the same, except that 1.5 m to the left puts the camera against the wall.
- **Sample 90:** smeared in seven of the eight views. It is also smeared on the route looking forward, while samples 60 and 120 are sharp (`subway-corridor-sample90-on-route.jpg`). The softness comes from thin coverage in that fast stretch of the video, not from the offset, so no corridor size fixes it.

## Corridor size

The free camera stays within **1.25 m (4 ft) to the side, 2 m (7 ft) above and 0.5 m (1.6 ft) below** the nearest point of the route. The narrow sections set the limit. At 1.5 m to the side, stop 6 is the last clean offset and sample 370 reaches the wall, so 1.25 m leaves a margin. At 2 m up the model holds everywhere I checked, and at 1 m down the camera reaches the floor. The values are in `CORRIDOR` in `projects/zion-subway/app.js`.

The corridor limits position only. Looking back down the route is smeared even with the camera on the route, because the video looked upstream (see `subway-corridor-on-route.jpg`), so no corridor size fixes that.

## Evidence

- `docs/screenshots/subway-corridor-stop1.jpg`, `subway-corridor-stop4.jpg` and `subway-corridor-stop6.jpg`: on the route, 1 to 3 m to the right, 2 m to the left and 1 to 3 m up, at each stop.
- `docs/screenshots/subway-corridor-limits.jpg`: 1.5 m to each side and 0.5 m and 1 m down at stop 6, and 0.5 m and 1 m down and 1.5 m to the side at 2 m up at stop 4.
- `docs/screenshots/subway-corridor-look-around-90.jpg`, `-190.jpg` and `-370.jpg`: samples 90, 190 and 370, looking back, to the side, up and down at the corridor edges.
- `docs/screenshots/subway-corridor-sample90-on-route.jpg`: on the route at sample 90 looking forward and back, and at samples 60 and 120 looking forward.
- `docs/screenshots/subway-corridor-on-route.jpg`: on the route at samples 190 and 370, looking back and forward, and 1.25 m to the left at sample 370.

## Navigation module

`assets/js/nav-controls.mjs` wraps the three.js `OrbitControls` that each page already loads through its import map, so it adds no dependency or build step. It uses only the public `OrbitControls` API, which is the same in the vendored r187 copy (Subway) and the r160 copy from jsDelivr (Left Fork).

- Drag orbits the point under the pointer. The module turns the camera and target together around that point, so the view does not jump when a drag starts.
- The wheel and pinch zoom toward the pointer. The target is kept at least 1% of the scene size ahead of the camera, so the zoom keeps moving instead of stopping at the target.
- A double-click or double-tap flies to the point under the pointer.
- Left-drag orbits. Right-drag, Shift-drag or two fingers pan. The wheel or a pinch zooms. W, A, S, D or the arrow keys move, Q and E go down and up, and R or Home resets the view.
- With reduced motion, fly-to moves are instant and there is no damping or spin.
- The farthest distance comes from the scene bounds and the field of view. A floor clamp keeps the camera above the terrain on the Left Fork page, and a corridor clamp keeps the Subway free camera on the route. Each clamp moves the camera and target together, so it does not turn the view.

## Results of the checks

Behaviour results are from commit `dfe7f8f` on `shared-3d-navigation`. The width screenshots are from the working tree before the commits; the code changed after them only in focus handling, zoom speed, key taps and the `free` declaration.

- **Subway, free camera.** At the start of a drag, the camera turned 0° and moved 0. Right-drag and Shift-drag panned without turning the view. The camera stayed inside the corridor:
  - 30 wheel steps moved 0.2 m to 0.3 m each and did not stall.
  - With D, A, E and Q held for 3 to 6 seconds, the camera stopped at 1.25 m to the side, 2 m up and 0.5 m down.
  - After the free camera was turned off, the camera was back on the route (0 m offset).
- **Subway, route view after the free camera.**
  - Key 4 turned the free camera off and stopped exactly at the stop (0 m), with the video compare available.
  - T started the walk, and the slider turned the free camera off and moved to 20%.
  - The wheel and W moved along the walk again (20% to 26%, then to 31%).
- **Left Fork terrain.**
  - At the start of a drag, the camera turned 0° and moved 0. Right-drag and Shift-drag panned without turning the view.
  - Each wheel step moved about 10% of the distance to the ground under the pointer, from 1,310 m down to 24 m. The floor clamp held.
  - Top view and reset flew to the right positions, and a double-click flew to the spot under the pointer.
  - A real click focused the canvas without a focus ring, and Tab focused it with a visible ring.
  - Real key presses of W and the left arrow moved the camera.
- **Touch, 768 px with touch emulation.** One-finger orbit, pinch, two-finger pan and double-tap all worked on both pages, and none of them turned the view at the start of the gesture. A pinch that spreads the fingers to 4 times their distance moves the camera 3/4 of the way to the point between them. Chrome DevTools MCP has no touch input, so these tests used synthetic pointer events with `setPointerCapture` replaced by an empty function. They test the code path, not touch on a real device.
- **Widths.** `docs/screenshots/nav-pilot-subway-widths.jpg` and `nav-pilot-left-fork-widths.jpg` show both pages at 320, 768 (touch), 1024 and 1440 CSS pixels. Neither page scrolls sideways at any width.

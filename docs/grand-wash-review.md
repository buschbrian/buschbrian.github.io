# Grand Wash flood review and six prompts for the next pass

Review of [portfolio PR 169](https://github.com/buschbrian/buschbrian.github.io/pull/169), `master` at `19255ca`, public data `v2`. The event occurred June 23, 2022. The project notes are dated December 23, 2026.

## Pick up the work on another machine

Read the [build notes](grand-wash-flood-2026-12-23.md) and the [pipeline setup guide](../projects/grand-wash-flood/pipeline/README.md). Check the revision and data version before comparing new results with this baseline. The visual review can use the published files. A full flood run needs the private model archive described in the setup guide.

Start with prompt 1. The two documented solver configurations change three settings together. Use prompt 2 to test one change at a time. Prompt 3 covers the weather record. For a graphics pass, use prompt 5 to make a comparison, then give prompt 4 to a reviewer who has not seen the implementation. Finish with prompt 6.

These are proposed experiments. The published scene still uses `a50`.

## The story to test

Can someone see how rain upstream puts water around the trucks while the parking area stays dry? Can they tell what evidence supports that story? Keep the same clock as they change views. Let them compare a fixed camera before the rise, during the rise and near the modeled peak. Follow the rain from the storm through the tributaries to the waterfall, the road and the canyon. Give them an easy way to return to free exploration.

| Storm | Trailhead | Canyon |
| --- | --- | --- |
| ![Rain falls over the Grand Wash drainage.](screenshots/grand-wash-flood-storm.jpg) | ![Trucks stand in water below the parking area.](screenshots/grand-wash-flood-trailhead.jpg) | ![Muddy water runs between wet canyon walls.](screenshots/grand-wash-flood-wash.jpg) |

The storm silhouette and the scale of the canyon already work. In the wide trailhead still, haze and similar soil and water colors make the flooded road hard to pick out. The canyon has strong white highlights in the foreground. Only motion can tell us whether they show the current or slide over the surface. Use the original images in docs/screenshots for full resolution.

## Paste this context before each prompt

> Work on the personal portfolio at projects/grand-wash-flood/. Read `AGENTS.md`, `docs/grand-wash-flood-2026-12-23.md` and `projects/grand-wash-flood/pipeline/README.md`. Report the Git revision, data version, files you actually read and evidence you could not access. Preserve the static site, vendored `Three.js`, camera coordinates and published a50 baseline. Keep all comparisons local. Never publish or overwrite R2 data. Separate observations, estimates, model results and artistic choices. State what evidence would change your conclusion. Follow the project checks for any edits. Stop after two unsuccessful repairs. Leave release approval to the project maintainer.

Use one prompt at a time. Give the reviewer the baseline artifacts before sharing the builder's explanation. Use Neon only for a requested review of personal material. Keep credentials, private archives and unrelated material out of the review.

## 1. Astra | Isolate the largest numerical uncertainty

> Read only. Trace the sharp and smooth branches through `pipeline/flood_basin.py`, `swe.py`, `flood_local.py` and `score.py`. Build a table of every difference, including the timestep factor (0.6 or 0.5), discharge limiter (1.5 or 1.2) and neighboring flux average. Design a comparison that holds the other two fixed. Include a level pool, a narrow steep channel and a wetting front with a known water budget. Specify how to track input, actual losses, storage, outflow and residual per domain. Identify where the code clips, filters or shifts flow. Explain which outputs could distinguish numerical artifacts from plausible changes in the storm. Give the smallest first experiment and a reason to stop. No code changes.

The notes report about 90 versus 47 m³/s at the highway. The runs compare configurations. They do not isolate smoothing. The 15 m³/s crossing is a diagnostic. A reported road closure does not establish a discharge threshold.

## 2. Opus | Build a repeatable comparison

> Implement the approved first experiment on a local branch. Keep the original commands and defaults unchanged. Give each run a unique tag. Save the input hashes, actual numerical settings, rain multiplier, initial loss, continuing loss, roughness, grid size, timestamps and filtering. Reproduce both baselines first. Then change only the averaging setting at fixed timestep policy and limiter. Report time series and cumulative water balance before and after filtering. Compare the three incoming flows, the below-lot section, narrows and mouth. Distinguish actual model output from a test fixture. If work files are unavailable, run only the synthetic cases and name the missing inputs. Do not tune rain to recover a desired arrival time.

Follow-up after the basin comparison. In `flood_local.py` the wash receives three summed inflows shifted eight minutes. Locate the actual 1 m inlet in EPSG:26912. Extract a section there from the 6 m model if possible. Compare its volume, first rise and peak to the shifted sum. The existing narrows section is downstream of that inlet. Use it as a separate check. Test the lag before changing it.

## 3. Astra | Audit the storm and the clock

> Reconstruct one MDT and UTC timeline from the GOES cloud tops, lightning, KICX volumes, MRMS rates, the local rain shown on screen and both flood outputs. For each, list the product, units, footprint, time convention, cadence, gaps and interpolation. Trace `pack_canyon.py` back to `work/far/meta.json` and `flood_basin.py` back to `rain2.npz`. Verify how the first rain frame maps to 9 a.m. MDT. Check for gaps, repeated frames and negative flags before integrating rainfall. Map unscaled basin rainfall by tributary and compare it to the half-rate scenario. Check available radar quality, hourly totals and independent gauges for this event. State which sources share inputs. Report what can constrain timing, what can constrain amount and what is unknown. Provide a source link for every historical claim. No code edits.

The basin rain input extends to 3:30 p.m. MDT. The public rain series ends at 1:58 p.m. MDT. The last storm scan is documented at 1:56. Playback ends at 2:19. The basin forcing script extends through 3:30. In `scene.js`, `rainAt` returns zero outside the series. Test an explicit “Rain estimate unavailable” state and a last-scan label. Show modeled water continuing. Do not imply that weather observations continued or rain ceased. [NOAA's radar quality guide](https://vlab.noaa.gov/web/wdtd/mrms-products-guide/-/asset_publisher/IxcQMoMMU83h/content/radar-quality-index-rqi-) explains the limits of that index. It cannot establish a 0.5 correction.

## 4. Neon | Direct a blind visual comparison

> Review only. I will supply matched A/B images and motion sequences without naming the newer version. First describe where your eye goes, which road is flooded, which ground stays dry, where the current goes and what makes you think so. Give the timestamp and image region for each observation. Check the waterline at the wheels, the waterfall's contact with the pool, foam moving around obstacles, repeating cliff streaks and whether the storm hides its drainage outline. Separate defects visible in stills from questions that need motion. Pick one change per camera, one thing to preserve and the view that might regress. Allow a tie. Do not infer measured depth or weather from artwork.

Supply the same camera, field of view, time, viewport, pixel ratio and animation phase. Use a short real-time sequence at fixed event time to judge motion. Use a separate event-time sweep for the rising water. A reference video without a clock can constrain relative geometry and wet versus dry surfaces. It cannot pin a specific minute. Keep frames out of Git and public storage.

## 5. Opus | Change one `Three.js` behavior

> Work only on the trailhead truck view first. Hold the flood data, placement, water elevation, camera and weather fixed. Show the baseline at 11:55, 12:35 and 1:06 MDT. At 12:35 show a debug view of ground elevation, water level, wet mask and current at the wheels. Determine whether the muddy road is hard to read because of geometry, shading, haze or motion. Test one reversible change. If contact is wrong, fix the geometry or sampling first. If contact is correct, try a narrow band of broken highlights where the modeled current meets an obstacle. Keep it out of dry cells. Provide matched images and a motion sequence. Reject the change if the lot appears wet, water floats above the ground, or frame time regresses without a clear benefit. Report median and p95 frame times at the same resolution on the same hardware. No global color grade, extra library or new postprocessing pass.

For the canyon, start a separate task. `pack_canyon_water.py` reduces the 1 m output to 3 m levels and a direction averaged over the event. `scene.js` estimates speed from depth and slope. Compare this to time-varying local velocities at the front, peak and recession. Only consider adding a compact velocity texture if the difference is visible and worth its transfer and frame cost.

## 6. Astra | Check what a visitor will believe

> Review the final diff and public copy. Trace each number to the actual coordinate, timestamp, units, data version and sampling method used on screen. Compare the same points in raw 1 m output, packed data and the displayed label. Flag any missing data presented as zero, any inferred minute presented as observed, and any model parameter described as a measurement. Check the vehicle count against dated NPS material. Write the shortest defensible replacement for each unsupported claim. Rank findings by impact and cite file and line. No edits.

[The park's account](https://www.nps.gov/care/learn/nature/climate-change.htm) and [its flood photo caption](https://www.nps.gov/care/planyourvisit/flash-floods.htm) describe three vehicles in Grand Wash. The page says one. Until the event reports are reconciled, use “The flood carried vehicles down Grand Wash. The vehicles stay in place in this scene.” Avoid identifying the vehicles in the scene as the ones that moved.

## Reference checks for the next comparison

The review checked the SHA-256 values of public v2 `meta.json`, `lot_z.bin.gz` and `lot_water.bin.gz` against `pipeline/manifest.json`. The review decoded the terrain and water using the `trailhead.js` sampling conventions. These are approximate packed depths in meters. They are neither surveyed depths nor a rerun of the solver.

| MDT | Truck 1 | Middle truck used in the label | Truck 3 |
|---|---:|---:|---:|
| 12:30 | 0.80 | 0.79 | 0.74 |
| 12:35 | 1.01 | 1.00 | 0.95 |
| 12:45 | 1.09 | 1.06 | 1.03 |
| 1:06 | 1.34 | 1.31 | 1.28 |

The truck positions in lot coordinates are (30,163), (34.6,159) and (40.2,154). Add (481000,4235000) for EPSG:26912. The coarse road probes in `score.py` and the old truck printout in `flood_local.py` serve different locations. Keep those diagnostics labeled separately. Use the three published points for the end-to-end comparison. At 12:35 the two coarse road probe locations give 1.07 and 0.88 m when sampled in the packed local data.

Start from `/projects/grand-wash-flood/` with these query strings on the project server.

| Question | Query |
|---|---|
| Can I see the road before water arrives? | `?view=lot&spot=trucks&t=715&shot` |
| Does the same road read as flooded? | `?view=lot&spot=trucks&t=755&shot` |
| Does the pool connect to the fall? | `?view=lot&spot=fall&t=786&shot` |
| Can I see which basin receives rain? | `?view=storm&t=755&shot` |
| Can I follow the current past a fixed rock? | `?view=wash&t=755&shot` |
| What happens after weather coverage ends? | `?view=wash&t=859` |

The `shot` flag holds resolution and hides controls. It does not freeze the animation clock or seed all debris. For repeatable captures, add a local-only fixed time step and seed, wait for assets and use the same warm-up frame count. Measure normal playback separately without `shot`. Check the four repository widths and real hardware when available. Report unavailable tests explicitly.

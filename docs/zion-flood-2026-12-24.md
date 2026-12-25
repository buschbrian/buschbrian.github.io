# The August 31, 2026 flood in Zion Canyon, December 24, 2026

This note records the decisions, results and limits behind [the 3D draft](/projects/zion-flood/). The page has `noindex` and no other page links to it yet. To rebuild the data, start with `projects/zion-flood/pipeline/README.md`.

## Decisions

- **The storm.** The scene replays August 31, 2026, because the gauge at Springdale measured the flood and the model sends water off the canyon walls. Floods in which people died are used only as numbers for testing and are never drawn. No deaths were found for this one, but the park has not confirmed that.
- **Rain.** The page uses the pattern of the MRMS radar with totals corrected by rain gauges. The other rain sources are scored below.
- **Pine Creek.** In the model, about 5,600 cubic feet a second (cfs) comes in from the side stream at Canyon Junction, against a river peak of about 7,600. The USGS stream map names it Pine Creek, and the flow includes Clear Creek. The river model has a point every 250 m, so the page adds the creek's water at its mouth and backs both streams up to the level below it.
- **One solver for both streams.** `waterline.py` works out the water surface for the river and the creek. Moving it to its own file left the river's results unchanged.
- **Shared code.** The page uses the site's copy of three.js, and `packed()` from the Grand Wash scene reads the terrain. That function now takes a folder, so other scenes can use it.
- **Plants.** `plants.py` finds 452,726 trees and shrubs in the 2016 lidar and measures their place, height and crown width. It guesses the
  kind from height, distance from the streams and height above them. The page draws them with the plants made for the Grand Wash and mule
  deer scenes: whole plants within 45 m, pictures of the same plants farther off.
- **Flood water.** The waves, streaks, foam and driftwood come from the Grand Wash flood, in a tan matched by eye to the video from
  November 1, 2026. Levels and flows are unchanged. The current's average speed now comes from the river model, and the page spreads it
  over the depth at each section.
- **One change to shared code.** `portraitMesh()` in `grand-wash-flood/plants.js` can now work out the picture size from the distance.
  Without that, Intel's Iris Xe graphics drew a faint line around each distant tree. Grand Wash does not use the option.

## Results

Scores are peak-flow error as a factor, on the 90 m grid. Settings for each storm were chosen on the other six. Two structural changes were
made after seeing all seven storms, so these are optimistic.

| Rain input | Median | Worst | Within 2x |
|---|---|---|---|
| MRMS radar pattern, gauge-adjusted totals (after the fact) | 1.66 | 6.7 | 5/7 |
| MRMS gauge-corrected hourly (after the fact) | 1.51 | 10.4 | 4/7 |
| MRMS radar only, 15 min (can run live) | 4.07 | 17.2 | 3/7 |
| Level II, convective Z-R | 3.29 | 13.2 | 1/4 |
| Level II, dual-pol KDP | 3.74 | 13.1 | 1/4 |
| Level II, tropical Z-R | 16.2 | 42.7 | 0/4 |
| HRRR forecast, about 3 h ahead | 5.14 | 41.9 | 2/7 |
| NWS FLASH (live, not tuned here) | 3.02 | 8.5 | 3/7 |
| Guess: typical peak of the other storms | 1.44 | 3.4 | 6/7 |

- "Within 2x" ignores timing. Of the 5 for gauge-adjusted radar, 4 also peak within 2 hours; 2021-08-18 is 6 hours late.
- Fair live comparison: radar only 4.07 against FLASH 3.02. The two best rows use rain gauges after the fact.
- The model does not beat the guess on a typical storm. All seven were picked because they flooded, which flatters the guess.
- Three storms not looked at until the end, radar only: 2013-08-25 3,258 vs 3,620 cfs; 2018-07-11 28,426 vs 5,410; 2010-12-21 no response (6,900 measured),
  but its radar covers 10 hours with 5 mm of rain, so that is missing input more than a model test. Two valid tests: one good, one 5x high.
- 2026-08-31: 6,846 vs 5,920 cfs, 6 minutes early (90 m grid). The 3D view uses the 30 m grid, which gives about 7,600. Volume is 1.8x high.
- Where that flood came from, in the model: nearly all from below the Temple of Sinawava, with each of six radar methods. About
  5,600 cfs, against a river peak of 7,600, enters from one side stream at Canyon Junction (37.2163, -112.9750; 91 sq km). The USGS
  stream map (National Hydrography Dataset) names it Pine Creek. The canyon-wall waterfalls add less. No upstream gauge confirms
  any of these flows.
- Pine Creek in the 3D view: the lowest 3.3 km, up to the slot canyon, which 1 m terrain cannot show. The flow includes Clear
  Creek, which joins Pine Creek above the drawn part. Heights use the river's method and its fitted roughness (0.85). Nothing on
  the creek is measured, and much of the bed is steeper than the roughness formula was made for (median slope 5%, steepest 22%),
  so treat its heights as a drawing aid. Median depth at 5,920 cfs is 10.0 ft, up to 26 ft in a 3 to 4 m wide gap 2.7 km up. At
  5 places a bigger flood comes out slightly lower; the 3D view levels those out.
- Where they meet, the 3D view adds the creek's water at its mouth (the river model has a point only every 250 m) and backs both
  streams up to the level below the mouth. In the Pine Creek view, "Modeled at this view" is the creek's flow, not the river's.
- 2026-11-01 (wet, slow storm) fails: 428 vs 2,850 cfs.
- Flood height: roughness is fitted at the gauge (factor 0.85, 0.26 ft misfit). Typical rise at 5,920 cfs is 7.0 ft in the main
  canyon and 11.8 ft in the lower Narrows (km 1.6 to 6).
- The Narrows is provisional: nothing there has been checked against a known high-water mark. Of 42 sections the terrain model
  could not show, 25 are rebuilt from raw laser returns and 17 are blank: 13 with too few returns near the river, 2 unreadable (km 4.007, 14.032), 2 not processed (beyond km 14.2).
  The rebuilt method matches the published Day 14 scene (same 2016 survey, so not independent): widths 7% narrow, 85% of 46
  sections within 25% or 2 m. Where a wall foot is unseen, the section uses the middle of a sloping and a vertical wall.
- Do not quote a height for a single spot without checking it. Halving the step moves 7 of 7,616 heights by more than 0.5 ft
  (1.45 ft at most). At 9 sections a bigger flood comes out slightly lower: 8 where water spills onto a wide bank, 1 in a fast slot.
- The 3D view uses these heights (from `build_web_terrain.py`), smoothed along the river for display.
- The Canyon Junction video has not been compared with the modeled height: no known height is visible in the frame.
- Plants stand only on the detailed ground near the streams and thin out toward its edge. A few on ledges or by bridges may be rock or
  railings. The 362 over 28 m tall were left out as probably rock. The flood does not bend the plants.
- The modeled speed at 5,920 cfs is 2.8 m/s (9 ft/s) in a typical river section and 3.7 m/s in Pine Creek. Nobody measured it.

## Assumptions to revisit

- Hypothesis: above 2,400 m mapped rock sheds no water and soil takes in water 4x faster, because the Markagunt Plateau is basalt
  over cavernous limestone (USGS SIR 2012-5199, read as a search summary only). The elevation and the 4x are judgment, added after
  2021-08-18 came out 10x high. Check against a geologic map of this basin.
- Rain sources disagree: gauge-corrected totals are 1.5 to 1.7x radar in November, and radar runs from half to twice the SNOTEL
  gauges on small storms.
- Bare-rock infiltration has no confirmed source for Navajo Sandstone here; the share of rock that drains to the river is fitted.
- Waterfall positions come from terrain (drops of 60 m or more, steeper than 45 degrees). None is confirmed.
- 2026-08-31: no deaths found in anything read, but not confirmed. Check with the park before publishing.
- Radar file KICX20130825_215128_V06.gz is damaged and skipped.

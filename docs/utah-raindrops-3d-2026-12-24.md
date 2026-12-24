# Where a raindrop in Utah ends up, rebuilt, December 24, 2026

This note records the decisions and checks behind the new Day 24 scene, in [the explorer](/projects/30-day-map-challenge-explorer/?day=24) and on [its own page](/projects/utah-raindrops-3d/). It starts from the [Day 24 map](/notes/where-utah-raindrops-end-up/).

![Rivers glow blue over dark canyon country and run on through Lake Powell.](screenshots/raindrops-lake-powell.jpg)

## What was wrong

The old scene left out every stream path inside a lake. The Colorado and the San Juan stopped where they enter Lake Powell, and the moving dots piled up there. A gray lake from the shared relief showed under the blue one, a little out of place. The ground was the 2 km mesh of the whole West.

## Decisions

- **The rivers go on.** The scene keeps the NHDPlus paths through Lake Powell, Flaming Gorge, Utah Lake and Bear Lake. Under water they are dimmer. Past the state line, the Colorado goes on to the Mexico border, and the Raft River goes by the Snake and the Columbia to the Pacific.
- **The paths across Great Salt Lake and Sevier Lake are still left out.** They draw as fans, as the note says. Streams stop at the shore.
- **Rain.** A press lets a drop fall. It runs down a grid of 300 m cells to a stream, then down the streams to the end. The panel gives the names, the river miles, the heights and the travel time. The camera can go with the drop.
- **Two measures.** The large percentages are shares of stream length, as on the posted map. The rain falls evenly over the state, so its count follows land area. The panel says so, because the numbers differ: desert sinks have 18 percent of the stream length and 23 percent of the land.
- **Salt flats keep their rain.** A low place of 20 km² or more without a mapped stream is an end of its own. Without this rule, a drop on the Bonneville Salt Flats went more than 200 km across flat ground to a stream.
- **Ground.** Utah and the land around it have a 300 m surface with 150 m shading, both from USGS 3DEP. The surface gets finer near the camera and joins the West over the last 24 km. Rivers of 500 cfs or more are cut into it.
- **Lakes.** Each lake is flat at one level. Lake Powell is drawn at its full level, 3,700 feet, and the panel says so. On October 31, 2026, it was at 3,532 feet.
- **Lines.** Where two lines overlap, the brighter one shows, so bends and joints have no beads. Far tiles of the map draw a simpler version of the streams.
- **Depth of field is off here.** It doubled the thin lines.

## Results of the checks

| Check | Result |
|---|---|
| Shares of stream length, against the five in the note | All within 0.1 percent |
| River miles past the state line, against 720 and 1,081 in the note | Within 3 miles |
| Every reach runs to one end, in one color, without a loop | Yes |
| Every cell of the runoff grid gets to a stream, an end lake or a sink | Yes |
| Download on its own page | 10.5 MB |

`tests/utah-raindrops.test.mjs` checks the river miles, the reaches and the runoff grid. `day24_streams.py` stops if the shares are not the published ones.

## Limits

- The travel time is the sum of the NHDPlus times at mean annual speed. The model gives about 230 days for Lake Powell, whatever the lake holds now.
- The way over land follows cells of 300 m. It misses small ditches, roads and storm drains.
- The scene shows where the land sends the water. People take much of it out on the way, as the note says.
- The speed on the screen has no scale.

## Rebuild

```
python scripts/map-challenge-explorer/day24_streams.py FOLDER
python scripts/map-challenge-explorer/pack.py FOLDER/plain
```

The first run downloads about 90 pages of NHDPlus and the terrain, and takes a few minutes.

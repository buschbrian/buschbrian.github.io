# Where a raindrop in Utah ends up, rebuilt, December 24, 2026

This note records the decisions and checks behind the new Day 24 scene, in [the explorer](/projects/30-day-map-challenge-explorer/?day=24) and on [its own page](/projects/utah-raindrops-3d/). It starts from the [Day 24 map](/notes/where-utah-raindrops-end-up/).

![The West at night from high above. Utah glows in five colors. A green river runs from it to the Pacific Ocean, and a blue one runs through Lake Powell and Lake Mead to the Gulf of California.](screenshots/raindrops-system.jpg)

![Rivers glow blue over dark canyon country and run on through Lake Powell.](screenshots/raindrops-lake-powell.jpg)

## What was wrong

The old scene left out every stream path inside a lake. The Colorado and the San Juan stopped where they enter Lake Powell, and the moving dots piled up there. A gray lake from the shared relief showed under the blue one, a little out of place. The ground was the 2 km mesh of the whole West.

The first rebuild fixed Lake Powell, but it left the rest of the way bare. Lake Mead and the other reservoirs were not there, the rivers past the state line were single lines, the Colorado stopped at Mexico, and the seas were flat and dark.

## Decisions

- **The rivers go on.** The scene keeps the NHDPlus paths through Lake Powell, Flaming Gorge, Utah Lake and Bear Lake. Under water they are dimmer. The Colorado goes on to the Gulf of California, and the Raft River goes by the Snake and the Columbia to the Pacific.
- **Both rivers are complete.** The scene has the whole Colorado and Columbia basins: each reach of stream order 5 and up, and those of order 4 with 5 cfs or more. The lines that carry Utah's water are bright. The others are dimmer, because their water comes from other states.
- **The reservoirs on the way are there.** Lake Mead has no name in NHDPlus V2 (it is water body 22071698), so a search by name misses it. The script gives names to it and to a few other lakes. Franklin D. Roosevelt Lake is in the data as a river area, and it is drawn at 1,290 feet. Eighteen dams have a mark and a name.
- **The way to the Gulf is drawn, but the panel says that it is usually dry.** NHDPlus stops at the border. The line in Mexico comes from Natural Earth, and its last part follows the tidal channel in ETOPO 2022. It adds 159 km (99 miles) to the river miles, so the panel gives more miles than the posted map. USGS says that the pulse of water in 2014 was the first to connect the river to the Gulf in 13 years ([USGS EROS](https://eros.usgs.gov/doi-remote-sensing-activities/2019/usgs/colorado-river-delta-ecosystem-changes-response-minute-319-pulse-flow)).
- **The seas have a floor.** ETOPO 2022 gives the shelves, the canyons off the Columbia and the deep Pacific. The shore is the 0 m line where the sea touches it, so Death Valley, the Salton Sea and the Sacramento delta stay dry.
- **Canada.** The Columbia starts in British Columbia, outside NHDPlus. Most of the lines there come from Natural Earth. They have no flow data, so their width is only a rough guide, and the scene gives no flow for them. A press does nothing on a line that only comes from Canada. Four rivers leave the United States and come back or join the Columbia: the Kootenai, the Pend Oreille, the Kettle and the Similkameen. A drop follows them through Canada, and that part counts in the river miles. The Similkameen, the Pasayten and the Ashnola come from the Freshwater Atlas of British Columbia, because Natural Earth has only a part of them.
- **Canals on the way of a stream.** Some streams in Utah, such as Chalk Creek near Fillmore, go on by a canal in NHDPlus. The scene draws those canals, so a drop does not jump over the gap. They do not count in the shares, and rain does not run to them over land.
- **Creeks in pipes.** City Creek and Emigration Creek go to the Jordan River under Salt Lake City, and NHDPlus leaves those parts out. The scene follows the lines of Salt Lake County Flood Control: City Creek along North Temple, and Emigration Creek along 1300 South. The Jordan River is cut in two where each one comes in. The pipes do not count in the shares.
- **The paths across Great Salt Lake and Sevier Lake are still left out.** They draw as fans, as the note says. Streams stop at the shore.
- **Rain.** A press lets a drop fall. It runs down a grid of 300 m cells to a stream, then down the streams to the end. The panel gives the names, the river miles, the heights and the travel time. The camera can go with the drop.
- **Heights of the streams.** They come from NHDPlus. It gives a few closed networks one flat height, far above the ground (2,001 m for most of City Creek), and gives others none. For those 280 reaches the heights come from the terrain. A few dozen small reaches run uphill in the data, and there the profile stays flat.
- **Two measures.** The large percentages are shares of stream length, as on the posted map. The rain falls evenly over the state, so its count follows land area. The panel says so, because the numbers differ: desert sinks have 18 percent of the stream length and 23 percent of the land.
- **Salt flats keep their rain.** A low place of 20 km² or more is an end of its own if it has no mapped stream and its cells are more than 30 steps from one on average. Without this rule, a drop on the Bonneville Salt Flats went more than 200 km across flat ground to a stream.
- **Ground.** There are three layers. Utah and the lower Colorado have a 300 m surface with 150 m shading, both from USGS 3DEP. The West from Canada to Baja California has a 1.5 km surface with 750 m shading from ETOPO 2022. A finer layer joins the coarser one over its last 24 km, in height, shading and shores. Rivers of 500 cfs or more are cut into the ground.
- **Lakes.** Each lake is flat at one level. Lake Powell is drawn at its full level, 3,700 feet, and Lake Mead at 1,220 feet. The panel says that both are full. On October 31, 2026, Lake Powell was at 3,532 feet.
- **The first view shows the whole system.** Each view fits its places into the part of the screen that the panel and the title leave free, so it also works on a phone.
- **Lines.** Where two lines overlap, the brighter one shows, so bends and joints have no beads. Far tiles of the map draw a simpler version of the streams.
- **Depth of field is off here.** It doubled the thin lines.

## Results of the checks

| Check | Result |
|---|---|
| Shares of stream length, against the five in the note | All within 0.1 percent |
| River miles past the state line, against 720 and 1,081 in the note | Within 3 miles |
| The Colorado passes Lakes Powell, Mead, Mohave and Havasu and ends at sea level in the Gulf | Yes |
| The Raft River's water passes Brownlee, Hells Canyon and Lake Umatilla and ends at sea level in the Pacific | Yes |
| Every reach runs to one end, in one color, without a loop | Yes |
| Each reach starts within 1 km of the end of the one above it | Yes |
| Safari on an iPhone 17e in Apple's simulator: views, one ride, and the way to the Great Salt Lake map | Works, but the simulator does not show the speed of a real phone |
| Every cell of the runoff grid gets to a stream, an end lake or a sink | Yes |
| Download on its own page | 20 MB |

`tests/utah-raindrops.test.mjs` checks the river miles, the reaches and the runoff grid. `day24_streams.py` stops if the shares are not the published ones.

## Limits

- The travel time is the sum of the NHDPlus times at mean annual speed. The model gives about 230 days for Lake Powell, whatever the lake holds now.
- "Every stream" means the NHDPlus V2 network without most pipelines, the side channels where a stream divides, and the canals that no stream needs to go on.
- Hells Canyon and the rest of the Columbia basin have the coarse ground, so narrow canyons look wider than they are.
- The way over land follows cells of 300 m. It misses small ditches, roads and storm drains.
- The scene shows where the land sends the water. People take much of it out on the way, as the note says.
- The speed on the screen has no scale.

## Rebuild

```
python scripts/map-challenge-explorer/day24_streams.py FOLDER
python scripts/map-challenge-explorer/pack.py FOLDER/plain
```

The first run downloads about 300 files of NHDPlus and the terrain, and takes a few minutes. A later run takes about a minute. `day24_west.py` holds the land, lakes and seas outside Utah.

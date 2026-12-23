# Where the plates went, December 22, 2026

This note records the decisions and checks behind [Where the plates went](/projects/where-the-plates-went/), a globe of plate motion from 250 million years ago to today.

## Decisions

- **Plate model.** Müller et al. (2022), version 1.2.4, in its mantle reference frame. It covers the whole period and gives plate boundaries as well as rotations. It is CC BY 4.0, so the page names it in the footer and says that it was resampled.
- **The slabs are inferred.** The model has no slabs. The page takes each trench where it stood and lets the floor sink from there: at 50° and 50 mm a year to 660 km, then straight down at 11 to 19 mm a year, with 13 mm as the start. The slope and the first speed are round numbers chosen for this page.
- **Doubt is visible.** Slabs older than 130 million years are gray at every date, because the published link between depth and age ends about there.
- **Collisions are a rule of this page.** A line is pink where both sides are continent and close faster than 10 mm a year. The model has no such class.
- **Own code.** The Beneath maps draw a flat block, and this is a globe, so it does not use `assets/js/beneath/`. The layout, chapters and map notes follow those maps. Three.js loads from the explorer folder.

## Results of the checks

| Check | Result |
|---|---|
| Coastlines against the GPlates Web Service at 50, 100 and 200 million years | Median 0.2 km apart, 95% within 0.3 km, at most 8 km |
| Age of today's ocean floor against the published age grid | Median difference 1.0 million years, 94.7% within 10 million years, 84.8% of the floor covered |
| Slabs against USGS Slab2 at 100 km or deeper | Median 133 km apart by area, 39% within 100 km |
| Best and worst large areas | Izu and the Mariana Islands 44 km, South America 214 km |
| South America, trench | Within about 0.4° of longitude at six latitudes. The slab leaves the trench in the right direction but too steeply |

## Limits

- The authors of the model advise against using it for detailed work on the Pacific.
- Continents keep today's shape. Before India meets Asia this leaves a dark gap that is most likely not a real sea, and afterward the outlines overlap.
- Slabs that lie flat, such as the Farallon slab from about 80 to 45 million years ago, are not shown.
- The slabs under Calabria, the Caribbean, the Hindu Kush, the Pamir and the Puysegur Trench are missing or far from their place in Slab2.

## Rebuild the data

The scripts need pygplates 1.1, numpy, shapely, mapbox_earcut, scipy and netCDF4. MODEL is the unpacked `Muller_etal_2022_SE_v1.2.4.zip` from [Zenodo 13636799](https://zenodo.org/records/13636799), SLAB2 is the unpacked Slab2 release and AGES is the age grid for today. Keep all three outside the repository.

1. `python scripts/where-the-plates-went/bake.py MODEL projects/where-the-plates-went/plates.bin` takes about 7 minutes.
2. `python scripts/where-the-plates-went/check.py projects/where-the-plates-went/plates.bin AGES` compares the coastlines and the ocean floor. It asks the GPlates Web Service, so it needs a connection.
3. `python scripts/where-the-plates-went/measure.py projects/where-the-plates-went/plates.bin SLAB2 AGES` compares the slabs with Slab2.

Most numbers in the chapters are worked out from `plates.bin` when the page loads. The constants at the top of `story.mjs` come from `measure.py`, and a few numbers in the map notes are typed in. Check both after a rebuild.

## Make the video

The film is 44 seconds and silent. `film.mjs` holds the camera keys and captions, and it stops if the numbers in the captions are no longer in the chapters. The time runs from 230 million years ago to today. While the Farallon caption is up, only that plate is shown, as in its chapter.

1. `node scripts/where-the-plates-went/record.mjs FRAMES` serves the site and prints an address. FRAMES is a folder outside the repository. The 2,640 frames take about 2.3 GB.
2. Open the address in Chrome and run `const film = await (await import("/scripts/where-the-plates-went/film.mjs")).openFilm(); await film.part(0, 2640)` in the page. Four tabs with a quarter each are faster. `film.lead(frame)` followed by `film.save(frame)` makes one frame for a check.
3. Put the frames together. This is the copy on the site, 1920 by 1080 at 30 frames a second:

```sh
ffmpeg -framerate 60 -i FRAMES/%04d.jpg -vf "fps=30,scale=1920:1080:out_color_matrix=bt709:out_range=tv:flags=lanczos,format=yuv420p" -c:v libx264 -preset slow -tune animation -crf 25 -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -movflags +faststart -an where-the-plates-went-overview.mp4
```

The versions at 60 frames a second are kept outside the repository.

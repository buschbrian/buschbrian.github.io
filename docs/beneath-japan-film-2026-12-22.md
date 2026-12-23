# Beneath Japan overview film, December 22, 2026

This note is about the overview on [the video page](/projects/beneath-japan/videos/). It replaces a film of 46 seconds that was older than the tsunami, the shaking, the slip of other earthquakes and the eruptions. The file name is the same, so old links still work.

## Decisions

- **Length.** 80 seconds and 4,800 frames, silent. The site has a copy of 1600 by 900 at 30 frames a second. The version at 60 frames a second is kept outside the repository.
- **Drawn from the page.** `scripts/beneath-japan/film.mjs` opens the chapters of the real map and sets the camera, the time, the cut and the clocks for each frame. The page only gained access to the strength of the shaking colors in `scene.mjs`.
- **Numbers.** Counts, depths, slip and the height of the sea come from the data of the map when the film starts. The speed of the plate, 3.3 in (83 mm) a year, is the figure in the chapter about the cut.
- **Eruptions.** One month passes in 27 thousandths of a second here, so the smoke fades over the next year and a half of map time, or a short eruption would not show.
- **Limits.** They are those of the map. The tsunami is a model and is drawn 5,000 times too tall, relief is drawn six times too tall, and the plate tops come from Slab2, which uses many of the same earthquakes.

## Make it again

1. `node scripts/where-the-plates-went/record.mjs FRAMES` serves the site. FRAMES is a folder outside the repository.
2. It prints the address of the plates page. Open `/projects/beneath-japan/?film` on the same port, and wait for the map.
3. In the page, run `const film = await (await import("/scripts/beneath-japan/film.mjs")).openFilm(); await film.part(0, 4800)`. Four tabs with a quarter each are faster. `film.error` tells what went wrong, and `film.part(n, n + 1)` makes one frame.
4. Put the frames together with the commands in [the Lake Bonneville note](lake-bonneville-film-2026-12-22.md).

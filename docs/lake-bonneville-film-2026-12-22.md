# Lake Bonneville film, December 22, 2026

This note is about the film on [the video page](/projects/lake-bonneville/videos/). The map itself is described in [the rebuild note](lake-bonneville-rebuild-2026-12-21.md).

## Decisions

- **Length.** 72 seconds and 4,320 frames, silent. The site has a copy of 1600 by 900 at 30 frames a second. The version at 60 frames a second is kept outside the repository.
- **Drawn from the page.** `scripts/lake-bonneville/film.mjs` moves the camera and the time of the real map. The page only gained access to its shader values in `scene.js`, so that the water moves with the film and not with the clock.
- **Numbers.** Area, depth, sag and the drop of the flood are read from the model when the film starts. Feet are rounded to 10 and square miles to 100.
- **Time.** The counter runs back once from 2026 to 35,000 years ago, and later jumps back for the weight of the lake and for the solid. The flood year is slowed to eight seconds.
- **Limits.** They are those of the map. The route of the flood is approximate, its width and motion are illustrative, and relief is exaggerated three times. The film says so.

## Make it again

1. `node scripts/where-the-plates-went/record.mjs FRAMES` serves the site. FRAMES is a folder outside the repository, and the frames take about 7.4 GB.
2. It prints the address of the plates page. Open `/projects/lake-bonneville/?film` on the same port, and wait for the map.
3. In the page, run `const film = await (await import("/scripts/lake-bonneville/film.mjs")).openFilm(); await film.part(0, 4320)`. Four tabs with a quarter each are faster. `film.error` tells what went wrong, and `film.part(n, n + 1)` makes one frame.
4. Put the frames together:

```sh
ffmpeg -framerate 60 -i FRAMES/%04d.jpg -vf "fps=30,scale=1600:900:out_color_matrix=bt709:out_range=tv:flags=lanczos,format=yuv420p" -c:v libx264 -preset slow -tune animation -crf 30 -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -movflags +faststart -an lake-bonneville-overview.mp4
```

For the version kept outside the repository, use `scale=1920:1080` with the same color options, no `fps` filter, and `-crf 19`.

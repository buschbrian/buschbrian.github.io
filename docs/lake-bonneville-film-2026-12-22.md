# Lake Bonneville film, December 22, 2026

This note is about the film on [the video page](/projects/lake-bonneville/videos/). The map itself is described in [the rebuild note](lake-bonneville-rebuild-2026-12-21.md).

## Decisions

- **Length.** 72 seconds and 4,320 frames, silent. The site has a copy of 1600 by 900 at 30 frames a second. The version at 60 frames a second is kept outside the repository.
- **Drawn from the page.** `scripts/lake-bonneville/film.mjs` moves the camera and the time of the real map. The page only gained access to its shader values in `scene.js`, so that the water moves with the film and not with the clock.
- **Numbers.** Area, depth, sag and the drop of the flood are read from the model when the film starts. Feet are rounded to 10 and square miles to 100.
- **Time.** The counter runs back once from 2026 to 35,000 years ago, and later jumps back for the weight of the lake and for the solid. The flood year is slowed to eight seconds.
- **Limits.** They are those of the map. The route of the flood is approximate, its depth, width and motion are illustrative, and relief is exaggerated three times. The film says so.
- **Second version.** The film was made again on December 23, after the flood changed from a ribbon to water that fills the valley. Browsers keep each video for a year, so the file has a new name, `lake-bonneville-overview-2.mp4`.

## Make it again

1. `node scripts/where-the-plates-went/record.mjs FRAMES` serves the site. FRAMES is a folder outside the repository, and the frames take about 7.4 GB.
2. It prints the address of the plates page. Open `/projects/lake-bonneville/?film` on the same port, and wait for the map.
3. In the page, run `const film = await (await import("/scripts/lake-bonneville/film.mjs")).openFilm(); await film.part(0, 4320)`. Four tabs with a quarter each are faster. `film.error` tells what went wrong, and `film.part(n, n + 1)` makes one frame.
4. Put the frames together:

```sh
ffmpeg -framerate 60 -i FRAMES/%04d.jpg -vf "fps=30,scale=1600:900:out_color_matrix=bt709:out_range=tv:flags=lanczos,format=yuv420p" -c:v libx264 -preset slow -tune animation -crf 30 -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -movflags +faststart -an lake-bonneville-overview-2.mp4
```

For the version kept outside the repository, use `scale=1920:1080` with the same color options, no `fps` filter, and `-crf 19`.

## The loop on the home page

`lake-bonneville-loop.mp4` is 12 seconds with no words, from the `cover` scene in `film.mjs`. Its last second dissolves into its start. The file starts at frame 178, where the lake is full, so that it matches the still image. Phones, reduced motion and data saving get only the still.

1. Open the page as above and run `await film.cover()`. It saves 360 frames named `cover-0000` to `cover-0359`.
2. Number the frames again so that 178 comes first, and put them together at 30 frames a second with `crop=ih*1.3:ih,scale=1200:924`, `-crf 31` and the options above.
3. The still is frame 178 with the same crop, 1440 pixels wide.

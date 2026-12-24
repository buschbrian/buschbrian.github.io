# Faster loading in the 30-day explorer, December 23, 2026

The explorer and its seven single scenes share one loader. On a phone with a normal mobile connection it spent about eight seconds on the terrain of the West before it asked for the scene's own files, even in scenes that never show that terrain.

## Time from the tap to the 3D view

| Scene | Before | Now |
|---|---|---|
| The explorer | 11.8 s | 2.7 s |
| Holmes's Zion | 12.6 s | 1.9 s |
| Great Salt Lake | 14.2 s | 5.6 s |
| Park drive times | 11.1 s | 2.5 s |
| Forty years of ground | 12.3 s | 2.8 s |
| Utah ski runs | 18.0 s | 5.7 s |
| 79 ways to flatten Utah | 12.6 s | 4.0 s |
| Utah raindrops | 13.9 s | 5.6 s |

These are single runs against a local copy of the site, in Chrome with a 412 by 915 phone screen, its "Fast 4G" setting and a processor slowed four times. The tap came two seconds after the page loaded. A faster tap also waits for the code, which is about 0.25 MB.

## What changed

- **Terrain heights.** The mesh uses every second row and column of the 1 km grid, but the file held all of them. `heights.bin` now holds only the vertices of the mesh, 1.1 MB instead of 3.7 MB. Every vertex has the same height as before.
- **Small pictures first.** The relief and the largest pictures of Days 5, 6 and 21 open from a small copy, `name-small.webp`. The sharp picture replaces it once the scene is on screen, so the view is a little soft for the first few seconds. A day asks for this with `ctx.picture(path)`.
- **Files asked for together.** A day lists its first files in `export const files`. They download beside the shared terrain instead of after it.
- **Only what a scene shows.** Day 6 on its own page no longer loads the West. The flat Utah, the slope texture and the reservoirs of Day 1 are made when a scene first needs them.
- **Code before the tap.** The page fetches the 3D code after it has loaded, unless the browser asks to save data.
- **Three.js.** The shared copy is minified, 0.2 MB instead of 0.4 MB when compressed. The other 3D pages use the same files.

## One portal

The explorer had five portal edges to choose from, carried over from Adam Chernick's Codevember 2026, and a water effect on the way back to the West. There is now one portal, drawn as contour lines around an uneven oval with every fifth line heavier. It is used for the cards, the way back, the lens and the gates between days.

![The way back from Day 24 to the West](screenshots/explorer-contour-portal.jpg)

`web/portal.js` was written again for it and is about a third of its former length.

On December 24 folded maps replaced the cards, the way back and the gates. Only the lens still uses the portal. See [Folded maps in the 30-day explorer](explorer-map-fold-2026-12-24.md).

## Rebuild

Make a small picture with `cwebp -q 80 -m 6 -resize 833 0 name.jpg -o name-small.webp`, about a third of the full width. The relief uses `-q 60 -sharp_yuv -resize 1940 0`.

To minify Three.js again, put the plain files of release 187 in a folder with the change to `generateUUID` that uses `crypto.getRandomValues`, and run this for `three.core.js` and `three.module.js`:

```sh
npx --yes esbuild@0.28.2 three.core.js --minify --format=esm --charset=utf8 --legal-comments=inline --outfile=out/three.core.js
```

The plain files are in Git before this change.

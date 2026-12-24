# Smaller data for the 30-day explorer, December 23, 2026

> The terrain and the first pictures got smaller again the same day. See [Faster loading in the 30-day explorer](explorer-loading-2026-12-23.md).

The explorer and its ten separate 3D pages share one folder of data. Before this change it held 232 MB. The files were compressed one by one, but their contents were still in the order and the precision that the scripts first wrote.

## What changed

| File | Before | Now | Loss |
|---|---|---|---|
| Base terrain, which every scene loads | 11.5 MB | 3.7 MB | Up to 0.125 m, on 1 km cells |
| Relief picture, which every scene loads | 4.8 MB | 3.3 MB | WebP at quality 88 |
| Canyon Overlook terrain | 11.2 MB | 5.3 MB | None |
| Canyon Overlook light | 5.0 MB | 3.6 MB | Up to 2 of 255 levels |
| Narrows points | 36.2 MB | 21.8 MB | None |
| Narrows points for the walk, 142 files | 45 MB | 25 MB | None |
| Subway splats, cleaned | 21.2 MB | 12.3 MB | Positions within 0.00006 model units |
| Subway splats, all | 43.0 MB | 24.7 MB | Positions within 0.00006 model units |
| Land cover of three years | 2.7 MB | 1.2 MB | None |

## How it works

- Terrain heights and point positions are stored as the difference from a neighbor. The high bytes come first and the low bytes after them.
- Points and splats are sorted so that neighbors in space are neighbors in the file.
- The Narrows scene draws only the first part of a tile when the tile is far away, so the points of a tile have to be in random order. `web/packed.js` shuffles them again after the download, the same way each time. A distant tile can therefore show different points from before. The Subway scene also leaves out some splats to keep the frame rate, and it can now leave out different ones.
- The unpacked arrays have the same layout as before, so the code of the days did not have to change.

## Checks

Every unpacked file was compared with the old one. The points of each Narrows tile, the Canyon Overlook terrain and the land cover are the same. `tests/explorer-packed.test.mjs` checks the terrain, the Narrows tiles and the splats.

The download sizes on the pages were measured again. They count each file at its compressed size.

## Rebuild

`python scripts/map-challenge-explorer/pack.py FOLDER` packs plain files from a folder with the same names as in `assets/`. To make the plain files, take the versions before this change from Git, unpack each part with gzip and join the parts of a file in order. Then change `VERSION` in `web/explore.js`.

The five pictures were converted with `cwebp`: `-q 88 -sharp_yuv` for the relief, `-near_lossless 60` for the Canyon Overlook light and `-lossless -exact` for the land cover.

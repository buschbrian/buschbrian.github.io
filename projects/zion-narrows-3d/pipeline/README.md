# How the Narrows scene is built

These scripts turn the USGS lidar into the page's files. The small ones are in `../data/`. The large ones, 87 MB, are in the site's Cloudflare R2 bucket, and Git ignores the local copies in `../local/web/`. They need about 12 GB of disk space in a work folder outside the repository, and about 16 GB of memory.

## Set up

Python 3.12 with these packages:

```
uv venv venv --python 3.12
uv pip install --python venv/bin/python numpy==2.5.5 numba==0.68.1 scipy==1.18.1 scikit-image==0.26.0 rasterio==1.5.2 pyproj==3.8.0 laspy==2.7.0 lazrs==0.9.0 open3d==0.20.0 meshoptimizer==0.2.30a0 pillow==13.0.0
```

Set `NARROWS_WORK` to the work folder. The scripts read `src/` there, keep their steps in `work/`, and write the page's files to `../data/` and `../local/web/`.

## Get the sources

| File in `src/` | What it is | How |
|---|---|---|
| `*.copc.laz` | Four lidar tiles, Zion National Park, 2016 (1.6 GB) | `python fetch_points.py $NARROWS_WORK/src` |
| `dem1.tif`, `dem10.tif` | USGS elevation models, 1 m and 10 m | `sh fetch_ground.sh` |
| `naip1.tif`, `naip4.tif` | USDA NAIP aerial photographs, 2024, at 0.6 m and 4 m | `python naip.py`, run inside `src/` |

The rock and stone textures are from Poly Haven (CC0): `python textures.py ../data/rock cliff_side=cliff_side marble_cliff_05=marble_cliff_05 rock_surface=rock_surface river_small_rocks=river_stones`.

## Build

Run the steps in this order. `build.sh` does steps 5 to 15.

1. `read_points.py`, once for each tile: crop the points to the block.
2. `river.py`: the river's line, from the elevation model.
3. `sort_points.py`: the shape of the ground around each point.
4. `rock_points.py`: which points are rock and which are leaves, and which way the rock faces.
5. `water.py`: where the water is, its level and how fast it falls.
6. `fill.py`, then `water.py` again: points for the feet of tight walls and the river bed below them.
7. `surface.py`: a closed surface through the rock points, in 32 pieces that overlap by 45 m. It takes about 7 minutes on five cores.
8. `walls.py`: find places where the surface closed a gap that a laser pulse went through. Then run `surface.py` again. `ONLY=3,7` limits it to those pieces.
9. `weld.py`: join the pieces, and close any gap that is left between them.
10. `mesh.py`, once for each piece: simplify the surface at three levels.
11. `patch.py`: close the openings in high walls that a visitor could see through. It stands on the walking line that `along.py` found in an earlier build, or on the river's center line the first time.
12. `light.py`: open sky and bounced sunlight at each point of the surface.
13. `pack.py` and `along.py`: the rock, the river and the water for the page.
14. `photo.py`, `leaves.py`, `far.py` and `points.py`: the photograph, the plants, the land around the block and the lidar view. `points.py` uses the plants that `leaves.py` finds.
15. `pack_first.py`: the rough canyon and the small pictures that the page opens with. It reads the files that steps 13 and 14 write, so run it last. To use a folder other than `../local/web/`, set `NARROWS_BIG`.

`thin.py` finds lumps that a first surface wraps around stray points in trees. Run it after a first `surface.py`, and then run `surface.py` again.

## Large files

- `python bucket.py pull` gets the published files on another computer, with no sign-in.
- `python bucket.py list` writes `manifest.json` from `../local/web/`.
- `python bucket.py push v1` uploads `../local/web/`, then updates `data.js` and `manifest.json`. Commit both. After the first time, use the next number, because browsers keep each version for a year.

On a local server, add `?local` to the page's address to use `../local/web/`. The bucket accepts requests from the site and from local ports 8000 and 8765.

## Units

Positions are in meters: x east of 326,600, y north of 4,127,900 (EPSG:26912), and z above 1,337 m. On the page, x is east, y is up and z is south.

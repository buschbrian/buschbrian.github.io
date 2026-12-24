"""Burn every weekly map to a grid: shares of each basin at 250 m, and one class map at 2 km.

Usage: python raster.py WORK_DIR [--workers 9]

Writes WORK_DIR/grid/basins.npz and one WORK_DIR/grid/<YEAR>.npz for each year.
"""
import argparse
import pathlib
import tempfile
import zipfile
from concurrent.futures import ProcessPoolExecutor

import geopandas as gpd
import numpy as np
import shapely
from rasterio.features import rasterize
from rasterio.transform import from_origin

ALBERS = 5070
WEST, NORTH, WIDE, DEEP = -2364000, 3174000, 1560000, 2184000  # the frame of the scene, in meters
CELL, FINE = 2000, 250
MARGIN = 40000  # the state polygons reach a few kilometers past the shore
COLS, ROWS = WIDE // CELL, DEEP // CELL
FINE_SHAPE = ((DEEP + 2 * MARGIN) // FINE, (WIDE + 2 * MARGIN) // FINE)
FINE_GRID = from_origin(WEST - MARGIN, NORTH + MARGIN, FINE, FINE)


def basin_frame(raw):
    basins = gpd.read_file(raw / "wbd-huc6.geojson").set_crs(4269, allow_override=True).to_crs(ALBERS)
    basins["geometry"] = [shapely.union_all([g for g in shapely.get_parts(shape) if g.area > 0]) for shape in basins.make_valid()]
    basins = basins.sort_values("huc6").reset_index(drop=True)
    if len(basins) != 75 or basins.huc6.nunique() != 75:
        raise SystemExit(f"expected 75 basins, got {len(basins)}")
    return basins


def make_ids(raw, out):
    basins = basin_frame(raw)
    states = gpd.read_file(raw / "tiger-states.geojson").to_crs(ALBERS)
    ids = rasterize(zip(basins.geometry, range(1, 76)), FINE_SHAPE, transform=FINE_GRID, fill=0, dtype="uint8")
    land = rasterize(((g, 1) for g in states.geometry), FINE_SHAPE, transform=FINE_GRID, fill=0, dtype="uint8")
    ids[land == 0] = 0
    np.savez_compressed(out, ids=ids, cells=np.bincount(ids.ravel(), minlength=76)[1:])


def year(job):
    raw, grid, source = job
    out = grid / f"{source.name[:4]}.npz"
    if out.exists():
        return out.name, "kept"
    ids = np.load(grid / "basins.npz")["ids"].astype(np.uint16) * 6
    inside = np.flatnonzero(ids)
    base = ids.ravel()[inside]
    first = MARGIN // FINE + CELL // FINE // 2  # the 250 m cell at the middle of the first 2 km cell
    dates, maps, counts, notes = [], [], [], []
    with zipfile.ZipFile(source) as archive:
        single = {p.name: p for p in (raw / "single").glob(f"USDM_{source.name[:4]}*_M.zip")}
        names = sorted([*archive.namelist(), *single], key=lambda n: n.split("_")[1])  # one name is in lower case, so sort by date
        for name in names:
            with tempfile.TemporaryDirectory() as folder:
                if name not in single:
                    archive.extract(name, folder)
                week = gpd.read_file(f"zip://{single.get(name, pathlib.Path(folder) / name)}")
            if week.crs is None:
                raise SystemExit(f"{name}: no coordinate system")
            classes = set(week.DM.astype(int))
            if not classes <= {0, 1, 2, 3, 4}:
                raise SystemExit(f"{name}: classes {classes}")
            invalid = int((~week.is_valid).sum())
            week = week[~week.geometry.is_empty & week.geometry.notna()].to_crs(ALBERS)
            week["DM"] = week.DM.astype(int)
            week = week.sort_values("DM", kind="stable")  # the worst class wins where two touch
            burned = rasterize(zip(week.geometry, week.DM + 1), FINE_SHAPE, transform=FINE_GRID, fill=0, dtype="uint8")
            counts.append(np.bincount(base + burned.ravel()[inside], minlength=76 * 6)[6:].reshape(75, 6))
            maps.append(burned[first::CELL // FINE, first::CELL // FINE][:ROWS, :COLS].copy())
            dates.append(name.split("_")[1])
            if invalid or len(week) != len(classes) or week.crs.to_epsg() != ALBERS:
                notes.append(f"{dates[-1]}:{len(week)} rows,{invalid} invalid")
    np.savez_compressed(out, dates=np.array(dates), maps=np.array(maps), counts=np.array(counts, dtype=np.int64), notes=np.array(notes))
    return out.name, len(dates)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("work", type=pathlib.Path)
    parser.add_argument("--workers", type=int, default=9)
    args = parser.parse_args()
    raw, grid = args.work / "raw", args.work / "grid"
    grid.mkdir(exist_ok=True)
    if not (grid / "basins.npz").exists():
        make_ids(raw, grid / "basins.npz")
    jobs = [(raw, grid, source) for source in sorted(raw.glob("[0-9]*_USDM_M.zip"))]
    with ProcessPoolExecutor(args.workers) as pool:
        for name, count in pool.map(year, jobs):
            print(name, count, flush=True)

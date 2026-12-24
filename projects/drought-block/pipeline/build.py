"""Pack the grids for the page.

Usage: python build.py WORK_DIR

Reads WORK_DIR/grid (from raster.py) and writes ../data/: weeks.gz, shares.gz, edge.gz, lines.gz and facts.json.
"""
import argparse
import datetime as dt
import gzip
import json
import pathlib

import geopandas as gpd
import numpy as np
import shapely
from numba import njit
from rasterio.features import rasterize
from rasterio.transform import from_origin
from scipy import ndimage

from raster import ALBERS, CELL, COLS, DEEP, FINE, NORTH, ROWS, WEST, WIDE, basin_frame

HERE = pathlib.Path(__file__).resolve().parent
CITIES = {  # longitude, latitude: U.S. Census Bureau gazetteer places, to a hundredth of a degree
    "Seattle": (-122.35, 47.62), "Portland": (-122.65, 45.54), "Spokane": (-117.43, 47.67), "Boise": (-116.23, 43.60),
    "Salt Lake City": (-111.93, 40.78), "Reno": (-119.82, 39.55), "Sacramento": (-121.47, 38.57), "Fresno": (-119.79, 36.78),
    "Los Angeles": (-118.41, 34.02), "Las Vegas": (-115.26, 36.23), "Phoenix": (-112.09, 33.57), "Tucson": (-110.88, 32.15),
    "Grand Junction": (-108.57, 39.09), "Flagstaff": (-111.62, 35.19), "Eugene": (-123.12, 44.06), "Klamath Falls": (-121.78, 42.22),
    "Twin Falls": (-114.46, 42.56), "Elko": (-115.77, 40.84), "St. George": (-113.58, 37.08), "Farmington": (-108.19, 36.75),
}


def planes(values):
    """Unsigned 16-bit numbers as all the high bytes, then all the low bytes."""
    v = np.asarray(values).astype(np.int64)
    assert v.min(initial=0) >= 0 and v.max(initial=0) < 65536
    return (v >> 8).astype(np.uint8).tobytes() + (v & 255).astype(np.uint8).tobytes()


def signed(values):
    v = np.asarray(values).astype(np.int64)
    return v << 1 ^ v >> 63


def save(path, *parts):
    path.write_bytes(gzip.compress(b"".join(parts), 9, mtime=0))
    print(path.name, path.stat().st_size)


@njit
def changes(maps, land):
    """Runs of cells that changed since the week before, each placed against the runs in the row above.

    count: runs in each row that has land. start, stop: distance from the matching run's edges. kind: class * 6 + the matching run's class.
    """
    weeks, rows, cols = maps.shape
    count, start, stop, kind = [0], [0], [0], [0]
    above, here = np.zeros((cols, 3), np.int64), np.zeros((cols, 3), np.int64)
    for f in range(weeks):
        n_above = 0
        for r in range(rows):
            n, j, c, seen = 0, 0, 0, False
            while c < cols:
                if not land[r, c]:
                    c += 1
                    continue
                seen = True
                v, old = maps[f, r, c], maps[f - 1, r, c] if f else 0
                if v == old:
                    c += 1
                    continue
                first, last, c = c, c, c + 1
                while c < cols:
                    if land[r, c]:
                        if maps[f, r, c] != v or (maps[f - 1, r, c] if f else 0) == v:
                            break
                        last = c
                    c += 1
                end = last + 1
                past = here[n - 1, 1] if n else 0  # known to the reader before this run, so both sides pick the same match
                while j < n_above and above[j, 1] <= past:
                    j += 1
                if j < n_above:
                    start.append(first - above[j, 0])
                    stop.append(end - above[j, 1])
                    kind.append(v * 6 + above[j, 2])
                    j += 1
                else:
                    start.append(first - past)
                    stop.append(end - first)
                    kind.append(v * 6)
                here[n, 0], here[n, 1], here[n, 2] = first, end, v
                n += 1
            if seen:
                count.append(n)
                above[:n] = here[:n]
                n_above = n
    return np.array(count[1:]), np.array(start[1:]), np.array(stop[1:]), np.array(kind[1:])


def distance(shape):
    """Distance from the edge of the block at the middle of each 2 km cell, in bytes: 100 m steps to 8 km, then steps of 10%."""
    wide, deep = (WIDE // FINE, DEEP // FINE)
    pad = 8
    grid = from_origin(WEST - pad * FINE, NORTH + pad * FINE, FINE, FINE)
    inside = np.pad(np.zeros((deep, wide), np.uint8), pad)
    inside = rasterize([(shape, 1)], inside.shape, transform=grid, fill=0, dtype="uint8").astype(bool)
    d = np.where(inside, ndimage.distance_transform_edt(inside), -ndimage.distance_transform_edt(~inside)) * FINE
    d -= np.sign(d) * FINE / 2
    first = pad + CELL // FINE // 2
    d = (d[first - 1:, first - 1:][:ROWS * 8:8, :COLS * 8:8] + d[first:, first:][:ROWS * 8:8, :COLS * 8:8]) / 2
    size = np.abs(d)
    code = np.where(size <= 8000, np.maximum(1, np.round(size / 100)), 80 + np.round(np.log(np.maximum(size, 8000) / 8000) / np.log(1.1)))
    return (np.where(d > 0, 1, -1) * np.minimum(code, 127)).astype(np.int16)


def outlines(lines, tolerance_note):
    """Lines as counts, then points in units of 100 m, each from the one before."""
    counts, xs, ys = [], [], []
    for line in lines:
        p = np.asarray(line.coords)
        x, y = np.round((p[:, 0] - WEST) / 100).astype(int), np.round((NORTH - p[:, 1]) / 100).astype(int)
        keep = np.r_[True, (np.diff(x) != 0) | (np.diff(y) != 0)]
        x, y = x[keep], y[keep]
        if len(x) < 2:
            continue
        counts.append(len(x))
        xs.append(np.diff(x, prepend=0))
        ys.append(np.diff(y, prepend=0))
    print(tolerance_note, len(counts), "lines", sum(counts), "points")
    return counts, np.concatenate(xs), np.concatenate(ys)


def parts(geometry):
    merged = shapely.line_merge(geometry) if geometry.geom_type != "LineString" else geometry
    return [g for g in getattr(merged, "geoms", [merged]) if g.geom_type == "LineString"]


def main(work):
    raw, grid, data = work / "raw", work / "grid", HERE.parent / "data"
    data.mkdir(exist_ok=True)
    years = [np.load(p) for p in sorted(grid.glob("[0-9]*.npz"))]
    dates = [d for y in years for d in y["dates"].tolist()]
    maps, counts = np.concatenate([y["maps"] for y in years]), np.concatenate([y["counts"] for y in years])
    day = [dt.date(int(d[:4]), int(d[4:6]), int(d[6:])) for d in dates]
    gaps = sorted({(b - a).days for a, b in zip(day, day[1:])})
    if gaps != [7] or len(set(dates)) != len(dates):
        raise SystemExit(f"the weeks are not evenly spaced: {gaps}")
    print(len(dates), "weeks", day[0], day[-1])

    basins = basin_frame(raw)
    coast = gpd.read_file(f"zip://{raw / 'cb_2024_us_state_500k.zip'}").to_crs(ALBERS)
    coast = coast[coast.STUSPS.isin(["AZ", "CA", "CO", "ID", "MT", "NM", "NV", "OR", "UT", "WA", "WY"])]
    block = basins.union_all().intersection(coast.union_all())
    block = shapely.MultiPolygon([p for p in block.geoms if p.area > 40e6])  # islands and slivers under 40 km2 are too small to draw
    code = distance(block)
    land = code > 0
    print("block", round(block.area / 1e6), "km2,", int(land.sum()), "cells")
    grid_code = code.copy()
    grid_code[:, 1:] -= code[:, :-1]
    grid_code[1:] -= np.c_[code[:-1, :1], np.diff(code[:-1], axis=1)]
    save(data / "edge.gz", planes(signed(grid_code).ravel()))

    # The Monitor leaves out some open water, such as the lower Columbia River. Those cells take the nearest mapped class, for the drawing only.
    mapped = (maps > 0).any(0)
    water = land & ~mapped
    near = ndimage.distance_transform_edt(~(mapped & land), return_distances=False, return_indices=True)
    maps[:, water] = maps[:, near[0][water], near[1][water]]
    print("filled", int(water.sum()), "cells of open water")

    count, start, stop, kind = changes(maps, land)
    print(len(start), "runs")
    assert count.max() < 256
    save(data / "weeks.gz", count.astype(np.uint8).tobytes(), planes(signed(start)), planes(signed(stop)), kind.astype(np.uint8).tobytes())

    # Shares of each basin in at least D0, D1, D2, D3, D4, in tenths of a percent. Some land always stays above zero.
    at_least = counts[:, :, ::-1].cumsum(2)[:, :, ::-1]
    cells = at_least[0, :, 0]
    tenths = np.round(1000 * at_least[:, :, 1:] / cells[None, :, None]).astype(np.int64)
    some = (at_least[:, :, 4] / cells >= 0.0005).sum(1)
    west = np.round(10000 * at_least[:, :, 1:].sum(1) / cells.sum()).astype(np.int64)
    save(data / "shares.gz", planes(signed(np.diff(tenths, axis=0, prepend=0)).transpose(2, 1, 0).ravel()), planes(signed(np.diff(west, axis=0, prepend=0)).T.ravel()))

    # Lines: basins inside the block, states inside the block, and the edge of the block.
    edges = shapely.coverage_simplify(basins.geometry.values, 1200)
    inner = shapely.union_all([g.boundary for g in edges]).intersection(block.buffer(-1500))
    state = shapely.union_all([g.boundary for g in shapely.coverage_simplify(coast.geometry.values, 500)]).intersection(block.buffer(-2500))
    rim = block.simplify(600).boundary
    ring = max(shapely.get_parts(block.buffer(12000).buffer(-12000)), key=lambda p: p.area).simplify(2500).exterior
    groups = [outlines(parts(g), n) for g, n in ((inner, "basins"), (state, "states"), (rim, "edge"), (ring, "ring"))]
    save(data / "lines.gz", *[planes(c) + planes(signed(x)) + planes(signed(y)) for c, x, y in groups])

    # Which basin each 4 km cell is in, for the label of a core.
    where = rasterize(zip(basins.geometry, range(1, 76)), (ROWS // 2, COLS // 2), transform=from_origin(WEST, NORTH, 4000, 4000), dtype="uint8")
    save(data / "basins.gz", (where ^ np.c_[np.zeros((ROWS // 2, 1), np.uint8), where[:, :-1]]).tobytes())

    # Masses of D3 or worse: cells that touch in space or from one week to the next, on every third cell (6 km).
    solid = (maps[:, 1::3, 1::3] >= 4) & land[1::3, 1::3]
    label, n = ndimage.label(solid, structure=ndimage.generate_binary_structure(3, 1))
    size = np.bincount(label.ravel(), minlength=n + 1)
    size[0] = 0
    masses = []
    codes = coast.STUSPS.tolist()
    state_of = rasterize(zip(coast.geometry, range(1, len(codes) + 1)), (ROWS, COLS), transform=from_origin(WEST, NORTH, CELL, CELL), dtype="uint8")[1::3, 1::3]
    share = 100 / land[1::3, 1::3].sum()
    spans = ndimage.find_objects(label)
    longest = max(range(n), key=lambda i: spans[i][0].stop - spans[i][0].start)
    print("longest of all", n, "masses:", spans[longest][0], "size rank", int((size > size[longest + 1]).sum()) + 1)
    for k in np.argsort(-size)[:8]:
        weekly = (label == k).sum((1, 2))
        on = np.flatnonzero(weekly)
        top = int(weekly.argmax())
        depth = (label == k).sum(0)
        held = {c: round(float(depth[state_of == i + 1].sum() / size[k] * 100), 1) for i, c in enumerate(codes)}
        masses.append({"states": dict(sorted(held.items(), key=lambda kv: -kv[1])[:5]),
                       "first": str(day[on[0]]), "last": str(day[on[-1]]), "weeks": int(on[-1] - on[0] + 1), "peak": str(day[top]),
                       "peak_share": round(float(weekly[top] * share), 1), "touched_share": round(float((label == k).any(0).sum() * share), 1),
                       "share_of_all": round(float(size[k] / size.sum() * 100), 1)})
        print(masses[-1])

    from pyproj import Transformer
    to = Transformer.from_crs(4326, ALBERS, always_xy=True)
    cities = {n: [round((x - WEST) / 1000, 1), round((NORTH - y) / 1000, 1)] for n, (x, y) in ((n, to.transform(*p)) for n, p in CITIES.items())}
    outside = [n for n, (x, y) in cities.items() if not land[int(y // 2), int(x // 2)]]
    print("cities outside the block:", outside)
    facts = {
        "source": "The U.S. Drought Monitor is jointly produced by the National Drought Mitigation Center at the University of Nebraska-Lincoln, the U.S. Department of Agriculture, the National Oceanic and Atmospheric Administration and NASA. Data courtesy of NDMC, via https://droughtmonitor.unl.edu.",
        "weeks": len(dates), "first": str(day[0]), "last": str(day[-1]), "runs": len(start), "land_rows": int(land.any(1).sum()),
        "grid": {"crs": "EPSG:5070", "west": WEST, "north": NORTH, "cell": CELL, "cols": COLS, "rows": ROWS},
        "filled_cells": int(water.sum()),
        "block_km2": round(block.area / 1e6), "measured_km2": round(int(cells.sum()) * FINE * FINE / 1e6),
        "basins": [{"huc6": b.huc6, "name": b["name"], "km2": round(int(c) * FINE * FINE / 1e6)} for (_, b), c in zip(basins.iterrows(), cells)],
        "lines": [[len(c), int(sum(c))] for c, _, _ in groups],
        "basins_with_some_d3": {str(d): int(s) for d, s in zip(day, some) if str(d) in ("2026-10-27", str(day[-1]))},
        "masses": masses, "cities": cities,
    }
    (data / "facts.json").write_text(json.dumps(facts, indent=1) + "\n")
    np.savez(work / "series.npz", west=west, tenths=tenths, dates=np.array(dates))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("work", type=pathlib.Path)
    main(parser.parse_args().work)

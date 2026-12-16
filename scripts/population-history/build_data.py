"""Build the data files and map images for notes/the-lines-moved-too.

Inputs are the pinned runs of the Population History Atlas, a private repository.
Files in data/ use public sources only: Census 2000, 2010 and 2020 counts, the
common zones of 2000-2010 and 2010-2020, Annual NLCD, USGS 3DEP and UGRC lines.
Values that came through IPUMS NHGIS (1960-1990 and the crosswalk estimates) are
drawn as images only, because the NHGIS terms do not allow redistribution.

  python build_data.py --atlas <atlas> --out notes/the-lines-moved-too --cache <folder>
"""

import argparse
import hashlib
import io
import json
import math
import urllib.parse
import urllib.request
from pathlib import Path

import fiona
import geopandas as gpd
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import rasterio
import shapely
from matplotlib.colors import LightSource
from PIL import Image
from pyproj import Transformer
from rasterio.features import geometry_mask
from rasterio.transform import from_origin

CRS = "EPSG:26912"
RUNS = {
    "native2000": "native-2000-20261009T214736Z-45a1923d/atlas_2000.gdb",
    "native2010": "native-2010-20261009T214631Z-4649e504/atlas_2010.gdb",
    "native2020": "native-2020-20261009T214530Z-6d9ecc98/atlas_2020.gdb",
    "historical": "native-historical-20261009T214844Z-dbffbbce/historical.gdb",
    "zones": "common-zones-20261010T033246Z-2c5abd79",
    "land": "land-cover-change-20261010T033555Z-4b0858c2",
    "loss": "loss-growth-20261012T160154Z-494ac259",
    "confidence": "land-cover-confidence-20261010T162353Z-e459f4f5",
    "intensification": "intensification-20261010T035137Z-0b7becd8",
    "variants": "intensification-variants-20261011T023803Z-90c19f3b",
}
COUNTY = {
    1960: 383035, 1970: 458607, 1980: 619066, 1990: 725956,
    2000: 898387, 2010: 1029655, 2020: 1185238,
}
LAND_YEARS = [1985, 1990, 2000, 2010, 2020, 2025]
DEVELOPED_KM2 = [512.0, 539.3, 624.6, 700.7, 752.0, 778.4]
HEX_WIDTH_M = 400
MARGIN_M = 2500
Q = 5  # coordinate unit in metres
COUNT_BREAKS = [1000, 2500, 5000, 7500, 10000]
COUNT_RAMP = ["#eff3ff", "#c6dbef", "#9ecae1", "#6baed6", "#3182bd", "#08519c"]
CLASS_COLORS = {"loss": "#762a83", "slow": "#c2a5cf", "stable": "#f7f7f7", "gain": "#5aae61"}


def read(path, layer):
    frame = gpd.read_file(path, layer=layer, engine="fiona")
    frame.geometry = shapely.make_valid(frame.geometry.values)
    return frame


def rings(geom, x0, y1):
    """Rings as flat lists: first point, then offsets, in units of Q metres."""
    out = []
    for poly in getattr(geom, "geoms", [geom]):
        if poly.geom_type != "Polygon":
            continue
        for ring in [poly.exterior, *poly.interiors]:
            xy = np.asarray(ring.coords)[:-1, :2]
            q = np.column_stack([(xy[:, 0] - x0) / Q, (y1 - xy[:, 1]) / Q]).round().astype(int)
            keep = np.any(np.diff(q, axis=0, prepend=q[-1:]) != 0, axis=1)
            q = q[keep]
            if len(q) < 3:
                continue
            d = np.vstack([q[:1], np.diff(q, axis=0)])
            out.append(d.ravel().tolist())
    return out


def lines(geom, x0, y1):
    out = []
    for line in getattr(geom, "geoms", [geom]):
        if line.geom_type != "LineString":
            continue
        xy = np.asarray(line.coords)[:, :2]
        q = np.column_stack([(xy[:, 0] - x0) / Q, (y1 - xy[:, 1]) / Q]).round().astype(int)
        out.append(np.vstack([q[:1], np.diff(q, axis=0)]).ravel().tolist())
    return out


def save_json(path, data):
    path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False, default=int) + "\n", encoding="utf-8", newline="\n")
    print(f"{path.name}: {path.stat().st_size / 1024:.0f} KB")


def esri_features(folder):
    feats = []
    for page in sorted(folder.glob("page-*.json")):
        feats += json.loads(page.read_text(encoding="utf-8"))["features"]
    return feats


def fetch_dem(cache, box, step):
    """USGS 3DEP elevation for the box, in metres."""
    width, height = round((box[2] - box[0]) / step), round((box[3] - box[1]) / step)
    target = cache / f"dem-{width}x{height}.tif"
    if not target.exists():
        query = urllib.parse.urlencode({
            "bbox": ",".join(map(str, box)), "bboxSR": 26912, "imageSR": 26912,
            "size": f"{width},{height}", "format": "tiff", "pixelType": "F32",
            "interpolation": "RSP_BilinearInterpolation", "f": "image",
        })
        url = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?" + query
        with urllib.request.urlopen(url, timeout=180) as response:
            target.write_bytes(response.read())
    with rasterio.open(target) as src:
        return src.read(1).astype("float32")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--atlas", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--cache", type=Path, required=True)
    args = parser.parse_args()
    runs = args.atlas / "outputs/salt-lake-county-ut"
    data = args.out / "data"
    images = args.out / "images"
    for folder in (data, images, args.cache):
        folder.mkdir(parents=True, exist_ok=True)

    tracts = {y: read(runs / RUNS[f"native{y}"], f"tract_{y}") for y in (2000, 2010, 2020)}
    old = {y: read(runs / RUNS["historical"], f"tract_{y}") for y in (1960, 1970, 1980, 1990)}
    for year, frame in {**old, **tracts}.items():
        total = int(frame.population.sum())
        assert total == COUNTY[year], (year, total)

    county = shapely.union_all(tracts[2020].geometry.values).buffer(1).buffer(-1)
    b = county.bounds
    box = [math.floor((b[0] - MARGIN_M) / 100) * 100, math.floor((b[1] - MARGIN_M) / 100) * 100,
           math.ceil((b[2] + MARGIN_M) / 100) * 100, math.ceil((b[3] + MARGIN_M) / 100) * 100]
    x0, y0, x1, y1 = box
    print("box", box, (x1 - x0) / 1000, (y1 - y0) / 1000)

    # Terrain: 16-bit height in red and green.
    step = 100
    dem = fetch_dem(args.cache, box, step)
    low, high = float(dem.min()), float(dem.max())
    coded = np.round((dem - low) / (high - low) * 65535).astype("uint16")
    rgb = np.dstack([coded >> 8, coded & 255, np.zeros_like(coded)]).astype("uint8")
    Image.fromarray(rgb).save(data / "terrain.png", optimize=True)

    # Land cover: one bit for each year that a cell is developed, one for water, one for the county.
    with rasterio.open(runs / RUNS["land"] / "rasters/LndCov_2025.tif") as src:
        src_crs, src_transform, src_shape = src.crs, src.transform, src.shape
    zone_shapes = read(runs / RUNS["land"] / "land_cover.gdb", "tracts_2020")
    native_mask = ~geometry_mask(list(zone_shapes.geometry), src_shape, src_transform)
    width, height = round((x1 - x0) / 30), round((y1 - y0) / 30)
    transform = from_origin(x0, y1, 30, 30)
    bits = np.zeros((height, width), "uint8")
    gx, gy = np.meshgrid(x0 + 15 + 30 * np.arange(width), y1 - 15 - 30 * np.arange(height))
    sx, sy = Transformer.from_crs(CRS, src_crs, always_xy=True).transform(gx, gy)
    col = np.clip(((sx - src_transform.c) / src_transform.a).astype(int), 0, src_shape[1] - 1)
    row = np.clip(((sy - src_transform.f) / src_transform.e).astype(int), 0, src_shape[0] - 1)
    for i, year in enumerate(LAND_YEARS):
        with rasterio.open(runs / RUNS["land"] / f"rasters/LndCov_{year}.tif") as src:
            cover = src.read(1)
        developed = (cover >= 21) & (cover <= 24)
        km2 = float((developed & native_mask).sum()) * 0.0009
        assert abs(km2 - DEVELOPED_KM2[i]) < 0.15, (year, km2)
        warped = cover[row, col]
        bits |= ((warped >= 21) & (warped <= 24)).astype("uint8") << i
        if year == 2025:
            bits |= (warped == 11).astype("uint8") << 6
    inside = ~geometry_mask([county], bits.shape, transform)
    bits = np.where(inside, bits | 128, bits & 64)
    Image.fromarray(bits, "L").save(data / "land.png", optimize=True)

    # Population cells: each whole block count goes to the cell that holds the block's inside point.
    size = HEX_WIDTH_M / math.sqrt(3)
    cells = {}
    for i, year in enumerate((2000, 2010, 2020)):
        blocks = read(runs / RUNS[f"native{year}"], f"block_{year}")
        blocks = blocks[blocks.population > 0]
        assert int(blocks.population.sum()) == COUNTY[year]
        points = blocks.geometry.representative_point()
        px, py = points.x.values - x0, y1 - points.y.values
        qf, rf = (math.sqrt(3) / 3 * px - py / 3) / size, (2 / 3 * py) / size
        sf = -qf - rf
        q, r, s = np.round(qf), np.round(rf), np.round(sf)
        dq, dr, ds = abs(q - qf), abs(r - rf), abs(s - sf)
        fix_q = (dq > dr) & (dq > ds)
        fix_r = ~fix_q & (dr > ds)
        q = np.where(fix_q, -r - s, q)
        r = np.where(fix_r, -q - s, r)
        for a, c, people in zip(q.astype(int), r.astype(int), blocks.population.astype(int), strict=True):
            cells.setdefault((a, c), [0, 0, 0])[i] += int(people)
    flat = [v for (a, c), p in sorted(cells.items()) for v in (a, c, *p)]
    totals = [sum(p[i] for p in cells.values()) for i in range(3)]
    assert totals == [COUNTY[2000], COUNTY[2010], COUNTY[2020]]
    print("cells", len(cells), "largest", max(max(p) for p in cells.values()))

    # Tract and zone shapes, simplified so that shared lines stay shared.
    shapes = {}
    for year, frame in tracts.items():
        frame = frame.sort_values("geoid").reset_index(drop=True)
        simple = shapely.coverage_simplify(frame.geometry.values, 20)
        shapes[year] = [
            {"id": g[-6:], "p": int(p), "h": int(h), "r": rings(s, x0, y1)}
            for g, p, h, s in zip(frame.geoid, frame.population, frame.housing_units, simple, strict=True)
        ]
    pairs = {}
    for a, c in ((2000, 2010), (2010, 2020)):
        table = pd.read_csv(runs / RUNS["zones"] / f"zone-change-{a}-{c}.csv")
        table = table[table.measure == "population"].set_index("zone")
        member = pd.read_csv(runs / RUNS["zones"] / f"zone-membership-{a}-{c}.csv", dtype={"tract": str})
        geo = read(runs / RUNS["zones"] / "common_zones.gdb", f"zones_{a}_{c}").sort_values("zone")
        simple = shapely.coverage_simplify(geo.geometry.values, 20)
        rows = []
        for zone, shape in zip(geo.zone, simple, strict=True):
            row = table.loc[zone]
            group = member[member.zone == zone]
            rows.append({
                "z": int(zone), "a": int(row.total_a), "b": int(row.total_b),
                "ta": sorted(t[-6:] for t in group[group.vintage == a].tract),
                "tb": sorted(t[-6:] for t in group[group.vintage == c].tract),
                "r": rings(shape, x0, y1),
            })
        assert sum(r["a"] for r in rows) == COUNTY[a] and sum(r["b"] for r in rows) == COUNTY[c]
        pairs[f"{a}-{c}"] = rows

    # Reference: interstates and city names.
    raw = args.atlas / "data/raw"
    roads = esri_features(raw / "ugrc-roads/salt-lake-county-ut/20261010T161954Z/roads")
    merged = shapely.line_merge(shapely.union_all([
        shapely.MultiLineString(f["geometry"]["paths"]) for f in roads if f.get("geometry")]))
    sr = json.loads((raw / "ugrc-roads/salt-lake-county-ut/20261010T161954Z/roads/page-0000.json").read_text())["spatialReference"]
    road = gpd.GeoSeries([merged], crs=sr.get("latestWkid", sr["wkid"])).to_crs(CRS).iloc[0]
    road = shapely.intersection(shapely.simplify(road, 30), county.buffer(500))
    cities, places = [], []
    page = raw / "ugrc-municipal-boundaries/salt-lake-county-ut/20261010T161954Z/municipal"
    msr = json.loads((page / "page-0000.json").read_text())["spatialReference"]
    for f in esri_features(page):
        geom = shapely.union_all([shapely.make_valid(shapely.Polygon(r)) for r in f["geometry"]["rings"]])
        geom = gpd.GeoSeries([geom], crs=msr.get("latestWkid", msr["wkid"])).to_crs(CRS).iloc[0]
        name = next(v for k, v in f["attributes"].items() if k.upper() == "NAME")
        places.append((name, geom))
        pt = geom.representative_point()
        cities.append([name, round(pt.x - x0), round(y1 - pt.y), round(geom.area / 1e6, 1)])
    cities.sort(key=lambda c: -c[3])

    # The city that holds the inside point of each zone, for the picker labels.
    for key, rows in pairs.items():
        a, c = key.split("-")
        geo = read(runs / RUNS["zones"] / "common_zones.gdb", f"zones_{a}_{c}").set_index("zone")
        for row in rows:
            pt = geo.geometry.loc[row["z"]].representative_point()
            row["c"] = next((n for n, g in places if g.contains(pt)), "unincorporated county").replace("Magna City", "Magna")

    # One 2010 tract that became several 2020 tracts, each smaller than the old one.
    by_id = {t["id"]: t["p"] for t in shapes[2020]}
    splits = [r for r in pairs["2010-2020"] if len(r["ta"]) == 1 and len(r["tb"]) > 1
              and max(by_id[t] for t in r["tb"]) < r["a"] < r["b"]]
    splits.sort(key=lambda r: r["a"] - r["b"])
    example = splits[0]

    # Values for the charts. These are county results that the paper reports.
    rho = pd.read_csv(runs / RUNS["confidence"] / "associations.csv")
    rho = rho[~((rho["from"] == 1990) & (rho["to"] == 2020))]
    share = pd.read_csv(runs / RUNS["intensification"] / "county-decomposition.csv")
    variant = pd.read_csv(runs / RUNS["variants"] / "variants.csv")
    lagged = variant[variant.variant == "lagged_2000_classification"]
    land_table = pd.read_csv(runs / RUNS["land"] / "county-land-cover.csv")
    figures = {
        "tracts": {y: len(f) for y, f in {**old, **tracts}.items()},
        "population": COUNTY,
        "land": [[int(y), round(d, 1), round(i, 1)] for y, d, i in
                 land_table[["year", "developed_km2", "impervious_km2"]].itertuples(index=False)],
        "share": [[d, "start", leg, m, str(t), round(s, 4)] for d, leg, m, t, s in
                  share[["decade", "leg", "measure", "threshold", "net_share_developed"]].itertuples(index=False)]
        + [["2010-2020", "2000", leg, m, str(t), round(s, 4)] for leg, m, t, s in
           lagged[["leg", "measure", "threshold", "county_share"]].itertuples(index=False)],
        "rho": [[g, f, t, v, l, round(r, 4) if r == r else None] for g, f, t, v, l, r in
                rho[["geography", "from", "to", "variant", "land_change", "rho_retained"]].itertuples(index=False)],
        "example": {**{k: example[k] for k in ("z", "a", "b", "ta", "tb", "c")}, "pb": [by_id[t] for t in example["tb"]]},
        "splits": len(splits),
    }
    save_json(data / "figures.json", figures)

    outline = rings(shapely.simplify(county, 30), x0, y1)
    save_json(data / "scene.json", {
        "width": x1 - x0, "height": y1 - y0, "unit": Q, "low": low, "high": high,
        "hex": HEX_WIDTH_M, "years": [2000, 2010, 2020], "totals": totals, "cells": flat,
        "outline": outline, "roads": lines(road, x0, y1), "cities": cities,
    })
    save_json(data / "tracts.json", {"unit": Q, "width": x1 - x0, "height": y1 - y0, "tracts": shapes, "zones": pairs})

    # Map images. One frame for all, so that they line up.
    light = LightSource(315, 45)
    shade = light.hillshade(dem, vert_exag=1.6, dx=step, dy=step)
    extent = (x0, x1, y0, y1)
    others = shapely.difference(shapely.box(*box), county)
    base = Image.fromarray((np.clip((shade + 0.4) / 1.55, 0, 1) * 255).astype("uint8"), "L").resize((1080, round(1080 * (y1 - y0) / (x1 - x0))))
    base.convert("RGB").save(images / "relief.webp", quality=78, method=6)

    def draw(frame, colors, name, edge="#33415c", lw=0.5):
        fig = plt.figure(figsize=((x1 - x0) / 5000, (y1 - y0) / 5000), dpi=110)
        ax = fig.add_axes((0, 0, 1, 1))
        ax.set_axis_off()
        ax.imshow(shade, extent=extent, cmap="gray", vmin=-0.4, vmax=1.15, interpolation="bilinear")
        frame.plot(ax=ax, color=colors, edgecolor=edge, linewidth=lw, alpha=0.82, aspect=None)
        gpd.GeoSeries([others], crs=CRS).plot(ax=ax, color="white", alpha=0.72, aspect=None)
        gpd.GeoSeries([county], crs=CRS).boundary.plot(ax=ax, color="#1b2978", linewidth=1.3, aspect=None)
        ax.set_xlim(x0, x1)
        ax.set_ylim(y0, y1)
        buffer = io.BytesIO()
        fig.savefig(buffer, format="png")
        plt.close(fig)
        image = Image.open(buffer).convert("RGB")
        image.save(images / f"{name}.webp", quality=82, method=6)
        image.save(images / f"{name}.jpg", quality=80, optimize=True, progressive=True)

    for year, frame in {**old, **tracts}.items():
        index = np.searchsorted(COUNT_BREAKS, frame.population.values, side="left")
        colors = [COUNT_RAMP[i] if p > 0 else "#fff6cc" for i, p in zip(index, frame.population, strict=True)]
        draw(frame, colors, f"tracts-{year}")

    units = pd.read_csv(runs / RUNS["loss"] / "unit-classification.csv", low_memory=False, dtype={"unit_id": str})
    pick = units[(units.scale == "tract") & (units.interval == "2010-2020") & (units.measure == "population")]
    zone_units = pick[(pick.route == "zone_exact") & (pick.width_m == 50)]
    classes = dict(zip(zone_units.zone.astype(int), zone_units["class"], strict=True))
    geo = read(runs / RUNS["zones"] / "common_zones.gdb", "zones_2010_2020")
    values = [classes[int(z)] for z in geo.zone]
    counts = {"zones": pd.Series(values).value_counts().to_dict()}
    draw(geo, [CLASS_COLORS[v] for v in values], "change-2010-2020-zones", lw=0.6)
    tract_units = pick[pick.route == "fixed_2020_tract"].set_index("unit_id")["class"]
    key = {k[-11:]: v for k, v in tract_units.items()}
    values = [key[g] for g in tracts[2020].geoid]
    counts["tracts"] = pd.Series(values).value_counts().to_dict()
    draw(tracts[2020], [CLASS_COLORS.get(v, "#9a9a9a") for v in values], "change-2010-2020-tracts", lw=0.6)
    print(counts)

    manifest = {"runs": RUNS, "files": {}}
    for path in sorted([*data.glob("*"), *images.glob("*.webp")]):
        if path.name != "manifest.json":
            manifest["files"][f"{path.parent.name}/{path.name}"] = hashlib.sha256(path.read_bytes()).hexdigest()
    save_json(data / "manifest.json", manifest)


if __name__ == "__main__":
    main()

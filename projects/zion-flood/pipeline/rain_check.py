# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["rasterio", "numpy", "shapely"]
# ///
"""Watershed-average rain from 15-minute radar totals, beside the gauge."""
import os, gzip, json, sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
import numpy as np
from rasterio.features import geometry_mask
from rasterio.io import MemoryFile
from rasterio.windows import from_bounds
from shapely.geometry import shape, mapping

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ["ZION_FLOOD"])          # the working folder: source/ and work/
basin = shape(json.loads((HERE / "lines/watershed.geojson").read_text())["features"][0]["geometry"])


def rain(path):
    with MemoryFile(gzip.decompress(path.read_bytes())) as m, m.open() as r:
        x0, y0, x1, y1 = basin.bounds
        off = 360 if r.bounds.left > 180 else 0
        w = from_bounds(x0 + off, y0, x1 + off, y1, r.transform).round_offsets().round_lengths()
        a = r.read(1, window=w).astype(float)
        t = r.window_transform(w)
        t = t.translation(-off, 0) * t
        a[a < 0] = np.nan
        return np.where(geometry_mask([mapping(basin)], a.shape, t, invert=True), a, np.nan)


for day, tz in (("20260831", -6), ("20261101", -7)):
    g = json.loads((ROOT / f"source/gauge/09405500_{day}.json").read_text())["value"]["timeSeries"]
    q = {datetime.fromisoformat(v["dateTime"]).astimezone(timezone.utc): float(v["value"])
         for s in g if s["variable"]["variableCode"][0]["value"] == "00060" for b in s["values"] for v in b["value"]}
    total, rows = 0, []
    for p in sorted((ROOT / "source/rain/RadarOnly_QPE_15M_00.00").glob("*/*.gz")):
        t = datetime.strptime(p.name.split("_")[-1][:15], "%Y%m%d-%H%M%S").replace(tzinfo=timezone.utc)
        loc = t + timedelta(hours=tz)
        if loc.strftime("%Y%m%d") != day:
            continue
        a = rain(p)
        total = total + np.nan_to_num(a)
        rows.append((loc, np.nanmean(a), np.nanmax(a), q.get(t)))
    inside = np.isfinite(a)
    print(f"{day}: {len(rows)} grids, watershed mean {total[inside].mean()/25.4:.2f} in, wettest cell {total[inside].max()/25.4:.2f} in")
    for l, m, x, f in rows:
        if m > 0.3 or (f or 0) > 1000:
            print(f"  {l:%H:%M} mean {m:5.2f} mm  max {x:5.1f} mm  flow {f}")

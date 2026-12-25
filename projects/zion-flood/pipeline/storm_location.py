# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["rasterio", "numpy", "shapely"]
# ///
"""Where the Aug 31 rain fell, 11:00-14:00 MDT, relative to the canyon."""
import os, gzip, json
from pathlib import Path
import numpy as np
from rasterio.features import geometry_mask
from rasterio.io import MemoryFile
from rasterio.windows import from_bounds
from shapely.geometry import shape, mapping

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ["ZION_FLOOD"])          # the working folder: source/ and work/
basin = shape(json.loads((HERE / "lines/watershed.geojson").read_text())["features"][0]["geometry"])
tot = 0
steps = []
for p in sorted((ROOT / "source/rain/RadarOnly_QPE_15M_00.00/20260831").glob("*.gz")):
    if not "171500" <= p.name.split("-")[-1][:6] <= "200000":
        continue
    with MemoryFile(gzip.decompress(p.read_bytes())) as m, m.open() as r:
        off = 360 if r.bounds.left > 180 else 0
        x0, y0, x1, y1 = basin.bounds
        w = from_bounds(x0 + off, y0, x1 + off, y1, r.transform).round_offsets().round_lengths()
        a = r.read(1, window=w).astype(float)
        t = r.window_transform(w)
    tot = tot + np.where(a < 0, 0, a)
    steps.append((p.name.split("-")[-1][:4], np.where(a < 0, 0, a) / 25.4))
rows, cols = np.indices(tot.shape)
lon = t.c - off + (cols + .5) * t.a
lat = t.f + (rows + .5) * t.e
inside = geometry_mask([mapping(basin)], tot.shape, t.translation(-off, 0) * t, invert=True)
v = np.where(inside, tot, 0) / 25.4
print(f"watershed mean {v[inside].mean():.2f} in")
for name, lo, hi in (("gauge to Temple of Sinawava", 0, 37.285), ("Narrows, 37.285-37.38", 37.285, 37.38), ("headwaters above 37.38", 37.38, 90)):
    k = inside & (lat >= lo) & (lat < hi)
    print(f"{name}: {k.sum()/inside.sum():.0%} of area, {v[k].sum()/v[inside].sum():.0%} of rain, mean {v[k].mean():.2f} in, max {v[k].max():.2f} in")
for i in np.argsort(-v.ravel())[:8]:
    print(f"  {v.ravel()[i]:.2f} in at {lat.ravel()[i]:.3f}, {lon.ravel()[i]:.3f}")

print("mean / max inches per 15 min, by zone (MDT)")
for hhmm, a in steps:
    out = []
    for lo, hi in ((0, 37.285), (37.285, 37.38), (37.38, 90)):
        k = inside & (lat >= lo) & (lat < hi)
        out.append(f"{a[k].mean():.2f}/{a[k].max():.2f}")
    print(f"  {int(hhmm[:2]) - 6}:{hhmm[2:]}  canyon {out[0]}  narrows {out[1]}  headwaters {out[2]}")

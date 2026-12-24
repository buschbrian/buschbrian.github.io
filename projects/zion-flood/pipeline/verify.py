# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["laspy[lazrs]", "rasterio", "numpy", "shapely", "pyproj"]
# ///
"""Read every downloaded file end to end and check terrain covers the gauged watershed."""
import os, bz2, gzip, json, struct, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import laspy, numpy as np, rasterio
from pyproj import Transformer
from rasterio.features import geometry_mask
from rasterio.transform import from_origin
from rasterio.warp import reproject, Resampling
from shapely.geometry import shape, mapping
from shapely.ops import transform

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ["ZION_FLOOD"])          # the working folder: source/ and work/
storms = "storms" in sys.argv
files = json.loads((HERE / ("manifest_storms.json" if storms else "manifest.json")).read_text())["files"]
sys.argv = [a for a in sys.argv if a != "storms"]
if len(sys.argv) > 1:
    files = [f for f in files if f["dest"].split("/")[1] in sys.argv[1:]]
problems = []


def check(f):
    p = ROOT / f["dest"]
    kind = f["dest"].split("/")[1]
    try:
        if p.stat().st_size != f["size"]:
            return f"{f['dest']}: size"
        if kind == "lidar":
            with laspy.open(p) as r:
                n = sum(len(c) for c in r.chunk_iterator(2_000_000))
                assert n == r.header.point_count == f["points"], f"{n} of {f['points']} points"
        elif kind == "rain":
            d = gzip.decompress(p.read_bytes())
            assert d[:4] == b"GRIB" and d[-4:] == b"7777", "bad GRIB"
        elif kind == "radar":
            d = p.read_bytes()
            if d[:2] == b"\x1f\x8b":
                d = gzip.decompress(d)
            assert d[:4] in (b"AR2V", b"ARCH"), "bad header"
            if d[28:30] != b"BZ":
                assert len(d) > 1_000_000, "short uncompressed volume"
                return None
            pos, blocks = 24, 0
            while pos + 4 <= len(d):
                n = abs(struct.unpack(">i", d[pos:pos + 4])[0])
                if n == 0:
                    break
                assert pos + 4 + n <= len(d), "truncated"
                bz2.decompress(d[pos + 4:pos + 4 + n])
                pos += 4 + n
                blocks += 1
            assert blocks > 1, "no data"
        elif kind == "dem":
            with rasterio.open(p) as r:
                for _, w in r.block_windows(1):
                    r.read(1, window=w)
    except Exception as e:
        return f"{f['dest']}: {e!r}"


with ThreadPoolExecutor(8) as ex:
    problems = [r for r in ex.map(check, files) if r]
print(f"{len(files) - len(problems)}/{len(files)} files read cleanly")
print(*problems[:20], sep="\n")

if storms or len(sys.argv) > 1:
    sys.exit(bool(problems))

basin = shape(json.loads((HERE / "lines/watershed.geojson").read_text())["features"][0]["geometry"])
b = transform(Transformer.from_crs(4326, 26912, always_xy=True).transform, basin)
res = 30
x0, y0, x1, y1 = b.bounds
w, h = int((x1 - x0) / res) + 1, int((y1 - y0) / res) + 1
T = from_origin(x0, y1, res, res)
inside = geometry_mask([mapping(b)], (h, w), T, invert=True)
have = np.zeros((h, w), bool)
for f in files:
    if "/dem/" not in f["dest"]:
        continue
    with rasterio.open(ROOT / f["dest"]) as r:
        a = np.full((h, w), np.nan, "float32")
        reproject(rasterio.band(r, 1), a, dst_transform=T, dst_crs=26912, dst_nodata=np.nan, resampling=Resampling.nearest)
        have |= np.isfinite(a)
print(f"watershed {b.area / 2.59e6:.0f} sq mi; terrain covers {100 * have[inside].mean():.2f}%")
gap = inside & ~have
if gap.any():
    r, c = np.where(gap)
    lon, lat = Transformer.from_crs(26912, 4326, always_xy=True).transform(x0 + c * res, y1 - r * res)
    print(f"gap: {gap.sum() * res * res / 2.59e6:.1f} sq mi, lon {lon.min():.3f}..{lon.max():.3f}, lat {lat.min():.3f}..{lat.max():.3f}")
sys.exit(bool(problems))

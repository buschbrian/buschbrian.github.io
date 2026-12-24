# /// script
# requires-python = ">=3.11"
# dependencies = ["rasterio", "numpy", "pyproj", "pillow", "scipy"]
# ///
"""Build the page data in ../data/: quantized heightmaps, NAIP textures,
river stations, gauge series and SAMPLE rain/waterfall files.

Writes only its own files; never touches waterfalls.json or rain.json.
"""
import csv, gzip, hashlib, os, json, math, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.warp import reproject
from rasterio.transform import from_origin
from rasterio.windows import from_bounds
from pyproj import Transformer
from PIL import Image
from scipy.ndimage import median_filter, uniform_filter1d, distance_transform_edt, map_coordinates, label, binary_fill_holes

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ["ZION_FLOOD"])          # the working folder: source/ and work/
OUT = HERE.parent / "data"
NAIP = ROOT / "source" / "naip"
TO_UTM = Transformer.from_crs(4326, 26912, always_xy=True)

TILE = 256          # m, fine tile edge; a whole number of coarse cells
FINE, COARSE = 2, 8 # m sample spacing
CORRIDOR = 200      # m either side of the river that gets fine terrain
RIM = 1500          # m of terrain beyond the river
TOP_KM = 2.0        # km above Temple of Sinawava
GDAL = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MERGE_CONSECUTIVE_RANGES="YES",
            GDAL_HTTP_MULTIPLEX="YES", VSI_CACHE="TRUE", GDAL_HTTP_TIMEOUT="60", GDAL_HTTP_MAX_RETRY="3")
FLOWS = [141, 700, 1560, 2520, 3560, 5920, 9150]
PLACES = {"gauge": (37.2097, -112.9786), "junction": (37.2157, -112.9753),
          "patriarchs": (37.2380, -112.9570), "temple": (37.2852, -112.9477)}


def stations():
    rows = [r for r in csv.DictReader(open(ROOT / "work" / "flush_line.csv"))
            if float(r["km_above_temple"]) <= TOP_KM]
    rows.sort(key=lambda r: float(r["km_above_temple"]))
    xy = np.array([TO_UTM.transform(float(r["lon"]), float(r["lat"])) for r in rows])
    km = np.array([float(r["km_above_temple"]) for r in rows])
    low = np.array([float(r["low_water_m"]) for r in rows])
    rise = np.array([[float(r[f"rise_ft_{q}"]) * 0.3048 for q in FLOWS] for r in rows])
    # DISPLAY ONLY smoothing: single-station spikes in the modeled rise come from
    # cross-section noise. A 225 m running median then 125 m mean removes them.
    # The CSV is not changed. Rise is then forced to never fall as flow grows.
    rise = median_filter(rise, size=(9, 1), mode="nearest")
    rise = uniform_filter1d(rise, 5, axis=0, mode="nearest")
    rise = np.maximum.accumulate(rise, axis=1)
    return km, xy, low, rise, smooth_speed(rows)


def smooth_speed(rows):
    """Average speed of the current at each station and flow (m/s), smoothed along the stream like the rise."""
    v = np.array([[float(r[k]) for k in r if k.startswith("speed_mps_")] for r in rows])
    return uniform_filter1d(median_filter(v, size=(7, 1), mode="nearest"), 5, axis=0, mode="nearest")


def tributary():
    """Pine Creek stations every 10 m, first one in the river (scripts/pine_creek.py)."""
    rows = list(csv.DictReader(open(ROOT / "work" / "pine_creek.csv")))
    names = [k for k in rows[0] if k.startswith("rise_ft_")]
    xy = np.array([TO_UTM.transform(float(r["lon"]), float(r["lat"])) for r in rows])
    m = np.array([float(r["m_above_mouth"]) for r in rows])
    low = np.array([float(r["low_water_m"]) for r in rows])
    rise = np.array([[float(r[k]) * 0.3048 for k in names] for r in rows])
    # DISPLAY ONLY smoothing, as for the river
    rise = uniform_filter1d(median_filter(rise, size=(7, 1), mode="nearest"), 5, axis=0, mode="nearest")
    return m, uniform_filter1d(xy, 5, axis=0, mode="nearest"), low, np.maximum.accumulate(rise, axis=1), [int(k[8:]) for k in names], smooth_speed(rows)


def pack(name, a):
    """The packing that packed() in ../../grand-wash-flood/data.js reads: differences from the numbers to the left and above, folded."""
    d = np.diff(np.diff(a.astype(np.int64), axis=0, prepend=0), axis=1, prepend=0).astype(np.int16).astype(np.int64)
    d = np.where(d < 0, -2 * d - 1, 2 * d).ravel()
    (OUT / name).write_bytes(gzip.compress((d & 255).astype("u1").tobytes() + (d >> 8).astype("u1").tobytes(), 9, mtime=0))


def read_dem(x0, y0, x1, y1):
    """1 m mosaic over the extent, row 0 north. ZionNP tiles win, others fill gaps."""
    w, h = x1 - x0, y1 - y0
    dem = np.full((h, w), np.nan, np.float32)
    files = sorted((ROOT / "source" / "dem").glob("*.tif"), key=lambda p: "ZionNP" not in p.name)
    used = []
    for f in files:
        with rasterio.open(f) as s:
            b = s.bounds
            if b.left >= x1 or b.right <= x0 or b.bottom >= y1 or b.top <= y0:
                continue
            a = s.read(1, window=from_bounds(x0, y0, x1, y1, s.transform), boundless=True,
                       fill_value=s.nodata, out_shape=(h, w))
            good = (a != s.nodata) & (a > 500) & (a < 4000) & np.isnan(dem)
            if good.any():
                dem[good] = a[good]
                used.append(f.name)
    gap = np.isnan(dem)
    print(f"1 m gaps: {gap.mean():.2%}; tiles: {used}")
    if gap.any():
        fill = np.full((h, w), np.nan, np.float32)
        with rasterio.open(ROOT / "source" / "dem10" / "USGS_13_n38w113.tif") as s:
            reproject(rasterio.band(s, 1), fill, dst_transform=from_origin(x0, y1, 1, 1),
                      dst_crs="EPSG:26912", dst_nodata=np.nan, resampling=Resampling.bilinear)
        dem[gap] = fill[gap]
        gap = np.isnan(dem)
        if gap.any():
            idx = distance_transform_edt(gap, return_distances=False, return_indices=True)
            dem = dem[tuple(idx)]
    return dem


def vertex_grid(dem, step, reducer):
    """Heights at vertices spaced `step` m (edges included) from a step-wide window."""
    h = step // 2
    p = np.pad(dem, ((h, h + 1), (h, h + 1)), mode="edge")
    ny, nx = dem.shape[0] // step + 1, dem.shape[1] // step + 1
    out = np.empty((ny, nx), np.float32)
    for j in range(ny):
        band = p[j * step:j * step + step, :(nx - 1) * step + step]
        out[j] = reducer(band.reshape(step, nx, step), axis=(0, 2))
    return out


def lift_shadows(img):
    """Canyon shade in the aerial photos is near black; raise dark tones only."""
    a = np.asarray(img, np.float32)
    lum = a @ np.array([0.3, 0.6, 0.1], np.float32)
    shade = np.clip((90 - lum) / 60, 0, 1)[..., None]
    # Deep shade reads as navy black; pull it toward warm grey and raise it.
    a = a * (1 - 0.85 * shade) + lum[..., None] * np.array([1.15, 0.98, 0.83], np.float32) * 0.85 * shade
    a += 70 * (1 - np.clip(a, 0, 255) / 255) ** 3
    return Image.fromarray(np.clip(np.rint(a), 0, 255).astype(np.uint8))


def naip_items(x0, y0, x1, y1):
    inv = Transformer.from_crs(26912, 4326, always_xy=True)
    lon0, lat0 = inv.transform(x0, y0)
    lon1, lat1 = inv.transform(x1, y1)
    body = json.dumps({"collections": ["naip"], "bbox": [lon0, lat0, lon1, lat1], "limit": 100}).encode()
    req = urllib.request.Request("https://planetarycomputer.microsoft.com/api/stac/v1/search",
                                 body, {"Content-Type": "application/json"})
    items = json.load(urllib.request.urlopen(req, timeout=60))["features"]
    year = max(i["properties"]["datetime"][:4] for i in items)
    items = [i for i in items if i["properties"]["datetime"][:4] == year]
    token = json.load(urllib.request.urlopen(
        "https://planetarycomputer.microsoft.com/api/sas/v1/token/naip", timeout=60))["token"]
    NAIP.mkdir(parents=True, exist_ok=True)
    (NAIP / "items.json").write_text(json.dumps({"year": year, "items": [i["id"] for i in items]}, indent=1))
    return [i["assets"]["image"]["href"] + "?" + token for i in items]


def naip_tiles(urls, x0, y1, tiles):
    """1 m image per corridor tile, read in parallel and cached as one file each."""
    def one(t):
        c, r = t
        left, top = x0 + c * TILE, y1 - r * TILE
        cache = NAIP / "tiles" / f"{left}_{top}.png"
        if not cache.exists():
            out = np.zeros((3, TILE, TILE), np.uint8)
            with rasterio.Env(**GDAL):
                for u in urls:
                    with rasterio.open(u) as s:
                        b = s.bounds
                        if b.left >= left + TILE or b.right <= left or b.bottom >= top or b.top <= top - TILE:
                            continue
                        a = s.read([1, 2, 3], window=from_bounds(left, top - TILE, left + TILE, top, s.transform),
                                   boundless=True, fill_value=0, out_shape=(3, TILE, TILE))
                        empty = (out.sum(0) == 0) & (a.sum(0) > 0)
                        out[:, empty] = a[:, empty]
                    if out.any(0).all():
                        break
            Image.fromarray(np.moveaxis(out, 0, 2)).save(cache)
        return Image.open(cache).convert("RGB")

    (NAIP / "tiles").mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(8) as pool:
        return list(pool.map(one, tiles))


def naip_mosaic(x0, y0, x1, y1, res, name):
    """Windowed reads of the public NAIP COGs on Planetary Computer (anonymous token)."""
    cache = NAIP / f"{name}_{x0}_{y0}_{x1}_{y1}_{res}m.png"
    if cache.exists():
        return Image.open(cache).convert("RGB")
    urls = naip_items(x0, y0, x1, y1)
    w, h = int((x1 - x0) / res), int((y1 - y0) / res)
    out = np.zeros((3, h, w), np.uint8)
    for u in urls:
        with rasterio.open(u) as s:
            assert s.crs.to_epsg() in (26912, 6341), s.crs
            b = s.bounds
            ix0, ix1 = max(x0, b.left), min(x1, b.right)
            iy0, iy1 = max(y0, b.bottom), min(y1, b.top)
            if ix0 >= ix1 or iy0 >= iy1:
                continue
            c0, c1 = round((ix0 - x0) / res), round((ix1 - x0) / res)
            r0, r1 = round((y1 - iy1) / res), round((y1 - iy0) / res)
            c1, r1 = min(c1, w), min(r1, h)
            if c1 <= c0 or r1 <= r0:
                continue
            a = s.read([1, 2, 3], window=from_bounds(ix0, iy0, ix1, iy1, s.transform),
                       out_shape=(3, r1 - r0, c1 - c0), resampling=Resampling.average)
            view = out[:, r0:r1, c0:c1]
            assert view.shape == a.shape, (view.shape, a.shape)
            empty = (view.sum(0) == 0) & (a.sum(0) > 0)
            view[:, empty] = a[:, empty]
    img = Image.fromarray(np.moveaxis(out, 0, 2))
    img.save(cache)
    return img


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    km, xy, low, rise, speed = stations()
    x0 = int((xy[:, 0].min() - RIM) // TILE) * TILE
    y0 = int((xy[:, 1].min() - 900) // TILE) * TILE
    x1 = math.ceil((xy[:, 0].max() + RIM) / TILE) * TILE
    y1 = math.ceil((xy[:, 1].max() + 900) / TILE) * TILE
    print("extent", x0, y0, x1, y1)
    dem = read_dem(x0, y0, x1, y1)

    fine_min = vertex_grid(dem, FINE, np.min)
    fine = vertex_grid(dem, FINE, np.mean)
    coarse = vertex_grid(dem, COARSE, np.mean)

    # Dense river line in fine-grid index space.
    cm, cxy, clow, crise, cflows, cspeed = tributary()
    assert cxy[:, 0].max() < x1 - 300 and cxy[:, 1].max() < y1 - 300, "creek leaves the terrain"
    dense = lambda a: np.concatenate([np.linspace(a[i], a[i + 1], 26) for i in range(len(a) - 1)])
    seg = np.concatenate([dense(xy), dense(cxy)])
    near = np.ones(fine.shape, bool)
    near[np.clip(np.rint((y1 - seg[:, 1]) / FINE).astype(int), 0, fine.shape[0] - 1),
         np.clip(np.rint((seg[:, 0] - x0) / FINE).astype(int), 0, fine.shape[1] - 1)] = False
    dist = distance_transform_edt(near) * FINE
    # Averaging 1 m cells up to 2 m lifts a narrow channel floor; use the minimum by the river.
    fine = np.where(dist < 30, fine_min, fine)

    def sample(px, py):
        return map_coordinates(fine, [(y1 - py) / FINE, (px - x0) / FINE], order=1, mode="nearest")

    # Snap each station to the lowest ground across the channel, then smooth the line.
    path = uniform_filter1d(xy, 5, axis=0, mode="nearest")
    def normals(p):
        t = np.gradient(p, axis=0)
        t /= np.linalg.norm(t, axis=1)[:, None]
        return np.stack([-t[:, 1], t[:, 0]], 1)   # left of the upstream direction
    n = normals(path)
    off = np.arange(-25, 26, 1.0)
    cand = path[:, None, :] + n[:, None, :] * off[None, :, None]
    z = sample(cand[..., 0], cand[..., 1])
    best = off[np.argmin(z + 0.01 * np.abs(off), axis=1)]
    path = path + n * uniform_filter1d(median_filter(best, 5, mode="nearest"), 3)[:, None]
    n = normals(path)

    before = sample(path[:, 0], path[:, 1]) - low
    print(f"floor above low water before carving: >0.5 m at {(before > .5).sum()}/{len(km)}, max {before.max():.2f} m")
    print("worst before carving (km, m above low water):",
          [(float(km[i]), round(float(before[i]), 2)) for i in np.argsort(before)[::-1][:8]])
    # DISPLAY ONLY: the LiDAR return in the channel is a water surface or gravel bar.
    # Carve a 10 m strip to 0.2 m below low water so the modeled stage is visible.
    for i in range(len(km) - 1):
        for f in np.linspace(0, 1, 26):
            c = path[i] * (1 - f) + path[i + 1] * f
            bed = low[i] * (1 - f) + low[i + 1] * f - 0.2
            ci, ri = int(round((c[0] - x0) / FINE)), int(round((y1 - c[1]) / FINE))
            v = fine[ri - 3:ri + 4, ci - 3:ci + 4]
            yy, xx = np.mgrid[-3:4, -3:4]
            m = xx * xx + yy * yy <= 7
            v[m] = np.minimum(v[m], bed)
    for c, bed in zip(dense(cxy), dense(clow) - 0.2):          # the creek is narrower: 6 m
        ci, ri = int(round((c[0] - x0) / FINE)), int(round((y1 - c[1]) / FINE))
        v = fine[ri - 1:ri + 2, ci - 1:ci + 2]
        v[:] = np.minimum(v, bed)
    after = sample(path[:, 0], path[:, 1]) - low
    worst = np.argsort(after)[::-1][:5]
    print("after carving, worst floor-minus-low-water:", [(float(km[i]), round(float(after[i]), 2)) for i in worst])
    assert after.max() < 0.5, "channel floor still above low water"

    # DISPLAY ONLY: close small dry pinholes in the channel so the river has no holes.
    seg_xy = np.concatenate([dense(path), dense(cxy)])
    seg_lv = np.concatenate([dense(low + rise[:, 2]), dense(clow + crise[:, 4])])      # both at 1,560 cfs
    line = np.zeros(fine.shape, bool)
    level = np.zeros(fine.shape, np.float32)
    rr = np.clip(np.rint((y1 - seg_xy[:, 1]) / FINE).astype(int), 0, fine.shape[0] - 1)
    cc = np.clip(np.rint((seg_xy[:, 0] - x0) / FINE).astype(int), 0, fine.shape[1] - 1)
    line[rr, cc], level[rr, cc] = True, seg_lv
    d, idx = distance_transform_edt(~line, return_indices=True)
    level = level[tuple(idx)]
    wet = (fine < level) & (d * FINE < 60)
    islands, _ = label(binary_fill_holes(wet) & ~wet)
    small = (np.bincount(islands.ravel()) * FINE * FINE < 400)[islands] & (islands > 0)
    fine[small] = level[small] - 0.3
    print(f"closed {small.sum() * FINE * FINE} m2 of small islands")

    # Wetted reach each side at the largest modeled flow (connected from the channel).
    def wet_reach(path, n, top, most):
        reach = np.zeros((len(path), 2))
        steps = np.arange(1, most + 1, 1.0)
        for side, sign in enumerate((1, -1)):
            p = path[:, None, :] + sign * n[:, None, :] * steps[None, :, None]
            dry = sample(p[..., 0], p[..., 1]) > (top + 0.3)[:, None]
            first = np.where(dry.any(1), dry.argmax(1), len(steps) - 1)
            reach[:, side] = steps[first] + 3
        return median_filter(reach, size=(5, 1), mode="nearest")

    reach = wet_reach(path, n, low + rise[:, -1], 90)
    cn = uniform_filter1d(normals(cxy), 5, axis=0, mode="nearest")
    creach = wet_reach(cxy, cn, clow + crise[:, -1], 40)

    # Fine tiles.
    tn = TILE // FINE
    tiles = []
    for tr in range((y1 - y0) // TILE):
        for tc in range((x1 - x0) // TILE):
            if (dist[tr * tn:(tr + 1) * tn + 1, tc * tn:(tc + 1) * tn + 1] < CORRIDOR).any():
                tiles.append((tc, tr))
    zmin = math.floor(min(coarse.min(), fine.min()))
    zmax = math.ceil(max(coarse.max(), fine.max()))
    scale = (zmax - zmin) / 65535

    def quant(a):
        return np.rint((a - zmin) / scale).astype("<u2")

    pack("coarse.gz", quant(coarse))
    pack("fine.gz", np.concatenate([quant(fine[r * tn:(r + 1) * tn + 1, c * tn:(c + 1) * tn + 1]) for c, r in tiles]))
    print(len(tiles), "fine tiles")

    # Textures: a 3 m overview and 1 m atlases (16 x 16 tiles) for the corridor.
    for old in OUT.glob("*.jpg"):
        old.unlink()
    ov = naip_mosaic(x0, y0, x1, y1, 3, "overview")
    if ov.height > 4096:
        ov = ov.resize((round(ov.width * 4096 / ov.height), 4096), Image.LANCZOS)
    lift_shadows(ov).save(OUT / "overview.jpg", quality=80)
    images = naip_tiles(naip_items(x0, y0, x1, y1), x0, y1, tiles)
    per, atlases = 256, 0
    for a in range(0, len(tiles), per):
        sheet = Image.new("RGB", (4096, 4096))
        for k, img in enumerate(images[a:a + per]):
            sheet.paste(img, ((k % 16) * TILE, (k // 16) * TILE))
        used_rows = math.ceil(len(tiles[a:a + per]) / 16)
        lift_shadows(sheet.crop((0, 0, 4096, used_rows * TILE))).save(OUT / f"atlas{atlases}.jpg", quality=78)
        atlases += 1

    ambient_occlusion(coarse).save(OUT / "ao.png", optimize=True)

    # Local coordinates: origin at the south-west corner, meters.
    local = path - [x0, y0]
    st = [[round(float(v), 3) for v in
           (km[i], local[i, 0], local[i, 1], low[i], n[i, 0], n[i, 1], reach[i, 0], reach[i, 1], *rise[i])]
          for i in range(len(km))]
    creek = [[round(float(v), 3) for v in
              (cm[i], cxy[i, 0] - x0, cxy[i, 1] - y0, clow[i], cn[i, 0], cn[i, 1], creach[i, 0], creach[i, 1], *crise[i])]
             for i in range(len(cm))]
    presets = {}
    for key, (lat, lon) in PLACES.items():
        p = np.array(TO_UTM.transform(lon, lat))
        presets[key] = int(np.argmin(np.linalg.norm(path - p, axis=1)))
    # the page adds this to file names, so a browser never mixes old and new builds
    v = hashlib.md5(b"".join((OUT / f).read_bytes() for f in ("coarse.gz", "fine.gz", "atlas0.jpg", "overview.jpg", "ao.png"))).hexdigest()[:8]
    meta = dict(v=v, x0=x0, y0=y0, width=x1 - x0, height=y1 - y0, tile=TILE, fine=FINE, coarse=COARSE,
                zmin=zmin, scale=scale, tiles=tiles, atlases=atlases, flows=FLOWS,
                gauge_km=float(km[presets["gauge"]]), presets=presets, stations=st, speeds=speed.round(2).tolist(),
                creek=dict(flows=cflows, stations=creek, speeds=cspeed.round(2).tolist()))
    (OUT / "meta.json").write_text(json.dumps(meta, separators=(",", ":")))

    # Measured gauge series (cfs), 31 Aug 2026.
    j = json.load(open(ROOT / "source" / "gauge" / "09405500_20260831.json"))
    ts = next(t for t in j["value"]["timeSeries"] if t["variable"]["variableCode"][0]["value"] == "00060")
    series = [(v["dateTime"], float(v["value"])) for v in ts["values"][0]["value"]
              if v["dateTime"].startswith("2026-08-31") and "10:00" <= v["dateTime"][11:16] <= "20:00"
              and float(v["value"]) >= 0]
    (OUT / "gauge.json").write_text(json.dumps(
        {"times": [t for t, _ in series], "cfs": [q for _, q in series]}, separators=(",", ":")))

    total = sum(f.stat().st_size for f in OUT.iterdir())
    print(f"page data: {total / 1e6:.1f} MB")


def ambient_occlusion(z):
    """Share of sky seen from each 8 m vertex (horizon angle in 8 directions), as a grey image."""
    pad = 24
    p = np.pad(z, pad, mode="edge")
    total = np.zeros(z.shape, np.float32)
    for dy, dx in [(0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)]:
        slope = np.zeros(z.shape, np.float32)
        for k in (1, 2, 4, 8, 16, 24):
            other = p[pad + dy * k:pad + dy * k + z.shape[0], pad + dx * k:pad + dx * k + z.shape[1]]
            slope = np.maximum(slope, (other - z) / (k * COARSE * math.hypot(dx, dy)))
        total += 1 - slope / np.sqrt(1 + slope * slope)
    return Image.fromarray(np.rint(np.clip(total / 8, 0, 1) * 255).astype(np.uint8))


if __name__ == "__main__":
    main()

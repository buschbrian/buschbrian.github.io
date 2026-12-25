# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["arm_pyart", "rasterio", "numpy", "shapely", "pyproj", "scipy"]
# ///
"""Rainfall inputs for the North Fork Virgin River model, one npz per event and method.

    uv run --script scripts/build_rain.py [event ...] [--method m] [--force] [--report]

Methods: mrms_rate mrms_radar15 mrms_multi1h l2_zr_conv l2_zr_trop l2_kdp hrrr_f03 flash.
Existing outputs are kept unless --force. Grid is EPSG:26912, 1000 m, row 0 = north.
"""
import argparse, gzip, io, json, os, re, sys, urllib.request
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

os.environ["PYART_QUIET"] = "1"
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")  # worker processes otherwise run out of memory
import numpy as np
from pyproj import Geod, Transformer
from rasterio.features import geometry_mask
from rasterio.io import MemoryFile
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject
from rasterio.windows import Window, from_bounds
from scipy.ndimage import map_coordinates, median_filter, uniform_filter1d
from scipy.signal import savgol_filter
from shapely.geometry import mapping, shape
from shapely import transform as shp_transform

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ["ZION_FLOOD"])          # the working folder: source/ and work/
OUT = ROOT / "work/rain"
UTC = timezone.utc
RES = 1000
CRS = "EPSG:26912"
DOWNLOAD_CAP = 4_000_000_000


def U(s):
    return datetime.strptime(s, "%Y-%m-%d %H:%M").replace(tzinfo=UTC)


# windows in UTC (local MDT = UTC-6, MST = UTC-7)
EVENTS = {
    "2021-07-31": (U("2021-07-31 18:00"), U("2021-08-01 06:00")),
    "2021-08-18": (U("2021-08-18 00:00"), U("2021-08-18 18:00")),
    "2022-09-13": (U("2022-09-13 04:00"), U("2022-09-13 20:00")),
    "2025-08-27": (U("2025-08-27 00:00"), U("2025-08-27 16:00")),
    "2026-08-31": (U("2026-08-31 16:00"), U("2026-09-01 00:00")),
    "2026-11-01": (U("2026-11-01 07:00"), U("2026-11-02 03:00")),
    "2026-11-17": (U("2026-11-17 05:00"), U("2026-11-17 22:00")),
    "2018-07-11": (U("2018-07-11 22:00"), U("2018-07-12 04:00")),
    "2013-08-25": (U("2013-08-25 19:00"), U("2013-08-26 02:00")),
    "2010-12-21": (U("2010-12-21 04:00"), U("2010-12-21 14:00")),
}
RADAR_ONLY = {"2018-07-11", "2013-08-25", "2010-12-21"}
MRMS = {"mrms_rate": ("PrecipRate_00.00", 2, 1.0), "mrms_radar15": ("RadarOnly_QPE_15M_00.00", 15, 4.0),
        "mrms_multi1h": ("MultiSensor_QPE_01H_Pass2_00.00", 60, 1.0)}
L2 = ("l2_zr_conv", "l2_zr_trop", "l2_kdp")
METHODS = [*MRMS, *L2, "hrrr_f03", "flash"]
L2_DT = 5
FLASH_TAIL = timedelta(hours=6)
BAD_FILES = {"KICX20130825_215128_V06.gz"}

# ---------------------------------------------------------------- grid
basin_ll = shape(json.loads((HERE / "lines/watershed.geojson").read_text())["features"][0]["geometry"])
to_utm = Transformer.from_crs("EPSG:4326", CRS, always_xy=True)
basin = shp_transform(basin_ll, lambda c: np.column_stack(to_utm.transform(c[:, 0], c[:, 1])))
bx0, by0, bx1, by1 = basin.bounds
X0 = int(np.floor((bx0 - 5000) / RES) * RES)
Y0 = int(np.ceil((by1 + 5000) / RES) * RES)
NX = int(np.ceil((bx1 + 5000 - X0) / RES))
NY = int(np.ceil((Y0 - (by0 - 5000)) / RES))
GRID_T = from_origin(X0, Y0, RES, RES)
INSIDE = geometry_mask([mapping(basin)], (NY, NX), GRID_T, invert=True)


def warp(a, transform, crs, how=Resampling.average):
    dst = np.full((NY, NX), np.nan, "float32")
    reproject(a.astype("float32"), dst, src_transform=transform, src_crs=crs, src_nodata=np.nan,
              dst_transform=GRID_T, dst_crs=CRS, dst_nodata=np.nan, resampling=how)
    return dst


def save(event, method, rate, ts, dt, note):
    OUT.mkdir(parents=True, exist_ok=True)
    tmp = OUT / f"{event}_{method}.tmp.npz"
    np.savez_compressed(tmp, rate=np.asarray(rate, "float32"), t_end=np.array([t.strftime("%Y-%m-%dT%H:%M:%SZ") for t in ts]),
                        dt_min=int(dt), x0=X0, y0=Y0, res=RES, method=method, event=event, note=note)
    tmp.replace(OUT / f"{event}_{method}.npz")
    print(f"  saved {event}_{method}: {len(ts)} steps, {total(rate, dt):.3f} in", flush=True)


def total(rate, dt):
    """Watershed-mean depth in inches; missing steps and cells add nothing."""
    r = np.asarray(rate)[:, INSIDE]
    n = np.isfinite(r).sum(1)
    return float((np.nansum(r, 1)[n > 0] / n[n > 0]).sum() * dt / 60 / 25.4)


# ---------------------------------------------------------------- MRMS
def stamp(p):
    return datetime.strptime(re.search(r"(\d{8}-\d{6})", p.name).group(1), "%Y%m%d-%H%M%S").replace(tzinfo=UTC)


def mrms_files(product, start, end):
    fs = {stamp(p): p for p in (ROOT / "source/rain" / product).glob("*/*.grib2.gz")}
    return {t: p for t, p in fs.items() if start < t <= end}


def read_ll(data, pad=0.2):
    """Window of an MRMS grid around the basin, negatives (missing flags) as NaN."""
    with MemoryFile(gzip.decompress(data)) as m, m.open() as r:
        x0, y0, x1, y1 = basin_ll.bounds
        off = 360 if r.bounds.left > 180 or r.bounds.right > 180 else 0
        w = from_bounds(x0 - pad + off, y0 - pad, x1 + pad + off, y1 + pad, r.transform).round_offsets().round_lengths()
        a = r.read(1, window=w).astype("float32")
        t = r.window_transform(w)
        tags = r.tags(1)
    a[a < 0] = np.nan
    return a, t.translation(-off, 0) * t, tags


def axis(times, dt):
    """Regular interval-end axis from the first to the last available time."""
    step = timedelta(minutes=dt)
    ts = [min(times)]
    while ts[-1] < max(times):
        ts.append(ts[-1] + step)
    return ts


def mrms_frame(job):
    path, k = job
    try:
        a, tr, _ = read_ll(path.read_bytes())
        return warp(a, tr, "EPSG:4326") * k, None
    except Exception as e:
        return None, f"{path.name}: {e!r}"


def build_mrms(event, method, pool):
    product, dt, k = MRMS[method]
    fs = mrms_files(product, *EVENTS[event])
    if not fs:
        print(f"  {event} {method}: no files")
        return
    ts = axis(fs, dt)
    rate = np.full((len(ts), NY, NX), np.nan, "float32")
    bad = []
    have = [i for i, t in enumerate(ts) if t in fs]
    for i, (a, err) in zip(have, pool.map(mrms_frame, [(fs[ts[i]], k) for i in have])):
        if err:
            bad.append(err)
        else:
            rate[i] = a
    miss = sum(t not in fs for t in ts)
    note = (f"MRMS {product}; area-average resampled to 1 km; negatives treated as missing; "
            f"{miss} of {len(ts)} steps have no file; {len(bad)} unreadable {bad[:3]}")
    if method == "mrms_rate":
        note += "; each instantaneous frame stands for the 2 min ending at its stamp"
    save(event, method, rate, ts, dt, note)


# ---------------------------------------------------------------- downloads
def fetched_bytes():
    return sum(p.stat().st_size for d in ("hrrr", "flash") for p in (ROOT / "source" / d).rglob("*") if p.is_file())


def http(url, rng=None):
    req = urllib.request.Request(url, headers={"Range": f"bytes={rng}"} if rng else {})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404:
                raise
            err = e
        except Exception as e:
            err = e
    raise err


def cached(path, url, rng=None):
    if not path.exists():
        if fetched_bytes() > DOWNLOAD_CAP:
            raise RuntimeError("download cap reached")
        data = http(url, rng)
        path.parent.mkdir(parents=True, exist_ok=True)
        part = path.with_name(f"{path.name}.{os.getpid()}.part")
        part.write_bytes(data)
        part.replace(path)
    return path.read_bytes()


# ---------------------------------------------------------------- HRRR
def hrrr_records(init, kind, fh, pattern):
    """Yield (idx label, GRIB bytes) for records whose .idx line matches pattern."""
    name = f"hrrr.t{init:%H}z.{kind}{fh:02d}.grib2"
    url = f"https://noaa-hrrr-bdp-pds.s3.amazonaws.com/hrrr.{init:%Y%m%d}/conus/{name}"
    d = ROOT / "source/hrrr" / f"{init:%Y%m%d}"
    lines = cached(d / (name + ".idx"), url + ".idx").decode().splitlines()
    starts = [int(l.split(":")[1]) for l in lines]
    for i, l in enumerate(lines):
        if re.search(pattern, l):
            rng = f"{starts[i]}-{starts[i + 1] - 1 if i + 1 < len(starts) else ''}"
            yield l, cached(d / f"{name}.{i + 1}.rec", url, rng)


def hrrr_field(data, how=Resampling.nearest):
    with MemoryFile(data) as m, m.open() as r:
        xs, ys = basin_ll.centroid.x, basin_ll.centroid.y
        x, y = Transformer.from_crs("EPSG:4326", r.crs, always_xy=True).transform(xs, ys)
        row, col = r.index(x, y)
        w = Window(col - 40, row - 40, 80, 80)
        a = r.read(1, window=w).astype("float32")
        return warp(a, r.window_transform(w), r.crs, how)


def rain_peak(event):
    """Centre of the wettest hour (watershed mean) from PrecipRate, else window middle."""
    start, end = EVENTS[event]
    d = load(event, "mrms_rate")
    if d is None:
        return start + (end - start) / 2, False
    s = mm_in(d)
    ts = times(d)
    m = np.array([s.get(t, 0.0) for t in ts])
    return ts[int(np.argmax(np.convolve(m, np.ones(30), "same")))], True


def hrrr_init(event):
    peak, _ = rain_peak(event)
    return (peak - timedelta(hours=3)).replace(minute=0, second=0, microsecond=0), peak


def freezing_level(event):
    """Median HRRR 0 C isotherm height (m MSL) over the basin, or None."""
    if int(event[:4]) < 2015:
        return None, "no HRRR archive"
    try:
        init, _ = hrrr_init(event)
        _, data = next(hrrr_records(init, "wrfsfcf", 3, r":HGT:0C isotherm:"))
        return float(np.nanmedian(hrrr_field(data)[INSIDE])), f"HRRR {init:%Y-%m-%d %H}Z f03"
    except Exception as e:
        return None, f"HRRR 0C fetch failed {e!r}"


def build_hrrr(event):
    if event in RADAR_ONLY:
        return
    start, end = EVENTS[event]
    if not rain_peak(event)[1]:
        print(f"  {event} hrrr_f03: build mrms_rate first, the run time comes from it")
        return
    init, peak = hrrr_init(event)
    out, missing = {}, []

    def one(fh):
        got = []
        try:
            for label, data in hrrr_records(init, "wrfsubhf", fh, r":APCP:surface:\d+-\d+ min acc"):
                a, b = map(int, re.search(r"(\d+)-(\d+) min acc", label).groups())
                if b - a == 15:
                    got.append((init + timedelta(minutes=b), hrrr_field(data) * 4))
        except Exception as e:
            missing.append(f"f{fh:02d} {e!r}")
        return got

    with ThreadPoolExecutor(4) as ex:
        for got in ex.map(one, range(1, 19)):
            out.update({t: a for t, a in got if start < t <= end})
    if not out:
        print(f"  {event} hrrr_f03: nothing {missing[:3]}")
        return
    ts = axis(out, 15)
    rate = [out.get(t, np.full((NY, NX), np.nan, "float32")) for t in ts]
    fzl, src = freezing_level(event)
    save(event, "hrrr_f03", rate, ts, 15,
         f"HRRR init {init:%Y-%m-%d %H:%M}Z (about 3 h before wettest MRMS hour {peak:%H:%M}Z, so chosen with hindsight); "
         f"wrfsubhf 15 min APCP, f01-f18, nearest neighbor from 3 km; forecast ends {init + timedelta(hours=18):%d %H:%M}Z; "
         f"missing {missing[:3]}; 0C height {fzl} m ({src})")


# ---------------------------------------------------------------- FLASH
def s3_list(prefix, delimiter=""):
    url = f"https://noaa-mrms-pds.s3.amazonaws.com/?list-type=2&prefix={prefix}" + (f"&delimiter={delimiter}" if delimiter else "")
    x = http(url).decode()
    return re.findall(r"<Prefix>([^<]+)</Prefix>" if delimiter else r"<Key>([^<]+)</Key>", x)


def build_flash(events):
    path = OUT / "flash_benchmark.json"
    res = json.loads(path.read_text()) if path.exists() else {
        "point": [37.2097, -112.9786], "gauge": "USGS 09405500", "products": {}, "events": {},
        "method": "value of the 0.01 deg cell at the point, and the maximum of the 5x5 cells around it; files sampled every 30 min"}
    res["window"] = "rain event window plus 6 h; a peak_on_last_sample value is a lower bound"
    prods = [p.split("/")[1] for p in s3_list("CONUS/FLASH_CREST", "/") if p != "CONUS/FLASH_CREST"]
    prods = [p for p in prods if re.search(r"MAX(UNIT)?STREAMFLOW", p)]
    print("  FLASH products:", prods)
    for ev in events:
        if ev in RADAR_ONLY:
            continue
        start, end = EVENTS[ev]
        end += FLASH_TAIL  # streamflow lags the rain
        for prod in prods:
            keys = []
            d = start.date()
            while d <= end.date():
                keys += s3_list(f"CONUS/{prod}/{d:%Y%m%d}/")
                d += timedelta(days=1)
            # files are about 5 MB each, so every third (30 min) to stay under the download cap
            keys = [k for k in keys if start < stamp(Path(k)) <= end and stamp(Path(k)).minute % 30 == 0]

            def one(k):
                data = cached(ROOT / "source/flash" / prod / Path(k).name, f"https://noaa-mrms-pds.s3.amazonaws.com/{k}")
                a, tr, tags = read_ll(data)
                col, row = (int(v) for v in ~tr * (res["point"][1], res["point"][0]))
                box = a[row - 2:row + 3, col - 2:col + 3]
                f = lambda v: None if not np.isfinite(v) else round(float(v), 3)
                return (stamp(Path(k)).strftime("%Y-%m-%dT%H:%MZ"), f(a[row, col]),
                        f(np.nanmax(box)) if np.isfinite(box).any() else None, tags.get("GRIB_UNIT"))

            with ThreadPoolExecutor(8) as ex:
                rows = list(ex.map(one, keys))
            units = {r[3] for r in rows}
            res["products"][prod] = {"grib_unit_tag": sorted(map(str, units)),
                                     "documented_unit": "m3 s-1 km-2" if "UNIT" in prod else "m3 s-1"}
            pt = [r[1] for r in rows if r[1] is not None]
            bx = [r for r in rows if r[2] is not None]
            res["events"].setdefault(ev, {})[prod] = {
                "files": len(rows), "peak_point": max(pt, default=None),
                "peak_on_last_sample": bool(bx) and bx[-1][2] == max(r[2] for r in bx),
                "peak_5x5": max((r[2] for r in bx), default=None),
                "peak_5x5_time": max(bx, key=lambda r: r[2])[0] if bx else None,
                "series_t_point_5x5": [r[:3] for r in rows]}
            print(f"  {ev} {prod}: {len(rows)} files, peak point {max(pt, default=None)}, 5x5 {res['events'][ev][prod]['peak_5x5']}", flush=True)
            OUT.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(res, indent=1))


# ---------------------------------------------------------------- Level II
GEOD = Geod(ellps="WGS84")
RNG = np.arange(2125.0, 90000.0, 250.0)
AZ = np.arange(0.25, 360, 0.5)
RADAR = (-112.86218, 37.59105, 3278.0)  # KICX lon, lat, antenna m MSL (from the files)
KE = 4 / 3 * 6371000.0
W = {}


def terrain_polar():
    """Ground height at every (azimuth, range) bin and the grid cell each bin falls in."""
    import rasterio
    az, rg = np.meshgrid(AZ, RNG, indexing="ij")
    lon, lat, _ = GEOD.fwd(np.full(az.shape, RADAR[0]), np.full(az.shape, RADAR[1]), az, rg)
    z = np.full(az.shape, np.nan, "float32")
    for tile in sorted((ROOT / "source/dem10").glob("*.tif")):
        with rasterio.open(tile) as r:
            f = 6  # about 60 m
            a = r.read(1, out_shape=(r.height // f, r.width // f), resampling=Resampling.average)
            inv = ~(r.transform * r.transform.scale(r.width / a.shape[1], r.height / a.shape[0]))
            col, row = inv * (lon, lat)
            k = (col >= 0) & (col < a.shape[1]) & (row >= 0) & (row < a.shape[0])
            z[k] = map_coordinates(a, [row[k] - 0.5, col[k] - 0.5], order=1, mode="nearest")
    x, y = to_utm.transform(lon, lat)
    col = np.floor((x - X0) / RES).astype(int)
    row = np.floor((Y0 - y) / RES).astype(int)
    cell = np.where((col >= 0) & (col < NX) & (row >= 0) & (row < NY), row * NX + col, -1)
    return z, cell


def beam_height(el):
    return np.sqrt(RNG ** 2 + KE ** 2 + 2 * RNG * KE * np.sin(np.radians(el))) - KE + RADAR[2]


def blockage(el):
    """Cumulative partial beam blockage (Bech et al. 2003), half-power beam 0.95 deg."""
    key = round(float(el), 1)
    if key not in W["pbb"]:
        a = RNG * np.tan(np.radians(0.475))
        y = np.clip(np.nan_to_num(W["z"], nan=0.0) - beam_height(el), -a, a)
        p = (y * np.sqrt(a ** 2 - y ** 2) + a ** 2 * np.arcsin(y / a) + np.pi * a ** 2 / 2) / (np.pi * a ** 2)
        W["pbb"][key] = np.maximum.accumulate(p, axis=1)
    return W["pbb"][key]


def init_worker(z, cell):
    W.update(z=z, cell=cell, pbb={})


def regular(radar, s, name):
    """One sweep's field on the fixed (AZ, RNG) bins: (values with NaN for no echo, bins that were scanned)."""
    az = radar.azimuth["data"][s] % 360
    order = np.argsort(az)
    azs = az[order]
    ext = np.concatenate([[azs[-1] - 360], azs, [azs[0] + 360]])
    idx = np.concatenate([[len(azs) - 1], np.arange(len(azs)), [0]])
    j = np.searchsorted(ext, AZ).clip(1, len(ext) - 1)
    j = np.where(AZ - ext[j - 1] < ext[j] - AZ, j - 1, j)
    ray = order[idx[j]]
    r = radar.range["data"]
    g = np.rint((RNG - r[0]) / (r[1] - r[0])).astype(int)
    ok_g = (g >= 0) & (g < len(r))
    data = np.ma.filled(radar.fields[name]["data"][s].astype("float32"), np.nan)
    out = data[ray][:, g.clip(0, len(r) - 1)]
    scanned = (np.abs(ext[j] - AZ)[:, None] <= 1.1) & ok_g[None, :]
    return np.where(scanned, out, np.nan), scanned


def kdp_field(phi, rho, z):
    good = np.isfinite(phi) & (rho > 0.9) & (z > 20)
    smooth = np.zeros_like(phi)
    g = np.arange(phi.shape[1])
    for i in range(phi.shape[0]):
        k = good[i]
        if k.sum() > 10:
            smooth[i] = np.interp(g, g[k], np.degrees(np.unwrap(np.radians(phi[i, k]))))
    smooth = median_filter(smooth, size=(1, 9))
    kdp = 0.5 * savgol_filter(smooth, 13, 1, deriv=1, delta=0.25, axis=1)
    ok = good & (uniform_filter1d(good.astype("float32"), 13, axis=1) >= 0.7)
    return kdp, ok


def volume(path):
    """Hybrid scan of one volume -> gridded rates for the three Level II methods."""
    import pyart
    try:
        radar = pyart.io.read_nexrad_archive(str(path))
        el = radar.fixed_angle["data"]
        tilts = {}
        for i in range(radar.nsweeps):
            s = radar.get_slice(i)
            if el[i] > 6.6 or radar.fields["reflectivity"]["data"][s].count() == 0:
                continue
            key = round(float(el[i]), 1)
            vel = radar.fields["velocity"]["data"][s].count() if "velocity" in radar.fields else 0
            if key not in tilts or (tilts[key][1] and not vel):  # prefer the surveillance cut
                tilts[key] = (i, bool(vel))
        shape_p = (len(AZ), len(RNG))
        rates = {m: np.full(shape_p, np.nan) for m in L2}
        height = np.full(shape_p, np.nan)
        pbb_used = np.full(shape_p, np.nan)
        tilt_used = np.full(shape_p, np.nan)
        todo = np.ones(shape_p, bool)
        dualpol = False
        for key in sorted(tilts):
            if not todo.any():
                break
            i = tilts[key][0]
            s = radar.get_slice(i)
            z, scanned = regular(radar, s, "reflectivity")
            pbb = blockage(el[i])
            use = todo & scanned & (pbb <= 0.5)
            if not use.any():
                continue
            zc = z - 10 * np.log10(1 - np.minimum(pbb, 0.5))
            zc = np.where(np.isfinite(zc), zc, -99.0)
            clutter = np.zeros(shape_p, bool)
            has_dp = "differential_phase" in radar.fields and radar.fields["differential_phase"]["data"][s].count() > 0
            if has_dp:
                dualpol = True
                rho, _ = regular(radar, s, "cross_correlation_ratio")
                phi, _ = regular(radar, s, "differential_phase")
                clutter = (rho < 0.85) & (zc < 45)
            zl = 10 ** (np.minimum(zc, 53.0) / 10)
            dry = (zc < 10) | clutter
            conv = np.where(dry, 0.0, (zl / 300) ** (1 / 1.4))
            rates["l2_zr_conv"][use] = conv[use]
            rates["l2_zr_trop"][use] = np.where(dry, 0.0, (zl / 250) ** (1 / 1.2))[use]
            if has_dp:
                kdp, ok = kdp_field(phi, rho, zc)
                k = ok & (zc >= 40) & (kdp >= 0.3) & ~dry
                rates["l2_kdp"][use] = np.where(k, 44.0 * np.abs(kdp) ** 0.822, conv)[use]
            height[use] = np.broadcast_to(beam_height(el[i]), shape_p)[use]
            pbb_used[use] = pbb[use]
            tilt_used[use] = key
            todo &= ~use
        cell = W["cell"].ravel()

        def binned(a):
            v = a.ravel()
            k = (cell >= 0) & np.isfinite(v)
            n = np.bincount(cell[k], minlength=NX * NY)
            with np.errstate(invalid="ignore"):
                return (np.bincount(cell[k], v[k], minlength=NX * NY) / n).reshape(NY, NX).astype("float32")

        out = {m: binned(a) for m, a in rates.items() if m != "l2_kdp" or dualpol}
        geo = dict(height=binned(height), agl=binned(height - W["z"]), pbb=binned(pbb_used), tilt=binned(tilt_used))
        t = datetime.strptime(path.name[4:19], "%Y%m%d_%H%M%S").replace(tzinfo=UTC)
        return t, out, geo, None
    except Exception as e:
        return None, None, None, f"{path.name}: {e!r}"


def l2_files(event):
    start, end = EVENTS[event]
    out = []
    for p in sorted((ROOT / "source/radar").glob("*/KICX*")):
        if p.name in BAD_FILES or p.name.endswith(("_MDM", ".part")):
            continue
        t = datetime.strptime(p.name[4:19], "%Y%m%d_%H%M%S").replace(tzinfo=UTC)
        if start - timedelta(minutes=5) <= t < end:
            out.append(p)
    return out


def has_dualpol(event):
    import pyart
    files = l2_files(event)
    return bool(files) and "differential_phase" in pyart.io.read_nexrad_archive(str(files[0]), delay_field_loading=True).fields


def build_l2(event, methods, pool):
    files = l2_files(event)
    if not files:
        print(f"  {event}: no Level II on disk, skipped {methods}")
        return
    vols, bad = [], []
    for t, out, geo, err in pool.map(volume, files):
        (bad if err else vols).append(err if err else (t, out, geo))
    if bad:
        print("  unreadable:", bad[:5])
    start, end = EVENTS[event]
    step = timedelta(minutes=L2_DT)
    times = [v[0] for v in vols]
    ts = []
    t = start + step
    while t <= end:
        if times[0] <= t <= times[-1] + timedelta(minutes=6):
            ts.append(t)
        t += step
    geo = {k: np.nanmedian(np.stack([v[2][k] for v in vols]), 0)[INSIDE] for k in vols[0][2]}
    fzl, src = freezing_level(event)
    tilts = {float(k): int(n) for k, n in zip(*np.unique(np.round(geo["tilt"][np.isfinite(geo["tilt"])], 1), return_counts=True))}
    melt = "melting level unknown"
    if fzl:
        melt = (f"0C height {fzl:.0f} m MSL ({src}); beam centre above 0C minus 300 m over "
                f"{np.mean(geo['height'] > fzl - 300):.0%} of basin cells (bright band or snow possible there, uncorrected)")
    base = (f"KICX {len(vols)} volumes, {len(bad)} unreadable; hybrid scan of lowest tilt with blockage <=50% with power correction "
            f"(tilt deg: cell count {tilts}); beam AGL median {np.nanmedian(geo['agl']):.0f} m, max {np.nanmax(geo['agl']):.0f} m; "
            f"max blockage used {np.nanmax(geo['pbb']):.0%}; below 10 dBZ = 0; rho<0.85 and <45 dBZ = 0 when dual-pol; {melt}; "
            f"each {L2_DT} min step holds the nearest volume within 6 min")
    law = {"l2_zr_conv": "Z=300R^1.4, 53 dBZ cap", "l2_zr_trop": "Z=250R^1.2, 53 dBZ cap",
           "l2_kdp": "R=44 KDP^0.822 where >=40 dBZ, rho>0.9, KDP>=0.3 deg/km (own 3 km slope fit), else Z=300R^1.4"}
    for m in methods:
        have = [(v[0], v[1][m]) for v in vols if m in v[1]]
        if not have:
            print(f"  {event} {m}: no dual-pol data, skipped")
            continue
        rate = np.full((len(ts), NY, NX), np.nan, "float32")
        for i, t in enumerate(ts):
            mid = t - step / 2
            when, a = min(have, key=lambda v: abs(v[0] - mid))
            if abs(when - mid) <= timedelta(minutes=6):
                rate[i] = a
        save(event, m, rate, ts, L2_DT, f"{law[m]}; {base}" + ("" if len(have) == len(vols) else f"; only {len(have)} volumes dual-pol"))


# ---------------------------------------------------------------- report
def load(event, method):
    p = OUT / f"{event}_{method}.npz"
    return np.load(p) if p.exists() else None


def times(d):
    return [datetime.strptime(str(s), "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=UTC) for s in d["t_end"]]


def mm_in(d):
    """(t_end, watershed-mean depth per step in inches)."""
    out = {}
    for t, a in zip(times(d), d["rate"]):
        v = a[INSIDE]
        if np.isfinite(v).any():
            out[t] = float(np.nanmean(v)) * int(d["dt_min"]) / 60 / 25.4
    return out


def report():
    names = [*MRMS, *L2, "hrrr_f03"]
    print(f"grid x0={X0} y0={Y0} nx={NX} ny={NY}, {int(INSIDE.sum())} basin cells")
    print("\nWatershed-mean total (in) over each file's own coverage")
    print("event      " + " ".join(f"{n:>12}" for n in names))
    for ev in EVENTS:
        ds = [load(ev, n) for n in names]
        print(f"{ev} " + " ".join(f"{'-':>12}" if d is None else f"{total(d['rate'], int(d['dt_min'])):12.3f}" for d in ds))
    print("\nCoverage (UTC, steps with data)")
    for ev in EVENTS:
        for n in names:
            d = load(ev, n)
            if d is None:
                continue
            s = mm_in(d)
            step = timedelta(minutes=int(d["dt_min"]))
            win = int((EVENTS[ev][1] - EVENTS[ev][0]) / step)
            if s:
                print(f"{ev} {n:13} {min(s) - step:%d %H:%M} - {max(s):%d %H:%M}  {len(s)}/{win}")
    print("\nMethod 1 vs 2 on identical 15 min intervals")
    for ev in EVENTS:
        a, b = load(ev, "mrms_rate"), load(ev, "mrms_radar15")
        if a is None or b is None:
            continue
        r, q = mm_in(a), mm_in(b)
        s1 = s2 = 0
        for t, v in q.items():
            f = [r[t - timedelta(minutes=m)] * 30 for m in range(0, 15, 2) if t - timedelta(minutes=m) in r]
            if f:
                s1 += np.mean(f) * 0.25 * 1  # inches per hour -> inches per 15 min
                s2 += v
        print(f"{ev}  rate {s1:.3f}  radar15 {s2:.3f}  diff {100 * (s1 - s2) / s2:+.1f}%")
    print("\nOther methods vs mrms_radar15 on the 15 min intervals they fully cover")
    for ev in EVENTS:
        b = load(ev, "mrms_radar15")
        if b is None:
            continue
        q = mm_in(b)
        for n in ("mrms_multi1h", "l2_zr_conv", "l2_zr_trop", "l2_kdp", "hrrr_f03"):
            d = load(ev, n)
            if d is None:
                continue
            s, dt = mm_in(d), int(d["dt_min"])
            s1 = s2 = 0
            for t, v in q.items():
                if dt == 60:
                    h = (t - timedelta(minutes=1)).replace(minute=0) + timedelta(hours=1)
                    if h in s:
                        s1, s2 = s1 + s[h] / 4, s2 + v
                else:
                    ks = [t - timedelta(minutes=m) for m in range(0, 15, dt)]
                    if all(k in s for k in ks):
                        s1, s2 = s1 + sum(s[k] for k in ks), s2 + v
            print(f"{ev} {n:13} {s1:.3f} vs {s2:.3f}" + (f"  ratio {s1 / s2:.2f}" if s2 > 0.005 else ""))
    d = load("2026-08-31", "mrms_radar15")
    if d is not None:
        lo, hi = U("2026-08-31 17:15"), U("2026-08-31 20:00")
        sel = [i for i, t in enumerate(times(d)) if lo <= t <= hi]
        acc = np.nansum(d["rate"][sel], 0) / 4 / 25.4
        v = np.where(INSIDE, acc, -1)
        r, c = np.unravel_index(v.argmax(), v.shape)
        lon, lat = Transformer.from_crs(CRS, "EPSG:4326", always_xy=True).transform(X0 + (c + 0.5) * RES, Y0 - (r + 0.5) * RES)
        print(f"\nCheck 2026-08-31 11:15-14:00 MDT ({len(sel)} grids): 1 km mean {acc[INSIDE].mean():.3f} in, max {v.max():.2f} in at {lat:.3f},{lon:.3f}")
        nat = 0
        fs = mrms_files(MRMS["mrms_radar15"][0], lo - timedelta(minutes=1), hi)
        for p in fs.values():
            a, tr, _ = read_ll(p.read_bytes())
            nat = nat + np.nan_to_num(a)
        ins = geometry_mask([mapping(basin_ll)], nat.shape, tr, invert=True)
        n = np.where(ins, nat / 25.4, -1)
        r, c = np.unravel_index(n.argmax(), n.shape)
        lon, lat = tr * (c + 0.5, r + 0.5)
        print(f"  native grid: mean {n[ins].mean():.3f} in, max {n.max():.2f} in at {lat:.3f},{lon:.3f}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("events", nargs="*")
    ap.add_argument("--method", choices=METHODS, action="append")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--report", action="store_true", help="only print the checks")
    ap.add_argument("--workers", type=int, default=max(1, min(3, (os.cpu_count() or 2) - 2)))
    a = ap.parse_args()
    events = a.events or list(EVENTS)
    if set(events) - set(EVENTS):
        ap.error(f"events are {list(EVENTS)}")
    methods = a.method or METHODS
    if not a.report:
        want = lambda ev, m: a.force or not (OUT / f"{ev}_{m}.npz").exists()
        if any(m in MRMS for m in methods):
            with ProcessPoolExecutor(a.workers) as pool:
                for ev in events:
                    for m in methods:
                        if m in MRMS and want(ev, m):
                            build_mrms(ev, m, pool)
        if any(m in L2 for m in methods):
            z, cell = terrain_polar()
            with ProcessPoolExecutor(a.workers, initializer=init_worker, initargs=(z, cell)) as pool:
                for ev in events:
                    ms = [m for m in methods if m in L2 and want(ev, m)]
                    if "l2_kdp" in ms and l2_files(ev) and not has_dualpol(ev):
                        print(f"  {ev} l2_kdp: no dual-pol data, skipped")
                        ms.remove("l2_kdp")
                    if ms:
                        print(ev, "Level II", flush=True)
                        build_l2(ev, ms, pool)
        if "hrrr_f03" in methods:
            for ev in events:
                if want(ev, "hrrr_f03"):
                    build_hrrr(ev)
        if "flash" in methods:
            build_flash(events)
    report()


if __name__ == "__main__":
    main()

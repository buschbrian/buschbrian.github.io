# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy","rasterio","scipy"]
# ///
"""Public inputs for crossings.py, saved to $MULE_DEER/crossings. EPSG:26912. Files already there are kept."""
import json, os, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
RAW = Path(os.environ["MULE_DEER"]) / "crossings"; RAW.mkdir(parents=True, exist_ok=True)
LO, HI = 30, 63  # mileposts: east of the fence to the edge of Kanab
UDOT = "https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services"
BRIDGES = "https://services.arcgis.com/xOi1kZaI0eWDREZv/arcgis/rest/services/NTAD_National_Bridge_Inventory/FeatureServer/0"; LAND = "https://gis.blm.gov/arcgis/rest/services/lands/BLM_Natl_SMA_LimitedScale/MapServer/1"
DEER = "https://www.sciencebase.gov/catalog/file/get/61fd7f6ed34e622189cf3fb9?f=__disk__62%2F3f%2Fb0%2F623fb0c30d6a8e48faa1e524e9cff7a6ced85567"  # USGS, Ungulate Migrations, volume 2
BOX = dict(geometry="-112.56,36.98,-111.80,37.25", geometryType="esriGeometryEnvelope", inSR=4326, spatialRel="esriSpatialRelIntersects")
TILE = "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/{1}/TIFF/{2}_{0}_{1}.tif"
SURVEYS = ("UT_StatewideKane_2020_A20", "USGS_1M_12"), ("AZ_Fredonia_QL1_2016", "USGS_one_meter")  # the first stops at milepost 58.5, the second fills the rest

def query(url, name, **p):
    out = RAW / f"{name}.json"
    if out.exists(): return json.load(open(out))
    got, p = [], {"where": "1=1", "outFields": "*", "outSR": 26912, "f": "json", "returnGeometry": "true", **p}
    while True:
        r = urllib.request.Request(f"{url}/query?" + urllib.parse.urlencode({**p, "resultOffset": len(got)}), headers={"User-Agent": "curl/8"})
        d = json.load(urllib.request.urlopen(r, timeout=40))
        if "error" in d: raise RuntimeError(f"{name}: {d['error']}")
        got += d["features"]
        if not d.get("exceededTransferLimit") or not d["features"]: break
    json.dump(got, open(out, "w")); print(name, len(got)); return got

def stations(step=10):
    """Milepost, place and unit vector to the right of travel, every 10 m. A spline through the tenth-mile points follows the curves."""
    from scipy.interpolate import CubicSpline
    t = np.array(sorted({(f["attributes"]["Measure"], f["geometry"]["x"], f["geometry"]["y"]) for f in json.load(open(RAW / "tenths.json"))}))
    c = CubicSpline(t[:, 0], t[:, 1:]); m = np.arange(LO, HI, step / 1609.344); d = c(m, 1); d /= np.hypot(*d.T)[:, None]
    return m, c(m), np.c_[d[:, 1], -d[:, 0]]

def terrain():
    """Heights from the 1 m lidar ground model: one row per station, one column per meter from 80 m left to 80 m right."""
    import rasterio
    from rasterio.windows import from_bounds
    from scipy.ndimage import map_coordinates
    if (RAW / "sections.npy").exists(): return
    m, p, n = stations(); off = np.arange(-80, 81); X = p[:, None] + n[:, None] * off[None, :, None]; Z = np.full(X.shape[:2], np.nan, "float32")
    key = np.floor(X / 10_000).astype(int)
    def tile(job):
        (kx, ky), survey = job; i, j = np.nonzero((key == (kx, ky)).all(-1) & np.isnan(Z)); q = X[i, j]
        try: d = rasterio.open("/vsicurl/" + TILE.format(f"x{kx}y{ky + 1}", *survey))
        except rasterio.errors.RasterioIOError as e:
            if "404" in str(e): return None
            raise
        with d:
            for a in range(0, len(m), 60):
                w = (i >= a) & (i < a + 60)
                if not w.any(): continue
                (x0, y0), (x1, y1) = q[w].min(0) - 3, q[w].max(0) + 3; win = from_bounds(x0, y0, x1, y1, d.transform).round_offsets().round_lengths(); g = d.read(1, window=win, boundless=True, fill_value=-9999).astype("float32"); g[g < 0] = np.nan
                c, r = ~d.window_transform(win) * q[w].T; Z[i[w], j[w]] = map_coordinates(g, [r - .5, c - .5], order=1, mode="nearest")
    tiles = [tuple(k) for k in np.unique(key.reshape(-1, 2), axis=0)]
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_TIMEOUT=40), ThreadPoolExecutor(6) as pool:
        for survey in SURVEYS: list(pool.map(tile, [(k, survey) for k in tiles]))
    print("sections", Z.shape, "empty", int(np.isnan(Z).sum())); np.save(RAW / "sections.npy", Z)

if __name__ == "__main__":
    jobs = [(f"{UDOT}/Mile_Point_Tenth_Measures_Open_Data_LM/FeatureServer/0", "tenths", dict(where=f"ROUTE_ID='0089PM' AND Measure>={LO-1} AND Measure<={HI+1}")), (f"{UDOT}/Physical_Location_of_Reference_Post_Open_Data_RP/FeatureServer/3", "posts", BOX),
            (BRIDGES, "bridges", dict(BOX, where="STATE_CODE_001='49'")), (LAND, "land", dict(BOX, outFields="ADMIN_AGENCY_CODE", maxAllowableOffset=5, geometryPrecision=1))]
    with ThreadPoolExecutor(3) as pool: list(pool.map(lambda j: query(j[0], j[1], **j[2]), jobs))
    if not (RAW / "migrations-v2.zip").exists(): urllib.request.urlretrieve(DEER, RAW / "migrations-v2.zip")
    terrain()

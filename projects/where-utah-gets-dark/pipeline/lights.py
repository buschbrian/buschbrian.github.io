"""Read monthly VIIRS night lights from the open Light Every Night bucket and save a 12-month median."""
import os
import re
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor

os.environ.update(AWS_NO_SIGN_REQUEST="YES", GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
                  CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif", GDAL_HTTP_MAX_RETRY="4", GDAL_HTTP_RETRY_DELAY="2")
import numpy as np
import rasterio
from rasterio.windows import from_bounds

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import BUCKET, DATA, WINDOW

MONTHS = [f"{y}{m:02d}" for y, m in [(2024, m) for m in range(7, 13)] + [(2025, m) for m in range(1, 7)]]


def key(ym):
    for tag in ("rp2", "ops"):
        xml = urllib.request.urlopen(f"{BUCKET}?list-type=2&prefix=composites/npp_{ym}_{tag}/", timeout=60).read().decode()
        names = [k for k in re.findall(r"<Key>([^<]+)</Key>", xml) if re.search(r"avg_rade9h?\.tif$", k)]
        if names:
            return next((k for k in names if "slcorr" in k), names[0])
    raise LookupError(ym)


def read(ym, box):
    path = "/vsicurl/" + BUCKET + key(ym)
    for attempt in range(4):
        try:
            with rasterio.open(path) as src:
                w = from_bounds(*box, src.transform).round_offsets().round_lengths()
                return np.nan_to_num(src.read(1, window=w)).astype("f4"), tuple(src.window_transform(w))[:6]
        except rasterio.errors.RasterioIOError:
            if attempt == 3:
                raise


if __name__ == "__main__":
    with ThreadPoolExecutor(4) as pool:
        months = list(pool.map(lambda m: read(m, WINDOW), MONTHS))
    stack = np.stack([m[0] for m in months])
    np.savez_compressed(DATA / "lights.npz", median=np.median(stack, 0), tr=np.array(months[0][1]), months=MONTHS)
    print("median of", len(MONTHS), "months", stack.shape)

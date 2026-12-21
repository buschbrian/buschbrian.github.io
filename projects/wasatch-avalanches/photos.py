#!/usr/bin/env python3
"""Build the two photo layers: a summer air photo and a winter satellite scene.

Reads public imagery from the Microsoft Planetary Computer catalog and warps it
to the scene's square in UTM 12N. The dates are fixed below, so a rerun gives
the same pictures.

Needs: numpy, pillow and rasterio.

  python photos.py
"""

from __future__ import annotations

import json
import pathlib
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import rasterio
import rasterio.errors
from PIL import Image
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT

OUT = pathlib.Path(__file__).resolve().parent
CACHE = OUT / ".cache" / "photos"
BOUNDS = (432600, 4484200, 455400, 4507000)
LONLAT = [-111.797, 40.503, -111.525, 40.712]
API = "https://planetarycomputer.microsoft.com/api"
WINTER_DAY = "2025-03-02"
MAX_BYTES = 5_000_000  # the repository refuses files over 5 MB
SOURCES = [
  {
    "name": "USDA NAIP aerial photography 2024",
    "url": "https://planetarycomputer.microsoft.com/dataset/naip",
    "notes": "Flown July 8 and 9 and August 16 and 30, 2024. Warped to a 4 m grid for the summer photo layer.",
  },
  {
    "name": "Copernicus Sentinel-2 L2A, March 2, 2025",
    "url": "https://planetarycomputer.microsoft.com/dataset/sentinel-2-l2a",
    "notes": "Sentinel-2B scene from 11:11 AM MST at 10 m for the snow photo layer. Contains modified Copernicus Sentinel data 2025.",
  },
]


def get(url: str, body: dict | None = None) -> dict:
  req = urllib.request.Request(url, json.dumps(body).encode() if body else None, {"Content-Type": "application/json"})
  with urllib.request.urlopen(req, timeout=60) as r:
    return json.load(r)


def search(collection: str, when: str) -> list[dict]:
  return get(f"{API}/stac/v1/search", {"collections": [collection], "bbox": LONLAT, "datetime": when, "limit": 100})["features"]


def mosaic(hrefs: list[str], token: str, size: int, bands: list[int], how: Resampling, **level: int) -> np.ndarray:
  """Warp every source to the scene square; later sources fill what earlier ones miss."""
  grid = from_bounds(*BOUNDS, size, size)
  out = np.zeros((len(bands), size, size), np.float32)

  def read(href: str) -> np.ndarray:
    # Each piece is saved as it arrives, so a dropped connection costs one file
    CACHE.mkdir(parents=True, exist_ok=True)
    saved = CACHE / f"{href.rsplit('/', 1)[-1]}-{size}.npy"
    for tries in range(6):
      if saved.exists():
        break
      try:
        np.save(saved, warp(href))
      except rasterio.errors.RasterioIOError:
        if tries == 5:
          raise
    return np.load(saved)

  def warp(href: str) -> np.ndarray:
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_TIMEOUT="60", GDAL_HTTP_MAX_RETRY="4"), \
         rasterio.open(f"{href}?{token}", **level) as src, WarpedVRT(
           src, crs="EPSG:26912", transform=grid, width=size, height=size, resampling=how, nodata=0) as vrt:
      return vrt.read(bands)

  with ThreadPoolExecutor(4) as pool:
    parts = list(pool.map(read, hrefs))
  for part in parts:
    empty = (out.max(axis=0) == 0) & (part.max(axis=0) > 0)
    out[:, empty] = part[:, empty]
  missing = float((out.max(axis=0) == 0).mean())
  if missing > 0.001:
    raise RuntimeError(f"{missing:.1%} of the scene has no imagery")
  return out


def save(name: str, rgb: np.ndarray, lite: int) -> None:
  im = Image.fromarray(np.moveaxis(np.clip(rgb * 255 + 0.5, 0, 255).astype(np.uint8), 0, 2))
  for quality in range(84, 40, -4):
    im.save(OUT / f"{name}.webp", quality=quality, method=6)
    if (OUT / f"{name}.webp").stat().st_size < MAX_BYTES:
      break
  im.resize((lite, lite), Image.LANCZOS).save(OUT / f"{name}-lite.webp", quality=78, method=6)
  print(f"{name}: {im.width} px at quality {quality}, {(OUT / f'{name}.webp').stat().st_size / 1e6:.1f} MB")


def cite(entries: list[dict]) -> None:
  """Record these sources in sources.json, replacing earlier entries of the same name."""
  path = OUT / "sources.json"
  src = json.loads(path.read_text(encoding="utf-8"))
  names = {e["name"] for e in entries}
  src["sources"] = [s for s in src["sources"] if s["name"] not in names] + entries
  path.write_text(json.dumps(src, indent=2), encoding="utf-8", newline="\n")


def main() -> None:
  # Summer: USDA NAIP, flown at 60 cm in July and August 2024
  items = sorted(search("naip", "2024-01-01/2024-12-31"), key=lambda f: f["id"])
  token = get(f"{API}/sas/v1/token/naip")["token"]
  print("summer flights:", sorted({f["properties"]["datetime"][:10] for f in items}))
  rgb = mosaic([f["assets"]["image"]["href"] for f in items], token, 5700, [1, 2, 3], Resampling.cubic, overview_level=1) / 255
  save("photo-summer", rgb ** 0.82, 2850)

  # Winter: Sentinel-2 at 10 m on one clear morning
  items = sorted(search("sentinel-2-l2a", f"{WINTER_DAY}T00:00:00Z/{WINTER_DAY}T23:59:59Z"), key=lambda f: f["id"], reverse=True)
  items = [f for f in items if f["properties"]["s2:mgrs_tile"] in ("12TVK", "12TVL")]
  token = get(f"{API}/sas/v1/token/sentinel-2-l2a")["token"]
  print("winter scenes:", [(f["id"], f["properties"]["datetime"]) for f in items])
  bands = [mosaic([f["assets"][b]["href"] for f in items], token, 2280, [1], Resampling.cubic)[0] for b in ("B04", "B03", "B02")]
  # Surface reflectance carries a 1,000 offset. A square-root curve keeps detail in both snow and shade.
  refl = np.clip((np.stack(bands) - 1000) / 10000, 0, 1.1) / 1.1
  save("photo-winter", refl ** 0.55, 1140)
  cite(SOURCES)


if __name__ == "__main__":
  main()

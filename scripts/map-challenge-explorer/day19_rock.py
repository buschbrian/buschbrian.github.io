"""Fit the Day 19 rock layer cake and print it: python day19_rock.py > day19.json

Needs numpy, scipy, pillow, pyproj, rasterio and ogr2ogr. Downloads public tiles into ./day19-tiles:
Macrostrat geologic map units (CC BY 4.0: UGS Kanab 30x60 by Doelling, UGS Biek and others, NPS Bryce Canyon)
and Terrarium elevation, used only to place the block of projects/scent-strata on the ground.
"""
import gzip
import json
import math
import re
import subprocess
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image
from pyproj import Transformer
from rasterio.features import rasterize
from rasterio.transform import Affine
from scipy.ndimage import map_coordinates
from scipy.optimize import minimize

SCENE = Path(__file__).resolve().parents[2] / "projects/scent-strata"
TILES = Path("day19-tiles")
Z = 11
# Bedrock groups, oldest first. Surface deposits and younger volcanic rock match none, so they do not steer the fit.
RULES = [
    r"Kaibab(?!-Paiute)|Toroweap|Harrisburg|Fossil Mountain|Woods Ranch|Hermit",
    r"Moenkopi|Chinle|Shnabkaib|Shinarump|red member|Virgin Limestone|Timpoweap",
    r"Moenave|Kayenta|Springdale",
    r"Navajo|Temple Cap",
    r"Carmel|Entrada|Page Sandstone",
    r"Dakota|Tropic|Straight Cliffs|Wahwea?p|Kaiparowi|Canaan Peak|Cretaceous strata",
    r"Claron|Brian Head|Boat Mesa|Limerock",
]
SURFACE = r"alluv|colluv|fan |eolian|sand sheet|landslide|slump|talus|pediment|terrace|gravel|lava|megabreccia|fill"

raw = gzip.decompress((SCENE / "block.bin").read_bytes())
H = np.frombuffer(raw[:797 * 250 * 2], "<u2").reshape(250, 797).astype(float)
geo = json.loads((SCENE / "geography.json").read_text())
u = np.array([geo["north"][1], geo["north"][0]])
v = np.array([-geo["north"][0], geo["north"][1]])
to_utm = Transformer.from_crs(4326, 26912, always_xy=True)
to_lonlat = Transformer.from_crs(26912, 4326, always_xy=True)
mercator_to_utm = Transformer.from_crs(3857, 26912, always_xy=True)
TILES.mkdir(exist_ok=True)


def fetch(url, name):
    path = TILES / name
    if not path.exists():
        with urllib.request.urlopen(url, timeout=60) as response:
            path.write_bytes(response.read())
    return path


def tile_of(lon, lat):
    n = 2 ** Z
    return (lon + 180) / 360 * n, (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n


def terrain(x, y):
    path = fetch(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{x}/{y}.png", f"{Z}-{x}-{y}.png")
    a = np.asarray(Image.open(path).convert("RGB"), float)
    return (a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768) / 0.3048


x0, y0 = (int(a) for a in tile_of(-112.85, 37.85))
x1, y1 = (int(a) for a in tile_of(-111.85, 36.80))
dem = np.block([[terrain(x, y) for x in range(x0, x1 + 1)] for y in range(y0, y1 + 1)])
J, I = np.mgrid[2:250:5, 2:797:5]


def ground(origin):
    east = origin[0] + 120 * (I * u[0] + J * v[0])
    north = origin[1] + 120 * (I * u[1] + J * v[1])
    px, py = tile_of(*to_lonlat.transform(east, north))
    return map_coordinates(dem, [(py - y0) * 256 - 0.5, (px - x0) * 256 - 0.5], order=1)


# Start from Kanab's cell in geography.json, then slide the grid until its elevations match the ground.
start = np.array(to_utm.transform(-112.5263, 37.0475)) - 40 * (geo["places"]["Kanab"][0] * u + geo["places"]["Kanab"][1] * v)
fit = minimize(lambda o: np.mean(np.minimum(np.abs(ground(o) - H[J, I]), 300)), start, method="Nelder-Mead",
               options={"initial_simplex": start + np.array([[0, 0], [150, 0], [0, 150]]), "xatol": 1, "fatol": 1e-3})
origin = fit.x
assert fit.fun < 30, "the block does not sit on the terrain"

cx, cy = np.array([0, 2388, 0, 2388]), np.array([0, 0, 747, 747])
lon, lat = to_lonlat.transform(origin[0] + 40 * (cx * u[0] + cy * v[0]), origin[1] + 40 * (cx * u[1] + cy * v[1]))
left, top = (int(a) for a in tile_of(lon.min(), lat.max()))
right, bottom = (int(a) for a in tile_of(lon.max(), lat.min()))


def cells(ring):
    if not isinstance(ring[0][0], (int, float)):
        return [cells(r) for r in ring]
    xy = np.array(ring)
    east, north = mercator_to_utm.transform(xy[:, 0], xy[:, 1])
    d = np.stack([east - origin[0], north - origin[1]], -1)
    return np.stack([d @ u / 120 + 0.5, d @ v / 120 + 0.5], -1).tolist()


shapes = []
for x in range(left, right + 1):
    for y in range(top, bottom + 1):
        path = fetch(f"https://tiles.macrostrat.org/carto/{Z}/{x}/{y}.mvt", f"{Z}-{x}-{y}.pbf")
        out = subprocess.run(["ogr2ogr", "-f", "GeoJSON", "/vsistdout/", str(path), "units"], capture_output=True, check=True)
        for feature in json.loads(out.stdout)["features"]:
            shape, name = feature["geometry"], feature["properties"]["name"]
            if shape["type"] not in ("Polygon", "MultiPolygon"):
                continue
            group = -1
            if not re.search(SURFACE, name, re.I):
                group = next((g for g, pattern in enumerate(RULES) if re.search(pattern, name, re.I)), -1)
            shapes.append(({"type": shape["type"], "coordinates": cells(shape["coordinates"])}, group + 1))
U = rasterize(shapes, out_shape=(250, 797), transform=Affine.identity(), dtype="uint8").astype(int) - 1

# One dipping, gently curved surface for each contact: a rock cell above it belongs to a younger group.
J, I = np.mgrid[0:250, 0:797]
x, y = I / 796, J / 249
F = np.stack([np.ones_like(x), x, y, x * x, x * y], -1)
rock = U >= 0
assert not (U == 0).any(), "Kaibab rock now shows on the block: fit its contact too"
planes = []
for k in range(1, 6):
    above, h, f = (U[rock] > k).astype(float), H[rock] / 1000, F[rock]

    def loss(p):
        d = (h - f @ p) * 8
        miss = 1 / (1 + np.exp(-d)) - above
        return (np.mean(np.logaddexp(0, d) - above * d) + 1e-5 * np.sum(p[3:] ** 2),
                -(miss[:, None] * f).mean(0) * 8 + 2e-5 * np.r_[0, 0, 0, p[3:]])

    planes.append(minimize(loss, [5 + k * 0.4, 1, 0, 0, 0], jac=True, method="BFGS").x)
model = 1 + (H / 1000 > np.maximum.accumulate(np.stack([F @ p for p in planes]), 0)).sum(0)
print(json.dumps({"planes": [[round(float(c), 4) for c in p] for p in planes],
                  "agree": round(float((model[rock] == U[rock]).mean()), 3),
                  "withinOne": round(float((abs(model[rock] - U[rock]) <= 1).mean()), 3)}))

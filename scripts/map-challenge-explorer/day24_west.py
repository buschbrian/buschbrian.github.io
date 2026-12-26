"""The land, lakes and seas below Utah for Day 24, and the downloads that both scripts share. Run day24_streams.py.

Sources: NHDPlus V2 and the Watershed Boundary Dataset from the USGS water data service, USGS 3DEP 1 arc-second,
NOAA ETOPO 2022 (land and sea floor), Natural Earth 1:10m for the rivers and lakes of Mexico and Canada, the
Freshwater Atlas of British Columbia for the Similkameen (Open Government Licence - British Columbia), and Salt Lake
County Flood Control Engineering for the creeks in pipes under Salt Lake City.
"""
from concurrent.futures import ThreadPoolExecutor
import json
import os
import subprocess
import time
import urllib.parse
import urllib.request

import contourpy
import numpy as np
from PIL import Image
from pyproj import Transformer
import rasterio
from rasterio.features import rasterize
from rasterio.transform import from_origin
from scipy.ndimage import distance_transform_edt, gaussian_filter, label
import shapely
from shapely.geometry import shape

CRS = "+proj=aea +lat_0=40 +lon_0=-112 +lat_1=34 +lat_2=46 +datum=NAD83 +units=m +no_defs"
API = "https://api.water.usgs.gov/fabric/pygeoapi/collections/"
DEM = "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1/TIFF/current/n{0}w{1}/USGS_1_n{0}w{1}.tif"
ETOPO = "https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/15s/15s_surface_elev_gtif/ETOPO_2022_v1_15s_N{}W{}_surface.tif"
ATLAS = "https://openmaps.gov.bc.ca/geo/pub/ows"
COUNTY = "https://services1.arcgis.com/DJP723NX3ukQ2LtF/arcgis/rest/services/FCE_External_HostedWebLayers/FeatureServer/9/query"
EARTH = "https://naciscdn.org/naturalearth/10m/physical/ne_10m_{}.zip"
FIELDS = ("comid,gnis_name,lengthkm,ftype,wbareacomi,streamorde,hydroseq,levelpathi,pathlength,terminalpa,divergence,"
          "dnhydroseq,vpuid,totma,pathtimema,maxelevsmo,minelevsmo,qa_ma,qe_ma,ve_ma")
# west, north, columns, rows, cell in m of the heights. The light is at half of the cell.
WIDE = (-1_500_000, 1_440_000, 1680, 2000, 1500)
LOW = (-345_000, -312_000, 2030, 1840, 300)
COLORADO, COLUMBIA = 720000024, 50001315  # the terminal paths of the two rivers that leave Utah for a sea
# large lakes without a name in NHDPlus, and those with the name of a bay or a slough
UNNAMED = {22071698: "Lake Mead", 21318615: "San Carlos Lake", 120052904: "Theodore Roosevelt Lake", 23171013: "Lake Walcott",
           120049589: "Franklin D. Roosevelt Lake",
           22886855: "Lake Koocanusa", 22886851: "Lake Koocanusa"}
RENAME = {"Moran Lake": "Jackson Lake", "Harrison Slough": "Coeur d'Alene Lake", "Devils Punch Bowl": "Banks Lake", "The Narrows": "Blackfoot Reservoir",
          "Casey Pond": "Lake Wallula", "Cove Arm Lake": "C.J. Strike Reservoir", "Bishop Lake": "Island Park Reservoir", "Lost Lake": "Topock Marsh",
          "Lake Hayden": "Hayden Lake", "McDonald, Lake": "Lake McDonald", "Willamette Falls Hydroelectric Power Reservoir": ""}
FULL = {"Lake Powell": 1127.8, "Lake Mead": 371.9, "Franklin D. Roosevelt Lake": 393.2}  # m: 3,700, 1,220 and 1,290 ft
# from the end of the Natural Earth line down the tidal channel that ETOPO 2022 shows, to open water
MOUTH = [(-114.96, 31.91), (-114.90, 31.873), (-114.85, 31.862), (-114.812, 31.82), (-114.815, 31.76), (-114.79, 31.68), (-114.77, 31.56)]

to_xy = Transformer.from_crs(4269, CRS, always_xy=True)


def project(g):
  return shapely.transform(shapely.force_2d(g), lambda c: np.column_stack(to_xy.transform(c[:, 0], c[:, 1])))


# ---- downloads ----
def fetch(url, query):
  with urllib.request.urlopen(url + "?" + urllib.parse.urlencode(query), timeout=120) as r:
    return json.load(r)


def ask(collection, **query):
  for wait in (2, 5, 8, 11, 0):
    try:
      return fetch(f"{API}{collection}/items", {"f": "json", **query})
    except OSError as error:
      last = error
      time.sleep(wait)
  raise last


def keep(path, make):
  """What the file holds, or what make() gives, which then goes into the file."""
  if not path.exists():
    part = path.with_suffix(".tmp")
    part.write_text(json.dumps(make()))
    part.rename(path)
  return json.loads(path.read_text())


def pages(folder, tag, collection, **query):
  """Every page of a query, 1,000 records each. A page that is already in the folder is kept."""
  count = keep(folder / f"{tag}-count.json", lambda: ask(collection, resulttype="hits", **query)["numberMatched"])
  page = lambda offset: keep(folder / f"{tag}-{offset:06d}.json", lambda: ask(collection, limit=1000, offset=offset, **query))["features"]
  with ThreadPoolExecutor(5) as pool:
    return [f for part in pool.map(page, range(0, count, 1000)) for f in part]


def warp(folder, name, urls, box, cell):
  west, north, cols, rows, size = box
  tif = folder / f"{name}.tif"
  if not tif.exists():
    env = os.environ | {"GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "GDAL_HTTP_MAX_RETRY": "4"}
    part = folder / f"{name}.part.tif"
    subprocess.run(["gdalbuildvrt", "-q", folder / f"{name}.vrt", *(f"/vsicurl/{u}" for u in urls)], check=True, env=env)
    subprocess.run(["gdalwarp", "-q", "-overwrite", "-multi", "-wo", "NUM_THREADS=4", "-wm", "1000", "-t_srs", CRS, "-te", str(west), str(north - rows * size),
                    str(west + cols * size), str(north), "-tr", str(cell), str(cell), "-r", "average", "-ot", "Float32", "-co", "COMPRESS=DEFLATE",
                    folder / f"{name}.vrt", part], check=True, env=env)
    part.rename(tif)
  return rasterio.open(tif).read(1)


def earth(folder, name, spat=("-125", "30", "-104", "53"), clip=False):
  path = folder / f"ne-{name}.zip"
  if not path.exists():
    urllib.request.urlretrieve(EARTH.format(name), path)
  text = subprocess.run(["ogr2ogr", "-f", "GeoJSON", "/vsistdout/", "-clipsrc" if clip else "-spat", *spat, f"/vsizip/{path}"], check=True, capture_output=True, text=True).stdout
  return [((f["properties"].get("name") or "").strip(), g) for f in json.loads(text)["features"] for g in shapely.get_parts(project(shape(f["geometry"])))]


def similkameen(raw):
  """The Similkameen and the two rivers that come to it from the United States, from their upper ends down."""
  names = ("Similkameen River", "Pasayten River", "Ashnola River")
  query = {"service": "WFS", "version": "2.0.0", "request": "GetFeature", "typeNames": "pub:WHSE_BASEMAPPING.FWA_STREAM_NETWORKS_SP", "outputFormat": "application/json",
           "srsName": "EPSG:4326", "propertyName": "GNIS_NAME,DOWNSTREAM_ROUTE_MEASURE,GEOMETRY", "CQL_FILTER": f"GNIS_NAME IN {names} AND BLUE_LINE_KEY=WATERSHED_KEY"}

  parts = sorted(keep(raw / "similkameen.json", lambda: fetch(ATLAS, query))["features"], key=lambda f: f["properties"]["DOWNSTREAM_ROUTE_MEASURE"])
  for name in names:
    up = [shapely.get_coordinates(project(shape(f["geometry"]))) for f in parts if f["properties"]["GNIS_NAME"] == name]
    yield name, shapely.LineString(np.concatenate(up)[::-1]).simplify(60)


def buried(raw):
  """The creeks that go to the Jordan River in pipes under Salt Lake City: for each, the lines that its water follows."""
  ways = {"City Creek": ["City Creek"], "Emigration Creek": ["Emigration Creek", "1300 South Drain"]}
  query = {"where": "name IN ('City Creek','Emigration Creek','1300 South Drain')", "outSR": "4326", "outFields": "name", "f": "geojson"}
  found = keep(raw / "salt-lake-city-pipes.json", lambda: fetch(COUNTY, query))["features"]
  return {creek: [g for f in found if f["properties"]["name"] in names for g in shapely.get_parts(project(shape(f["geometry"])))] for creek, names in ways.items()}


def west_ground(folder):
  wide = warp(folder, "wide750", [ETOPO.format(n, w) for n in (60, 45, 30) for w in (135, 120, 105)], WIDE, 750)
  low = warp(folder, "low150", [DEM.format(n, w) for n in range(32, 39) for w in range(108, 118)], LOW, 150)
  return wide, low


def tributaries(raw):
  """Every reach of stream order 4 and up in the Upper Colorado, Lower Colorado and Pacific Northwest regions."""
  tags = [(vpu, order) for vpu in ("14", "15", "17") for order in range(4, 10)]
  return [f for vpu, order in tags for f in pages(raw, f"basin{vpu}-{order}", "nhdflowline_network", vpuid=vpu, streamorde=order, properties=FIELDS)]


def waters(raw, reaches):
  """The lakes of 15 km2 and more in the West, those of 1 km2 and more on the lower Colorado, and all water on the Colorado,
  the Columbia, and the Snake from the Raft River down."""
  big = pages(raw, "west-lakes", "nhdwaterbody", bbox="-125,31,-105,50", filter="areasqkm>=15")
  low = pages(raw, "low-lakes", "nhdwaterbody", bbox="-116.2,31.9,-108.7,37.4", filter="areasqkm>=1")
  at = {int(f["properties"]["hydroseq"]): f["properties"] for f in reaches}
  ids = set()
  for river, vpu in (("Colorado River", "14"), ("Raft River", "17"), ("Columbia River", "17")):
    p = max((p for p in at.values() if p["gnis_name"] == river and str(p["vpuid"])[:2] == vpu), key=lambda p: p["pathlength"])
    while p:
      ids.add(int(p["wbareacomi"] or 0))
      p = at.get(int(p["dnhydroseq"]))

  def one(comid):
    for collection in ("nhdwaterbody", "nhdarea"):
      found = keep(raw / f"{collection}-{comid}.json", lambda: ask(collection, comid=comid, limit=5))["features"]
      if found:
        return found[0]

  missing = sorted(i for i in ids - {int(f["properties"]["comid"]) for f in big + low} if i > 0)
  with ThreadPoolExecutor(5) as pool:
    way = [f for f in pool.map(one, missing) if f]
  return {f["properties"]["comid"]: f for f in big + low + way}.values()


def basins(raw):
  """The two river basins as areas, from the four-digit hydrologic units."""
  units = [f"14{i:02d}" for i in range(1, 9)] + [f"15{i:02d}" for i in range(1, 8)] + [f"17{i:02d}" for i in range(1, 10)]
  with ThreadPoolExecutor(5) as pool:
    got = list(pool.map(lambda u: keep(raw / f"huc-{u}.json", lambda: ask("wbd04_20250107", huc4=u))["features"][0], units))
  areas = [shapely.make_valid(shapely.simplify(project(shape(f["geometry"])), 300)) for f in got]
  return [shapely.union_all([a for u, a in zip(units, areas) if (u[:2] == "17") == north]) for north in (False, True)]


# ---- rivers past the borders ----
def abroad(rivers, border, seaward):
  """The Colorado from the last reach in the United States to the Gulf, and the rivers of the Columbia basin in Canada."""
  delta = min((g for name, g in rivers if name == "Colorado"), key=lambda g: g.distance(seaward))
  c = shapely.get_coordinates(delta)
  c = c if c[0, 1] > c[-1, 1] else c[::-1]
  c = c[int(np.argmin(np.hypot(*(c - border).T))) + 1:]
  colorado = shapely.LineString(np.vstack([border, c, np.column_stack(to_xy.transform(*np.transpose(MOUTH)))]))
  north = shapely.LineString(np.column_stack(to_xy.transform(np.linspace(-125, -113, 200), np.full(200, 49.0))))
  half = shapely.Polygon([*north.coords, (0, 1_500_000), (-1_500_000, 1_500_000)])
  canada = [(f"{name} River" if name != "Okanogan" else "Okanagan River", part) for name, g in rivers
            if name in ("Columbia", "Kootenay", "Duncan", "Lardeau", "Slocan", "Okanogan", "Kettle", "Elk", "Pend Orielle")
            for part in shapely.get_parts(shapely.intersection(g, half)) if part.geom_type == "LineString" and part.length > 2000]
  return colorado, [(name.replace("Orielle", "Oreille"), g) for name, g in canada]


# ---- pictures ----
def shore_map(areas, box, cell, reach):
  """Distance to the nearest shore in m, positive in the water, at most reach. areas are polygons."""
  west, north, cols, rows, size = box
  shape_, at = (rows * size // cell, cols * size // cell), from_origin(west, north, cell, cell)
  ids = rasterize([(g, 1) for g in areas], shape_, transform=at, dtype="u1")
  frame = shapely.box(west - reach, north - rows * size - reach, west + cols * size + reach, north + reach)
  sides = [np.stack([c[:-1], c[1:]], 1) for g in areas if g.intersects(frame) for ring in shapely.get_rings(shapely.get_parts(g)) for c in [shapely.get_coordinates(ring)]]
  tree = shapely.STRtree(shapely.linestrings(np.concatenate(sides)))
  # only the cells that the raster puts near a shore need the exact distance
  near = np.where(ids > 0, distance_transform_edt(ids), distance_transform_edt(1 - ids)) * cell < reach + 1.5 * cell
  r, c = np.nonzero(near)
  signed = np.where(ids > 0, float(reach), -float(reach))
  (i, _), distance = tree.query_nearest(shapely.points(west + (c + .5) * cell, north - (r + .5) * cell), return_distance=True, all_matches=False)
  signed[r[i], c[i]] = np.where(ids[r[i], c[i]] > 0, 1, -1) * distance
  return np.round((signed.clip(-reach, reach) / reach / 2 + .5) * 254).astype("u1")


def light_map(z, cell, sizes, path, quality=82):
  """The slope of the ground at 3x height, and how far it stands above the land around it, with a small copy for a quick start."""
  down, right = np.gradient(z, float(cell))
  long = np.sqrt((3 * right) ** 2 + 1 + (3 * down) ** 2)
  above = sum(np.tanh((z - gaussian_filter(z, size)) / height) / 2 for size, height in sizes)
  image = Image.fromarray(np.round((np.stack([-3 * right / long, -3 * down / long, above], -1) / 2 + .5) * 255).clip(0, 255).astype("u1"))
  image.save(path, quality=quality, method=6)
  image.resize((z.shape[1] // 4, z.shape[0] // 4), Image.BOX).save(path.with_name(path.stem + "-small.webp"), quality=82, method=6)


def sea_mask(z, box, cell, ocean):
  """The cells at or below 0 m that join the Pacific or the Gulf and lie in or next to the ocean of Natural Earth, so not
  Death Valley, the Salton Sea or the low islands of the Sacramento delta."""
  west, north = box[:2]
  near = rasterize([(shapely.union_all(ocean).buffer(4000), 1)], z.shape, transform=from_origin(west, north, cell, cell), dtype="u1") > 0
  parts, _ = label((z <= 0) & near)
  seeds = [(-1_400_000, 0), to_xy.transform(-114.2, 31.0)]
  marks = {parts[int((north - y) / cell), int((x - west) / cell)] for x, y in seeds}
  assert 0 not in marks, marks
  return np.isin(parts, list(marks))


def coast(z, sea, box, cell):
  """The sea as smooth areas, from the 0 m line."""
  west, north = box[:2]
  field = np.where(sea, np.minimum(z, -.5), np.maximum(z, .5)).clip(-20, 20)
  field = np.pad(field, 1, constant_values=20)
  x, y = west + (np.arange(field.shape[1]) - .5) * cell, north - (np.arange(field.shape[0]) - .5) * cell
  rings = contourpy.contour_generator(x, y, field, fill_type="OuterOffset").filled(-100, 0)
  return [shapely.make_valid(shapely.Polygon(p[o[0]:o[1]], [p[a:b] for a, b in zip(o[1:-1], o[2:])])) for p, o in zip(*rings) if o[1] > 8]


def carve(z, lakes, levels, rivers, box, cell):
  """The ground with flat lakes, and cut down to the larger rivers. Gives the lake number + 1 of each cell too."""
  west, north = box[:2]
  at = from_origin(west, north, cell, cell)
  ids = rasterize([(g, i + 1) for i, g in enumerate(lakes)], z.shape, transform=at, dtype="u2")
  for i, level in enumerate(levels):
    if level is not None:
      z[ids == i + 1] = level
  low = rasterize(rivers, z.shape, transform=at, dtype="f4", all_touched=True, fill=9999)
  return np.where(ids > 0, z, np.minimum(z, low)), ids


def halve(z):
  return z.reshape(z.shape[0] // 2, 2, z.shape[1] // 2, 2).mean((1, 3))


def below_utah(folder, assets, write, wide, low, lakes, rivers):
  """Writes the ground of the two boxes. lakes: name, area, level in m. rivers: line and bed in m, small ones first."""
  areas, levels = [g for _, g, _ in lakes], [level for *_, level in lakes]

  sea = sea_mask(wide, WIDE, 750, [g for _, g in earth(folder, "ocean", ("-140", "20", "-95", "56"), True)])
  large = [(g, level) for g, level in zip(areas, levels) if g.area > 4e6]
  z, _ = carve(wide.copy(), [g for g, _ in large], [level for _, level in large], [], WIDE, 750)
  light_map(z, 750, ((3, 160), (14, 420)), assets / "day24-wide.webp", 78)
  coarse, _ = carve(halve(z), [], [], rivers, WIDE, 1500)
  coarse = np.where(halve(sea.astype("f4")) > .5, np.minimum(coarse, -1), coarse)
  write("wide", np.round((coarse + 6000) / 4).astype("<u2"))

  # red: distance to a shore. Green and blue: the Colorado and Columbia basins, and both at once for the sea
  at = from_origin(WIDE[0], WIDE[1], 750, 750)
  colorado, columbia = basins(folder / "raw")
  masks = [gaussian_filter((rasterize([(g, 1)], z.shape, transform=at, dtype="u1") | sea).astype("f4"), .8) for g in (colorado, columbia)]
  shore = shore_map([*coast(wide, sea, WIDE, 750), *(g for g in areas if g.area > 1e6)], WIDE, 750, 3000)
  Image.fromarray(np.stack([shore, *(np.round(m * 15).astype("u1") * 17 for m in masks)], -1)).save(assets / "day24-wide-water.webp", lossless=True, quality=100, method=6)

  z, _ = carve(low.copy(), areas, levels, [], LOW, 150)
  light_map(z, 150, ((8, 140), (40, 420)), assets / "day24-low.webp", 80)
  coarse, _ = carve(halve(low), areas, levels, rivers, LOW, 300)
  write("low", np.round((coarse + 100) / 2).clip(0).astype("<u2"))
  Image.fromarray(shore_map(areas, LOW, 150, 600)).save(assets / "day24-low-water.webp", lossless=True, quality=100, method=6)


def level_of(g, dem, box, cell):
  """The height of the middle of a lake."""
  west, north = box[:2]
  p = shapely.point_on_surface(max(shapely.get_parts(g), key=shapely.area))
  r, c = int((north - p.y) / cell), int((p.x - west) / cell)
  return float(np.median(dem[max(0, r - 1):r + 2, max(0, c - 1):c + 2]))

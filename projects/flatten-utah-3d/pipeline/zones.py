"""The five coordinate systems, and the height of the paper that each one puts over Utah.

A projection has a scale factor k at each point, and height above the ellipsoid shrinks a ground distance by R / (R + h).
A mapped mile equals a ground mile where the two cancel, which is at the height R (k - 1). So every projection is a surface
with a height, and the gap between that surface and the ground is the error: one foot per mile for each 3,960 feet or so.
"""
import json

import geopandas as gpd
import numpy as np
from pyproj import CRS, Proj, Transformer
from shapely import make_valid
from shapely.ops import unary_union

ALBERS = "+proj=aea +lat_1=37.5 +lat_2=41.5 +lat_0=39.5 +lon_0=-111.5 +datum=NAD83 +units=m"
A, F = 6378137.0, 1 / 298.257222101
E2 = F * (2 - F)
GEOID = -16.0  # m, one value for Utah as on the poster
SYSTEMS = ["utm", "spc83", "state", "regional", "local"]
TYPES = {"TM": "tmerc", "LC1": "lcc", "OMC": "omerc"}
back = Transformer.from_crs(ALBERS, 4269, always_xy=True)


def radius(lat):
  s2 = np.sin(np.radians(lat)) ** 2
  return np.sqrt(A * (1 - E2) / (1 - E2 * s2) ** 1.5 * A / np.sqrt(1 - E2 * s2))


def projection(p):
  lat, lon, k = p["Lat0_deg"], p["Lon0_W_deg"], p["ProjScale"]
  if p["ProjAbrv"] == "LC1":
    return Proj(proj="lcc", lat_1=lat, lat_0=lat, lon_0=lon, k_0=k, ellps="GRS80")
  if p["ProjAbrv"] == "TM":
    return Proj(proj="tmerc", lat_0=lat, lon_0=lon, k_0=k, ellps="GRS80")
  return Proj(proj="omerc", lat_0=lat, lonc=lon, alpha=p["SkewAz_deg"], gamma=p["SkewAz_deg"], k_0=k, ellps="GRS80")


def read(source, name):
  frame = gpd.read_file(source / f"{name}.geojson").set_crs(4269, allow_override=True).to_crs(ALBERS)
  frame["geometry"] = [make_valid(g) for g in frame.geometry]
  return frame


def systems(source):
  """For each system, a list of zones: a name, a projection, a shape in Albers meters and the published parameters."""
  local, regional, counties = (read(source, n) for n in ("local", "regional", "counties"))
  utah = unary_union(counties.geometry).buffer(20).buffer(-20)
  utm, plane = Proj(CRS.from_epsg(26912)), {"North": 32142, "Central": 32143, "South": 32144}
  state = json.loads((source / "statewide.geojson").read_text())["features"][0]["properties"]
  published = lambda frame: [(r["NamePart"], projection(r), r.geometry.intersection(utah), r) for r in frame.to_dict("records") for r in [Row(r)]]
  return utah, {
    "utm": [("UTM zone 12N", utm, utah, None)],
    "spc83": [(f"State Plane 1983 {n}", Proj(CRS.from_epsg(e)), unary_union(counties[counties.STATEPLANE == n].geometry).buffer(20).buffer(-20).intersection(utah), None) for n, e in plane.items()],
    "state": [("Statewide zone", projection(state), utah, state)],
    "regional": published(regional),
    "local": published(local),
  }


class Row(dict):
  geometry = property(lambda self: self["geometry"])


def scale(proj, x, y):
  lon, lat = back.transform(x, y)
  return np.asarray(proj.get_factors(lon, lat).meridional_scale), lat


def paper(proj, x, y):
  """The height above sea level, in meters, where a mapped mile is a ground mile."""
  k, lat = scale(proj, np.asarray(x, float), np.asarray(y, float))
  return radius(lat) * (k - 1) - GEOID


def error(proj, x, y, ground):
  """Feet per mile: how much longer (+) or shorter (-) a ground mile is on the map."""
  k, lat = scale(proj, np.asarray(x, float), np.asarray(y, float))
  r = radius(lat)
  return (k * r / (r + ground + GEOID) - 1) * 5280

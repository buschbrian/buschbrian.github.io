"""Shared paths, grids and the published sky glow function for the night map."""
import os
import pathlib

import numpy as np

ROOT = pathlib.Path(os.environ.get("UTAH_DARK", "D:/GIS/utah-dark"))
DATA, WORK = ROOT / "data", ROOT / "work"

# Duriscoe, Anderson, Luginbuhl and Baugh (2018), JQSRT 214, 133-145, equations 9 and 11.
RADIUS_KM = 300.0
CALIBRATION = 562.72
CELL_KM = 0.45
FLOOR = 0.5  # nW/cm2/sr; the paper sets cells below this to zero

BUCKET = "https://globalnightlight.s3.amazonaws.com/"
WINDOW = (-121.0, 31.0, -102.5, 47.5)  # west, south, east, north: the print sheet plus 300 km


def weight(d_km):
    """ALR added by one nW/cm2/sr over one 450 m cell at d_km."""
    d = np.maximum(d_km, CELL_KM)
    return np.where(d <= RADIUS_KM, d ** -(2.3 * (d / 350.0) ** 0.28), 0.0) / CALIBRATION


def lit(radiance):
    """Remove the airglow background, then keep only cells with a real light source."""
    background = float(np.median(radiance))
    return np.where(radiance > FLOOR, radiance - background, 0.0).astype("f4"), background


def polar(lat0, lon0, lat, lon):
    """Great-circle distance in km and bearing in degrees from one point to a grid (degrees)."""
    a0, o0, a, o = map(np.radians, (lat0, lon0, lat, lon))
    h = np.sin((a - a0) / 2) ** 2 + np.cos(a) * np.cos(a0) * np.sin((o - o0) / 2) ** 2
    d = 2 * 6371.0 * np.arcsin(np.sqrt(h))
    b = np.arctan2(np.sin(o - o0) * np.cos(a), np.cos(a0) * np.sin(a) - np.sin(a0) * np.cos(a) * np.cos(o - o0))
    return d, np.degrees(b) % 360


def grid(shape, tr):
    """Cell-centre latitudes (column) and longitudes (row), and cell area in 450 m cells."""
    lon = tr[2] + tr[0] * (np.arange(shape[1]) + 0.5)
    lat = tr[5] + tr[4] * (np.arange(shape[0]) + 0.5)
    area = (tr[0] * 111.32) ** 2 * np.cos(np.radians(lat)) / CELL_KM ** 2
    return lat[:, None], lon[None, :], area[:, None]

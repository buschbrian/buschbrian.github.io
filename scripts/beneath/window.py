"""Turn longitudes and latitudes into the numbers of a Beneath map.

A map counts longitude the way its window does, so Tonga runs from 176 to 192. The sources use -180 to 180
or 0 to 360. Everything that the prepare scripts pack is turned into the numbers of the window.

Far from the equator a flat grid of degrees is too wide on one side and too narrow on the other. A place
with "projection": "laea" in region.mjs is drawn in the Lambert azimuthal equal-area projection around the
middle of its window. Its numbers still look like degrees, because the page and the packed files count in
them, but they are kilometers in the projection divided by the size of a degree in the middle. data.mjs has
the same math and turns them back to print a longitude or latitude.
"""
import numpy as np

KM = 111.195
RADIUS = np.degrees(KM)


def turner(west, east):
    """A function that gives each longitude as the number nearest the middle of the window."""
    low, high = (west + east) / 2 - 180, (west + east) / 2 + 180

    def turn(lon):
        if np.ndim(lon):
            return np.where(lon < low, lon + 360, np.where(lon >= high, lon - 360, lon))
        return lon + 360 if lon < low else lon - 360 if lon >= high else lon

    return turn


class Frame:
    """to gives the numbers of the map for a longitude and latitude, and back does the reverse."""

    def __init__(self, region):
        self.window = W, E, S, N = tuple(float(v) for v in region["window"])
        self.turn = turner(W, E)
        self.projected = region.get("projection") == "laea"
        assert self.projected or "projection" not in region
        self.lon0, self.lat0 = (W + E) / 2, (S + N) / 2
        self.east = KM * np.cos(np.radians(self.lat0))
        self.box = self.window
        if self.projected:
            # The longitudes and latitudes that hold the whole window.
            a, b = np.linspace(W, E, 200), np.linspace(S, N, 200)
            lon, lat = self.back(np.concatenate([a, a, 0 * b + W, 0 * b + E]), np.concatenate([0 * a + S, 0 * a + N, b, b]))
            self.box = tuple(float(v) for v in (np.floor(lon.min() * 10) / 10, np.ceil(lon.max() * 10) / 10, np.floor(lat.min() * 10) / 10, np.ceil(lat.max() * 10) / 10))

    def to(self, lon, lat):
        if not self.projected:
            return self.turn(lon), lat
        a, b, c = np.radians(np.subtract(lon, self.lon0)), np.radians(lat), np.radians(self.lat0)
        k = RADIUS * np.sqrt(2 / (1 + np.sin(c) * np.sin(b) + np.cos(c) * np.cos(b) * np.cos(a)))
        x, y = k * np.cos(b) * np.sin(a), k * (np.cos(c) * np.sin(b) - np.sin(c) * np.cos(b) * np.cos(a))
        return self.lon0 + x / self.east, self.lat0 + y / KM

    def back(self, u, v):
        if not self.projected:
            return u, v
        x, y, c = np.subtract(u, self.lon0) * self.east, np.subtract(v, self.lat0) * KM, np.radians(self.lat0)
        r = np.maximum(np.hypot(x, y), 1e-9)
        a = 2 * np.arcsin(r / 2 / RADIUS)
        lat = np.degrees(np.arcsin(np.cos(a) * np.sin(c) + y * np.sin(a) * np.cos(c) / r))
        lon = self.lon0 + np.degrees(np.arctan2(x * np.sin(a), r * np.cos(c) * np.cos(a) - y * np.sin(c) * np.sin(a)))
        return lon, lat

    def holds(self, u, v):
        W, E, S, N = self.window
        return (u >= W) & (u <= E) & (v >= S) & (v <= N)

"""Longitudes for a window that may cross the 180th meridian.

A Beneath map counts longitude the way its window does, so Tonga runs from 176 to 192. The sources use
-180 to 180 or 0 to 360. Everything that the prepare scripts pack is turned into the numbers of the window.
"""
import numpy as np


def turner(west, east):
    """A function that gives each longitude as the number nearest the middle of the window."""
    low, high = (west + east) / 2 - 180, (west + east) / 2 + 180

    def turn(lon):
        if np.ndim(lon):
            return np.where(lon < low, lon + 360, np.where(lon >= high, lon - 360, lon))
        return lon + 360 if lon < low else lon - 360 if lon >= high else lon

    return turn

"""Shrink the five park relief images to 90 m for the Day 11 world in the 30-day explorer.

Run from the repository root with a Python that has Pillow.
"""
import json
import pathlib

from PIL import Image

SOURCE = pathlib.Path("projects/park-sound")
OUT = pathlib.Path("projects/30-day-map-challenge-explorer/assets/explore")

for code in ("ZION", "BRCA", "ARCH", "CARE", "CANY"):
    shade = Image.open(SOURCE / f"{code}-shade.webp").convert("L")
    small = shade.resize((shade.width // 3, shade.height // 3), Image.LANCZOS)
    small.save(OUT / f"day11-{code}.webp", quality=80, method=6)

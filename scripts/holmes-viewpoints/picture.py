"""Set each Point Sublime sheet above the terrain seen from the place the summits give.

  python picture.py SOURCE OUT

SOURCE also needs the Library of Congress scans np86.jpg, np87.jpg and np88.jpg at half size.
"""
from multiprocessing import Pool
from pathlib import Path
import sys

import numpy as np
from PIL import Image, ImageDraw

from ground import BEND, Ground
from marks import SUBLIME
from resect import Plate
from view import look, shade

SPOT = (387521, 4006638)
SHEETS = {"XV": ("86", 196, 4615, "east"), "XVI": ("87", 226, 4615, "south"), "XVII": ("88", 153, 4620, "west")}
WIDE, HIGH, LEVEL = 1800, 330, 60  # the terrain strip in pixels, and the row of the level line


def one(item):
  k, (sheet, (scan, left, right, name)) = item
  source, out = Path(sys.argv[1]), Path(sys.argv[2])
  g, plate = Ground(source, "sublime"), Plate(SUBLIME)
  scale, start = plate.fit(np.array(SPOT, float))[1][k]
  z, f = g.top(*SPOT, 50)[2] + 1.7, WIDE / (right - left)
  q, west = scale * f, start + left / scale
  d, sky, X, Y, H = look(g, *SPOT, z, west + WIDE / q / 2, WIDE / q, q, LEVEL / q, (LEVEL - HIGH) / q, 600)
  low = Image.fromarray(shade(g, d, sky, X, Y)[:HIGH, :WIDE]).convert("RGB")
  top = int(600 - 60 / f)
  high = Image.open(source / f"np{scan}.jpg").convert("RGB").crop((left, top, right, top + round(430 / f))).resize((WIDE, 430), Image.LANCZOS)
  o = Image.new("RGB", (WIDE, 430 + 24 + HIGH), "white")
  o.paste(high, (0, 0))
  o.paste(low, (0, 454))
  pen = ImageDraw.Draw(o)
  for m in SUBLIME:
    if m[0] == sheet:
      b, far = np.degrees(np.arctan2(m[3] - SPOT[0], m[4] - SPOT[1])), np.hypot(m[3] - SPOT[0], m[4] - SPOT[1])
      a, c = (m[2] - left) * f, ((b - west + 180) % 360 - 180) * q
      pen.line((a, 431, c, 453), fill=(190, 40, 20), width=3)
  o.save(out / f"holmes-sublime-{name}.jpg", quality=80, optimize=True, progressive=True)


if __name__ == "__main__":
  with Pool(3) as pool:
    pool.map(one, enumerate(SHEETS.items()))

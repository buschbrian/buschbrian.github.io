"""Set each Point Sublime sheet above the terrain seen from the place the summits give.

  python picture.py SOURCE OUT

SOURCE also needs the Library of Congress scans np86.jpg, np87.jpg and np88.jpg at half size.
"""
from multiprocessing import Pool
from pathlib import Path
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from ground import BEND, Ground
from marks import SUBLIME, SUBLIME_ROWS
from resect import Plate
from view import look, shade

SPOT = (387521, 4006638)
SHEETS = {"XV": ("86", 196, 4615, "east"), "XVI": ("87", 226, 4615, "south"), "XVII": ("88", 153, 4620, "west")}
WIDE, HIGH, LEVEL, GAP = 1800, 330, 60, 74  # the terrain strip in pixels, the row of its level line and the band of names
RED = (178, 32, 12)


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
  o = Image.new("RGB", (WIDE, 430 + GAP + HIGH), "white")
  o.paste(high, (0, 0))
  o.paste(low, (0, 430 + GAP))
  pen = ImageDraw.Draw(o)
  font, n, ends = ImageFont.load_default(17), 0, [-99, -99, -99]
  marks = sorted(((m, r) for m, r in zip(SUBLIME, SUBLIME_ROWS) if m[0] == sheet), key=lambda v: v[0][2])
  for m, r in marks:
    b, far = np.degrees(np.arctan2(m[3] - SPOT[0], m[4] - SPOT[1])), np.hypot(m[3] - SPOT[0], m[4] - SPOT[1])
    h = g.top(m[3], m[4], 20)[2] if far < 30000 else float(g(m[3], m[4]))
    up = np.degrees(np.arctan2(h - z - BEND * far * far, far))
    at = ((m[2] - left) * f, (r - top) * f), (((b - west + 180) % 360 - 180) * q, 430 + GAP + LEVEL - up * q)
    for x, y in at:
      pen.ellipse((x - 9, y - 9, x + 9, y + 9), outline=RED, width=3)
    size = pen.textlength(m[1], font=font)
    x = min(max((at[0][0] + at[1][0]) / 2 - size / 2, 6), WIDE - size - 6)
    row = next((k for k in range(3) if x > ends[k] + 12), 2)
    ends[row] = x + size
    pen.text((x, 434 + row * 23), m[1], fill=RED, font=font)
  o.save(out / f"holmes-sublime-{name}.jpg", quality=80, optimize=True, progressive=True)


if __name__ == "__main__":
  with Pool(3) as pool:
    pool.map(one, enumerate(SHEETS.items()))

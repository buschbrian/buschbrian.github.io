"""Pack the files the canyon view needs before it can open. Run it last, after any script that changes one of them.

The first picture used to wait for 26 MB from the bucket. This writes tight copies of the grids, and small copies of the
pictures, to ../data/ in the repository. The sharp pictures still come from the bucket, after the canyon is on screen.
"""

import gzip
import json
from pathlib import Path

import numpy as np
from PIL import Image

from paths import O

IN, TEX = Path(O), Path(O).parent / "tex"
OUT = Path(__file__).resolve().parent.parent / "data"
SMALL = 256


def write(name, a, row):
    """Each number becomes its difference from the ones to the left and above, folded so small changes stay small."""
    a = a.reshape(-1, row)
    two = a.dtype == np.uint16
    d = np.diff(np.diff(a.astype(np.int64), axis=0, prepend=0), axis=1, prepend=0)
    d = d.astype(np.int16 if two else np.int8).astype(np.int64)
    d = np.where(d < 0, -2 * d - 1, 2 * d).ravel()
    planes = [d & 255, d >> 8] if two else [d]
    (OUT / name).write_bytes(gzip.compress(b"".join(p.astype("u1").tobytes() for p in planes), 9, mtime=0))


def picture(source, name, size):
    Image.open(source).convert("RGB").resize(size, Image.LANCZOS).save(OUT / name, quality=78, method=6)


OUT.mkdir(exist_ok=True)
read = lambda name, kind: np.fromfile(IN / name, kind)
meta = json.loads((IN / "meta.json").read_text())
near, far, water = meta["near"], meta["far"], meta["water"]
meta.pop("lot")  # the trailhead reads its part from the bucket
storm = json.loads((IN / "storm.json").read_text())
meta["sky"] = {k: storm[k] for k in ("times", "shade", "flashes")}

write("near_z.gz", read("near_z.bin", "<u2"), near["nx"])
write("near_ao.gz", read("near_ao.bin", "u1"), near["nx"])
write("far_ao.gz", read("far_ao.bin", "u1"), far["nx"])
# one row a time step, so most of the numbers are zero
write("level.gz", read("level.bin", "<u2"), water["nx"] * water["ny"])

# whole centimeters above the lowest place
z = read("far_z.bin", "<f4").astype(float)
far["low"] = round(float(np.floor(z.min())), 2)
write("far_z.gz", np.round((z - far["low"]) * 100).astype("u2"), far["nx"])
# the direction of the current, -1 to 1
write("flow.gz", np.round((read("flow.bin", "<f4").astype(float) + 1) * 30000).astype("u2"), water["nx"])
# distance from the camera, in even steps of 0.0125 percent
for name, photo in meta["photos"].items():
    d = read(f"depth_{name}.bin", "<f4").astype(float)
    write(f"depth_{name}.gz", np.round(np.log(d) * 7000).astype("u2"), photo["w"])
    with Image.open(IN / f"photo_{name}.webp") as p:
        picture(IN / f"photo_{name}.webp", f"photo_{name}.webp", (p.width // 3, p.height // 3))
(OUT / "canyon.json").write_text(json.dumps(meta, separators=(",", ":")) + "\n")

with Image.open(IN / "naip.jpg") as p:
    picture(IN / "naip.jpg", "naip.webp", (p.width // 4, p.height // 4))
for f in sorted(TEX.glob("*.*")):
    side = SMALL * 2 if f.name.startswith("ground_") else SMALL
    picture(f, f.stem + ".webp", (side, side))
print(sum(f.stat().st_size for f in OUT.iterdir()), "bytes in", OUT)

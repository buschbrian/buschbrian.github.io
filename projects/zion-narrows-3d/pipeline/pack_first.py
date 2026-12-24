"""Pack the small files the page opens with. Run it last, after pack.py, photo.py, far.py and textures.py.

The view from above used to wait for about 20 MB. It now opens on a rough copy of the whole block, with small copies of the pictures.
The full rock and the sharp pictures replace them before the way down to the river starts.
"""
import gzip, json, os
from pathlib import Path
import numpy as np, meshoptimizer as mo
from PIL import Image
from codec import *

HOME = Path(__file__).resolve().parent.parent
DATA, BIG = HOME / "data", Path(os.environ.get("NARROWS_BIG") or HOME / "local/web")
FACES = 110_000

mesh = json.loads((DATA / "mesh.json").read_text())
raw = np.frombuffer(gzip.decompress((BIG / "block.bin.gz").read_bytes()), "u1")


class Reader:
    """The other way around from codec.py."""
    def __init__(self, at): self.at = at
    def take(self, n, parts): a = raw[self.at:self.at + n * parts].reshape(parts, n).astype("i8"); self.at += n * parts; return a
    def fold(self, d, top): return (np.cumsum((d >> 1) ^ -(d & 1), 1) & top).T
    def u16(self, n, parts): low = self.take(n, parts); return self.fold(low | self.take(n, parts) << 8, 65535)
    def u8(self, n, parts): return self.fold(self.take(n, parts), 255)
    def corners(self, n):
        x = [self.take(n, 3) for _ in range(3)]; back = (x[0] | x[1] << 8 | x[2] << 16).T.ravel()
        return np.cumsum(np.r_[0, back[:-1] == 0]) - back


points, light, faces, at = [], [], [], 0
for m in mesh["far"]:
    r = Reader(m["at"]); p = r.u16(m["v"], 3) / m["grid"] + m["lo"]; way = r.take(m["v"], 2).T
    points.append(p); light.append(np.c_[way, r.u8(m["v"], 5), r.u8(m["v"], 15)]); faces.append(r.corners(m["t"]) + at); at += m["v"]
points, light, faces = np.concatenate(points), np.concatenate(light), np.concatenate(faces)
# The parts share the points on their edges, so joining equal points closes the seams.
_, first, same = np.unique((points * 128).round().astype("i8"), axis=0, return_index=True, return_inverse=True)
points, light, corners = points[first].astype("f4"), light[first], same.ravel()[faces].astype("u4")
out, off = np.zeros(len(corners), "u4"), np.zeros(1, "f4")
n = mo.simplify(out, corners, points, target_index_count=FACES * 3, target_error=30.0, options=mo.SIMPLIFY_ERROR_ABSOLUTE | mo.SIMPLIFY_PRUNE, result_error=off)
used, j = np.unique(out[:n], return_inverse=True); j = j.ravel().astype("u4"); o = np.zeros_like(j); mo.optimize_vertex_cache(o, j, len(j), len(used))
_, fi = np.unique(o, return_index=True); order = np.argsort(fi, kind="stable"); rank = np.empty(len(used), "i8"); rank[order] = np.arange(len(used)); tri = rank[o].reshape(-1, 3); used = used[order]
p, a = points[used], light[used]; grid = 16; low = np.floor(p.min(0)); q = ((p - low) * grid).round().astype("i8")
body = u16(q) + a[:, :2].astype("u1").T.tobytes() + u8(a[:, 2:7]) + u8(a[:, 7:]) + idx(tri)
(DATA / "rough.bin.gz").write_bytes(gzip.compress(body, 9, mtime=0))
rough = dict(v=len(used), t=len(tri), lo=[int(x) for x in low], hi=[int(np.ceil(x)) for x in p.max(0)], grid=grid)
(DATA / "rough.json").write_text(json.dumps(rough, separators=(",", ":")) + "\n")
print(rough, "off by up to", round(float(off[0]), 1), "m;", (DATA / "rough.bin.gz").stat().st_size, "bytes")


def small(source, name, size):
    with Image.open(source) as im: im.resize(size, Image.LANCZOS).save(DATA / name, quality=72, alpha_quality=50, method=6)
    print(name, (DATA / name).stat().st_size)


for source in ("photo.webp", "far.webp"):
    with Image.open(BIG / source) as im: w, h = im.size
    small(BIG / source, source.replace(".", "-small."), (w // 3, h // 3))
for source in sorted((DATA / "rock").glob("*.jpg")): small(source, f"rock/{source.stem}-small.webp", (256, 256))

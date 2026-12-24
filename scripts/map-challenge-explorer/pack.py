"""Pack the large data files of the 30-day explorer. web/packed.js unpacks them.

  python pack.py FOLDER [name ...]

FOLDER holds the plain files, with the same names as in the explorer's assets folder. The script
writes the packed files there and lists the ones that need more than one part in parts.json.
Needs numpy.
"""
from concurrent.futures import ProcessPoolExecutor
import gzip
import json
from pathlib import Path
import sys

import numpy as np

assets = Path(__file__).parents[2] / "projects/30-day-map-challenge-explorer/assets"
PART = 4_900_000  # bytes. The commit check refuses files over 5 MB.


def code(values, planes=None):
  """Signed whole numbers as unsigned ones, small numbers first, split into bytes from high to low."""
  z = (values << 1) ^ (values >> 63)
  planes = planes or max(1, (int(z.max()).bit_length() + 7) // 8)
  return planes, [((z >> (8 * p)) & 255).astype("u1") for p in reversed(range(planes))]


def field(values, kind, step=None, cols=None, delta=True):
  """values has one row for each point and one column for each number."""
  about = {"type": kind, "comps": values.shape[1]}
  if step:
    lo = float(values.min())
    values = np.rint((values.astype("f8") - lo) / step)
    about |= {"lo": lo, "step": step}
  values = values.astype("i8")
  if not delta:
    return about | {"planes": 1}, values.astype("u1").T.tobytes()
  if cols:
    d = values.reshape(-1, cols).copy()
    d[1:] = np.diff(d, axis=0)
    d[:, 1:] = np.diff(d, axis=1)
    d = d.reshape(-1, 1)
    about["cols"] = cols
  else:
    d = np.diff(values, axis=0, prepend=0)
  planes, bytes_ = code(d)
  return about | {"planes": planes, "delta": 1}, b"".join(p[:, c].tobytes() for c in range(d.shape[1]) for p in bytes_)


def near(q):
  """The order of the points along a curve that keeps neighbors together."""
  key = np.zeros(len(q), "u8")
  q = q.astype("u8")
  for bit in range(20):
    for axis in range(3):
      key |= ((q[:, axis] >> np.uint64(bit)) & np.uint64(1)) << np.uint64(3 * bit + axis)
  return np.argsort(key, kind="stable")


def columns(data, n, *kinds):
  at = 0
  for kind, comps in kinds:
    a = np.frombuffer(data, "<" + kind, n * comps, at).reshape(n, comps)
    at += a.nbytes
    yield a
  assert at == len(data), (at, len(data))


def grid(data, kind, cols, step=None):
  a = np.frombuffer(data, "<" + kind).reshape(-1, 1)
  return len(a), None, [field(a, kind, step, cols)]


def lidar(data, groups):
  n = groups[-1]
  xyz, above, light, flags = columns(data, n, ("u2", 3), ("u2", 1), ("u1", 1), ("u1", 1))
  order = np.concatenate([a + near(xyz[a:b] >> 2) for a, b in zip(groups, groups[1:])])
  return n, groups, [field(xyz[order], "u2"), field(above[order], "u2"), field(light[order], "u1", delta=False), field(flags[order], "u1", delta=False)]


def splats(data, n):
  xyz, color, turn, size = columns(data, n, ("f4", 3), ("u1", 4), ("u1", 4), ("u1", 4))
  fine = 1 / 8192
  order = near(np.rint((xyz - xyz.min()) / fine).astype("i8") >> 4)
  return n, None, [field(xyz[order], "f4", fine)] + [field(a[order], "u1", delta=False) for a in (color, turn, size)]


def read(name):
  return json.loads((assets / name).read_text())


def recipe(name, data):
  if name == "heights.bin":
    return grid(data, "f4", (read("terrain.json")["cols"] + 1) // 2, .25)  # m, every second row and column of the 1 km cells
  if name == "explore/day05-dem.bin":
    return grid(data, "u2", read("explore/day05.json")["grid"]["cols"])
  if name == "explore/day14-points.bin":
    return lidar(data, read("explore/day14.json")["tiles"]["offsets"])
  if name.startswith("explore/day14-near/"):
    return lidar(data, [0, read("explore/day14.json")["near"]["tiles"][Path(name).stem[1:]]])
  if name.startswith("explore/day25/"):
    return splats(data, read("explore/day25/day25.json")["kinds"][Path(name).stem[6:]]["n"])
  if name in ("explore/day24-heights.bin", "explore/day24-runoff.bin", "explore/day24-basins.bin"):
    cols = read("explore/day24.json")["grid"]["cols"]
    if name.endswith("heights.bin"):
      return grid(data, "u2", cols)
    a = np.frombuffer(data, "u1").reshape(-1, 1)
    return len(a), None, [field(a, "u1", delta=False)]
  if name in ("explore/day24-wide.bin", "explore/day24-low.bin"):
    return grid(data, "u2", read("explore/day24.json")[name[14:-4]]["cols"])
  if name == "explore/day24-streams.bin":
    a = np.frombuffer(data, "<f4").reshape(-1, 2)
    return len(a), None, [field(a, "f4", .01)]
  if name == "explore/day24-reaches.bin":
    n = read("explore/day24.json")["reaches"]
    kinds = [("f4", 1), ("f4", .1), ("f4", .1), ("f4", .01), ("f4", .001), ("u2", None), ("u2", None), ("u2", None), ("u2", None), ("u1", None)]
    return n, None, [field(a, kind, step) for a, (kind, step) in zip(columns(data, n, *((kind, 1) for kind, _ in kinds)), kinds)]
  raise SystemExit("No recipe for " + name)


def pack(job):
  folder, name = job
  n, groups, fields = recipe(name, (folder / name).read_bytes())
  head = json.dumps({"n": n, **({"groups": groups} if groups else {}), "fields": [about for about, _ in fields]}, separators=(",", ":")).encode()
  body = gzip.compress(b"PACK" + len(head).to_bytes(4, "little") + head + b"".join(b for _, b in fields), 9, mtime=0)
  parts = [body[i:i + PART] for i in range(0, len(body), PART)]
  path = assets / name
  for old in path.parent.glob(path.stem + ".[0-9][0-9].bin"):
    old.unlink()
  if len(parts) == 1:
    path.write_bytes(body)
  else:
    for i, part in enumerate(parts, 1):
      path.with_suffix(f".{i:02d}.bin").write_bytes(part)
  return name, len(parts), len(body)


if __name__ == "__main__":
  folder = Path(sys.argv[1])
  names = sys.argv[2:] or sorted(str(p.relative_to(folder)) for p in folder.rglob("*.bin"))
  listing = read("parts.json")
  with ProcessPoolExecutor(6) as pool:
    for name, parts, size in pool.map(pack, [(folder, n) for n in names]):
      listing.pop("assets/" + name, None)
      if parts > 1:
        listing["assets/" + name] = parts
      if size > 1e6:
        print(name, parts, "parts", round(size / 1e6, 2), "MB")
  (assets / "parts.json").write_text(json.dumps(listing, indent=2) + "\n")

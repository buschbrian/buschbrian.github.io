# How far a painted trail map is from a true view of the mountain.
#   uv run --python 3.13 --with numpy --with scipy python shape.py CACHE
#
# Fits one camera (position, direction, tilt, roll and focal length) to the stations and peaks in shape-points.json, on the
# terrain in CACHE/grids, and writes the "shape" part of official.json. Run official.py first.
# The drawn runs were traced by eye with five to eight points each. Those outlines stay out of the repository, in
# CACHE/ski-map-run-lines.json; without that file the run results already in official.json are kept.
import json, sys
from itertools import combinations
from pathlib import Path
import numpy as np
from scipy.optimize import least_squares
from scipy.stats import spearmanr

HERE, CACHE = Path(__file__).parent, Path(sys.argv[1])
DEG = np.pi / 180
OUTLINES = json.loads(p.read_text()) if (p := CACHE / "ski-map-run-lines.json").exists() else None


class Ground:
  def __init__(self, slug):
    self.g = g = json.loads((CACHE / f"grids/{slug}.json").read_text())
    self.z = np.fromfile(CACHE / f"grids/{slug}.f32", "<f4").reshape(g["rows"], g["cols"])

  def __call__(self, x, y):
    c = np.clip((np.asarray(x) - self.g["x0"]) / self.g["cell"], 0, self.g["cols"] - 1.001)
    r = np.clip((self.g["y0"] - np.asarray(y)) / self.g["cell"], 0, self.g["rows"] - 1.001)
    i, j = c.astype(int), r.astype(int)
    u, v = c - i, r - j
    return (self.z[j, i] * (1 - u) + self.z[j, i + 1] * u) * (1 - v) + (self.z[j + 1, i] * (1 - u) + self.z[j + 1, i + 1] * u) * v


# camera: x, y, z in km, azimuth (clockwise from north) and tilt (down is negative) and roll in radians, log focal length in panel widths
def project(cam, points, panel):
  x, y, z, az, tilt, roll, logf = cam
  right = np.array([np.cos(az), -np.sin(az), 0])
  ahead = np.array([np.sin(az) * np.cos(tilt), np.cos(az) * np.cos(tilt), np.sin(tilt)])
  up = np.cross(right, ahead)
  d = points - np.array([x, y, z]) * 1000
  depth = np.maximum(d @ ahead, 1)
  f = np.exp(logf) * panel[2]
  a, b = f * (d @ right) / depth, -f * (d @ up) / depth
  px = np.stack([a * np.cos(roll) - b * np.sin(roll), a * np.sin(roll) + b * np.cos(roll)], 1) + [panel[0] + panel[2] / 2, panel[1] + panel[3] / 2]
  return px, depth, f


def fit(points, pixels, panel, starts=None):
  center, best = points.mean(0), None
  def miss(cam):
    return np.concatenate([((project(cam, points, panel)[0] - pixels) / panel[2]).ravel() * 100, [cam[5] * .5]])   # a slight pull toward a level camera
  if starts is None:
    starts = []
    for az in np.arange(0, 360, 30) * DEG:
      for tilt in (-15 * DEG, -35 * DEG):
        for far in (4, 10):
          back = np.array([np.sin(az) * np.cos(tilt), np.cos(az) * np.cos(tilt), np.sin(tilt)]) * far
          starts.append([*(center / 1000 - back), az, tilt, 0, np.log(far / 5)])
  low, high = [-60, -60, 1, -20, -1.55, -.6, np.log(.3)], [60, 60, 40, 20, .3, .6, np.log(12)]
  for s in starts:
    r = least_squares(miss, np.clip(s, np.array(low) + 1e-6, np.array(high) - 1e-6), bounds=(low, high), loss="soft_l1", f_scale=3, max_nfev=300)
    if best is None or r.cost < best.cost:
      best = r
  return best.x


# The share of the points that the ground hides from the camera.
def hidden(cam, points, ground):
  eye, out = np.array(cam[:3]) * 1000, []
  for p in points:
    t = np.linspace(0.02, 1, 400)[:-1]
    line = p + np.outer(t, eye - p) + [0, 0, 5]
    g = ground.g
    inside = (line[:, 0] > g["x0"]) & (line[:, 1] < g["y0"]) & (line[:, 0] < g["x0"] + g["cell"] * g["cols"]) & (line[:, 1] > g["y0"] - g["cell"] * g["rows"])
    out.append(bool(np.any(inside & (ground(line[:, 0], line[:, 1]) > line[:, 2]))))
  return out


def control(resort, spec, ground):
  names, points, pixels = [], [], []
  for name, *px in spec["lifts"]:
    line = next(l["line"] for l in resort["lifts"] if l["name"] == name)
    for end, (x, y), at in (("bottom", line[0], px[:2]), ("top", line[-1], px[2:])):
      names.append(f"{name}, {end}"); points.append([x, y, float(ground(x, y))]); pixels.append(at)
  for name, *at in spec["peaks"]:
    x, y, z = next(p[1:] for p in resort["peaks"] if p[0] == name)
    names.append(name); points.append([x, y, z]); pixels.append(at)
  return names, np.array(points, float), np.array(pixels, float)


def score(cam, points, pixels, panel, width):
  px, depth, f = project(cam, points, panel)
  off = np.hypot(*(px - pixels).T)
  return px, off / width * 100, off * depth / f


def study(names, points, pixels, panel, width=None):
  width = width or panel[2]
  cam = fit(points, pixels, panel)
  px, share, metres = score(cam, points, pixels, panel, width)
  # Held out: every fifth point is left out in turn, and predicted by a camera that never saw it.
  order, out = np.random.default_rng(1).permutation(len(points)), np.zeros(len(points))
  for k in range(5):
    test = np.isin(np.arange(len(points)), order[k::5])
    c = fit(points[~test], pixels[~test], panel, [cam])
    out[test] = score(c, points[test], pixels[test], panel, width)[1]
  worst = np.argsort(-share)[:5]
  horizon = np.exp(cam[6]) * panel[2] * np.tan(-cam[4]) / panel[3] - .5   # panel heights above the top edge
  return cam, px, {
    "points": len(points), "looks_toward_deg": round(float(cam[3] / DEG) % 360), "tilt_deg": round(float(cam[4] / DEG)), "roll_deg": round(float(cam[5] / DEG), 1),
    "camera_m": [round(float(v) * 1000) for v in cam[:3]], "view_angle_deg": round(float(2 * np.arctan(.5 / np.exp(cam[6])) / DEG)),
    "horizon_above_top_edge_in_map_heights": round(float(horizon), 1),
    "off_median_percent_of_width": round(float(np.median(share)), 1), "off_max_percent_of_width": round(float(share.max()), 1),
    "off_median_m": round(float(np.median(metres)), -1), "off_max_m": round(float(metres.max()), -1),
    "held_out_median_percent_of_width": round(float(np.median(out)), 1), "held_out_max_percent_of_width": round(float(out.max()), 1),
    "worst": [[names[i], round(float(share[i]), 1), round(float(metres[i]), -1)] for i in worst],
  }


def length(line):
  return float(np.hypot(*np.diff(line, axis=0).T).sum())


def turn(a, b):   # signed angle from b to a, in degrees
  return float((np.arctan2(a[1], a[0]) - np.arctan2(b[1], b[0])) / DEG + 180) % 360 - 180


# (x, y) of every run in runs.bin, which holds the points of all resorts one after another.
def run_lines(packed):
  xy, at, out = np.fromfile(HERE / "../data/runs.bin", "<i2"), 0, {}
  parts = packed["columns"].index("parts")
  for resort in packed["resorts"]:
    for row in resort["runs"]:
      lines = []
      for n, _ in row[parts]:
        lines.append(xy[at:at + 2 * n].reshape(-1, 2) / 2)
        at += 2 * n
      out.setdefault((resort["slug"], row[0]), (row, lines))
  return out


# Which side of a lift, going up, a run is on: 1 left, -1 right, 0 where it crosses under the lift. y is up.
def side(lift, line):
  a, b = np.array(lift[0], float), np.array(lift[1], float)
  left = np.mean((b - a)[0] * (line[:, 1] - a[1]) - (b - a)[1] * (line[:, 0] - a[0]) > 0)
  return 1 if left > .8 else -1 if left < .2 else 0


def runs_on_map(slug, spec, resort, ground, cam, lines, columns):
  panel, flip, rows = spec["panel"], np.array([1, -1]), {}
  lift_map = {n: (np.array(p[:2]) * flip, np.array(p[2:]) * flip) for n, *p in spec["lifts"]}
  lift_true = {l["name"]: (np.array(l["line"][0]), np.array(l["line"][-1])) for l in resort["lifts"] if l["name"] in lift_map}
  for name, drawn in OUTLINES[slug].items():
    row, (true, *_) = lines[slug, name]
    drawn = np.array(drawn, float)
    see = lambda line: project(cam, np.column_stack([line, ground(line[:, 0], line[:, 1])]), panel)[0]
    dense = np.concatenate([np.linspace(a, b, 12)[:-1] for a, b in zip(true[:-1], true[1:])] + [true[-1:]])
    seen, middle, h = see(dense), dense[len(dense) // 2], 9
    down = -np.column_stack([ground(dense[:, 0] + h, dense[:, 1]) - ground(dense[:, 0] - h, dense[:, 1]), ground(dense[:, 0], dense[:, 1] + h) - ground(dense[:, 0], dense[:, 1] - h)])
    down /= np.maximum(np.hypot(*down.T), 1e-6)[:, None]
    fall = (see(dense + down * 20) - seen).mean(0)          # the fall line under the run, as the best view would draw it
    drawn_dense = np.concatenate([np.linspace(a, b, 12) for a, b in zip(drawn[:-1], drawn[1:])])
    lift = min(lift_true, key=lambda n: np.min(np.hypot(*(lift_true[n][0] + np.outer(np.linspace(0, 1, 50), lift_true[n][1] - lift_true[n][0]) - middle).T)))
    get = dict(zip(columns, row)).get
    dx, dy = np.abs(drawn[-1] - drawn[0])
    rows[name] = {
      "length_m": get("length"), "drop_m": get("drop"), "mean_pitch": round(float(np.degrees(np.arcsin(min(1, get("drop") / get("length"))))), 1),
      "drawn_percent_of_width": round(length(drawn) / panel[2] * 100, 1), "best_view_percent_of_width": round(length(seen) / panel[2] * 100, 1),
      "drawn_steepness_on_page": round(float(np.degrees(np.arctan2(dy, dx)))), "best_view_steepness_on_page": round(float(np.degrees(np.arctan2(*np.abs(seen[-1] - seen[0])[::-1])))),
      "turned_deg": round(turn(drawn[-1] - drawn[0], seen[-1] - seen[0])),
      "off_percent_of_width": round(float(np.hypot(*(drawn.mean(0) - seen.mean(0))) / panel[2] * 100), 1),
      "drawn_off_fall_line_deg": abs(round(turn(drawn[-1] - drawn[0], fall))), "off_page_down_deg": abs(round(turn(drawn[-1] - drawn[0], [0, 1]))),
      "off_fall_line_deg": get("off"), "hidden_percent": round(100 * float(np.mean(hidden(cam, np.column_stack([dense, ground(dense[:, 0], dense[:, 1])]), ground)))),
      "nearest_lift": lift, "side_of_lift": ["crosses", "left", "right"][side(lift_true[lift], dense)], "drawn_side": ["crosses", "left", "right"][side(lift_map[lift], drawn_dense * flip)],
      "same_stretch": name not in spec.get("other_stretch", []),
    }
    rows[name]["_x"] = [float(drawn[:, 0].mean()), float(seen[:, 0].mean())]
  for r in rows.values():
    r["stretch"] = round(r["drawn_percent_of_width"] / r["best_view_percent_of_width"], 2)
  good = [r for r in rows.values() if r["same_stretch"]]
  col = lambda k: [r[k] for r in good]
  rank = lambda a, b: round(float(spearmanr(col(a), col(b)).statistic), 2) if len(good) > 5 else None
  sides = [r["side_of_lift"] == r["drawn_side"] for r in rows.values() if "crosses" not in (r["side_of_lift"], r["drawn_side"])]
  metres = [r["length_m"] / r["drawn_percent_of_width"] for r in good]
  pairs = [(a["_x"], b["_x"]) for a, b in combinations(rows.values(), 2)]
  order = [bool((a[0] < b[0]) == (a[1] < b[1])) for a, b in pairs if abs(a[1] - b[1]) > panel[2] * .01]
  for r in rows.values():
    del r["_x"]
  return rows, {
    "runs": len(rows), "compared": len(good), "same_side_of_lift": [sum(sides), len(sides)], "left_to_right_pairs_in_order": [sum(order), len(order)],
    "metres_per_percent_of_width": [round(min(metres)), round(float(np.median(metres))), round(max(metres))], "median_turned_deg": round(float(np.median(np.abs(col("turned_deg"))))),
    "rank_drawn_length_with_length": rank("drawn_percent_of_width", "length_m"), "rank_stretch_with_pitch": rank("stretch", "mean_pitch"), "rank_stretch_with_length": rank("stretch", "length_m"),
    "rank_drawn_steepness_with_pitch": rank("drawn_steepness_on_page", "mean_pitch"),
    "rank_best_view_steepness_with_pitch": rank("best_view_steepness_on_page", "mean_pitch"), "rank_off_page_down_with_off_fall_line": rank("off_page_down_deg", "off_fall_line_deg"),
  }


# How each lift is drawn against the best view: its length as a ratio, and how far it is turned.
def lifts_on_map(spec, names, points, px):
  out = {}
  for i, (name, x0, y0, x1, y1) in enumerate(spec["lifts"]):
    drawn, seen = np.array([x1 - x0, y1 - y0], float), px[2 * i + 1] - px[2 * i]
    out[name] = {"stretch": round(float(np.hypot(*drawn) / np.hypot(*seen)), 2), "turned_deg": round(turn(drawn, seen))}
  return out


def main():
  spec = json.loads((HERE / "shape-points.json").read_text())
  packed = json.loads((HERE / "../data/runs.json").read_text())
  before = json.loads((HERE / "official.json").read_text())["shape"]
  resorts, lines, shape = {r["slug"]: r for r in packed["resorts"]}, run_lines(packed), {}
  # The two sides of Park City face different ways. Quicksilver Gondola, number 15, joins them and is in neither.
  halves = {"park-city": {"park-city, Park City side": (range(15), [200, 0, 2700, 3600]), "park-city, Canyons side": (range(16, 99), [2700, 0, 4500, 3600])}}
  for slug in [k for k in spec if k != "about"]:
    s, ground = spec[slug], Ground(slug)
    names, points, pixels = control(resorts[slug], s, ground)
    cam, px, result = study(names, points, pixels, s["panel"])
    result["reading_error_percent_of_width"] = round(s["error_px"] / s["panel"][2] * 100, 1)
    result["lifts"] = lifts_on_map(s, names, points, px)
    if OUTLINES:
      rows, summary = runs_on_map(slug, s, resorts[slug], ground, cam, lines, packed["columns"])
    else:
      rows, summary = before[slug]["runs"], before[slug]["run_summary"]
    every = [p for (k, _), (row, parts) in lines.items() if k == slug for line in parts for p in line[::3]]
    some = np.array(every)[:: max(1, len(every) // 600)]
    result["run_points_hidden_from_best_view_percent"] = round(100 * float(np.mean(hidden(cam, np.column_stack([some, ground(some[:, 0], some[:, 1])]), ground))))
    shape[slug] = {**result, "run_summary": summary, "runs": rows}
    for label, (keep, part) in halves.get(slug, {}).items():
      pick = np.array([i // 2 in keep for i in range(len(points))])
      shape[label] = study([n for n, k in zip(names, pick) if k], points[pick], pixels[pick], part, s["panel"][2])[2]
  path = HERE / "official.json"
  text = path.read_text()
  head, tail = text.index('"shape":'), text.index(',\n"runs":{')
  path.write_text(text[:head] + '"shape":' + json.dumps(shape, ensure_ascii=False) + text[tail:])
  return shape


if __name__ == "__main__":
  for slug, r in main().items():
    print("\n==", slug, {k: v for k, v in r.items() if k not in ("runs", "lifts")})
    for part in ("lifts", "runs"):
      for name, row in r.get(part, {}).items():
        print("  ", name, *(f"{k}={v}" for k, v in row.items()))

# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy", "numba", "pyproj"]
# ///
"""Modeled river flow, wall waterfalls and rain for the 3D view (Aug 31, 2026, 30 m grid).

Uses the settings picked WITHOUT this storm, so the view shows a prediction, not a fit.
Waterfalls are drainage paths dropping at least 60 m at steeper than 45 degrees within
1.8 km of the river. Positions come from terrain; none is a confirmed, named waterfall.
"""
import csv, datetime as dt, json, sys
import numpy as np
from pyproj import Transformer
import evaluate as E
from runoff import HERE, ROOT, Basin

EV, METHOD = "2026-08-31", sys.argv[1] if len(sys.argv) > 1 else E.REF
E.B = b = Basin(30)
r = E.load(EV, METHOD)
rain = E.rainfall(EV, r)
ev = np.load(ROOT / "work/evaluation.npz")
p = json.loads(str(ev["pick"]))[EV]
P = Transformer.from_crs(4326, 26912, always_xy=True).transform
rows = list(csv.DictReader(open(ROOT / "work/flush_line.csv")))[::10]
rx, ry = P([float(q["lon"]) for q in rows], [float(q["lat"]) for q in rows])
km = [float(q["km_above_temple"]) for q in rows]
river = [b.nearest(x, y, 400) for x, y in zip(rx, ry)]
creek = list(csv.DictReader(open(ROOT / "work/pine_creek.csv")))[15::30]      # clear of the river, then every 300 m
cx, cy = P([float(q["lon"]) for q in creek], [float(q["lat"]) for q in creek])
creek_m = [float(q["m_above_mouth"]) for q in creek]
side = np.where((b.km2 > 20) & (b.km2 < 200), 0, 1e9)
creek = [int(np.argmin(np.hypot(b.x - x, b.y - y) + side)) for x, y in zip(cx, cy)]

nx = b.down
grade = np.where(nx >= 0, (b.z - b.z[np.maximum(nx, 0)]) / b.dx, 0)
steep = grade > 1.0
near = np.full(b.x.size, 1e9)
for x, y, k in zip(rx, ry, km):
    if k < 2.2:
        near = np.minimum(near, np.hypot(b.x - x, b.y - y))
first = steep.copy()
first[nx[steep & (nx >= 0)]] = False               # keep only the lip of each run
falls = []
for i in np.nonzero(first & (near < 1800) & (b.km2 > 0.04) & (b.km2 < 40))[0]:
    j = i
    while steep[j] and nx[j] >= 0:
        j = nx[j]
    if b.z[i] - b.z[j] >= 60:
        falls.append((i, j))
print(len(falls), "wall drops of 60 m or more")
watch = river + [i for i, _ in falls] + creek
q, d, vol = b.simulate(rain, r["dt"], np.arange(b.x.size), watch, api=E.WET[EV]["api_mm"], routing_s=60, **p)
t = r["t0"].timestamp() + (np.arange(len(q)) + 1) * d
iso = lambda s: dt.datetime.fromtimestamp(s, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
keep = np.arange(t[0], t[-1], 300.0)
keep = keep[(keep >= dt.datetime(2026, 8, 31, 18, tzinfo=dt.timezone.utc).timestamp()) & (keep <= dt.datetime(2026, 9, 1, 0, tzinfo=dt.timezone.utc).timestamp())]
at = lambda s: np.interp(keep, t, s)
F = sorted(((float(at(q[:, len(river) + n]).max()), n) for n in range(len(falls))), reverse=True)[:80]
out = HERE.parent / "data"
(out / "waterfalls.json").write_text(json.dumps(dict(times=[iso(x) for x in keep], source="modeled, " + METHOD, falls=[
    dict(x=round(float(b.x[falls[n][0]])), y=round(float(b.y[falls[n][0]])), x2=round(float(b.x[falls[n][1]])), y2=round(float(b.y[falls[n][1]])),
         z_top=round(float(b.z[falls[n][0]]), 1), z_bottom=round(float(b.z[falls[n][1]]), 1), km2=round(float(b.km2[falls[n][0]]), 2),
         q_cms=[round(float(v), 3) for v in at(q[:, len(river) + n])]) for m, n in F if m > 0.02])))
(out / "river_flow.json").write_text(json.dumps(dict(times=[iso(x) for x in keep], km_above_temple=km, q_cfs=[[round(float(v) * E.CFS) for v in at(q[:, n])] for n in range(len(river))])))
qc = q[:, len(river) + len(falls):]
(out / "pine_creek_flow.json").write_text(json.dumps(dict(times=[iso(x) for x in keep], m_above_mouth=creek_m, q_cfs=[[round(float(v) * E.CFS) for v in at(qc[:, n])] for n in range(len(creek))])))
print("Pine Creek cells, m from mouth: peak cfs, km2", [(m, round(float(at(qc[:, n]).max()) * E.CFS), round(float(b.km2[c]), 1)) for n, (m, c) in enumerate(zip(creek_m, creek))])
canyon = near < 2500
f = rain[:, canyon].mean(1)
rt = r["t0"].timestamp() + (np.arange(len(f)) + 0.5) * r["dt"] * 60
(out / "rain.json").write_text(json.dumps(dict(times=[iso(x) for x in keep], mm_per_hr=[round(float(v), 2) for v in np.interp(keep, rt, f)])))
big = lambda s: (iso(keep[at(s).argmax()]), round(float(at(s).max()) * E.CFS))
for n in range(0, len(river), 6):
    print(f"  km {km[n]:+.1f}: peak {big(q[:, n])}")
print("largest falls:", [(round(m * E.CFS), round(float(b.z[falls[n][0]] - b.z[falls[n][1]])), round(float(b.km2[falls[n][0]]), 2)) for m, n in F[:8]], "(cfs, drop m, sq km)")

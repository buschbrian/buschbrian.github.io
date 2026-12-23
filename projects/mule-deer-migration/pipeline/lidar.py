# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["laspy[lazrs]","numpy","scipy"]
# ///
"""Ground every meter and trees with heights at each stop, from USGS lidar flown for Kane County in 2019. EPSG:26912.

lidar.py fetch NAME     reads one stop from the public cloud copy with PDAL and writes $MULE_DEER/lidar/NAME.laz
lidar.py ground NAME    writes data/fine-NAME.bin and $MULE_DEER/lidar/NAME.json
lidar.py join           puts the trees, the fine grids and the crossing into data/close.json
"""
import json, os, subprocess, sys
from pathlib import Path
import numpy as np
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates, maximum_filter
OUT = Path(__file__).parent.parent / "data"; RAW = Path(os.environ["MULE_DEER"]) / "lidar"; RAW.mkdir(parents=True, exist_ok=True)
CX, CY = 258_500 + 95_400, 4_190_500 - 63_600; EPT = "https://s3-us-west-2.amazonaws.com/usgs-lidar-public/UT_KaneCo_2019/ept.json"
FINE = 321  # posts, 1 m apart
S = json.load(open(OUT / "scene.json")); C = json.load(open(OUT / "close.json")); STOPS = {s["name"]: s for s in C["stops"] if s["name"] != "crossing"}
STOPS["plateau"]["t"] = 282.8431  # among 37 lidar pines on level ground. The first stop, 370 m up the route, was in a clearing
STOPS["highway"]["t"] = 286.1242  # 24 m further along, so the walk ends in clear view of the deer fence
utm = lambda x, z: np.array([CX + x * 1000, CY - z * 1000])
def at(q, t):
    P = np.array(q["p"]).reshape(-1, 2); u = np.clip((t - q["a"]) / (q["b"] - q["a"]), 0, 1) * (len(P) - 1); i = min(int(u), len(P) - 2); return P[i] + (P[i + 1] - P[i]) * (u - i)

# East New crossing, milepost 40.5. Size: Cramer and Hamlin (2019), 8.5 ft high, 15 ft 7 in wide, 52 ft long. Its place
# comes from the two arcs of lidar returns on the rims of its mouths, read along and across the UDOT road line.
def crossing():
    f = np.array([utm(*p) for p in S["fence"]]); und = utm(*S["under"][2]); f = f[np.argsort(np.hypot(*(f - und).T))[:12]]; f = f[np.argsort(f[:, 0])]
    d = f[-1] - f[0]; d /= np.hypot(*d); n = np.array([-d[1], d[0]]); o = und + n * (-((und - f[0]) @ n))
    return o + d * -1.8 + n * -1.95, d, n, o
def fetch(name):
    s = STOPS[name]; x, y = utm(s["x"], s["z"]); h = s["size"] / 2
    p = subprocess.run(["gdaltransform", "-s_srs", "EPSG:26912", "-t_srs", "EPSG:3857"], input="\n".join(f"{x+a*h} {y+b*h}" for a in (-1, 1) for b in (-1, 1)), text=True, capture_output=True, check=True).stdout.split("\n")
    p = np.array([q.split()[:2] for q in p if q.strip()], float); (a, b), (c, d) = p.min(0), p.max(0)
    job = [dict(type="readers.ept", filename=EPT, bounds=f"([{a},{c}],[{b},{d}])", requests=12), dict(type="filters.reprojection", in_srs="EPSG:3857", out_srs="EPSG:26912"), dict(type="filters.crop", bounds=f"([{x-h},{x+h}],[{y-h},{y+h}])"), dict(type="writers.las", filename=str(RAW / f"{name}.laz"), minor_version=4, dataformat_id=6, scale_x=.001, scale_y=.001, scale_z=.001, offset_x="auto", offset_y="auto", offset_z="auto")]
    subprocess.run(["pdal", "pipeline", "--stdin"], input=json.dumps(job), text=True, check=True)

def ground(name):
    import laspy
    s = STOPS[name]; L = laspy.read(RAW / f"{name}.laz"); x, y, z, c = (np.asarray(v) for v in (L.x, L.y, L.z, L.classification)); e, n = utm(s["x"], s["z"]); N = s["size"]; print(name, len(x), "points", round(len(x) / N**2, 1), "a square metre")
    # one cell a meter, row 0 in the north. Ground is the mean of the ground returns in a cell
    i, j = ((x - e + N / 2)).astype(int).clip(0, N - 1), ((n + N / 2 - y)).astype(int).clip(0, N - 1); g = c == 2; k = j[g] * N + i[g]
    w = np.bincount(k, minlength=N * N).reshape(N, N); G = np.bincount(k, z[g], N * N).reshape(N, N) / np.maximum(w, 1); near = distance_transform_edt(w == 0, return_distances=False, return_indices=True); G = gaussian_filter(G[tuple(near)], .7)
    np.save(RAW / f"{name}-ground.npy", G.astype("float32"))
    post = lambda px, pz: map_coordinates(G, np.array([np.atleast_1d(pz), np.atleast_1d(px)]) + N / 2 - .5, order=1, mode="nearest").squeeze()  # metres from the centre of the stop
    dem = np.fromfile(OUT / f"stop-{name}.bin", "<u2").reshape(s["n"], s["n"]) / 10; v = (np.arange(s["n"]) - (s["n"] - 1) / 2) * 10; off = dem - post(*np.meshgrid(v, v)); print("  10 m grid less lidar: median", np.median(off).round(2), "p5, p95", np.percentile(off, [5, 95]).round(2))
    made = {}
    def fine(label, mx, mz):
        mx, mz = round(mx / 10) * 10, round(mz / 10) * 10; q = np.arange(FINE) - FINE // 2; h = post(*np.meshgrid(q + mx, q + mz)); low = np.floor(h.min()); np.round((h - low) * 100).astype("<u2").tofile(OUT / f"fine-{label}.bin"); made[label] = dict(cx=mx, cz=mz, n=FINE, low=float(low)); print("  fine", label, made[label], "range", np.ptp(h).round(1))
    a, b = (at(S["routes"][C["route"]], s["t"]) - [s["x"], s["z"]]) * 1000; fine(name, a, b)
    if name == "highway":
        m, d, nn, o = crossing(); local = lambda p: [round(float(p[0] - e), 2), round(float(n - p[1]), 2)]; mx, mz = local(m); fine("crossing", mx, mz)
        # the bed of the wash, along and across the road, read from the ground grid
        bed = [local(o + d * u + nn * v) for u, v in ((22, 24), (15, 21.5), (8, 18.5), (2, 14.5), (-1.6, 9), (-1.8, 0), (-2, -12), (-4, -18), (-9, -22.5), (-16, -26), (-24, -29))]
        ends = [float(post(*local(o + d * -1.8 + nn * v))) for v in (11, -15)]; made["arch"] = dict(x=mx, z=mz, ax=round(float(-nn[0]), 4), az=round(float(nn[1]), 4), floor=[round(q, 2) for q in ends], rise=2.59, span=4.75, length=15.85); made["bed"] = bed; print("  arch", made["arch"], "road", post(mx, mz).round(2)); print("  bed heights", [round(float(post(*q)), 1) for q in bed])
    # trees: the highest return in each cell, then tops that stand above everything around them
    pine = name == "plateau"; k = (c != 7) & (c != 18); H = np.zeros(N * N); hh = z - G[j, i]; k &= hh < 45; np.maximum.at(H, (j * N + i)[k], hh[k]); H = H.reshape(N, N); F = gaussian_filter(H, .8)
    r = 2 if not pine else 3; yy, xx = np.nonzero((maximum_filter(F, 2 * r + 1) == F) & (maximum_filter(H, 3) > (3 if pine else 1.4))); top = maximum_filter(H, 3)[yy, xx]
    # crown: how far the canopy stays above a third of the top, over eight directions
    R = np.zeros(len(xx)); live = np.ones((8, len(xx)), bool)
    for step in np.arange(.5, 5.1, .5):
        for q in range(8): live[q] &= map_coordinates(F, [yy + step * np.sin(q * np.pi / 4), xx + step * np.cos(q * np.pi / 4)], order=1, mode="nearest") > F[yy, xx] * .35; R += live[q] * .5 / 8
    R = np.clip(R + .4, .7, 5); tx, tz = xx + .5 - N / 2, yy + .5 - N / 2; o_ = np.argsort(np.hypot(tx - a, tz - b)); T = np.stack([tx, tz, R, top], 1)
    np.save(RAW / f"{name}-trees.npy", T)
    # every tree near the walk, then the tallest of the rest
    d_ = np.hypot(tx - a, tz - b); close = np.nonzero(d_ < 350)[0]; rest = np.nonzero(d_ >= 350)[0]; keep = np.concatenate([close[np.argsort(d_[close])][:3500], rest[np.argsort(-top[rest])][:max(0, 5200 - min(3500, len(close)))]]); keep = keep[np.argsort(d_[keep])]
    print("  trees", len(xx), "kept", len(keep), "within 150 m", int((d_ < 150).sum()), "height p10 p50 p90", np.percentile(top, [10, 50, 90]).round(1), "crown p50", np.median(R).round(1)); made["trees"] = np.round(T[keep], 1).ravel().tolist(); json.dump(made, open(RAW / f"{name}.json", "w"))

def join():
    C["stops"] = [s for s in C["stops"] if s["name"] != "crossing"]
    for s in C["stops"]: m = json.load(open(RAW / f"{s['name']}.json")); s["trees"] = m["trees"]; s["fine"] = m[s["name"]]
    s = C["stops"][-1]; C["stops"].append(dict(name="crossing", like="highway", t=s["t"], fine=m["crossing"], arch=m["arch"], bed=m["bed"])); json.dump(C, open(OUT / "close.json", "w"), separators=(",", ":")); print({s["name"]: len(s.get("trees", [])) // 4 for s in C["stops"]}, round((OUT / "close.json").stat().st_size / 1e6, 2), "MB")
{"fetch": lambda: fetch(sys.argv[2]), "ground": lambda: ground(sys.argv[2]), "join": join}[sys.argv[1]]()

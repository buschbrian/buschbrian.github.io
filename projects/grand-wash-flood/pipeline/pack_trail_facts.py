# A small table of what the 1 m trail model gives at named places and on Highway 24. Writes web/data/trail_facts.json.
# pack_trail_facts.py tag [other_tag ...]   the first run is the one the page shows. The others are kept as "tests", with fewer numbers
from paths import W, O
import numpy as np, json, sys
from scipy.spatial import cKDTree

J = json.load(open(O + "trail.json"))
line, road = np.array(J["line"])[:, :2], np.array(J["road"])[:, :2]
walked = np.r_[0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
near = lambda x, y: float(walked[np.argmin(np.hypot(line[:, 0] - x, line[:, 1] - y))])
on = lambda s: [float(np.interp(s, walked, line[:, k])) for k in (0, 1)]
clock = lambda m: "%d:%02d" % (int(m) // 60 - 12 * (int(m) >= 780), int(m) % 60)
EVERY5 = np.arange(720, 861, 5)
# x, y, how far to look for the lowest ground, in meters. 0 takes the place itself
PLACES = [
    ("upper", "Road at the upper trailhead, by the trucks", -965.4, -641.0, 0),
    ("narrowsIn", "Narrows, upper end", *on(1845), 8),
    ("tight", "Narrows, tightest part", *on(2048), 8),
    ("narrowsOut", "Narrows, lower end", *on(2460), 8),
    ("wash", "Wash above Highway 24", *on(3645), 12),
    ("crown", "Highway 24 over the culverts", 1159.5, 922.5, 0),
    ("river", "Fremont River where the wash comes in", 1172.0, 932.0, 0),
]


def inside(P, x, y):
    P, c = np.array(P)[:, :2], np.zeros(x.shape, bool)
    for (x0, y0), (x1, y1) in zip(P, np.roll(P, -1, 0)):
        with np.errstate(divide="ignore", invalid="ignore"):
            c ^= ((y0 > y) != (y1 > y)) & (x < (x1 - x0) * (y - y0) / (y1 - y0) + x0)
    return c


def read(tag):
    d = np.load(W + f"work/nest_trail_{tag}.npz")
    z, t, h, u, v, cells = d["z"], d["t"], d["h"], d["u"], d["v"], d["cells"]
    X0, Y1, nx = int(d["x0"]) - 482000, int(d["y1"]) - 4235800, z.shape[1]
    row = np.full(z.size, -1)
    row[cells] = np.arange(len(cells))
    cx, cy = cells % nx + X0 + 0.5, Y1 - cells // nx - 0.5

    def series(k):
        return h[:, k].astype("f8"), np.hypot(u[:, k].astype("f8"), v[:, k].astype("f8"))

    def tell(a, s, g, x, y):
        wet = a > 0.08
        p = int(a.argmax())
        return dict(
            x=round(x, 1), y=round(y, 1), e=round(x + 482000, 1), n=round(y + 4235800, 1), ground=round(g, 2), walked=round(near(x, y)),
            arrives=None if not wet.any() else "before the flood" if wet[0] else clock(t[np.argmax(wet)]),
            minute=None if not wet.any() or wet[0] else float(t[np.argmax(wet)]),
            depth=[round(float(q), 2) for q in np.interp(EVERY5, t, a)],
            peak=round(float(a.max()), 2), peakAt=clock(t[p]) if a.max() > 0.02 else None, speed=round(float(np.where(a > 0.1, s, 0).max()), 1),
        )

    out = []
    for key, name, x, y, r in PLACES:
        if r:
            i, j = np.mgrid[int(Y1 - y) - r : int(Y1 - y) + r + 1, int(x - X0) - r : int(x - X0) + r + 1]
            k = np.argmin(z[i, j])
            y, x = float(Y1 - i.flat[k] - 0.5), float(j.flat[k] + X0 + 0.5)
        at = int(np.floor(Y1 - y)) * nx + int(np.floor(x - X0))
        a, s = series(row[at]) if row[at] >= 0 else (t * 0, t * 0)
        out.append(dict(id=key, name=name, **tell(a, s, float(z.flat[at]), x, y)))
    for key, name, n in (("lotSE", "Lower parking, southeast of the wash", 0), ("lotNW", "Lower parking, northwest of the wash", 1)):
        P = np.array(J["parking"][n])
        yy, xx = np.mgrid[int(P[:, 1].min()) : int(P[:, 1].max()) + 1, int(P[:, 0].min()) : int(P[:, 0].max()) + 1] + 0.5
        k = inside(P, xx, yy)
        q = ((Y1 - yy[k]).astype(int) * nx + (xx[k] - X0).astype(int))
        hh = np.array([h[:, row[c]] if row[c] >= 0 else t * 0 for c in q]).astype("f8")
        b = int(hh.max(1).argmax())  # the cell with the deepest water
        a, s = series(row[q[b]]) if row[q[b]] >= 0 else (t * 0, t * 0)
        wet = (hh > 0.1).mean(0)
        out.append(dict(id=key, name=name, **tell(a, s, float(z.flat[q[b]]), float(xx[k][b]), float(yy[k][b])), area=int(k.sum()), wetShare=[round(float(f), 2) for f in np.interp(EVERY5, t, wet)], wetMost=round(float(wet.max()), 2)))
    # the highway: water within 3.5 m of the center line, about the width of the two lanes
    dist, k = cKDTree(road).query(np.c_[cx, cy])
    lane = np.flatnonzero((dist < 3.5) & (np.hypot(cx - 1160, cy - 922) < 750))
    along = np.r_[0, np.cumsum(np.hypot(*np.diff(road, axis=0).T))]
    bin_ = (along[k[lane]] // 4).astype(int)
    ids = np.unique(bin_)
    deep = np.array([h[:, lane[bin_ == i]].max(1) for i in ids]).astype("f8")  # the deepest lane cell in each 4 m of road
    mid = np.array([[cx[lane[bin_ == i]].mean(), cy[lane[bin_ == i]].mean()] for i in ids])
    R = {}
    for lim in (0.1, 0.3, 0.6):
        n = (deep > lim).sum(0) * 4
        w = n > 0
        R["over%.1f" % lim] = dict(
            first=clock(t[np.argmax(w)]) if w.any() else None, last=clock(t[len(t) - 1 - np.argmax(w[::-1])]) if w.any() else None, minutes=round(float(w.sum() * 0.5), 1),
            stillAtEnd=bool(w[-1]), longest=int(n.max()), longestAt=clock(t[n.argmax()]) if w.any() else None, every5=[int(round(q)) for q in np.interp(EVERY5, t, n)],
        )
    top = int(deep.max(1).argmax())
    c = lane[bin_ == ids[top]][h[:, lane[bin_ == ids[top]]].max(0).argmax()]
    a, s = series(c)
    R["deepest"] = tell(a, s, float(z.flat[cells[c]]), float(cx[c]), float(cy[c]))
    lab = np.load(W + "work/trail_zone.npz")["lab"].astype(int).ravel()
    ex, ey = d["ex"], d["ey"]
    hx, hy = np.gradient(road[:, 0]), np.gradient(road[:, 1])

    def riverside(p):
        """True for ground on the river's side of the highway, within 750 m of the crossing."""
        x, y = p % nx + X0 + 0.5, Y1 - p // nx - 0.5
        k = cKDTree(road).query(np.c_[x, y])[1]
        return hx[k] * (y - road[k, 1]) - hy[k] * (x - road[k, 0]) > 0

    away = lambda p: np.hypot(p % nx + X0 - 1160, Y1 - p // nx - 922) < 750

    def over(side):
        """Water that crosses from the wash's side onto the road, or off it to the river, net."""
        v = 0
        for a, b, s in ((ex, ex + 1, d["sx"]), (ey, ey + nx, d["sy"])):
            for p, q, way in ((a, b, 1), (b, a, -1)):  # q is the road, p the ground beside it
                k = np.flatnonzero((lab[q] == 121) & (lab[p] != 121))
                k = k[away(p[k]) & (riverside(p[k]) == side)]
                v = v + way * s[:, k].sum(1)
        return -v if side else v
    def passed(A, B):
        v = 0
        for p, q, s in ((lab[ex], lab[ex + 1], d["sx"]), (lab[ey], lab[ey + nx], d["sy"])):
            v = v + s[:, A(p) & B(q)].sum(1) - s[:, A(q) & B(p)].sum(1)
        return v
    rate = lambda c: np.interp(EVERY5, t, np.convolve(np.gradient(c, t * 60), np.ones(5) / 5, "same"))
    onto, off = over(False), over(True)
    comes = passed(lambda p: (p >= 0) & (p < 44), lambda p: p >= 44)
    pipe = d["pipe"].sum(1)
    # the account for the ground from the last 100 m cut above the road to the river's edge of the road:
    # what arrives = what the boxes take + what crosses the road + what is stored there + a remainder
    here = ((lab[cells] >= 44) & away(cells)) & ((lab[cells] == 121) | ~riverside(cells))
    held = h[:, here].astype("f8").sum(1)
    left = comes - pipe - off - held
    close = dict(at=EVERY5[4::2].tolist(), **{k: np.interp(EVERY5[4::2], t, v).round().astype(int).tolist() for k, v in (("arrives", comes), ("boxes", pipe), ("overRoad", off), ("stored", held), ("remainder", left))})
    Q = dict(
        arrives=[round(float(q), 1) for q in rate(comes)], pipes=[round(float(q), 1) for q in rate(pipe)],
        total=round(float(comes[-1])), throughPipes=round(float(pipe[-1])), overRoad=[round(float(q), 1) for q in rate(off)], ontoRoad=round(float(onto[-1])), offRoad=round(float(off[-1])), peak=round(float(rate(comes).max()), 1), account=close,
    )
    print("==", tag, "culvert", d["culvert"], "averaging", d["avg"])
    for p in out:
        print("%-44s ground %6.2f arrives %-16s peak %.2f m at %s, %.1f m/s %s" % (p["name"], p["ground"], p["arrives"], p["peak"], p["peakAt"], p["speed"], "wet share %.2f" % p["wetMost"] if "wetMost" in p else ""))
    print({k: v if k == "deepest" else {a: b for a, b in v.items() if a != "every5"} for k, v in R.items()})
    print({k: v for k, v in Q.items() if k != "account"})
    print("account, m3: minute, arrives, boxes, over the road, stored, remainder")
    for a in zip(*close.values()):
        print("  %s %8d %8d %8d %6d %6d" % (clock(a[0]), *a[1:]))
    return dict(run=tag, culvertOpen=float(d["culvert"]), averaging=float(d["avg"]), river=float(d["river"]), places=out, road=R, flow=Q)


if __name__ == "__main__":
    first, *rest = [read(t) for t in sys.argv[1:]]
    slim = [dict(run=r["run"], culvertOpen=r["culvertOpen"], averaging=r["averaging"], places=[{k: p[k] for k in ("id", "arrives", "peak", "peakAt", "speed")} | ({"wetMost": p["wetMost"]} if "wetMost" in p else {}) for p in r["places"]], road={k: {a: b for a, b in v.items() if a not in ("every5", "depth")} for k, v in r["road"].items()}, flow={k: v for k, v in r["flow"].items() if not isinstance(v, (list, dict))}) for r in rest]
    note = "All modelled, not measured. Heights are meters above 1600 m, depths meters, speeds meters a second, flows cubic meters a second. Lists run every 5 minutes from 12:00 to 2:20 p.m."
    raw = json.dumps(dict(note=note, times=EVERY5.tolist(), **first, tests=slim), separators=(",", ":"))
    open(O + "trail_facts.json", "w").write(raw)
    print("bytes", len(raw))

# Where storm water runs off the slickrock in the trailhead and canyon scenes. Reads only the page data, so it runs without
# the lidar tiles: python pack_runoff.py. Rain is routed down the height grids. Where 500 square meters or more drain
# over a drop, the line is followed down the drawn terrain: it slides on slopes and falls free where the rock drops away
# faster than the water does. The places come from the lidar; the flow and how it looks are drawn in, not measured.
import gzip, heapq, json, sys
import numpy as np
from paths import O

LEAST = 500  # square meters upstream of a drop
STEP = 0.25  # meters, for the surface along each line
UNIT = 0.02  # meters, for the packed numbers
G = 9.81
N8 = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
# the Bear Canyon stream and fall that waterfall.js draws: other lines stop where they meet it
BEAR = [(271.5, 55), (267, 60.5), (264.5, 65), (261, 69), (257, 72), (254.6, 76), (253.6, 80), (252.6, 84), (251.8, 88), (250.5, 94.9), (246.5, 99.5)]
# at high flow some of it spills over the low notch beside that lip; how much is a guess, given here as an area
NOTCH = [(251.6, 83.5), (249, 85.5), (246.8, 87.6), (246, 89.4), (245.4, 90.6), (243, 93.8), (240.6, 97)]
SPILL = 12000
meta = json.load(open(O + "meta.json"))


def route(z):
    """Fill the pits, then send each cell to its steepest neighbor."""
    ny, nx = z.shape
    to = np.full(ny * nx, -1)
    seen = np.zeros(ny * nx, bool)
    seen.reshape(ny, nx)[[0, -1]] = seen.reshape(ny, nx)[:, [0, -1]] = True
    full = z.ravel().copy()
    heap = [(full[k], k) for k in np.where(seen)[0]]
    heapq.heapify(heap)
    while heap:
        e, k = heapq.heappop(heap)
        full[k] = e
        j, i = divmod(k, nx)
        for a, b in N8:
            if 0 <= j + a < ny and 0 <= i + b < nx and not seen[q := (j + a) * nx + i + b]:
                seen[q], to[q] = True, k
                heapq.heappush(heap, (max(full[q], e + 1e-5), q))
    full = full.reshape(ny, nx)
    wide = np.pad(full, 1, constant_values=1e9)
    best = np.zeros(ny * nx)
    here = np.arange(ny * nx)
    for a, b in N8:
        s = ((full - wide[1 + a : 1 + a + ny, 1 + b : 1 + b + nx]) / np.hypot(a, b)).ravel()
        m = (s > best) & (to >= 0)
        best[m], to[m] = s[m], (here + a * nx + b)[m]
    return to


def gather(to, own):
    area = own.ravel().astype(float)
    left = np.bincount(to[to >= 0], minlength=len(to))
    ready = list(np.where(left == 0)[0])
    while ready:
        k = ready.pop()
        r = to[k]
        if r >= 0:
            area[r] += area[k]
            left[r] -= 1
            if left[r] == 0:
                ready.append(r)
    return area


def mesh_top(near):
    """The highest drawn rock in 0.25 m cells near the lines, from the trailhead mesh."""
    m = meta["lot"]["mesh"]
    n, nf, box = m["nv"], m["nf"], m["box"]
    b = gzip.open(O + "lot_mesh.bin.gz").read()
    q = np.frombuffer(b, np.uint16, n * 3).reshape(3, n) / 65535
    p = np.stack([box[2 * i] + q[i] * (box[2 * i + 1] - box[2 * i]) for i in range(3)], 1)
    tri = p[np.cumsum(np.frombuffer(b, np.int32, nf * 3, offset=-(-n * 10 // 4) * 4), dtype=np.int64).reshape(-1, 3)]
    c = tri.mean(1)
    tri = tri[near(c[:, 0], c[:, 1])]
    x0, x1, y0, y1 = meta["lot"]["plan"]
    top = np.full((int((y1 - y0) / STEP), int((x1 - x0) / STEP)), -1e9)
    size = np.maximum(np.ptp(tri[:, :, 0], 1), np.ptp(tri[:, :, 1], 1))
    for lo, hi in [(0, 0.5), (0.5, 1), (1, 2), (2, 4), (4, 8), (8, 99)]:
        t = tri[(size >= lo) & (size < hi)]
        k = int(np.ceil(min(hi, 24) / 0.18))
        u, v = np.mgrid[0 : k + 1, 0 : k + 1]
        w = np.stack([u, v, k - u - v], -1)[u + v <= k] / k
        for part in np.array_split(t, max(1, len(t) * len(w) // 4_000_000)):
            s = np.einsum("kj,njd->nkd", w, part).reshape(-1, 3)
            i, j = ((s[:, 0] - x0) / STEP).astype(int), ((y1 - s[:, 1]) / STEP).astype(int)
            ok = (i >= 0) & (j >= 0) & (i < top.shape[1]) & (j < top.shape[0])
            np.maximum.at(top, (j[ok], i[ok]), s[ok, 2])
    return top


def lines(z, cell, area, to, stop):
    """Lines from above each drop down to the flood, biggest first."""
    h, nx = z.ravel(), z.shape[1]
    up = {}
    for k in np.where((to >= 0) & (area > 120))[0]:
        if to[k] not in up or area[k] > area[up[to[k]]]:
            up[to[k]] = k
    span = round(6 / cell)
    heads = []
    for k in np.where((area > LEAST) & ~stop)[0]:
        q, drop2 = k, 0
        for i in range(span):
            if to[q] < 0:
                break
            q = to[q]
            if i == round(2 / cell) - 1:
                drop2 = h[k] - h[q]
        if h[k] - h[q] > 7 and drop2 > 2.2:
            heads.append(k)
    used = np.zeros(len(h), bool)
    out = []
    for k in sorted(heads, key=lambda k: (-area[k], h[k])):
        if used[k]:
            continue
        while k in up and not used[up[k]] and area[up[k]] > 0.97 * area[k]:  # to the top of this drop
            k = up[k]
        line, big, first = [k], area[k], k
        while first in up and len(line) < 34 / cell and area[up[first]] > max(200, 0.25 * big) and not used[up[first]]:
            first = up[first]
            line.insert(0, first)
        k = line[-1]
        while to[k] >= 0 and not stop[k] and not used[k]:
            k = to[k]
            line.append(k)
        used[line] = True
        # keep the last few steps where it joins, and drop a line that is only a short stub
        if len(line) * cell > 8:
            out.append((np.array(line), 2 * big))  # past the drop, the line keeps its own size
    return out


def smooth(p, n):
    for _ in range(n):
        p = np.concatenate([p[:1], (p[:-2] + 2 * p[1:-1] + p[2:]) / 4, p[-1:]])
    return p


def follow(p, area, top_at, cell):
    """Slide and drop water down one line. Rows: left, middle and right points, seconds, speed, on rock, area."""
    p = smooth(p, 10 if cell < 1 else 2)
    leg = np.hypot(*np.diff(p, axis=0).T)
    p, area = p[np.r_[True, leg > 1e-6]], area[np.r_[True, leg > 1e-6]]
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    S = np.arange(0, s[-1], STEP)
    if len(S) < 12:
        return []
    P = np.stack([np.interp(S, s, p[:, i]) for i in (0, 1)], 1)
    A = np.maximum.accumulate(np.interp(S, s, area))
    T = np.gradient(smooth(P, 12), axis=0)
    T /= np.hypot(*T.T)[:, None] + 1e-9
    side = np.stack([-T[:, 1], T[:, 0]], 1)
    half = np.minimum(0.7 * (A / 1000) ** 0.36, 4.5)  # the water and a wet margin beside it
    zt = np.stack([top_at(P + side * (e * half)[:, None]) for e in (-1, 0, 1)], 1)
    bad = zt[:, 1] < -1e8
    if bad.all():
        return []
    for c in range(3):
        g = zt[:, c] > -1e8
        zt[:, c] = np.interp(S, S[g], zt[g, c]) if g.any() else zt[:, 1]
    mid = zt[:, 1].copy()
    # small rises on the line are the grid's, not the stream's
    bedline = np.minimum.accumulate(mid)
    rows, x, z, t, vx, vz, free, far, fell = [], 0.0, mid[0], 0.0, 1.0, 0.0, False, 9.0, 0.0
    dt = 0.01
    at = lambda q, x: np.interp(x, S, q)
    end = S[-1] - STEP
    while (x < end or free) and t < 400:  # water in the air at the end of a line still falls to the ground
        i = min(int(x / STEP), len(S) - 1)
        if free:
            vz -= G * dt
            x = min(x + vx * dt, end)
            z += vz * dt
            if z <= at(bedline, x):
                hit, z, free = -vz, at(bedline, x), False
                tilt = max((at(bedline, x - 0.25) - at(bedline, x + 0.5)) / 0.75, 0.0)
                fell = hit if tilt < 2 else 0.0  # a glancing touch keeps its speed
                vx = min(max(vx, hit * tilt / (1 + tilt * tilt)), 6.0)
        else:
            fell = 0.0
            tilt = max((at(bedline, x - 0.25) - at(bedline, x + 0.5)) / 0.75, 0.0)
            v = min(0.9 + 3.6 * np.sqrt(tilt), 6.5) / np.hypot(1, tilt)
            vx += (v - vx) * min(1, dt * 5)
            big = min(1, np.sqrt(A[i] / 60000))
            leave = min(vx, 0.35 + 1.5 * big)
            ahead = at(bedline, x + leave * 0.3)
            if z - ahead > 0.5 * G * 0.09 + 0.25 and tilt > 1.3:  # the rock falls away faster than the water
                free, vx, vz = True, leave, 0.0
                continue
            x += vx * dt
            new = at(bedline, x)
            vz, z = (new - z) / dt, new
        t += dt
        far += np.hypot(vx, vz) * dt
        if far < (0.8 if free or tilt > 0.6 else 1.4) and fell < 3 and (x < end or free):
            continue
        far = 0.0
        i = min(int(x / STEP), len(S) - 1)
        c = np.array([np.interp(x, S, P[:, 0]), np.interp(x, S, P[:, 1])])
        row = []
        for e, k in ((-1, 0), (0, 1), (1, 2)):  # move the edges out or in until they are on the rock too
            q, prof = 0.0, zt[:, k]
            zz = z
            if k != 1:
                if tilt > 0.6 or free:
                    for q in np.arange(-0.75, 1.6, 0.125):
                        if at(prof, min(x + q, S[-1])) <= z + 0.05:
                            break
                    q = max(q, 0.0) if free else q
                else:
                    zz = min(max(at(prof, x), z), z + 0.12)
            row += [*(c + side[i] * e * half[i] + T[i] * q), zz]
        rows.append([*row, t, np.hypot(vx, vz), 0.0 if free else 1.0, A[i], fell if fell >= 3 else 0.0])
    return rows


def one_fall(r):
    """One unbroken arc from the lip to the foot, just fast enough to clear every ledge. For the side fall, which has the speed to do it."""
    c = r[:, 3:6]
    ds, dz = np.hypot(*np.diff(c[:, :2], axis=0).T), -np.diff(c[:, 2])
    steep = np.where(dz > 0.9 * ds)[0]
    a, b = steep[0], steep[-1] + 1
    way = (c[b, :2] - c[a, :2]) / np.hypot(*(c[b, :2] - c[a, :2]))
    d, down = (c[a : b + 1, :2] - c[a, :2]) @ way, np.maximum(c[a, 2] - c[a : b + 1, 2], 0)
    v0 = r[a, 10] * 0.6
    t = (np.sqrt(v0**2 + 2 * G * down) - v0) / G
    vx = (d[1:] / t[1:]).max()
    mid = c[a : b + 1] + np.column_stack([np.outer(vx * t - d, way), 0 * t])
    for e in (0, 6):  # both edges keep level with the middle
        r[a : b + 1, e : e + 3] = mid + np.linspace(r[a, e : e + 3] - c[a], r[b, e : e + 3] - c[b], len(t))
    r[a : b + 1, 3:6] = mid
    late = r[a, 9] + t[-1] - r[b, 9]
    r[a : b + 1, 9] = r[a, 9] + t
    r[b + 1 :, 9] += late
    r[a + 1 : b + 1, 10] = np.hypot(vx, v0 + G * t[1:])
    r[a + 1 : b, 11] = 0
    r[a : b + 1, 13] = 0
    r[b, 11], r[b, 13] = 1, down[-1]
    return r


def inflow(z, cell, x0, y1, f, s, fx0, fy1):
    """The area of each cell, plus what drains in from beyond the grid on the wide, coarse heights."""
    to = route(f)
    wide = gather(to, np.full(f.shape, s**2))
    X, Y = (g.ravel() for g in np.meshgrid(fx0 + np.arange(f.shape[1]) * s, fy1 - np.arange(f.shape[0]) * s))
    ny, nx = z.shape
    inn = (X > x0 + 2) & (X < x0 + nx * cell - 2) & (Y < y1 - 2) & (Y > y1 - ny * cell + 2)
    own = np.full(z.shape, float(cell**2))
    r = round(6 / cell)
    for k in np.where((to >= 0) & ~inn & inn[to] & (wide > 500))[0]:
        i, j = int((X[to[k]] - x0) / cell), int((y1 - Y[to[k]]) / cell)
        a, b = max(j - r, 0), max(i - r, 0)
        w = z[a : j + r + 1, b : i + r + 1]
        q = np.unravel_index(w.argmin(), w.shape)
        own[a + q[0], b + q[1]] += wide[k]
    return own


def pack(name, z, cell, x0, y1, area_in, stop, top_at, extra=()):
    to = route(z)
    area = gather(to, area_in)
    found = lines(z, cell, area, to, stop.ravel())
    nx = z.shape[1]
    paths, data = [], []
    top = top_at(found)
    todo = [
        (np.stack([x0 + (k % nx + 0.5) * cell, y1 - (k // nx + 0.5) * cell], 1), np.minimum(area[k], most))
        for k, most in found
    ]
    for i, (p, big) in enumerate([*todo, *extra]):
        r = np.array(follow(p, big, top, cell))
        if len(r) < 6:
            continue
        if i >= len(todo):
            r = one_fall(r)
        drop = 0.0
        run = r[0, 5]
        for a in r:
            run = a[5] if a[11] else run
            drop = max(drop, run - a[5])
        if drop < 4:
            continue
        paths.append({"n": len(r), "area": round(float(r[-1, 12])), "fall": round(float(drop), 1)})
        data.append(r)
    v = np.concatenate(data)
    low = v[:, :9].min(0).reshape(3, 3).min(0)
    q = np.column_stack(
        [((v[:, i] - low[i % 3]) / UNIT).round() for i in range(9)]
        + [(v[:, 9] * 50).round(), (v[:, 10] * 100).round(), v[:, 11], (v[:, 12] ** 0.5 * 20).round(), (v[:, 13] * 100).round()]
    ).astype(int)
    q[1:] -= q[:-1].copy()
    out = {"unit": UNIT, "low": [round(float(a), 3) for a in low], "paths": paths, "cols": [c.tolist() for c in q.T]}
    raw = json.dumps(out, separators=(",", ":")).encode()
    open(O + name, "wb").write(gzip.compress(raw, 9, mtime=0))
    print(name, len(paths), "lines", len(v), "rows", len(gzip.compress(raw, 9)) // 1024, "KB")
    for a in paths[:12]:
        print("  ", a)


def trailhead():
    L = meta["lot"]
    x0, x1, y0, y1 = L["plan"]
    nx, ny = x1 - x0, y1 - y0
    b = gzip.open(O + "lot_z.bin.gz").read()
    a = np.frombuffer(b, np.int32, ny)[:, None]
    z = np.concatenate([a, a + np.cumsum(np.frombuffer(b, np.int16, offset=ny * 4).reshape(ny, nx - 1), 1)], 1) / 100
    F = L["far"]
    f = np.fromfile(O + "lotfar_z.bin", np.float32).reshape(F["ny"], F["nx"]).astype(float)
    own = inflow(z, 1, x0, y1, f, F["s"], F["x0"], F["y1"])
    # the flood at its highest
    W = L["water"]
    n = W["nx"] * W["ny"]
    b = gzip.open(O + "lot_water.bin.gz").read()
    wd = np.cumsum(np.frombuffer(b, np.uint8, n * 3 * W["n"]).reshape(W["n"], 3, n), 0, dtype=np.uint8)
    bed = np.frombuffer(b, np.float32, n, offset=n * 3 * W["n"])
    near = np.frombuffer(b, np.uint8, n, offset=n * 3 * W["n"] + n * 4)
    r = np.s_[y1 - W["y1"] : y1 - W["y1"] + W["ny"], W["x0"] - x0 : W["x0"] - x0 + W["nx"]]
    stop = np.zeros(z.shape, bool)
    stop[r] = (near > 0).reshape(W["ny"], -1) & ((bed - 1 + wd[:, 0].max(0) / 50).reshape(W["ny"], -1) - z[r] > 0.08)
    for (ax, ay), (bx, by) in zip(BEAR, BEAR[1:]):
        for t in np.linspace(0, 1, 9):
            i, j = int(ax + (bx - ax) * t - x0), int(y1 - ay - (by - ay) * t)
            stop[j - 3 : j + 4, i - 3 : i + 4] = True
    tops = []

    def top_at(found):
        if not tops:
            mark = np.zeros(z.shape, bool)
            for line, _ in found:
                mark.ravel()[line] = True
            for x, y in NOTCH:
                mark[int(y1 - y), int(x - x0)] = True
            for _ in range(5):
                m = mark.copy()
                m[1:] |= mark[:-1]
                m[:-1] |= mark[1:]
                m[:, 1:] |= mark[:, :-1]
                m[:, :-1] |= mark[:, 1:]
                mark = m
            near = lambda x, y: mark[np.clip((y1 - y).astype(int), 0, ny - 1), np.clip((x - x0).astype(int), 0, nx - 1)]
            tops.append(mesh_top(near))
        top = tops[0]
        return lambda p: top[
            np.clip(((y1 - p[:, 1]) / STEP).astype(int), 0, top.shape[0] - 1),
            np.clip(((p[:, 0] - x0) / STEP).astype(int), 0, top.shape[1] - 1),
        ]

    pack("lot_runoff.json.gz", z, 1, x0, y1, own, stop, top_at, [(np.array(NOTCH, float), np.full(len(NOTCH), SPILL))])


def canyon():
    N, F, W = meta["near"], meta["far"], meta["water"]
    c, nx, ny = N["s"], N["nx"], N["ny"]
    z = np.fromfile(O + "near_z.bin", np.uint16).reshape(ny, nx)[::-1] / 100
    x0, y1 = N["x0"] - c / 2, N["y0"] + (ny - 0.5) * c
    f = np.fromfile(O + "far_z.bin", np.float32).reshape(F["ny"], F["nx"]).astype(float)
    own = inflow(z, c, x0, y1, f, F["s"], F["x0"] + F["s"] / 2, F["y1"] - F["s"] / 2)
    high = np.fromfile(O + "level.bin", np.uint16).reshape(-1, W["ny"], W["nx"]).max(0) / 100
    X, Y = np.meshgrid(x0 + (np.arange(nx) + 0.5) * c, y1 - (np.arange(ny) + 0.5) * c)
    i, j = ((X - W["x0"]) / W["s"]).astype(int), ((W["y1"] - Y) / W["s"]).astype(int)
    ok = (i >= 0) & (j >= 0) & (i < W["nx"]) & (j < W["ny"])
    stop = ok & (high[np.clip(j, 0, W["ny"] - 1), np.clip(i, 0, W["nx"] - 1)] - z > 0.05)

    def top_at(*_):
        def at(p):
            u = np.clip((p[:, 0] - x0) / c - 0.5, 0, nx - 1.001)
            v = np.clip((y1 - p[:, 1]) / c - 0.5, 0, ny - 1.001)
            i, j = u.astype(int), v.astype(int)
            a, b = u - i, v - j
            return (z[j, i] * (1 - a) + z[j, i + 1] * a) * (1 - b) + (z[j + 1, i] * (1 - a) + z[j + 1, i + 1] * a) * b

        return at

    pack("near_runoff.json.gz", z, c, x0, y1, own, stop, top_at)


trailhead()
canyon()

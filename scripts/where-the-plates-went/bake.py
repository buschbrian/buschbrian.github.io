"""Bake the Muller et al. (2022) plate model into one compact file for the globe.

Everything is stored in the model's mantle reference frame, as unit vectors with z to
the north. Continents keep present-day positions; the page turns them by plate.

  bake.py <model folder> <output .bin>        about 7 minutes

Model: Muller_etal_2022_SE_v1.2.4.zip from https://zenodo.org/records/13636799 (CC BY 4.0), unpacked.
Needs: pygplates 1.1, numpy, shapely, mapbox_earcut. check.py also needs scipy and netCDF4.
"""
import collections, json, math, sys, zlib
import numpy as np
import pygplates as pg
import mapbox_earcut as earcut
from shapely.geometry import Polygon
from shapely.validation import make_valid

MODEL, OUT = sys.argv[1], sys.argv[2]
START, SHOW, STEP = 430, 250, 2          # spin-up start, oldest time shown, rotation and slab step (Myr)
FLOOR_STEP = 4                           # seafloor strips
KM = 6371.0
ROT = MODEL + "/optimisation/1000_0_rotfile_Merdith_etal_opt.rot"
TOPO = ["1000-410-Convergence", "1000-410-Divergence", "1000-410-Topologies", "1000-410-Transforms",
        "410-250_plate_bounds", "250-0_plate_bounds", "TopologyBuildingBlocks"]
rot = pg.RotationModel(ROT)
features = [f for n in TOPO for f in pg.FeatureCollection(f"{MODEL}/Topologies/{n}.gpml")]
times = list(range(0, START + 1, STEP))

# ---------------------------------------------------------------- rotations
plates, tables = {}, []
def quat(pid, t):
    pole, a = rot.get_rotation(float(t), pid).get_euler_pole_and_angle()
    s = math.sin(a / 2)
    x, y, z = pole.to_xyz()
    return [x * s, y * s, z * s, math.cos(a / 2)]
def plate(pid):
    if pid not in plates:
        q = np.array([quat(pid, t) for t in times])
        for i in range(1, len(q)):
            if q[i] @ q[i - 1] < 0: q[i] *= -1
        plates[pid] = len(tables)
        tables.append(q)
    return plates[pid]
def qmul(a, b):
    ax, ay, az, aw = np.moveaxis(a, -1, 0); bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([aw*bx+ax*bw+ay*bz-az*by, aw*by-ax*bz+ay*bw+az*bx, aw*bz+ax*by-ay*bx+az*bw, aw*bw-ax*bx-ay*by-az*bz], -1)
def turn(q, v):
    u = 2 * np.cross(q[..., :3], v)
    return v + q[..., 3:4] * u + np.cross(q[..., :3], u)
CONJ = np.array([-1, -1, -1, 1.0])
def stage(idx, t0, t1):
    """Rotation that carries a point on a plate from time t0 to time t1."""
    q = np.stack(tables)[idx] if np.ndim(idx) else tables[idx]
    return qmul(q[..., t1 // STEP, :], q[..., t0 // STEP, :] * CONJ)
unit = lambda v: v / np.linalg.norm(v, axis=-1, keepdims=True)

def pieces(xyz, degrees):
    """Points at an even spacing along a line."""
    seg = np.arccos(np.clip((xyz[1:] * xyz[:-1]).sum(1), -1, 1))
    xyz = xyz[np.r_[True, seg > 1e-7]]; seg = seg[seg > 1e-7]
    if not len(seg): return None
    at = np.r_[0, np.cumsum(seg)]
    n = max(1, round(at[-1] / math.radians(degrees)))
    want = np.linspace(0, at[-1], n + 1)
    return unit(np.stack([np.interp(want, at, xyz[:, k]) for k in range(3)], 1))
def lefts(p):
    d = np.empty_like(p); d[1:-1] = p[2:] - p[:-2]; d[0] = p[1] - p[0]; d[-1] = p[-1] - p[-2]
    return unit(np.cross(p, d))

KIND = dict(MidOceanRidge=0, ContinentalRift=1, Transform=2, FractureZone=2, Fault=2, SubductionZone=3)
pid_of = lambda topo: topo.get_feature().get_reconstruction_plate_id()

# ---------------------------------------------------------------- continents
def finder(corner):
    """A test for whether a point lies on any of these triangles."""
    mid = unit(corner.mean(1)); order = np.argsort(mid[:, 2]); z = mid[order, 2]
    def covered(p):
        k = order[np.searchsorted(z, p[2] - 0.045):np.searchsorted(z, p[2] + 0.045)]
        k = k[mid[k] @ p > math.cos(0.045)]; c = corner[k]
        s = np.stack([np.cross(c[:, i], c[:, (i + 1) % 3]) @ p for i in range(3)], 1)
        return ((s > 0).all(1) | (s < 0).all(1)).any()
    return covered
def mesh(path, tolerance, smallest):
    V, I, P, F, E, area = [], [], [], [], [], 0
    lines = []
    for f in pg.FeatureCollection(path):
        begin, end = f.get_valid_time()
        if begin < 1 or end > SHOW: continue
        pid = f.get_reconstruction_plate_id()
        for g in f.get_geometries():
            if not isinstance(g, pg.PolygonOnSphere): continue
            xyz = np.array([q.to_xyz() for q in g.get_exterior_ring_points()])
            c = np.array(g.get_boundary_centroid().to_xyz())
            e = unit(np.cross([0, 0, 1.0], c)); n = np.cross(c, e)
            flat = lambda v: np.stack([v @ e, v @ n], -1) * np.sqrt(2 / (1 + np.clip(v @ c, -0.99, 1)))[..., None]
            shape = make_valid(Polygon(np.degrees(flat(xyz))).simplify(tolerance))
            for part in getattr(shape, "geoms", [shape]):
                if part.geom_type != "Polygon" or part.area < smallest: continue
                area += part.area
                loops = [np.array(r.coords)[:-1] for r in (part.exterior, *part.interiors)]
                pts = np.concatenate(loops)
                tri = earcut.triangulate_float64(pts, np.cumsum([len(l) for l in loops]).astype(np.uint32)).reshape(-1, 3).tolist()
                uv = np.radians(pts); r2 = (uv ** 2).sum(1); s = np.sqrt(1 - r2 / 4)
                v = list(uv[:, :1] * s[:, None] * e + uv[:, 1:] * s[:, None] * n + (1 - r2 / 2)[:, None] * c)
                base = len(V)
                # split long edges so that flat triangles follow the globe
                again = True
                while again:
                    again, out, cut = False, [], {}
                    def half(a, b):
                        key = (min(a, b), max(a, b))
                        if key not in cut:
                            if np.dot(v[a], v[b]) > math.cos(math.radians(3)): cut[key] = -1
                            else: cut[key] = len(v); v.append(unit(v[a] + v[b]))
                        return cut[key]
                    for a, b, d in tri:
                        x, y, z = half(a, b), half(b, d), half(d, a)
                        k = (x >= 0) + (y >= 0) + (z >= 0)
                        if k == 0: out.append([a, b, d]); continue
                        again = True
                        while not (x >= 0 and (k != 2 or y >= 0)): a, b, d, x, y, z = b, d, a, y, z, x
                        if k == 3: out += [[a, x, z], [x, b, y], [z, y, d], [x, y, z]]
                        elif k == 2: out += [[x, b, y], [a, x, y], [a, y, d]]
                        else: out += [[a, x, d], [x, b, d]]
                    tri = out
                at = 0
                for l in loops:
                    ring = [base + at + i for i in range(len(l))]; at += len(l)
                    for i, j in zip(ring, ring[1:] + ring[:1]): E += [i, j]
                V += v; I += [[base + i for i in x] for x in tri]
                P += [plate(pid)] * len(v); F += [int(min(1000, begin))] * len(v)
    # an outline is coast only where no neighbouring block continues on its far side
    V = np.array(V); tri = np.array(I); e = np.array(E).reshape(-1, 2)
    m = unit(V[e[:, 0]] + V[e[:, 1]]); side = unit(np.cross(V[e[:, 1]] - V[e[:, 0]], m))
    covered = finder(V[tri])
    seam = np.array([covered(unit(p + d * 0.0035)) and covered(unit(p - d * 0.0035)) for p, d in zip(m, side)])
    E = e[~seam].ravel(); print("coast edges", (~seam).sum(), "of", len(e))
    print(path.split("/")[-1], len(V), "vertices", len(I), "triangles, area", round(area / 41253, 4), "of the globe", flush=True)
    return np.array(V), np.array(I), np.array(P), np.array(F), np.array(E)
land = mesh(MODEL + "/Coastlines/shapes_coastlines_Merdith_etal.gpmlz", 0.09, 0.12)
crust = mesh(MODEL + "/Continents/shapes_continents.gpml", 0.12, 0.3)

# ---------------------------------------------------------------- walk the model
snaps, trenches, ridges, names, outline = {}, {}, {}, {}, []
for t in times:
    snap = pg.TopologicalSnapshot(features, rot, float(t))
    snaps[t] = snap
    trenches[t], ridges[t] = [], []
    label = []
    for topo in snap.get_resolved_topologies():
        g = topo.get_resolved_geometry()
        label.append((pid_of(topo), topo.get_feature().get_name(), g.get_area(), g.get_interior_centroid().to_xyz()))
    names[t] = label
    for section in snap.get_resolved_topological_sections():
        kind0 = KIND.get(section.get_feature().get_feature_type().get_name(), 4)
        for sub in section.get_shared_sub_segments():
            xyz = np.array([q.to_xyz() for q in sub.get_resolved_geometry()])
            if len(xyz) < 2: continue
            share, flags = sub.get_sharing_resolved_topologies(), sub.get_sharing_resolved_topology_on_left_flags()
            L = next((plate(pid_of(s)) for s, f in zip(share, flags) if f), None)
            R = next((plate(pid_of(s)) for s, f in zip(share, flags) if not f), None)
            kind = kind0
            if kind == 3:
                found = sub.get_overriding_and_subducting_plates(True, enforce_single_plates=False)
                if found is None: kind = 4
                else:
                    if found[2] == "Right": xyz, L, R = xyz[::-1], R, L      # the overriding plate is now on the left
                    trenches[t].append((xyz, L, R))
            if kind == 0 and L is not None and R is not None: ridges[t].append((xyz, L, R))
            if t <= SHOW:
                p = pieces(xyz, 2.4)
                if p is None: continue
                one, two = (L if L is not None else R), (R if R is not None else L)
                if kind == 3: two = one = L if L is not None else R
                for a, b in zip(p[:-1], p[1:]): outline.append((a, b, one, two, kind, t, -1 if L is None else L, -1 if R is None else R))
    if t % 50 == 0: print("resolved", t, flush=True)

# ---------------------------------------------------------------- collisions
def collisions(t, reach=150, deep=300, slowest=10):
    """Boundaries where continent meets continent and the plates close faster than 10 km per Myr.
    The sinking side must be continent for 300 km, so that island strips beside a trench do not count."""
    ix = np.array([i for i, o in enumerate(outline) if o[5] == t and o[4] in (2, 3, 4) and min(o[6], o[7]) >= 0], int)
    if not len(ix): return ix
    a, b = (np.array([outline[i][k] for i in ix]) for k in (0, 1)); L, R = (np.array([outline[i][k] for i in ix]) for k in (6, 7))
    m = unit(a + b); left = unit(np.cross(m, b - a)); s = max(t, STEP)
    close = ((turn(stage(R, s, s - STEP), m) - turn(stage(L, s, s - STEP), m)) * left).sum(1) * KM / STEP
    V, I, P, F, _ = crust
    covered = finder(turn(np.stack(tables)[P, t // STEP], V)[I[F[I[:, 0]] >= t]])
    trench = [outline[i][4] == 3 for i in ix]
    on = lambda p, n, r: covered(unit(p + n * r / KM))
    both = [c > slowest and on(p, n, reach) and on(p, n, -reach) and (on(p, n, -deep) or not tr and on(p, n, deep)) for c, p, n, tr in zip(close, m, left, trench)]
    # a mark needs at least three neighbours within 900 km, so short pieces do not flicker on and off
    hit = np.flatnonzero(both); near = m[hit] @ m[hit].T > math.cos(900 / KM)
    return ix[hit[near.sum(1) >= 4]] if len(hit) else ix[:0]
for t in times:
    if t > SHOW: break
    for i in collisions(t): outline[i] = (*outline[i][:4], 5, *outline[i][5:])
print("collision pieces", sum(o[4] == 5 for o in outline), "of", len(outline), flush=True)

# ---------------------------------------------------------------- slabs
def rings(t):
    """Trenches at one time. Lines that meet end to end are joined, so the slab does not tear between them."""
    todo, out = list(trenches[t]), []
    while todo:
        chain = [todo.pop(0)]
        meet = lambda a, b: np.linalg.norm(a - b) < 15 / KM
        grew = True
        while grew:
            grew = False
            for k, s in enumerate(todo):
                if meet(chain[-1][0][-1], s[0][0]): chain.append(todo.pop(k)); grew = True; break
                if meet(s[0][-1], chain[0][0][0]): chain.insert(0, todo.pop(k)); grew = True; break
        xyz = np.concatenate([c[0] for c in chain])
        p = pieces(xyz, 1.0)
        if p is None: continue
        length = np.cumsum([np.arccos(np.clip((c[0][1:] * c[0][:-1]).sum(1), -1, 1)).sum() for c in chain])
        part = np.minimum(np.searchsorted(length, np.linspace(0, length[-1], len(p)) - 1e-9), len(chain) - 1)
        n = lefts(p)
        for _ in range(12): n[1:-1] = unit(n[:-2] + 2 * n[1:-1] + n[2:])
        n = unit(n - (n * p).sum(1)[:, None] * p)
        close = np.full(len(p), 50.0)                                 # how fast the two plates close here, km per Myr
        for k, (_, over, under) in enumerate(chain):
            m = part == k
            if t and over is not None and under is not None and m.any():
                close[m] = ((turn(stage(under, t, t - STEP), p[m]) - turn(stage(over, t, t - STEP), p[m])) * n[m]).sum(1) * KM / STEP
        for _ in range(8): close[1:-1] = (close[:-2] + 2 * close[1:-1] + close[2:]) / 4
        under = np.array([(c[2] if c[2] is not None else c[1]) or 0 for c in chain])[part]
        out.append((p, n, close, under))
    return out
def azimuth(p, n):
    east = unit(np.cross([0, 0, 1.0], p)); north = np.cross(p, east)
    return np.arctan2((n * east).sum(-1), (n * north).sum(-1))
slab, slow = [], 0
line = {t: rings(t) for t in times}
for t in times[1:]:
    if not line[t - STEP]: continue
    A = np.concatenate([p[:-1] for p, *_ in line[t - STEP]]); B = np.concatenate([p[1:] for p, *_ in line[t - STEP]])
    NA = np.concatenate([n[:-1] for _, n, *_ in line[t - STEP]]); NB = np.concatenate([n[1:] for _, n, *_ in line[t - STEP]])
    AB = B - A; LL = (AB * AB).sum(1)
    for p, n, close, under in line[t]:
        k = np.clip((np.einsum("ij,kj->ik", p, AB) - (A * AB).sum(1)) / LL, 0, 1)
        d = np.linalg.norm(p[:, None] - (A + k[..., None] * AB), axis=2)
        d = np.where(n @ (NA + NB).T > 0.6, d, 9)                     # only join trenches that face the same way
        j = d.argmin(1); i = np.arange(len(p)); near = d[i, j] < 260 / KM
        q = unit(A[j] + k[i, j][:, None] * AB[j]); m = unit(NA[j] + k[i, j][:, None] * (NB[j] - NA[j]))
        az, bz = azimuth(p, n), azimuth(q, m)
        for a in range(len(p) - 1):
            if not (near[a] and near[a + 1]): continue
            if (close[a] + close[a + 1]) / 2 < 0: slow += 1; continue
            if np.linalg.norm(q[a] - q[a + 1]) > 400 / KM: continue
            slab.append((p[a], p[a + 1], q[a], q[a + 1], [az[a], az[a + 1], bz[a], bz[a + 1]], t, under[a]))
print("slab pieces", len(slab), "skipped, not closing", slow, flush=True)

# ---------------------------------------------------------------- seafloor
floor, live = [], None     # live: a, b, d, plate, base, birth, odd
def close_out(rows, end):
    for r in range(len(rows["a"])):
        if rows["base"][r] <= end: continue
        floor.append((rows["a"][r], rows["b"][r], rows["d"][r], rows["plate"][r], rows["base"][r], rows["birth"][r], end))
fates = collections.Counter()
for t in reversed(times[:-1]):
    if live is not None and len(live["a"]):
        # move everything one step, then see which plate each piece now sits on
        q = stage(live["plate"], t + STEP, t)
        for k in "abd": live["now_" + k] = turn(q, live["now_" + k])
        mid = unit(live["now_a"] + live["now_b"] + live["now_d"])
        where = snaps[t].get_point_locations([pg.PointOnSphere(*m) for m in mid])
        here = np.array([plate(pid_of(w.located_in_resolved_boundary())) if w.located_in_resolved_boundary() else -1 for w in where])
        moved = (here != live["plate"]) & (here >= 0)
        dead = np.zeros(len(mid), bool); hop = np.zeros(len(mid), bool)
        ix = np.flatnonzero(moved)
        if len(ix):
            rate = np.linalg.norm(turn(stage(live["plate"][ix], t + STEP, t), mid[ix]) - turn(stage(here[ix], t + STEP, t), mid[ix]), axis=1) * KM / STEP
            tr = np.concatenate([pieces(x, 1.0) for x, *_ in trenches[t]])
            gap = np.arccos(np.clip((mid[ix] @ tr.T).max(1), -1, 1)) * KM
            same = rate < 5
            sunk = ~same & (gap < rate * STEP + 200)
            live["odd"][ix] += 1
            late = ~same & ~sunk & (live["odd"][ix] >= 3)
            hop[ix[same | late]] = True; dead[ix[sunk]] = True
            fates.update(renamed=int(same.sum()), subducted=int(sunk.sum()), moved_plate=int(late.sum()))
        live["odd"][~moved] = 0
        pick = lambda m: {k: v[m] for k, v in live.items()}
        close_out(pick(dead | hop), t)
        h = pick(hop)
        h["plate"] = here[hop]; h["base"] = np.full(hop.sum(), t); h["odd"] = np.zeros(hop.sum(), int)
        for k in "abd": h[k] = h["now_" + k]
        live = {k: np.concatenate([v[~(dead | hop)], h[k]]) for k, v in live.items()}
    if t % FLOOR_STEP == 0 and t + FLOOR_STEP <= START:
        new = collections.defaultdict(list)
        for xyz, L, R in ridges[t]:
            p = pieces(xyz, 1.5)
            if p is None: continue
            left = lefts(p)
            vl, vr = (turn(stage(s, t + FLOOR_STEP, t), p) for s in (L, R))
            for side, other, me, sign in ((vl, vr, L, 1), (vr, vl, R, -1)):
                d = (side - other) * 0.5
                open_ = (d * left).sum(1) * sign
                for i in range(len(p) - 1):
                    if open_[i] + open_[i + 1] < 2 * 2 / KM: continue
                    a, b = p[i], p[i + 1]; e = (b - a) * 0.04
                    new["a"].append(a - e); new["b"].append(b + e); new["d"].append((d[i] + d[i + 1]) * 0.5 * 1.08)
                    new["plate"].append(me)
        if new:
            n = len(new["a"]); new = {k: np.array(v) for k, v in new.items()}
            new |= dict(base=np.full(n, t), birth=np.full(n, t), odd=np.zeros(n, int), now_a=new["a"], now_b=new["b"], now_d=new["d"])
            live = new if live is None else {k: np.concatenate([live[k], new[k]]) for k in new}
    if t % 50 == 0: print("seafloor", t, len(live["a"]), len(floor), flush=True)
close_out(live, -STEP)
floor = [f for f in floor if f[6] < SHOW]
floor.sort(key=lambda f: -f[5])                                       # older first, so younger crust paints over it
print("floor pieces", len(floor), dict(fates), flush=True)

# ---------------------------------------------------------------- write
blobs, head = [], {"columns": {}}
def put(name, values, kind="i2"):
    """One column: differences, low bytes then high bytes, so it packs well."""
    a = np.asarray(values); size = int(kind[1])
    d = np.diff(a.astype(np.int64).ravel(), prepend=0).astype("<i" + kind[1])
    head["columns"][name] = [kind, a.size]
    blobs.append(np.frombuffer(d.tobytes(), np.uint8).reshape(-1, size).T.tobytes())
def vec(name, v, scale=32767):
    v = np.rint(np.asarray(v) * scale).astype(int)
    for k in range(3): put(f"{name}.{k}", v[:, k])
col = lambda rows, k: [r[k] for r in rows]
for name, m in (("land", land), ("crust", crust)):
    vec(name + ".at", m[0]); put(name + ".tri", m[1], "i4"); put(name + ".plate", m[2]); put(name + ".from", m[3]); put(name + ".edge", m[4], "i4")
outline.sort(key=lambda o: o[5])
vec("line.a", col(outline, 0)); vec("line.b", col(outline, 1))
for k, n in ((2, "one"), (3, "two"), (4, "kind"), (5, "time")): put("line." + n, col(outline, k))
for k, n in enumerate("abcd"): vec("slab." + n, col(slab, k))
for k in range(4): put(f"slab.az{k}", np.rint(np.array(col(slab, 4))[:, k] / math.pi * 32767))
put("slab.time", col(slab, 5)); put("slab.plate", col(slab, 6))
vec("floor.a", col(floor, 0)); vec("floor.b", col(floor, 1)); vec("floor.d", col(floor, 2))
for k, n in ((3, "plate"), (4, "base"), (5, "birth"), (6, "end")): put("floor." + n, col(floor, k))
table = np.stack(tables)
for k in range(4): put(f"rot.{k}", np.rint(table[..., k] * 32767))
head |= dict(start=START, show=SHOW, step=STEP, floorStep=FLOOR_STEP, times=len(times), plates=[int(p) for p in plates])
head["names"] = {t: [[p, n, round(a / 12.566, 4), [round(x, 3) for x in c]] for p, n, a, c in names[t] if a / 12.566 > 0.004] for t in times if t <= SHOW and t % 10 == 0}
js = json.dumps(head).encode()
raw = len(js).to_bytes(4, "little") + js + b"".join(blobs)
packed = zlib.compress(raw, 9)
open(OUT, "wb").write(packed)
print("wrote", len(raw), "->", len(packed), "bytes;", len(plates), "plates")
seen = collections.Counter((p, n) for t in names for p, n, a, c in names[t] if a / 12.566 > 0.015 and t <= SHOW)
print(seen.most_common(60))

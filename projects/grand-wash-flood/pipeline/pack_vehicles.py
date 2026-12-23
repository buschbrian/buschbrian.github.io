# The parked vehicles, packed from openly licensed models into data/cars.bin.gz and data/cars.webp. Runs inside Blender 5:
#   blender -b --factory-startup -P pack_vehicles.py -- [folder with the downloads]
# The folder is local/source/vehicles unless given. It needs the three files in GET, all CC BY 4.0 on their authors' own pages.
# Badges, license plates, interiors and faces nobody can see are left out. Meters, nose toward +x, y up, tires on y = 0.
import bpy, gzip, json, sys, os
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from paths import W, O

GET = {
    # "Generic passenger car pack" by Comrade1280, sketchfab.com/3d-models/20f9af9b8a404d5cb022ac6fe87f21f5
    "generic_passenger_cars.glb": "https://raw.githubusercontent.com/bazilinskyy/coupled-sim/49880077ba01762a678cea0a400574569ffc5717/Assets/ThirdParty/Vehicles/GenericCars/generic_passenger_cars.glb",
    # sha256 5aa8287d501dcd7538c15b31b4820d9822402add72308e4fb01ab41022004e2b
    # "MMC Generic Small SUV Car" by MMC Works, sketchfab.com/3d-models/5db696c6ed5d4bdc87905c1040fa072a
    "suv.glb": "https://raw.githubusercontent.com/beacon-engine/game-night/ca50a290b49353d1d5caf691fa222fec9dde8744/web/cars/models/suv.glb",
    # sha256 5807f5ada458e7b3b93a8bde751dc2f3f0070017046a33f59c95bc14bd5abc0c
    # "Shvan '92 - Low poly model" by Daniel Zhabotinsky, sketchfab.com/3d-models/09d718c9cf72401b8534d265a06a803f
    "van.glb": "https://raw.githubusercontent.com/beacon-engine/game-night/ca50a290b49353d1d5caf691fa222fec9dde8744/web/cars/vehicles/van.glb",
    # sha256 218bc7b5279ce5ce2905ee968261944db19629a5dae776d4b1310502845a5ae1
}
arg = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
SRC = arg[0].rstrip("/") + "/" if arg else W + "source/vehicles/"
# what a face is made of. SKIN reads the atlas; the rest need only a shade
SKIN, GLASS, CLEAR, AMBER, RED, RUBBER, METAL, TRIM, PAINT = range(9)
# length in meters (published sizes of the usual vehicle of each kind), file, what the vehicle is called in it, triangles near and far
KINDS = {
    "pickup": (5.9, "generic_passenger_cars.glb", "Pickup", 9000, 1700),
    "suv": (5.35, "generic_passenger_cars.glb", "SUV", 9000, 1700),
    "crossover": (4.65, "suv.glb", None, 21000, 2200),
    "hatchback": (4.4, "generic_passenger_cars.glb", "Hatchback", 9000, 1500),
    "wagon": (4.85, "generic_passenger_cars.glb", "Wagon", 9000, 1500),
    "van": (5.45, "van.glb", None, 13000, 1500),
}
CELL, RIM = 768, 384  # pixels in the atlas for a body and for a wheel
ATLAS = (CELL * 2 + RIM, CELL * 2)
spots, atlas = {}, np.zeros((ATLAS[1], ATLAS[0], 3), np.float32)


def pixels(im):
    a = np.empty(im.size[0] * im.size[1] * 4, np.float32)
    im.pixels.foreach_get(a)
    return a.reshape(im.size[1], im.size[0], 4)[..., :3]  # row 0 is the bottom, as v runs


def image(mat, socket):
    n = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    todo = [n.inputs[socket]] if n else []
    while todo:
        for l in todo.pop().links:
            if l.from_node.type == "TEX_IMAGE":
                return l.from_node.image
            todo += list(l.from_node.inputs)


def shrink(a, n):
    k = a.shape[0] / n
    i = ((np.arange(n * 4) + 0.5) * k / 4).astype(int)
    return a[i][:, i].reshape(n, 4, n, 4, -1).mean((1, 3))


def place(mat):
    """Puts a body or wheel picture in the atlas once. Red: shade. Green: painted panel. Blue: bare metal."""
    im = image(mat, "Base Color")
    if im.name in spots:
        return spots[im.name]
    c, m = pixels(im), pixels(image(mat, "Roughness"))
    wheel = mat.name.startswith("Whe")
    lum, sat = c.max(-1), c.max(-1) - c.min(-1)
    paint = (m[..., 1] < 0.3) & (m[..., 2] < 0.3) & (not wheel)
    if (sat > 0.15).mean() > 0.1:
        paint &= sat > 0.3 * lum
    out = np.zeros_like(c)
    if paint.any():
        full = np.percentile(lum[paint], 85)
        out[..., 0] = np.where(paint, np.clip(lum / full, 0, 1.25) / 1.25, lum)
    else:
        out[..., 0] = lum
    out[..., 1], out[..., 2] = paint, m[..., 2] > 0.8
    n = RIM if wheel else CELL
    k = sum(1 for v in spots.values() if v[2] == n)
    x, y = (2 * CELL, k * RIM) if wheel else (k % 2 * CELL, k // 2 * CELL)
    atlas[y : y + n, x : x + n] = shrink(out, n)
    spots[im.name] = (x, y, n)
    print("atlas", mat.name, spots[im.name], "paint %.2f" % paint.mean())
    return spots[im.name]


def sort(mat, col, top):
    """The material class and shade of each face, from the model's own material and the picture's color on it."""
    n, name = len(col), mat.name.split(".0")[0]
    lum, red, green = col.max(1), col[:, 0], col[:, 1]
    kind, shade = np.full(n, TRIM), np.clip(lum, 0.03, 1)
    if "interior" in name.lower() or name in ("engine", "Carbadges_misc_U", "Numberplates_Misk_U"):
        return None, None
    if name.startswith("glass-headlight-cover") or name.startswith("Headlight"):
        kind[:], shade[:] = CLEAR, 0.8
    elif name.startswith("Glass_-_Red"):
        kind[:], shade[:] = RED, 0.8
    elif name.lower().startswith("glass"):
        kind[:], shade[:] = GLASS, 1
    elif name.startswith("Optics") or name == "UCB_Lights_and_Glass":
        kind[:] = np.where(red - green > 0.35 * red, RED, np.where(red - col[:, 2] > 0.4 * red, AMBER, CLEAR))
        shade[:] = np.clip(lum * 1.2, 0.5, 1)
    elif name == "UCB_Lights_and_Glass_Transperent":
        kind[:], shade[:] = np.where((lum > 0.3) | (top < 1.15), CLEAR, GLASS), 0.8
    elif name in ("paint", "Shvan92_bodymat"):
        kind[:], shade[:] = np.where((name == "paint") & (lum < 0.2), TRIM, PAINT), np.where(lum < 0.2, 0.05, 1)
        if name == "Shvan92_bodymat":
            shade[:] = 1
    elif name == "mirror":
        kind[:], shade[:] = GLASS, 1
    elif name.startswith("tire"):
        kind[:], shade[:] = RUBBER, 0.09
    elif name == "RB1c_Tire_1k":
        kind[:] = np.where(lum > 0.3, METAL, RUBBER)
        shade[:] = np.where(lum > 0.3, np.clip(lum, 0.5, 0.85), 0.09)
    elif name in ("wheels-brakes", "UCB_BOTTOM", "headligth-lines"):
        kind[:] = np.where(lum > 0.35, METAL, TRIM)
    return kind, shade


def soup(objs, picks):
    """Every face as loose corners: place, normal, picture spot, class, shade, wheel or not."""
    out = []
    for o in objs:
        me = o.data
        me.calc_loop_triangles()
        nt = len(me.loop_triangles)
        if not nt:
            continue
        loops, mi = np.empty(nt * 3, int), np.empty(nt, int)
        me.loop_triangles.foreach_get("loops", loops)
        me.loop_triangles.foreach_get("material_index", mi)
        vi, co = np.empty(len(me.loops), int), np.empty(len(me.vertices) * 3)
        me.loops.foreach_get("vertex_index", vi)
        me.vertices.foreach_get("co", co)
        nr, uv = np.empty(len(me.loops) * 3), np.zeros(len(me.loops) * 2)
        me.corner_normals.foreach_get("vector", nr)
        me.uv_layers[0].uv.foreach_get("vector", uv)
        M = np.array(o.matrix_world)
        p = co.reshape(-1, 3)[vi[loops]] @ M[:3, :3].T + M[:3, 3]
        q = nr.reshape(-1, 3)[loops] @ np.linalg.inv(M[:3, :3])
        q /= np.maximum(np.linalg.norm(q, axis=1), 1e-9)[:, None]
        p, q, uv = p.reshape(-1, 3, 3), q.reshape(-1, 3, 3), uv.reshape(-1, 2)[loops].reshape(-1, 3, 2)
        wheel = "wheel" in o.name.lower() and "steering" not in o.name.lower()
        for i in np.unique(mi):
            mat, s = me.materials[i], mi == i
            t, n = uv[s], int(s.sum())
            if picks and (mat.name.startswith("Body") or mat.name.startswith("Whe")):
                x, y, c = place(mat)
                inset = 1.5 / c
                w = np.clip(t, inset, 1 - inset)
                if (abs(w - t) > 0.02).any():
                    print("  outside the picture:", o.name, float(t.min()), float(t.max()))
                t = (w * c + [x, y]) / ATLAS
                k, sh = np.full(n, SKIN), np.ones(n)
            else:
                im = image(mat, "Base Color")
                if im:
                    a, u = pixels(im), t.mean(1) % 1
                    pts = [(t * f + t.mean(1, keepdims=True) * (1 - f)) % 1 for f in (0.3, 0.7)]
                    pts = np.concatenate(pts + [u[:, None]], 1)
                    j = np.minimum((pts * [a.shape[1], a.shape[0]]).astype(int), [a.shape[1] - 1, a.shape[0] - 1])
                    col = a[j[..., 1], j[..., 0]].mean(1)
                else:
                    b = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"]
                    col = np.tile(np.array(b.default_value[:3]) ** (1 / 2.2), (n, 1))
                k, sh = sort(mat, col, p[s][..., 2].max(1))
                if k is None:
                    continue
                t = np.zeros_like(t)
            out.append((p[s], q[s], t, k, np.repeat(sh[:, None], 3, 1), np.full(n, wheel)))
    return [np.concatenate(v) for v in zip(*out)]


# directions from which a visitor can see the car, spread evenly
g = np.arange(90) + 0.5
up = -0.06 + 1.06 * g / 90
DIRS = [Vector(d) for d in np.stack([np.cos(g * 2.39996) * np.sqrt(1 - up**2), np.sin(g * 2.39996) * np.sqrt(1 - up**2), up], 1)]


def seen(s, bake):
    """Drops hidden faces, turns inside-out ones round and, for models without their own, bakes the shade of nooks."""
    p, q, t, k, sh, w = s
    n = len(p)
    tree = BVHTree.FromPolygons(p.reshape(-1, 3).tolist(), np.arange(n * 3).reshape(-1, 3).tolist())
    fn = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    fn /= np.maximum(np.linalg.norm(fn, axis=1), 1e-12)[:, None]
    keep, flip, open_ = np.zeros(n, bool), np.zeros(n, bool), np.zeros(n)
    for i in range(n):
        N, c = Vector(fn[i]), p[i].mean(0)
        pts = [Vector(c)] + [Vector(0.8 * v + 0.2 * c) for v in p[i]]
        hit = [0, 0]
        tot = [1e-6, 1e-6]
        for d in DIRS:
            e = d.dot(N)
            side = int(e < 0)
            tot[side] += abs(e)
            for v in pts:
                if tree.ray_cast(v + N * (0.0015 if e > 0 else -0.0015), d)[0] is None:
                    hit[side] += abs(e) / len(pts)
        keep[i] = max(hit) > 0.02
        flip[i] = hit[1] > hit[0] * 1.5
        open_[i] = hit[int(flip[i])] / tot[int(flip[i])]
    p[flip], q[flip], t[flip], sh[flip] = p[flip][:, ::-1], q[flip][:, ::-1], t[flip][:, ::-1], sh[flip][:, ::-1]
    fn[flip] *= -1
    wrong = np.einsum("nij,nj->ni", q, fn) < 0
    q[wrong] *= -1
    if bake:
        key = np.unique(np.round(p.reshape(-1, 3), 3), axis=0, return_inverse=True)[1].ravel()
        area = np.repeat(np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1) + 1e-9, 3) * np.repeat(keep, 3)
        o = np.bincount(key, area * np.repeat(open_, 3)) / np.maximum(np.bincount(key, area), 1e-12)
        sh = sh * (0.35 + 0.65 * np.clip(o[key].reshape(-1, 3) / 0.75, 0, 1))
    return [v[keep] for v in (p, q, t, k, sh, w)]


def slim(s, want):
    """Fewer triangles, class by class so that edges between materials stay where they are."""
    p, q, t, k, sh, w = s
    if len(p) <= want:
        return s
    out = []
    group = k * 2 + w
    # wheels and glass keep their share; faces are spent by surface size as well as by count
    area = np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1)
    share = {i: 0.5 * (group == i).mean() + 0.5 * area[group == i].sum() / area.sum() for i in np.unique(group)}
    for i in np.unique(group):
        s_ = group == i
        P, Q, T, S = p[s_].reshape(-1, 3), q[s_], t[s_].reshape(-1, 2), sh[s_].reshape(-1)
        ratio = min(1, want * share[i] / s_.sum())
        v, idx = np.unique(np.round(P, 3), axis=0, return_inverse=True)
        f = idx.reshape(-1, 3)
        good = (f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])
        me = bpy.data.meshes.new("m")
        me.from_pydata(v.tolist(), [], f[good].tolist())
        c = np.repeat(good, 3)
        me.uv_layers.new(name="uv").uv.foreach_set("vector", T[c].ravel().astype(np.float32))
        a = me.attributes.new("sh", "FLOAT_COLOR", "CORNER")
        a.data.foreach_set("color", np.repeat(S[c], 4).astype(np.float32))
        o = bpy.data.objects.new("m", me)
        bpy.context.scene.collection.objects.link(o)
        if ratio < 1:
            d = o.modifiers.new("d", "DECIMATE")
            d.ratio, d.use_collapse_triangulate = ratio, True
        e = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
        me2 = bpy.data.meshes.new_from_object(e)
        me2.shade_smooth()
        me2.set_sharp_from_angle(angle=np.radians(38))
        me2.calc_loop_triangles()
        n = len(me2.loop_triangles)
        L = np.empty(n * 3, int)
        me2.loop_triangles.foreach_get("loops", L)
        vi = np.empty(len(me2.loops), int)
        me2.loops.foreach_get("vertex_index", vi)
        co = np.empty(len(me2.vertices) * 3)
        me2.vertices.foreach_get("co", co)
        nr, uv, sc = np.empty(len(me2.loops) * 3), np.empty(len(me2.loops) * 2), np.empty(len(me2.loops) * 4)
        me2.corner_normals.foreach_get("vector", nr)
        me2.uv_layers[0].uv.foreach_get("vector", uv)
        me2.attributes["sh"].data.foreach_get("color", sc)
        # one shade to a corner point, so faces can share it
        c = sc.reshape(-1, 4)[L, 0]
        c = (np.bincount(vi[L], c) / np.maximum(np.bincount(vi[L]), 1))[vi[L]]
        out.append(
            (
                co.reshape(-1, 3)[vi[L]].reshape(-1, 3, 3),
                nr.reshape(-1, 3)[L].reshape(-1, 3, 3),
                uv.reshape(-1, 2)[L].reshape(-1, 3, 2),
                np.full(n, i // 2),
                c.reshape(-1, 3),
                np.full(n, bool(i % 2)),
            )
        )
        bpy.data.objects.remove(o)
    return [np.concatenate(v) for v in zip(*out)]


blob, head = bytearray(), {}


def pack(s):
    p, q, t, k, sh, w = s
    n = len(p) * 3
    v = np.zeros(n, [("p", "<i2", 3), ("k", "u1"), ("s", "u1"), ("n", "i1", 3), ("w", "u1"), ("t", "<u2", 2)])
    v["p"] = np.round(p.reshape(-1, 3) * 8000)  # an eighth of a millimeter
    v["k"], v["w"] = np.repeat(k, 3), np.repeat(w, 3)
    v["s"] = np.clip(np.round(sh.reshape(-1) * 255), 0, 255)
    v["n"] = np.round(q.reshape(-1, 3) * 127)
    v["t"] = np.round(np.clip(t.reshape(-1, 2), 0, 1) * 65535)
    u, first, idx = np.unique(v.view("V16"), return_index=True, return_inverse=True)
    # number the corners in the order the faces use them
    order = np.argsort(first)
    rank = np.empty(len(u), int)
    rank[order] = np.arange(len(u))
    v, idx = v[first[order]], rank[idx.ravel()]
    r = {"at": len(blob), "verts": len(v), "index": len(idx)}
    for a in (v["p"], v["t"], v["n"], v["k"], v["s"]):  # arrays, each after the last
        blob.extend(np.ascontiguousarray(a).tobytes())
    if len(blob) % 2:
        blob.append(0)
    r["faces"] = len(blob)
    blob.extend(idx.astype("<u2").tobytes())
    return r


for name, (length, file, body, near, far) in KINDS.items():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SRC + file)
    bpy.context.view_layer.update()
    objs = [o for o in bpy.data.objects if o.type == "MESH"]
    mid = lambda o: sum((o.matrix_world @ Vector(c) for c in o.bound_box), Vector()) / 8
    if body:
        shell = [o for o in objs if o.name.startswith(body + " Body")]
        c = mid(next(o for o in shell if "_Body_" in o.name))
        objs = shell + [o for o in objs if o.name.startswith("Wheel") and (mid(o) - c).xy.length < 2.1]
    s = soup(objs, bool(body))
    p, q, w = s[0], s[1], s[5]
    # the wheels say which way the car points
    c = p[w].reshape(-1, 3)
    m = c[:, :2].mean(0)
    axis = np.linalg.svd(c[:, :2] - m, full_matrices=False)[2][0]
    # and the red lamps are at the back, apart from corner markers
    lamps = p[(s[3] == RED) & ~w].reshape(-1, 3)
    if ((lamps[:, :2] - m) @ axis).mean() > 0:
        axis = -axis
    turn = np.array([[axis[0], axis[1], 0], [-axis[1], axis[0], 0], [0, 0, 1]])
    p = (p - [*m, 0]) @ turn.T
    q = q @ turn.T
    lo, hi = p.reshape(-1, 3).min(0), p.reshape(-1, 3).max(0)
    # straight, centered, at real length, tires on the ground
    k = length / (hi[0] - lo[0])
    p = (p - [(lo[0] + hi[0]) / 2, 0, p[w][..., 2].min()]) * k
    s[0], s[1] = p, q
    s[3][(s[3] == RED) & (p[..., 0].mean(1) > 0)] = AMBER  # no red lamps face forward
    if name == "crossover":
        s[3][(s[3] == CLEAR) & (p[..., 0].mean(1) < 0)] = RED  # its clear covers sit over the tail lamps too
    before = len(p)
    s = seen(s, not body)
    # to the page's axes: x ahead, y up, z to the right
    s[0], s[1] = (np.stack([a[..., 0], a[..., 2], -a[..., 1]], -1) for a in s[:2])
    c = s[0][s[5]].reshape(-1, 3)
    ax = [float(np.mean([a.min(), a.max()])) for a in (c[c[:, 0] > 0][:, 0], c[c[:, 0] < 0][:, 0])]
    r = float(c[c[:, 0] > 0][:, 1].max() / 2)
    a, b = slim(s, near), slim(s, far)
    x = s[0].reshape(-1, 3)
    sheet = x[(abs(x[:, 1] - x[:, 1].max() * 0.42) < 0.12) & (abs(x[:, 0]) < length * 0.4)]
    head[name] = {
        "size": [round(float(v), 3) for v in x.max(0) - x.min(0)],
        "width": round(float(2 * np.percentile(abs(sheet[:, 2]), 95)), 3),
        "axles": [round(v, 3) for v in ax],
        "wheel": round(r, 3),
        "track": round(float(np.median(abs(c[:, 2]))), 3),
        "near": pack(a),
        "far": pack(b),
    }
    print("PACK", name, before, "to", len(s[0]), "near", len(a[0]), "far", len(b[0]), head[name])

h = json.dumps(head, separators=(",", ":")).encode()
h += b" " * (-(len(h) + 4) % 4)
with open(O + "cars.bin.gz", "wb") as f, gzip.GzipFile("", "wb", 9, f, 0) as z:
    z.write(len(h).to_bytes(4, "little") + h + blob)
im = bpy.data.images.new("cars", *ATLAS)
im.pixels.foreach_set(np.concatenate([atlas, np.ones((*atlas.shape[:2], 1), np.float32)], -1).ravel())
im.file_format = "WEBP"
im.save(filepath=O + "cars.webp", quality=88)
print("SIZE", os.path.getsize(O + "cars.bin.gz"), os.path.getsize(O + "cars.webp"))

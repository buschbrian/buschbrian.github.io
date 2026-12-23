# Prepare the two public-domain photos: keep the rock, drop sky, plants, people and ground, and match their color.
from paths import W, O
import sys
from ray import *
import cv2

meta = {}
poly = {
    "NP01": [
        (0, 0),
        (560, 0),
        (560, 512),
        (470, 528),
        (400, 536),
        (372, 520),
        (345, 545),
        (322, 556),
        (300, 566),
        (255, 588),
        (200, 592),
        (130, 606),
        (70, 596),
        (0, 580),
    ],
    "NP11": [
        (0, 0),
        (586, 0),
        (586, 400),
        (545, 404),
        (500, 452),
        (470, 482),
        (400, 478),
        (350, 505),
        (318, 540),
        (292, 552),
        (235, 556),
        (150, 556),
        (90, 548),
        (0, 532),
    ],
}
src = {"NP01": W + "source/photos/Capitol_Reef_NP01.jpg", "NP11": sys.argv[1]}
img = {}
for t in src:
    j = json.load(open(W + f"work/cam_{t}.json"))
    c = j["cam"]
    w, h = j["size"]
    B = cv2.imread(src[t])
    s = 2048 / B.shape[0] if B.shape[0] > 2048 else 1
    B = cv2.resize(B, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    hh, ww = B.shape[:2]
    _, _, sky = skyline(src[t])
    sky = cv2.resize(sky.astype("u1"), (ww, hh), interpolation=cv2.INTER_NEAREST)
    m = np.zeros((hh, ww), "u1")
    cv2.fillPoly(m, [(np.array(poly[t]) * [ww / w, hh / h]).astype("i4")], 1)
    a = B.astype("f4")
    g = a[..., 1] - (a[..., 2] * 0.62 + a[..., 0] * 0.38)
    green = (g > 5) & (a[..., 1] < 190)
    green = cv2.morphologyEx(green.astype("u1"), cv2.MORPH_OPEN, np.ones((9, 9)))
    green = cv2.dilate(green, np.ones((9, 9)))
    low = np.zeros_like(m)
    low[int(hh * 0.5) :] = 1
    bad = ((cv2.dilate(sky, np.ones((13, 13))) > 0) | ((green & low) > 0)).astype("u1")
    # fill just inside the holes so no sky color leaks onto the rock edge
    rock = (cv2.dilate(sky, np.ones((9, 9))) == 0).astype("u1")
    dist, lab = cv2.distanceTransformWithLabels(1 - rock, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.nonzero(rock)
    lut = np.zeros((lab.max() + 1, 3), "f4")
    lut[lab[ys, xs]] = B[ys, xs]
    near = lut[lab]
    fill = np.where((rock == 0)[..., None], cv2.GaussianBlur(near, (0, 0), 1.5), B).clip(0, 255).astype("u1")
    al = m.copy()
    al[(green & low) > 0] = 0
    al[(cv2.erode(sky, np.ones((61, 61))) > 0)] = 0
    soft = cv2.distanceTransform(cv2.copyMakeBorder(al, 1, 0, 1, 1, cv2.BORDER_CONSTANT, value=1), cv2.DIST_L2, 5)[
        1:, 1:-1
    ]
    al = (np.clip(soft / 34, 0, 1) * 255).astype("u1")
    D = cast(top if t == "x" else H, *c[:3], *c[3:6], c[6], w, h)
    np.nan_to_num(D, nan=5000).astype("<f4").tofile(O + f"depth_{t}.bin")
    img[t] = (fill, al, c, ww, hh, w, h)
    meta[t] = {"cam": c, "w": w, "h": h}
# color match photo 2 to photo 1 on rock both can see
A, aa, ca, wa, ha, w1, h1 = img["NP01"]
B, ab, cb, wb, hb, w2, h2 = img["NP11"]
D = np.fromfile(O + "depth_NP01.bin", "<f4").reshape(h1, w1)
v, u = np.mgrid[20 : h1 * 0.62 : 4, 4 : w1 - 4 : 4].astype(int).reshape(2, -1)
d = D[v, u]


def world(u, v, d, c, w, h):
    x, y, e, yaw, pit, rol, f = c
    a = (u - w / 2) / (f * h)
    b = (h / 2 - v) / (f * h)
    cr, sr = np.cos(rol), np.sin(rol)
    rt = a * cr + b * sr
    up = -a * sr + b * cr
    fw = np.cos(pit) - up * np.sin(pit)
    dz = np.sin(pit) + up * np.cos(pit)
    n = np.sqrt(rt**2 + fw**2 + dz**2)
    return np.stack(
        [
            x + (fw * np.sin(yaw) + rt * np.cos(yaw)) / n * d,
            y + (fw * np.cos(yaw) - rt * np.sin(yaw)) / n * d,
            e + dz / n * d,
        ],
        -1,
    )


k = d < 150
X = world(u[k] + 0.5, v[k] + 0.5, d[k], ca, w1, h1)
U, VV, dd = proj(X, cb, w2, h2)
ok = (U > 3) & (U < w2 - 3) & (VV > 3) & (VV < h2 * 0.62)
p = A[(v[k][ok] * ha / h1).astype(int), (u[k][ok] * wa / w1).astype(int)].astype(float)
q = B[(VV[ok] * hb / h2).astype(int), (U[ok] * wb / w2).astype(int)].astype(float)
gain = np.median(p, 0) / np.median(q, 0)
print("color gain bgr", gain, ok.sum())
B = (B * gain).clip(0, 255).astype("u1")
for t, (I, al) in {"NP01": (A, aa), "NP11": (B, ab)}.items():
    cv2.imwrite(O + f"photo_{t}.webp", np.dstack([I, al]), [cv2.IMWRITE_WEBP_QUALITY, 90])


# flat pictures of each wall, looking straight at it, for rock no photo shows
def wall(side, x0, x1, z0, z1, s):
    xs = np.arange(x0, x1, s)
    zs = np.arange(z1, z0, -s)
    mid = np.interp(
        xs, [-150, -80, -30, 20, 50, 80, 110, 140, 170, 200], [140, 160, 165, 165, 160, 145, 138, 142, 152, 156]
    )
    Y = np.full((len(zs), len(xs)), np.nan)
    for a, x in enumerate(xs):
        col = H[:, int(x + 300)]
        yy = np.arange(len(col)) - 300 + 0.5
        r = (yy > mid[a]) & (yy < mid[a] + 110) if side > 0 else (yy < mid[a]) & (yy > mid[a] - 110)
        o = np.argsort(side * yy[r])
        cy = yy[r][o]
        cz = np.maximum.accumulate(col[r][o])
        cz = cz + np.arange(len(cz)) * 1e-4
        Y[:, a] = np.interp(zs, cz, cy, left=np.nan, right=np.nan)
    from scipy.ndimage import gaussian_filter

    ok0 = np.isfinite(Y)
    Y = np.where(
        ok0,
        gaussian_filter(np.where(ok0, Y, 0), (8, 24)) / np.maximum(gaussian_filter(ok0.astype(float), (8, 24)), 1e-3),
        np.nan,
    )
    X = np.stack([np.broadcast_to(xs, Y.shape), Y, np.broadcast_to(zs[:, None], Y.shape)], -1)
    out = np.zeros(Y.shape + (3,), "f4")
    wt = np.zeros(Y.shape, "f4")
    for t, (I, al, c, ww, hh, w, h) in {
        "NP01": (A, aa, ca, wa, ha, w1, h1),
        "NP11": (B, ab, cb, wb, hb, w2, h2),
    }.items():
        P3 = np.nan_to_num(X.reshape(-1, 3), nan=-999)
        U, V, dd = proj(P3, c, w, h)
        dist = np.linalg.norm(P3 - np.array(c[:3]), axis=1)
        D = np.fromfile(O + f"depth_{t}.bin", "<f4").reshape(h, w)
        ok = (dd > 5) & (U > 2) & (U < w - 3) & (V > 2) & (V < h - 3) & np.isfinite(X.reshape(-1, 3)[:, 1])
        ui = U.clip(0, w - 1).astype(int)
        vi = V.clip(0, h - 1).astype(int)
        ok &= np.abs(D[vi, ui] - dist) < 4 + dist * 0.04
        mx = (U * ww / w).astype("f4").reshape(Y.shape)
        my = (V * hh / h).astype("f4").reshape(Y.shape)
        C = cv2.remap(I, mx, my, cv2.INTER_LINEAR).astype("f4")
        Al = cv2.remap(al, mx, my, cv2.INTER_LINEAR).astype("f4") / 255 * ok.reshape(Y.shape)
        Al = np.where(Al > 0.6, Al, 0)
        n = Al * (1 - wt)
        out += C * n[..., None]
        wt += n
    return out, wt


for nm, side in (("north", 1), ("south", -1)):
    out, wt = wall(side, -160, 200, 14, 124, 0.05)
    cv2.imwrite(O + f"_wall_{nm}.png", np.dstack([out.clip(0, 255), wt * 255]).astype("u1"))
    print(nm, out.shape, "seen", round(float((wt > 0.5).mean()), 2))
for nm, x0, x1, z0, z1 in (("north", 38, 90, 38, 84), ("south", 106, 160, 42, 70)):
    I = cv2.imread(O + f"_wall_{nm}.png", cv2.IMREAD_UNCHANGED)
    I = I[int((124 - z1) * 20) : int((124 - z0) * 20), int((x0 + 160) * 20) : int((x1 + 160) * 20)]
    miss = (I[..., 3] < 200).astype("u1")
    print(nm, "unseen in crop", miss.mean())
    J = cv2.inpaint(I[..., :3], miss, 4, cv2.INPAINT_TELEA)
    low = cv2.GaussianBlur(J.astype("f4"), (0, 0), 320, borderType=cv2.BORDER_REFLECT)
    J = (J * (low.mean((0, 1)) / low) ** 0.7).clip(0, 255).astype("u1")
    cv2.imwrite(O + f"wall_{nm}.webp", J, [cv2.IMWRITE_WEBP_QUALITY, 88])
json.dump(meta, open(O + "photos.json", "w"))

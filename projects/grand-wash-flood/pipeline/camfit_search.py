from paths import W
import sys
from camfit import *
from scipy.optimize import differential_evolution


def run(path, bx, by, tag, eye=1.65):
    im, v, m = skyline(path)
    w, h = im.size
    cols = np.arange(4, w - 4, 6)
    t = v[cols]

    def cost(q, full=False):
        x, y, yaw, pit, rol, f = q
        g = H[int(y) + 300, int(x) + 100]
        c = (x, y, g + eye, yaw, pit, rol, f)
        hf = np.arctan(0.5 * w / h / f) + 0.12
        u, vv, dd = proj(horizon(top, x, y, c[2], yaw - hf, yaw + hf, 150, 2.0), c, w, h)
        o = np.argsort(u)
        pv = np.interp(cols, u[o], vv[o])
        r = np.where(t < 0, np.clip(pv, 0, None) * 0.6, np.where(pv < 0, np.minimum(t + 20, 200), pv - t))
        return (np.minimum(np.abs(r), 80).mean() + abs(rol) * 40, c, r)[0 if not full else slice(None)]

    b = [bx, by, (np.radians(75), np.radians(115)), (np.radians(2), np.radians(24)), (-0.05, 0.05), (0.62, 1.25)]
    C = []
    for sd in range(2):
        r = differential_evolution(cost, b, seed=sd, popsize=18, maxiter=90, tol=1e-5, polish=False)
        C.append((r.fun, r.x))
        print(tag, sd, round(r.fun, 2), np.round(r.x, 3), flush=True)
    q = min(C, key=lambda a: a[0])[1]
    _, c, r = cost(q, True)
    print(
        tag,
        "median px",
        np.median(np.abs(r)),
        "cam",
        np.round(c, 3),
        "fov",
        round(np.degrees(2 * np.arctan(0.5 / c[6])), 1),
    )
    hf = np.arctan(0.5 * w / h / c[6]) + 0.1
    u, vv, dd = proj(horizon(top, c[0], c[1], c[2], c[3] - hf, c[3] + hf, 900), c, w, h)
    D = ImageDraw.Draw(im)
    D.line([(a, b) for a, b in zip(u, vv) if -50 < b < h], fill=(255, 0, 0), width=2)
    json.dump({"cam": [float(k) for k in c], "size": (w, h)}, open(W + f"work/cam_{tag}.json", "w"))
    from splat import draw

    I = np.clip(P[:, 4] / 7000, 0, 1) ** 0.7
    s, db = draw(P[:, 0], P[:, 1], P[:, 2], I, c[0], c[1], c[2], c[3], c[4], c[6] * h, w, h)
    a = np.stack([s * 255] * 3, -1)
    a[db > 1e8] = (120, 170, 220)
    return [im, Image.fromarray(a.clip(0, 255).astype("u1"))]


r = run(W + "source/photos/Capitol_Reef_NP01.jpg", (-70, 90), (130, 195), "NP01") + run(
    sys.argv[2], (-70, 90), (130, 195), "NP11"
)
s = Image.new("RGB", (sum(i.size[0] for i in r), 840))
x = 0
for i in r:
    s.paste(i, (x, 0))
    x += i.size[0]
s.save(sys.argv[1])

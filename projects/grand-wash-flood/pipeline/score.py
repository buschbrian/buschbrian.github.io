# Score flood scenarios against what the videos and reports show. score.py tag ...
from paths import W as ROOT
import numpy as np, sys
from scipy.ndimage import uniform_filter1d, median_filter

W = ROOT + "work/"
ck = lambda m: "%d:%02d" % divmod(int(round(m)), 60)
for t in sys.argv[1:]:
    d = np.load(W + f"flood_{t}.npz")
    c = np.load(W + f"crop_{t}.npz")
    S = d["sq"]
    m = 696 + S[:, 0] / 60
    q = uniform_filter1d(S[:, 1:], 11, axis=0)
    H = d["hist"]
    mo = uniform_filter1d(np.gradient(H[:, 2], H[:, 0]), 11)
    print("==", t, "rain x", d["scale"], "loss", d["loss"], "n", d["rough"])
    for k, nm in enumerate(("upper wash", "Cassidy", "Bear fall", "below lot", "narrows", "mouth")):
        v = mo if k == 5 else q[:, k]
        f = lambda a: ck(m[np.argmax(v > a)]) if v.max() > a else "-"
        print(
            "  %-10s peak %4.0f at %s | over 1 %s, 15 %s, 45 %s | 12:10 %.0f 12:20 %.0f 12:30 %.0f 12:45 %.0f 13:00 %.0f 13:30 %.0f 14:00 %.0f 14:30 %.0f 15:00 %.0f"
            % (
                nm,
                v.max(),
                ck(m[v.argmax()]),
                f(1),
                f(15),
                f(45),
                *[v[np.argmin(abs(m - a))] for a in (730, 740, 750, 765, 780, 810, 840, 870, 900)],
            )
        )
    fr = median_filter(d["frames"].astype("f4"), size=(9, 1, 1))
    ft = 696 + d["ft"] / 60
    z = c["z"]
    g = lambda x, y: (int((c["y1"] - y) / 6), int((x - c["x0"]) / 6))
    for nm, P in (
        ("truck road", [(481062, 4235119), (481068, 4235114)]),
        ("lot", [(481099, 4235103), (481107, 4235097), (481118, 4235103), (481108, 4235108)]),
        ("narrows floor", [(482340 + a, 4236020 + b) for a in (-6, 0, 6) for b in (-12, -6, 0, 6, 12)]),
    ):
        v = np.array([fr[(slice(None), *g(*p))] for p in P])
        w = v.max(0)
        print(
            "  %-13s max depth %.2f m at %s, first over .3 m %s, ground %s"
            % (
                nm,
                w.max(),
                ck(ft[w.argmax()]),
                ck(ft[np.argmax(w > 0.3)]) if w.max() > 0.3 else "never",
                sorted(set(round(float(z[g(*p)]), 1) for p in P))[:4],
            )
        )

# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["pillow","numpy","scipy"]
# ///
"""Weekly mule deer counts at two crossings, measured from the bars in Figures 2 and 3 of Cramer (November 2019), US 191
Monticello Wildlife Mitigation Monitoring Final Report, for the Utah Department of Transportation. The report prints the totals but not the weeks,
so each week is read to the nearest pixel, about 2 deer at the arch and 1 at the culvert, then checked against the totals.

counts.py ARCH.png CULVERT.png      the two figures, taken out of the PDF with pdfimages
"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import find_objects, label
WEEKS = [(2018, w) for w in range(5, 53)] + [(2019, w) for w in range(1, 30)]
# base line, a labeled grid line and its value, the first bar and the last one with their weeks, then the printed totals
FIG = dict(arch=(540, 55, 1200, 134.5, 1257.5, 73, (22_947, 22_528)), culvert=(540, 21.5, 400, 140.5, 1251, 76, (5_900, 2_830)))
out = {}
for (name, (base, top, value, x0, x1, last, want)), path in zip(FIG.items(), sys.argv[1:]):
    a = np.asarray(Image.open(path).convert("RGB")).astype(int); r, g, b = a[..., 0], a[..., 1], a[..., 2]; per = value / (base - top); rows = []
    for ink, total, shift in (((b > 150) & (r < 120), want[0], 0), ((r > 200) & (g < 170) & (b < 100), want[1], 4.2)):
        v = np.zeros(len(WEEKS)); lab, _ = label(ink)
        for s in find_objects(lab):
            y, x = s
            if x.stop - x.start > 8: continue  # the key
            k = round(((x.start + x.stop) / 2 - shift - x0) / (x1 - x0) * last); v[k] = (base - y.start) * per
        miss = v.sum() / total - 1; print(name, "bars", int((v > 0).sum()), "sum", round(v.sum()), "printed", total, f"{miss:+.2%}"); assert abs(miss) < .015; rows.append(np.round(v).astype(int).tolist())
    out[name] = dict(seen=rows[0], through=[min(p, q) for p, q in zip(*rows)], total=want[0], passed=want[1])
json.dump(dict(weeks=WEEKS, off=dict(arch=[[2018, 28], [2018, 40]]), **out), open(Path(__file__).parent.parent / "data/counts.json", "w"), separators=(",", ":"))
print({k: (max(v["seen"]), WEEKS[int(np.argmax(v["seen"]))], max(v["through"])) for k, v in out.items()})

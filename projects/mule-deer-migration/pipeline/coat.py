# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy","scipy","pillow"]
# ///
"""Warp a side-on doe photograph into the model's side view, one millimetre a pixel, so the body can wear a real coat."""
import os, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy.interpolate import RBFInterpolator
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates
H = Path(os.environ["MULE_DEER"]) / "3d"; im = Image.open(H.parent / "photos/4-doe-and-fawn.jpg").convert("RGB"); K = im.width / 1500; dbg = Path(sys.argv[1])
poly = [(238,205),(262,199),(285,182),(320,169),(350,170),(400,182),(470,197),(530,212),(590,232),(628,254),(655,300),(650,350),(635,395),(600,418),(585,408),(563,380),(546,376),(534,420),(526,475),(512,475),(509,430),(509,392),(480,389),(450,382),(410,376),(372,368),(345,360),(329,373),(291,413),(268,455),(266,484),(226,484),(221,421),(251,391),(276,355),(262,320),(244,280),(238,240)]
marks = [((262,198),(-.505,.855)),((320,167),(-.36,.945)),((430,187),(-.10,.935)),((530,211),(.13,.93)),((592,231),(.27,.925)),((650,300),(.385,.80)),((640,385),(.385,.62)),((602,418),(.33,.565)),((546,376),(.225,.555)),((509,390),(.145,.535)),((450,383),(0,.515)),((375,369),(-.13,.535)),((330,373),(-.195,.525)),((291,414),(-.295,.43)),((267,456),(-.385,.335)),((266,484),(-.395,.27)),((226,484),(-.452,.27)),((219,421),(-.468,.345)),((250,391),(-.425,.42)),((276,355),(-.40,.51)),((243,280),(-.525,.70)),((510,475),(.17,.285)),((529,475),(.222,.285)),((236,240),(-.53,.79))]
a = np.asarray(im).astype("float32") / 255; m = Image.new("L", im.size); ImageDraw.Draw(m).polygon([(x * K, y * K) for x, y in poly], fill=255); m = distance_transform_edt(np.asarray(m) > 0) > 7
lin = a ** 2.2; lin *= np.array([1.21, 1.0, .70], "float32")                       # open shade is blue; bring the white rump back to neutral
box = (slice(int(140 * K), int(510 * K)), slice(int(190 * K), int(690 * K))); lin, m = lin[box], m[box]; oy, ox = box[0].start, box[1].start
_, (iy, ix) = distance_transform_edt(~m, return_indices=True); fill = lin[iy, ix]; soft = np.stack([gaussian_filter(fill[..., c], 14) for c in range(3)], -1); d = distance_transform_edt(~m); w = np.clip(d / 24, 0, 1)[..., None]; src = fill * (1 - w) + soft * w
W, HH, X0, Y1 = 1024, 768, -.60, 1.0; res = 1 / 1000
gx, gy = np.meshgrid(X0 + (np.arange(W) + .5) * res, Y1 - (np.arange(HH) + .5) * res); f = RBFInterpolator(np.array([q for _, q in marks]), np.array([p for p, _ in marks], float) * K, kernel="thin_plate_spline", smoothing=1e-4)
g = f(np.c_[gx[::8, ::8].ravel(), gy[::8, ::8].ravel()]).reshape(HH // 8, W // 8, 2); from scipy.ndimage import zoom
sx, sy = (zoom(g[..., k], 8, order=1, mode="nearest", grid_mode=True) for k in (0, 1)); out = np.stack([map_coordinates(src[..., c], [sy - oy, sx - ox], order=1, mode="nearest") for c in range(3)], -1); inside = map_coordinates(m.astype("float32"), [sy - oy, sx - ox], order=1)
low = np.stack([gaussian_filter(out[..., c], 90) for c in range(3)], -1); out *= (low.mean() / low.mean(-1, keepdims=True)) ** .25             # ease the light falloff only
s = lambda v: (np.clip(v, 0, 1) ** (1 / 2.2) * 255).astype("uint8"); Image.fromarray(s(out)).save(H / "data/coat.jpg", quality=90)
# a patch of bare hair, evened out and made to repeat, for the places the photograph cannot see
y0, x0, n = int(265 * K), int(432 * K), 288; t = np.asarray(im).astype("float32")[y0:y0 + n, x0:x0 + n].mean(-1); t -= gaussian_filter(t, 16); r = np.arange(n) / n; q = np.clip(np.minimum(r, 1 - r) * 5, 0, 1); q = q[:, None] * q[None]; t = (t * q + np.roll(t, (n // 2, n // 2), (0, 1)) * (1 - q)) / np.sqrt(q**2 + (1 - q) ** 2); t = np.clip(128 + t / t.std() * 34, 0, 255).astype("uint8"); Image.fromarray(t).resize((256, 256), Image.LANCZOS).save(H / "data/hair.png")
v = Image.fromarray(s(out)); dr = ImageDraw.Draw(v)
for _, (x, y) in marks: dr.ellipse([(x - X0) / res - 4, (Y1 - y) / res - 4, (x - X0) / res + 4, (Y1 - y) / res + 4], outline="red")
c = Image.new("RGB", (W + 512, HH)); c.paste(v, (0, 0)); c.paste(Image.fromarray(np.tile(t, (2, 2))[:512, :512]).convert("RGB"), (W, 0)); o = im.resize((1500, round(im.height / K))); ImageDraw.Draw(o).polygon(poly, outline="red"); c.paste(o.crop((190, 140, 700, 396)), (W, 512)); c.save(dbg)
P = lambda x, y, r=.02: s(out[int((Y1 - y - r) / res):int((Y1 - y + r) / res), int((x - r - X0) / res):int((x + r - X0) / res)].reshape(-1, 3).mean(0)); print({n: P(*v).tolist() for n, v in dict(back=(-.1, .88), side=(0, .72), low=(-.02, .60), tan=(-.30, .70), elbow=(.12, .58), leg=(.19, .42), gaskin=(-.33, .50), neck=(.32, .80), brisket=(.31, .60)).items()}); print("hair std", t.std(), "white rump", s(out)[170:200, 95:110].reshape(-1, 3).mean(0))

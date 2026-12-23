# Four ground scans from Poly Haven (CC0) for slope.js. Each picture is four squares: slope across, slope up, tone and height.
from paths import O
import numpy as np, io, os, requests
from PIL import Image

A = {"User-Agent": "ground-scans/1.0"}
OUT = os.path.join(O, "../tex")
fx = np.hypot(*np.meshgrid(np.fft.fftfreq(1024) * 1024, np.fft.fftfreq(1024) * 1024))


def level(a):
    # take out slow changes, so the repeat does not show
    f = np.fft.fft2(a)
    m = f[0, 0]
    f *= 1 - np.exp(-((fx / 4) ** 2))
    f[0, 0] = m
    return np.fft.ifft2(f).real


for name, scan, quality in (
    ("chips", "red_mud_stones", 52),
    ("cobbles", "ganges_river_pebbles", 72),
    ("mud", "mud_cracked_dry_riverbed_002", 62),
    ("shards", "river_small_rocks", 72),
):
    f = requests.get("https://api.polyhaven.com/files/" + scan, headers=A, timeout=60).json()
    get = lambda k, mode: np.asarray(
        Image.open(io.BytesIO(requests.get(f[k]["1k"]["jpg"]["url"], headers=A, timeout=60).content)).convert(mode)
    ).astype(float)
    tone = (get("Diffuse", "RGB") / 255) ** 2.2 @ [0.3, 0.59, 0.11]
    tone = np.exp(level(np.log(tone + 0.01)))
    tone = np.clip((tone / np.median(tone)) ** 0.7 * 0.42 * (0.35 + 0.65 * get("AO", "L") / 255), 0, 1)
    h = level(get("Displacement", "L"))
    lo, hi = np.percentile(h, [1, 99])
    n = get("nor_gl", "RGB")
    o = np.block([[n[..., 0], n[..., 1]], [tone * 255, np.clip((h - lo) / (hi - lo), 0, 1) * 255]])
    Image.fromarray(o.round().astype("u1")).convert("RGB").save(f"{OUT}/ground_{name}.webp", quality=quality, method=6)

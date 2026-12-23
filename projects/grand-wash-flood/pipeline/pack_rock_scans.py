# Five cliff scans from Poly Haven (CC0) for rock.js, three numbers a pixel: slope across, slope up and brightness.
from paths import O
import numpy as np, io, os, requests
from PIL import Image
from scipy.ndimage import gaussian_filter

A = {"User-Agent": "rock-scans/1.0"}
for n in ("marble_cliff_05", "marble_cliff_04", "marble_cliff_03", "cliff_side", "rock_surface"):
    f = requests.get("https://api.polyhaven.com/files/" + n, headers=A, timeout=60).json()
    im = [
        np.asarray(
            Image.open(io.BytesIO(requests.get(f[k]["1k"]["jpg"]["url"], headers=A, timeout=60).content)).convert("RGB")
        ).astype(float)
        for k in ("Diffuse", "nor_gl")
    ]
    a = im[0] / 255
    a = np.where(a < 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4) @ [0.3, 0.59, 0.11]
    # take out the broad light and dark, so repeats do not show, and store the middle brightness as 1
    b = a / gaussian_filter(a, 150, mode="wrap")
    b = np.sqrt(np.clip(b / np.median(b) / 2.4, 0, 1))
    o = np.dstack([im[1][..., 0], im[1][..., 1], b * 255]).clip(0, 255).astype("u1")
    Image.fromarray(o).save(os.path.join(O, "../tex/rock_" + n + ".jpg"), quality=80, subsampling=0)

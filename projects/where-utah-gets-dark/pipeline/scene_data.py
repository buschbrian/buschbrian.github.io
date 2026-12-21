"""Write the web data for the 3D scene: land, lights, stars, Milky Way, and one view for each place."""
import gzip
import json
import os
import sys

os.environ["OPENCV_IO_ENABLE_OPENEXR"] = "1"
import cv2
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from common import DATA, ROOT, WORK
from scatter import ELEV

OUT = os.path.join(os.path.dirname(HERE), "data")
FILM = ROOT / "film" / "data"
SKY_ROWS = np.concatenate([np.arange(0, 12, 0.5), np.arange(12, 32, 2), np.arange(32, 90.1, 58 / 13)])  # 48 elevations
LOW, HIGH = -2.5, 2.0  # log10 range of the glow bytes


def save(a, path, quality=101, **_):
    """Write webp with OpenCV. Quality above 100 is lossless."""
    ok = cv2.imwrite(str(path), a if a.ndim == 2 else a[..., ::-1], [cv2.IMWRITE_WEBP_QUALITY, quality])
    assert ok, path
    print(os.path.basename(path), a.shape, round(os.path.getsize(path) / 1024), "KB")


def fill_up(a, sky):
    """Repeat the top land value up each column, so the image has no false edge at the skyline."""
    first = np.argmax(~sky, axis=0)
    rows = np.arange(a.shape[0])[:, None]
    return np.where(rows < first[None], np.take_along_axis(a, first[None], 0), a)


def encode_log(v, low=LOW, high=HIGH):
    return np.clip((np.log10(np.maximum(v, 1e-9)) - low) / (high - low) * 255, 0, 255).round().astype("u1")


def view(pid, folder, width=4096, quality=80):
    z = np.load(WORK / f"pano-{pid}.npz")
    far = z["distance"].astype("f4")
    sky = ~np.isfinite(far)
    natural = fill_up(z["natural"].astype("f4"), sky)
    town = fill_up(z["town"], sky)
    far = fill_up(np.where(sky, 200, far), sky)
    bands = [np.clip((natural - 0.4) / 0.6, 0, 1) * 255, encode_log(town), np.clip(np.log10(np.maximum(far, 0.01) / 0.01) / 4.31, 0, 1) * 255]
    sheet = np.concatenate([b.astype("u1") for b in bands])
    save(sheet, os.path.join(folder, f"{pid}.webp"), quality=quality)
    glow = np.load(WORK / f"sky-{pid}.npy")
    glow = (np.roll(glow, 1, 1) + glow * 2 + np.roll(glow, -1, 1)) / 4
    rows = np.array([[np.interp(e, ELEV, glow[:, a]) for a in range(360)] for e in np.maximum(SKY_ROWS, ELEV[0])])
    line = np.round(z["skyline"] * 100).astype("<i2")
    with open(os.path.join(folder, f"{pid}.bin"), "wb") as f:
        f.write(line.tobytes() + encode_log(rows).tobytes())


def land():
    from relief import CELL, H, RES, W, X0, Y0, glow
    from tone import encode, masks, ramp
    from scipy.ndimage import gaussian_filter

    z = np.load(ROOT / "work" / "print_light.npz")
    step = 2
    take = lambda a: a[: H // step * step, : W // step * step].reshape(H // step, step, W // step, step).mean((1, 3))
    natural = take(z["natural"])
    utah, water = masks(step)
    s = (natural / 0.93) ** 2.4
    s = np.where(water > 0.5, 0.72, s)
    off = ramp()[60] * (0.10 + 0.98 * s)[..., None]
    soft = gaussian_filter(utah, 0.6)[..., None]
    off = (encode(off * (0.42 + 0.58 * soft)) * 255).astype("u1")
    on = np.asarray(Image.open(ROOT / "print" / "base.png").resize((W // step, H // step), Image.LANCZOS))
    size = (2048, round(2048 * H / W))
    for name, a in (("land-on", on), ("land-off", off)):
        save(np.asarray(Image.fromarray(a).resize(size, Image.LANCZOS)), os.path.join(OUT, f"{name}.webp"), quality=88)
        Image.fromarray(a).save(FILM / f"{name}.png")
    pad = 256
    t = np.load(ROOT / "work" / f"terrain_{W + 2 * pad}x{H + 2 * pad}.npy", mmap_mode="r")[pad:-pad, pad:-pad]
    for folder, n in ((OUT, 640), (FILM, 1600)):
        e = cv2.resize(np.asarray(t), (n, round(n * H / W)), interpolation=cv2.INTER_AREA)
        q = np.clip(np.round(e), 0, 65535).astype("u2")
        save(np.stack([q >> 8, q & 255, np.zeros_like(q)], -1).astype("u1"), os.path.join(folder, "height.webp"), quality=101)
    _, lights, _ = glow()
    save(encode_log(lights, -0.5, 2.7), os.path.join(OUT, "lights.webp"), quality=101)
    from furniture import FWD
    places = json.load(open(DATA / "glow.json"))["places"]
    stand = json.load(open(DATA / "skylines.json"))
    out = []
    for p in places:
        e, n = FWD.transform(p["lon"], p["lat"])
        s = stand[p["id"]]
        out.append(dict(id=p["id"], name=p["name"], category=p["category"], viewpoint=p["viewpoint"], lat=s.get("lat", p["lat"]), lon=s.get("lon", p["lon"]), eye=s["eye"],
                        x=round((e - X0) / (W * RES), 5), y=round((Y0 - n) / (H * RES), 5), alr=p["alr"], hidden=s["hidden"], far=p["beyond_100km"],
                        rose=[round(v / sum(p["rose"]), 4) for v in np.array(p["rose"]).reshape(36, 2).sum(1).tolist()],
                        towns=[[t["name"], t["share"]] + ([round(t["km"]), round(t["bearing"])] if "km" in t else []) for t in p["towns"][:9]]))
    towns = []
    for name, lat, lon, *_ in __import__("furniture").TOWNS:
        e, n = FWD.transform(lon, lat)
        towns.append([name, round((e - X0) / (W * RES), 5), round((Y0 - n) / (H * RES), 5)])
    json.dump(dict(width_km=round(W * RES / 1000, 2), height_km=round(H * RES / 1000, 2), sky_rows=[round(float(v), 2) for v in SKY_ROWS], glow_range=[LOW, HIGH],
                   view=dict(low=-40, high=35), places=out, towns=towns), open(os.path.join(OUT, "places.json"), "w"), separators=(",", ":"))


def stars():
    rows = []
    for line in gzip.open(DATA / "bsc5.dat.gz", "rt", errors="ignore"):
        try:
            m = float(line[102:107])
            ra = (int(line[75:77]) + int(line[77:79]) / 60 + float(line[79:83]) / 3600) * 15
            de = (-1 if line[83] == "-" else 1) * (int(line[84:86]) + int(line[86:88]) / 60 + int(line[88:90]) / 3600)
        except ValueError:
            continue
        bv = line[109:114].strip()
        rows.append((m, ra, de, float(bv) if bv else 0.6))
    rows.sort()
    a = np.array(rows)
    a = a[(a[:, 0] < 6.6) & (a[:, 2] > -56)]
    q = np.stack([np.round(a[:, 1] / 360 * 65535), np.round((a[:, 2] + 90) / 180 * 65535), np.round((a[:, 0] + 2) * 1000), np.round((a[:, 3] + 1) * 1000)], -1).clip(0, 65535).astype("<u2")
    q.tofile(os.path.join(OUT, "stars.bin"))
    print("stars", len(q))


def milky_way():
    a = cv2.imread(str(DATA / "milkyway_2020_4k.exr"), cv2.IMREAD_UNCHANGED)[..., :3][..., ::-1]
    for folder, w in ((OUT, 2048), (FILM, 4096)):
        b = cv2.resize(a, (w, w // 2), interpolation=cv2.INTER_AREA)
        v = (1 - np.exp(-1.25 * b / np.percentile(b, 99.7))) ** (1 / 2.2)  # keeps detail in the bright center
        save((v * 255).round().astype("u1"), os.path.join(folder, "milkyway.webp"), quality=82)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(FILM, exist_ok=True)
    todo = sys.argv[1:] or ["land", "stars", "milky", "views"]
    if "land" in todo:
        land()
    if "stars" in todo:
        stars()
    if "milky" in todo:
        milky_way()
    if "views" in todo:
        for p in json.load(open(DATA / "glow.json"))["places"]:
            view(p["id"], OUT)

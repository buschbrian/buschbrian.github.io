"""Place the roses, labels, title and keys for the print, and write them for the Illustrator script. Units: points."""
import json
import os
import sys

import geopandas as gpd
import numpy as np
from pyproj import Transformer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import DATA, ROOT
from relief import BLEED, DPI, INCHES, RES, SCALE, X0, Y0
from tone import HIGH, LOW, encode, ramp

PT = 72 / DPI
R = 25.0
FULL = 0.25  # share of the glow that fills a petal to the ring
FWD = Transformer.from_crs(4326, 26912, always_xy=True)

# Label side for each rose, then an offset in points.
SIDE = {"antelope-island": "L", "arches": "T", "bluff": "R", "bryce-canyon": "R", "canyonlands": "L", "capitol-reef": "R", "castle-valley": "R",
        "cedar-breaks": "R", "dead-horse-point": "L", "dinosaur": "R", "east-canyon": "L", "fremont-indian": "L", "goblin-valley": "L", "goosenecks": "L",
        "helper": "L", "hovenweep": "T", "jordanelle": "R", "moab": "R", "natural-bridges": "L", "north-fork": "R", "rainbow-bridge": "L", "rockport": "R",
        "snow-canyon": "T", "springdale": "R", "steinaker": "T", "timpanogos-cave": "L", "torrey": "L", "zion": "R"}
SHORT = {"Antelope Island State Park": "Antelope Island", "Arches National Park": "Arches", "Bryce Canyon National Park": "Bryce Canyon", "Canyonlands National Park": "Canyonlands",
         "Capitol Reef National Park": "Capitol Reef", "Cedar Breaks National Monument": "Cedar Breaks", "Dead Horse Point State Park": "Dead Horse Point",
         "Dinosaur National Monument": "Dinosaur", "East Canyon State Park": "East Canyon", "Fremont Indian State Park": "Fremont Indian", "Goblin Valley State Park": "Goblin Valley",
         "Goosenecks State Park": "Goosenecks", "Hovenweep National Monument": "Hovenweep", "Jordanelle State Park": "Jordanelle", "Natural Bridges National Monument": "Natural Bridges",
         "Rainbow Bridge National Monument": "Rainbow Bridge", "Rockport State Park": "Rockport", "Snow Canyon State Park": "Snow Canyon", "Steinaker State Park": "Steinaker",
         "Timpanogos Cave National Monument": "Timpanogos Cave", "Zion National Park": "Zion"}
MOVE = {"torrey": (-14, 9), "capitol-reef": (8, -5), "arches": (-3, -8), "castle-valley": (13, -8), "dead-horse-point": (-3, 3)}  # small shifts, in points, so two roses do not overlap
TOWNS = [("Salt Lake City", 40.760, -111.891, "L", -8), ("Ogden", 41.223, -111.973, "L", -4), ("Provo", 40.234, -111.659, "R", 6), ("Logan", 41.735, -111.834, "R", 6), ("Tooele", 40.531, -112.298, "L", -4),
         ("Vernal", 40.455, -109.529, "R", 6), ("Roosevelt", 40.299, -109.989, "B", 0), ("Price", 39.600, -110.811, "R", 6), ("Delta", 39.352, -112.577, "L", -5), ("Nephi", 39.710, -111.836, "L", -5),
         ("Richfield", 38.773, -112.084, "R", 6), ("Fillmore", 38.969, -112.324, "L", -5), ("Beaver", 38.277, -112.641, "L", -5), ("Milford", 38.397, -113.011, "L", -5), ("Cedar City", 37.677, -113.062, "L", -8),
         ("St. George", 37.108, -113.584, "R", 14), ("Kanab", 37.047, -112.526, "R", 5), ("Panguitch", 37.823, -112.436, "L", -5), ("Escalante", 37.770, -111.602, "R", 5), ("Hanksville", 38.373, -110.714, "R", 5),
         ("Green River", 38.995, -110.162, "R", 6), ("Monticello", 37.871, -109.343, "R", 6), ("Blanding", 37.624, -109.478, "R", 6), ("Wendover", 40.737, -114.037, "R", 6),
         ("Page", 36.914, -111.456, "R", 6), ("Grand Junction", 39.064, -108.551, "L", -14), ("Evanston", 41.268, -110.963, "R", 7), ("Rock Springs", 41.587, -109.203, "R", 10), ("Kayenta", 36.728, -110.254, "R", 6), ("Mesquite", 36.805, -114.067, "R", 8), ("Cortez", 37.349, -108.586, "L", -6)]


def xy(lat, lon):
    e, n = FWD.transform(lon, lat)
    return (e - X0) / RES * PT - BLEED * 72, (Y0 - n) / RES * PT - BLEED * 72


def petals(rose, radius, cx=0.0, cy=0.0):
    """Wedges of 10 degrees. Petal area follows the share of the glow from that direction."""
    r = np.array(rose).reshape(36, 2).sum(1)
    r = r / r.sum()
    out = []
    for i, v in enumerate(r):
        if v < 0.002:
            continue
        length = radius * np.sqrt(v / FULL)
        a = np.radians(np.linspace(i * 10 + 0.6, i * 10 + 9.4, 5))
        out.append([[cx, cy]] + [[round(float(cx + length * np.sin(t)), 2), round(float(cy - length * np.cos(t)), 2)] for t in a])
    return out


def reading(p):
    if p["beyond_100km"] > 0.5:
        return f'{p["beyond_100km"]:.0%} from over 100 km away'
    parts = []
    for t in p["towns"][:2]:
        name = "Lights outside towns" if t["name"] == "Outside towns" else t["name"].split(",")[0].split("-")[0]
        parts.append(f'{name} {t["share"]:.0%}')
    if parts[0].startswith("Lights") is False and parts[1].startswith("Lights"):
        parts[1] = "outside towns" + parts[1][len("Lights outside towns"):]
    return ", ".join(parts)


def lines(frame, state):
    out = []
    for g in frame.geometry:
        for part in getattr(g, "geoms", [g]):
            q = np.array(part.exterior.coords)
            pts = np.stack([(q[:, 0] - X0) / RES * PT - 9, (Y0 - q[:, 1]) / RES * PT - 9], -1).round(2)
            if (pts[:, 0].max() > -9) and (pts[:, 0].min() < 1737) and (pts[:, 1].max() > -9) and (pts[:, 1].min() < 2601):
                out.append(dict(state=state, pts=pts.tolist()))
    return out


def main():
    glow = json.load(open(DATA / "glow.json"))["places"]
    roses = []
    for p in glow:
        x, y = xy(p["lat"], p["lon"])
        mx, my = MOVE.get(p["id"], (0, 0))
        roses.append(dict(id=p["id"], x=round(x + mx, 2), y=round(y + my, 2), at=[round(x, 2), round(y, 2)], r=R, petals=petals(p["rose"], R), name=SHORT.get(p["name"], p["name"]), detail=reading(p), side=SIDE[p["id"]]))
    towns = [dict(name=n, x=round(xy(a, o)[0], 2), y=round(xy(a, o)[1], 2), side=s, dx=d) for n, a, o, s, d in TOWNS]
    st = gpd.read_file(f"zip://{DATA}/cb_state.zip").to_crs(26912)
    st["geometry"] = st.geometry.simplify(60)
    lut = ramp(256)
    stops = [[round(100 * i / 12, 1), (encode(lut[int(i / 12 * 255 * 0.97)] * 1.02) * 255).round().astype(int).tolist()] for i in range(13)]
    tick = lambda v: (np.log10(v) - LOW) / (HIGH - LOW)
    bryce = next(p for p in glow if p["id"] == "bryce-canyon")
    data = dict(size=[INCHES[0] * 72, INCHES[1] * 72], scale=SCALE, base=str(ROOT / "print" / "base.png").replace("\\", "/"), out=str(ROOT / "print").replace("\\", "/"),
                roses=roses, towns=towns, borders=lines(st[st["STUSPS"] == "UT"], "UT") + lines(st[st["STUSPS"].isin(["NV", "ID", "WY", "CO", "NM", "AZ"])], "other"),
                ramp=stops, ticks=[[round(float(tick(v)), 4), t] for v, t in ((0.01, "1/100"), (0.1, "1/10"), (1, "equal"), (10, "10 times"), (50, "50"))],
                key=dict(petals=petals(bryce["rose"], 92), r=92, detail=[dict(name=t["name"], share=t["share"], bearing=t.get("bearing")) for t in bryce["towns"][:6]]),
                km=round(1000 / RES * PT, 4))
    path = ROOT / "print" / "furniture.js"
    path.write_text("var DATA = " + json.dumps(data) + ";", encoding="utf-8")
    for r in roses:
        print(f'{r["name"][:20]:21}{r["x"]:7.0f}{r["y"]:7.0f}  {r["detail"]}  petals {len(r["petals"])}')
    print(data["key"]["detail"])


if __name__ == "__main__":
    main()

"""Work out the sky glow at each certified place: total, bearing, source towns and all-sky brightness."""
import csv
import json
import os
import sys

import geopandas as gpd
import numpy as np
import rasterio.features
from affine import Affine

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from common import DATA, RADIUS_KM, WINDOW, WORK, grid, lit, polar, weight
from scatter import ELEV, RINGS, kernels

STATES = {"UT", "NV", "AZ", "CO", "NM", "WY", "ID", "CA", "OR", "MT", "NE", "KS", "TX"}


def town_labels(shape, tr):
    """Give each cell the census urban area, or else the census place, within 2 km."""
    box = tuple(WINDOW)
    ua = gpd.read_file(f"zip://{DATA}/cb_ua.zip", bbox=box)
    col = next(c for c in ua.columns if c.upper().startswith("NAME20") or c.upper() == "NAME")
    pl = gpd.read_file(f"zip://{DATA}/cb_place.zip", bbox=box)
    pl = pl[pl["STUSPS"].isin(STATES)]
    names, labels = ["Outside towns"], np.zeros(shape, "i4")
    index = {}
    affine = Affine(*tr)
    for frame, name in ((pl, lambda r: f'{r["NAME"]}, {r["STUSPS"]}'), (ua, lambda r: r[col])):
        frame = frame.to_crs(5070)
        frame["geometry"] = frame.geometry.buffer(2000)
        frame = frame.to_crs(4326).iloc[np.argsort(frame.geometry.area.values)[::-1]]
        shapes = []
        for _, r in frame.iterrows():
            town = name(r).replace("--", "-")
            if town not in index:  # an urban area and its main city can share a name
                index[town] = len(names)
                names.append(town)
            shapes.append((r.geometry, index[town]))
        layer = rasterio.features.rasterize(shapes, shape, transform=affine, fill=0, dtype="i4")
        labels = np.where(layer > 0, layer, labels)
    return labels, names


def main():
    z = np.load(DATA / "lights.npz")
    tr = tuple(z["tr"])
    light, background = lit(z["median"])
    lat, lon, area = grid(light.shape, tr)
    labels, names = town_labels(light.shape, tr)
    n = len(names)
    clat = np.bincount(labels.ravel(), (light * lat).ravel(), n)
    clon = np.bincount(labels.ravel(), (light * lon).ravel(), n)
    total = np.maximum(np.bincount(labels.ravel(), light.ravel(), n), 1e-9)
    clat, clon = clat / total, clon / total
    mids, kern = kernels()
    kern_f = np.fft.rfft(kern, axis=2)
    out = []
    for p in csv.DictReader(open(os.path.join(HERE, "places.csv"), encoding="utf-8")):
        plat, plon = float(p["lat"]), float(p["lon"])
        d, b = polar(plat, plon, lat, lon)
        use = (light > 0) & (d <= RADIUS_KM)
        w = (light * weight(d) * area)[use]
        du, bu, lu = np.maximum(d[use], 0.4501), b[use], labels[use]
        alr = float(w.sum())
        by = np.bincount(lu, w, n)
        order = [i for i in np.argsort(-by) if by[i] / alr > 0.004][:14]
        far = np.bincount(lu, w * du, n) / np.maximum(by, 1e-12)
        sx, sy = np.bincount(lu, w * np.sin(np.radians(bu)), n), np.bincount(lu, w * np.cos(np.radians(bu)), n)
        towns = []
        for i in order:
            t = dict(name=names[i], share=round(float(by[i] / alr), 4))
            if i:
                dk, bk = polar(plat, plon, np.array([[clat[i]]]), np.array([[clon[i]]]))
                t.update(km=round(float(dk[0, 0]), 1), bearing=round(float(np.degrees(np.arctan2(sx[i], sy[i])) % 360), 1),
                         lat=round(float(clat[i]), 4), lon=round(float(clon[i]), 4))
            towns.append(t)
        ring = np.clip(np.digitize(du, RINGS) - 1, 0, len(mids) - 1)
        hist = np.zeros((len(mids), 360))
        np.add.at(hist, (ring, bu.astype(int) % 360), w)
        hf = np.fft.rfft(hist, axis=1)
        sky = np.fft.irfft((hf[:, None, :] * kern_f).sum(0), 360, axis=1).astype("f4")  # [elevation, bearing], 1 = natural average
        rose = np.histogram(bu, 72, (0, 360), weights=w)[0]
        beyond = float(w[du > 100].sum() / alr)
        out.append(dict(p, lat=plat, lon=plon, alr=round(alr, 4), beyond_100km=round(beyond, 3), own=round(float(w[du < 5].sum() / alr), 3),
                        rose=[round(float(v), 6) for v in rose], towns=towns))
        np.save(WORK / f'sky-{p["id"]}.npy', sky)
        lead = ", ".join(f'{t["name"]} {t["share"]:.0%}' for t in towns[:4])
        print(f'{p["name"][:32]:33}{alr:7.3f}  >100 km {beyond:4.0%}  <5 km {out[-1]["own"]:4.0%}  {lead}')
    json.dump(dict(background=round(background, 3), elevations=ELEV.tolist(), places=out), open(DATA / "glow.json", "w"), indent=1)


if __name__ == "__main__":
    main()

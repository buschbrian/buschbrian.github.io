"""Compare the sky glow model with National Park Service all-sky camera nights (nsdmap.geojson)."""
import json
import os
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import DATA, grid, lit, polar, weight
from lights import read

# Nights that Duriscoe et al. (2018, table 1) used to fit the model. They are not an independent test.
FITTED = [(-119.0639, 37.68, 201507), (-111.4309, 35.0271, 201607), (-108.3674, 37.2363, 201409), (-98.824, 30.5028, 201508),
          (-105.724, 40.4143, 201608), (-114.7902, 35.4713, 201605), (-116.2557, 34.3103, 201702), (-116.2892, 33.1636, 201503),
          (-114.3353, 36.0043, 201605), (-114.4693, 36.3201, 201606), (-116.6659, 34.3859, 201502), (-116.6451, 33.3402, 201501),
          (-117.0683, 34.44, 201502), (-116.8602, 33.3487, 201502), (-117.5579, 34.6353, 201502), (-116.8792, 33.1235, 201502),
          (-115.4154, 36.4259, 201606), (-114.7528, 36.1836, 201606), (-117.3632, 33.6216, 201502), (-117.108, 33.8285, 201502),
          (-114.8338, 36.1517, 201606), (-117.2692, 33.713, 201502), (-117.7591, 34.218, 201302), (-115.3069, 36.3277, 201606)]


def nights():
    for f in json.load(open(DATA / "nsdmap.geojson", encoding="utf-8-sig"))["features"]:
        p = f["properties"]
        if not f["geometry"] or not p.get("MID_DATE_LMT"):
            continue
        lon, lat = f["geometry"]["coordinates"][:2]
        m, d, y = (int(v) for v in p["MID_DATE_LMT"].split("/"))
        text = str(p["ALR_POS"]).strip()
        if not (-121 < lon < -103 and 31 < lat < 47) or (y, m) < (2012, 4) or (y, m) > (2025, 6) or not text:
            continue
        ym = y * 100 + m
        fitted = any(abs(lon - a) < .03 and abs(lat - b) < .03 and abs(ym - c) <= 1 for a, b, c in FITTED)
        yield dict(id=p["DNIGHT"], site=p["SITE_NAME"], unit=p["NPS_UNIT"], lon=lon, lat=lat, ym=str(ym), fitted=fitted,
                   below=text.startswith("<"), observed=0.005 if text.startswith("<") else float(text))


def model(n):
    dlon = 2.75 / np.cos(np.radians(n["lat"]))
    try:
        a, tr = read(n["ym"], (n["lon"] - dlon, n["lat"] - 2.75, n["lon"] + dlon, n["lat"] + 2.75))
    except Exception as e:
        return dict(n, error=str(e)[:80])
    light, _ = lit(a)
    lat, lon, area = grid(a.shape, tr)
    d, _ = polar(n["lat"], n["lon"], lat, lon)
    return dict(n, modeled=float((light * weight(d) * area).sum()))


def fit(rows):
    o, m = (np.array([r[k] for r in rows]) for k in ("observed", "modeled"))
    e = np.log10(np.maximum(m, 1e-3) / np.maximum(o, 5e-3))
    return dict(n=len(rows), r_log=round(float(np.corrcoef(np.log10(np.maximum(o, 5e-3)), np.log10(np.maximum(m, 1e-3)))[0, 1]), 3),
                within_2x=round(float((np.abs(e) < np.log10(2)).mean()), 2), median_ratio=round(float(10 ** np.median(e)), 2),
                mean_abs=round(float(np.abs(m - o).mean()), 3))


if __name__ == "__main__":
    with ThreadPoolExecutor(6) as pool:
        rows = list(pool.map(model, nights()))
    good = [r for r in rows if "modeled" in r and not r["fitted"]]
    places = defaultdict(list)
    for r in good:
        places[(round(r["lat"] * 50), round(r["lon"] * 50))].append(r)
    sites = [dict(site=v[0]["site"], unit=v[0]["unit"], lat=v[0]["lat"], lon=v[0]["lon"], nights=len(v), low=min(r["observed"] for r in v),
                  high=max(r["observed"] for r in v), observed=float(np.median([r["observed"] for r in v])),
                  modeled=float(np.median([r["modeled"] for r in v]))) for v in places.values()]
    out = dict(nights=fit(good), sites=fit(sites), brighter=fit([s for s in sites if s["observed"] >= .1]), darker=fit([s for s in sites if s["observed"] < .1]),
               fitted_nights=sum(r["fitted"] for r in rows), failed=[r["id"] for r in rows if "error" in r])
    json.dump(dict(summary=out, sites=sites, rows=rows), open(DATA / "validation.json", "w"), indent=1)
    print(json.dumps(out))
    for s in sorted(sites, key=lambda s: s["observed"]):
        print(f'{s["unit"][:24]:25}{s["site"][:26]:27}{s["nights"]:3} {s["observed"]:7.3f} [{s["low"]:.2f}-{s["high"]:.2f}] {s["modeled"]:7.3f}')

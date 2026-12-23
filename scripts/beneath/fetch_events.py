"""Download the USGS event products that a Beneath map uses.

Usage: python fetch_events.py PLACE DATA_DIR
DATA_DIR holds mt/<event id>.json, the USGS event files that prepare_layers.py also reads. For each
earthquake of magnitude 6 or more this saves the ShakeMap, PAGER and finite fault files under
DATA_DIR/products. Files that are already there stay as they are.
"""
import concurrent.futures as cf
import http.client
import json
import struct
import sys
import time
import urllib.request
from pathlib import Path

site, src = Path(sys.argv[1]), Path(sys.argv[2])
out = src / "products"
out.mkdir(exist_ok=True)
s = json.loads((site / "scene.json").read_text())
n, ids = s["count"], s["ids"].split(",")
mag = struct.unpack(f"<{n}f", (site / "quakes.bin").read_bytes()[12 * n : 16 * n])
# Great earthquakes from before the period of the map. They are not in quakes.bin.
older = json.loads((site / "region.mjs").read_text(encoding="utf-8").split("export default", 1)[1]).get("history", [])
jobs, index = [], {}
for event in [ids[i] for i in range(n) if mag[i] >= 5.95] + older:
    pr = json.loads((src / "mt" / f"{event}.json").read_text(encoding="utf-8"))["properties"]["products"]
    best = {k: max(v, key=lambda p: p["preferredWeight"]) for k, v in pr.items()}
    want = {}
    if "shakemap" in best:
        c = best["shakemap"]["contents"]
        name = next((k for k in c if k.endswith("coverage_mmi_medium_res.covjson")), None) or next(k for k in c if k.endswith("/grid.xml") or k == "grid.xml")
        want["shake" + name[name.rfind("."):]] = c[name]["url"]
        info = next((k for k in c if k.endswith("info.json")), None)
        if info:
            want["info.json"] = c[info]["url"]
        rupture = next((k for k in c if k.endswith("rupture.json")), None)
        if rupture and event in older:
            want["rupture.json"] = c[rupture]["url"]
    if "losspager" in best:
        c = best["losspager"]["contents"]
        for name in ("json/exposures.json", "json/alerts.json", "pager.xml"):
            if name in c:
                want["pager_" + name.split("/")[-1]] = c[name]["url"]
    if "finite-fault" in best:
        c = best["finite-fault"]["contents"]
        for name, v in c.items():
            if name.split("/")[-1] in ("FFM.geojson", "basic_inversion.param", "properties.json", "surface_deformation.disp", "complete_inversion.fsp"):
                want["ffm_" + name.split("/")[-1]] = v["url"]
    index[event] = {k: {"source": v["source"], "code": v["code"], "version": v["properties"].get("version"), "status": v["properties"].get("review-status"), "maxmmi": v["properties"].get("maxmmi"), "alert": v["properties"].get("alertlevel"), "updated": v["updateTime"]} for k, v in best.items() if k in ("shakemap", "losspager", "finite-fault")}
    jobs += [(out / event / k, u) for k, u in want.items()]


def get(job):
    path, url = job
    if path.exists():
        return 0
    path.parent.mkdir(exist_ok=True)
    for k in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "map-data-prep"}), timeout=90) as r:
                data = r.read()
            path.write_bytes(data)
            return len(data)
        except (OSError, http.client.HTTPException) as e:
            err = e
            time.sleep(2 + 3 * k)
    print("FAILED", url, err)
    return 0


with cf.ThreadPoolExecutor(4) as pool:
    total = sum(pool.map(get, jobs))
(out / "index.json").write_text(json.dumps(index, indent=1))
(out / "retrieved.txt").write_text(time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()))
print(len(jobs), "files", round(total / 1e6, 1), "MB")

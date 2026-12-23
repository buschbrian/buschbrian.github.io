"""Count what the public catalogs hold for a place, before a "Beneath" map of it is started.

Usage: python scripts/survey-place.py WEST EAST SOUTH NORTH [SLAB2_DIR]
Longitudes may run past 180, so Tonga is 176 192 -26 -13. SLAB2_DIR is the unpacked Slab2 release,
and with it the script lists the plates in the window. See docs/beneath-maps-playbook.md.
"""
import csv
import io
import json
import sys
import time
import urllib.request
from collections import Counter
from pathlib import Path

W, E, S, N = (float(v) for v in sys.argv[1:5])
YEARS = 2000, 2026
USGS = "https://earthquake.usgs.gov/fdsnws/event/1/query?"
BOX = f"&eventtype=earthquake&minlongitude={W:g}&maxlongitude={E:g}&minlatitude={S:g}&maxlatitude={N:g}"
GVP = "https://webservices.volcano.si.edu/geoserver/GVP-VOTW/ows?service=WFS&version=1.0.0&request=GetFeature&outputFormat=application/json&typeName=GVP-VOTW:"


def get(url):
    for k in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "map-data-prep"}), timeout=300) as r:
                return r.read().decode("utf-8")
        except OSError as e:
            err = e
            time.sleep(3 + 4 * k)
    raise err


def inside(lon, lat):
    return any(W <= lon + turn <= E for turn in (-360, 0, 360)) and S <= lat <= N


quakes = []
for year in range(*YEARS):
    rows = list(csv.DictReader(io.StringIO(get(f"{USGS}format=csv&minmagnitude=4.5&starttime={year}-01-01&endtime={year + 1}-01-01{BOX}"))))
    assert len(rows) < 20000
    quakes += [r for r in rows if r["status"].lower() == "reviewed"]
depth = [float(r["depth"] or 0) for r in quakes]
mag = [float(r["mag"]) for r in quakes]
print(f"Earthquakes of magnitude 4.5 or more, {YEARS[0]} through {YEARS[1] - 1}: {len(quakes)}")
print(f"  at 70 km or deeper {sum(d >= 70 for d in depth)}, 300 km or deeper {sum(d >= 300 for d in depth)}, deepest {max(depth, default=0):.0f} km")
print(f"  exactly 10, 33 or 35 km, the default depths: {sum(d in (10, 33, 35) for d in depth)}")
print("  magnitude 6, 7 and 8 or more:", *(sum(m >= least - 0.05 for m in mag) for least in (6, 7, 8)))

faults = json.loads(get(f"{USGS}format=geojson&minmagnitude=6&producttype=finite-fault&starttime={YEARS[0]}-01-01&endtime={YEARS[1]}-01-01{BOX}"))["features"]
print(f"Fault models: {len(faults)}")
for f in sorted(faults, key=lambda f: -f["properties"]["mag"])[:8]:
    p = json.loads(get(f"{USGS}format=geojson&eventid={f['id']}"))["properties"]
    best = max(p["products"]["finite-fault"], key=lambda v: v["preferredWeight"])
    patches = any(name.endswith("FFM.geojson") for name in best["contents"])
    print(f"  {p['mag']} {time.strftime('%Y-%m-%d', time.gmtime(p['time'] / 1000))} {f['id']} {p['title'].split(' - ')[-1]}: {'has' if patches else 'NO'} patch file")

listed = [f["properties"] for f in json.loads(get(GVP + "Smithsonian_VOTW_Holocene_Volcanoes"))["features"]]
listed = {p["Volcano_Number"]: p for p in listed if inside(p["Longitude"], p["Latitude"])}
eruptions = Counter()
for f in json.loads(get(GVP + "Smithsonian_VOTW_Holocene_Eruptions"))["features"]:
    p = f["properties"]
    if p["Volcano_Number"] in listed and p["Activity_Type"] == "Confirmed Eruption" and p["StartDateYear"] < YEARS[1] and max(p["StartDateYear"], p["EndDateYear"] or 0) >= YEARS[0]:
        eruptions[p["Volcano_Number"]] += 1
print(f"Volcanoes: {len(listed)}, with {sum(eruptions.values())} eruptions at {len(eruptions)} of them")
print("  busiest:", ", ".join(f"{listed[k]['Volcano_Name']} {n}" for k, n in eruptions.most_common(6)))
print("  arcs for region.mjs:", ", ".join(f"{k} {n}" for k, n in Counter(p["Subregion"] for p in listed.values()).most_common()))

if len(sys.argv) > 5:
    print("Slab2 plates in the window:")
    for path in sorted(Path(sys.argv[5]).rglob("*_slab2_dep_*.xyz")):
        depths = []
        with open(path) as fh:
            for line in fh:
                lon, lat, z = line.split(",")
                if z.strip().lower() != "nan" and inside(float(lon), float(lat)):
                    depths.append(-float(z))
        if depths:
            print(f"  {path.name[:3]}: {len(depths)} points, {min(depths):.0f} to {max(depths):.0f} km deep")
if W < 180 < E:
    print("The window crosses 180 degrees. The prepare scripts do not handle that yet.")

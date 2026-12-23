"""Build the data behind the volcano and earthquake cards of a Beneath map.

Usage: python prepare_cards.py PLACE DATA_DIR
Needs numpy. Run prepare.py and prepare_layers.py first: this script reads their files and does
not change them. It downloads what is missing into DATA_DIR:

  gvp/eruptions.json    Smithsonian GVP Holocene eruptions, WFS GeoJSON
  usgs_csv/<year>.csv  the USGS catalog as CSV, for the place names

and also reads gvp/volcanoes.json and mt/<event id>.json, as prepare_layers.py does. It writes volcanoes.json, places.json
and places.bin in PLACE.
"""
import csv
import json
import re
import sys
import urllib.request
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

from window import Frame

out, src = Path(sys.argv[1]), Path(sys.argv[2])
region = json.loads((out / "region.mjs").read_text(encoding="utf-8").split("export default", 1)[1])
W, E, S, N = (float(v) for v in region["window"])
frame = Frame(region)
FIRST, AFTER = region["years"]  # the period of the map
EPOCH = datetime(2000, 1, 1, tzinfo=UTC)


def fetch(path, url):
    if not path.exists():
        path.parent.mkdir(exist_ok=True)
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "map-data-prep"}), timeout=180) as r:
            path.write_bytes(r.read())
    return path


# ---------------------------------------------------------------- volcanoes
wfs = "https://webservices.volcano.si.edu/geoserver/GVP-VOTW/ows?service=WFS&version=2.0.0&request=GetFeature&outputFormat=application/json&typeName=GVP-VOTW:"
table = json.loads(fetch(src / "gvp" / "eruptions.json", wfs + "Smithsonian_VOTW_Holocene_Eruptions").read_text(encoding="utf-8"))
listed = {f["properties"]["Volcano_Number"]: f["properties"] for f in json.loads((src / "gvp" / "volcanoes.json").read_text(encoding="utf-8"))["features"]}
drawn = json.loads((out / "layers.json").read_text(encoding="utf-8"))["volcanoes"]
# Some volcanoes are better known by the name of their island, or have their names turned around in the
# list. Each of these comes with a word that has to be in the Smithsonian's own entry.
known_as = region["volcanoNames"]


def seconds(year, month, day):
    return int((datetime(year, month, day, tzinfo=UTC) - EPOCH).total_seconds())


def exact(e):
    """Whether people saw an eruption and its year is certain. Others were dated from their deposits."""
    return int((e["StartEvidenceMethod"] or "").startswith("Observations") and not e["StartDateYearUncertainty"] and not e["StartDateYearModifier"])


def date(e, side):
    """Year, month and day, with 0 for a part that is not known. Where only the month or the year is known,
    the list gives the middle of it and an uncertainty in days."""
    year, month, day, days = (e[f"{side}Date{k}"] or 0 for k in ("Year", "Month", "Day", "DayUncertainty"))
    return [year, 0 if days > 20 else month, 0 if days else day]


def area(e, name):
    """Where on the volcano: the first name in the list, without details in parentheses."""
    where = re.split(r",| \(|\?", e["ActivityArea"] or "")[0].strip()
    return "" if where.replace("-", "").lower() == name.lower() else where


eruptions = {}
for f in table["features"]:
    p = f["properties"]
    if p["Activity_Type"] == "Confirmed Eruption":
        eruptions.setdefault(p["Volcano_Number"], []).append(p)
numbers = {(p["Volcano_Name"], *(round(float(v), 3) for v in frame.to(p["Longitude"], p["Latitude"]))): k for k, p in listed.items()}
volcanoes, loose = [], 0
for name, lon, lat, elevation, last, _, _ in drawn:
    k = numbers[name, lon, lat]
    p, all_known = listed[k], sorted(eruptions.get(k, []), key=lambda e: (e["StartDateYear"], e["StartDateMonth"] or 0, e["StartDateDay"] or 0))
    assert p["Last_Eruption_Year"] == last and p["Elevation"] == elevation
    also = known_as.get(name)
    assert not also or also[1] in p["Geological_Summary"] or set(also[1].split()) == set(name.replace(",", "").split()), (name, p["Geological_Summary"])
    recent = []
    for e in all_known:
        y0, y1 = e["StartDateYear"], e["EndDateYear"]
        # An eruption from before 2000 without an end date is left out: nobody recorded that it reached 2000.
        if y0 >= AFTER or (y0 < FIRST and (y1 or 0) < FIRST):
            continue
        t0 = seconds(y0, e["StartDateMonth"], e["StartDateDay"])
        t1 = seconds(y1, e["EndDateMonth"], e["EndDateDay"]) if y1 else t0
        assert t1 >= t0
        recent.append([t0, t1, e["ExplosivityIndexMax"], int(e["EndDateYearModifier"] == ">")])
        loose += bool(e["StartDateDayUncertainty"] or e["EndDateDayUncertainty"] or not y1)
    sized = [e for e in all_known if e["ExplosivityIndexMax"] is not None]
    top = max(sized, key=lambda e: (e["ExplosivityIndexMax"], e["StartDateYear"]), default=None)
    final = all_known[-1] if all_known else None
    volcanoes.append({
        "id": k, "name": also[0] if also else None, "type": re.sub(r"\((es|s)\)", "", p["Primary_Volcano_Type"] or "Volcano"), "country": p["Country"],
        "evidence": p["Evidence_Category"].split()[-1].lower(), "known": len(all_known),
        "last": final and {
            "from": date(final, "Start"), "to": date(final, "End"), "going": int(final["EndDateYearModifier"] == ">"),
            "exact": exact(final), "area": area(final, name),
        },
        # The highest explosivity index, the latest eruption that reached it, and how many did.
        "top": top and [top["ExplosivityIndexMax"], top["StartDateYear"], exact(top), sum(e["ExplosivityIndexMax"] == top["ExplosivityIndexMax"] for e in sized)],
        "recent": recent,
    })
flat = [(v["name"] or d[0], *e) for v, d in zip(volcanoes, drawn, strict=True) for e in v["recent"]]
print("volcanoes", len(volcanoes), "with a confirmed eruption", sum(v["known"] > 0 for v in volcanoes), "evidence", sorted(Counter(v["evidence"] for v in volcanoes).items()))
print("dates not known to the day, or no end date", loose)
print("eruptions", FIRST, "to", AFTER - 1, len(flat), "at", sum(bool(v["recent"]) for v in volcanoes), "still going", [e[0] for e in flat if e[4]], "VEI", sorted(Counter(e[3] for e in flat).items(), key=str))
(out / "volcanoes.json").write_text(json.dumps({"retrieved": "2026-12-22", "volcanoes": volcanoes}, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")

# ---------------------------------------------------------------- places
scene = json.loads((out / "scene.json").read_text())
n, ids = scene["count"], scene["ids"].split(",")
raw = (out / "quakes.bin").read_bytes()
lon, lat, depth, mag = (np.frombuffer(raw, "<f4", n, 4 * n * k) for k in range(4))
rows, (w, e, s, top) = {}, frame.box
for a in range(FIRST, AFTER):
    url = f"https://earthquake.usgs.gov/fdsnws/event/1/query?format=csv&eventtype=earthquake&minmagnitude={region.get('least', 4.5)}&minlongitude={w:g}&maxlongitude={e:g}&minlatitude={s:g}&maxlatitude={top:g}&starttime={a}-01-01&endtime={a + 1}-01-01"
    with open(fetch(src / "usgs_csv" / f"{a}.csv", url), encoding="utf-8", newline="") as fh:
        rows.update({r["id"]: r for r in csv.DictReader(fh)})
# Some older rows have lost their accents ("Bi?an"). Newer rows often spell the same town in full, and
# region.mjs can give the names that no row has in full.
towns = {re.sub(r"^[\d.]+ ?km [NSEW]+ of ", "", r["place"]).split(", ")[0] for r in rows.values()}
towns = {t for t in towns if "?" not in t}
broken = set()


def mend(name):
    if name in region.get("townNames", {}):
        return region["townNames"][name]
    town, *rest = name.split(", ")
    if "?" not in town:
        return name
    found = {t for t in towns if re.fullmatch("".join("[^ -~]" if c == "?" else re.escape(c) for c in town), t)}
    if len(found) != 1:
        broken.add(name)
        return name
    return ", ".join([*found, *rest])


ways = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"]
names, index = {}, np.zeros((n, 3), dtype=np.uint16)
for i, event in enumerate(ids):
    r = rows[event]
    # The file is newer than quakes.bin, so make sure that it still describes the same earthquake.
    u, v = frame.to(float(r["longitude"]), float(r["latitude"]))
    assert abs(u - float(lon[i])) < 1e-3 and abs(v - float(lat[i])) < 1e-3
    assert abs(max(float(r["depth"]), 0) - float(depth[i])) < 1e-3 and abs(float(r["mag"]) - float(mag[i])) < 1e-3
    near = re.fullmatch(r"([\d.]+) ?km ([NSEW]+) of (.+)", r["place"])
    # A few famous earthquakes have a title instead of a place.
    km, way, name = (round(float(near[1])), ways.index(near[2]), mend(near[3])) if near else (0, 16, "" if "Earthquake" in r["place"] else r["place"])
    index[i] = names.setdefault(name, len(names)), km, way
# USGS says how the depth of each large earthquake was found. Some were assigned by an analyst.
assigned, missing = [], 0
for i in np.flatnonzero(mag >= 5.95):
    origins = json.loads((src / "mt" / f"{ids[i]}.json").read_text(encoding="utf-8"))["properties"]["products"].get("origin", [])
    p = max(origins, key=lambda o: o["preferredWeight"])["properties"] if origins else {}
    if "depth-type" not in p or abs(float(p["depth"]) - depth[i]) > 0.06:
        missing += 1
    elif p["depth-type"].replace("_", " ").lower() == "operator assigned":
        assigned.append(int(i))
print("names that stay broken", sorted(broken))
print("places", len(names), "region names only", int((index[:, 2] == 16).sum()), "farthest", index[:, 1].max(), "km")
print("depth assigned", len(assigned), "of", int((mag >= 5.95).sum()), "no depth type or another depth", missing)
(out / "places.json").write_text(json.dumps({"names": list(names), "assigned": assigned}, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
(out / "places.bin").write_bytes(index[:, 0].astype("<u2").tobytes() + index[:, 1].astype("<u2").tobytes() + index[:, 2].astype("u1").tobytes())
for f in ("volcanoes.json", "places.json", "places.bin"):
    print(f, (out / f).stat().st_size)

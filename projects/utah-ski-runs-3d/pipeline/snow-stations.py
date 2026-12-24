# Prints the STATIONS table for snow.js from the public NRCS AWDB service.
# Run: python3 snow-stations.py resorts.json   (slug, lon0 and lat0 per resort)
import json
import math
import statistics
import sys
import urllib.request

BASE = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/"
LAST_YEAR = 2026
DAYS = ("01-01", "02-01", "03-01", "04-01")

# First choice, then the one to use when the first is silent. Picked by hand
# from the nearest stations, weighing distance, elevation and length of record.
CHOICE = {
    "beaver-mountain": ("1115:UT:SNTL", "484:ID:SNTL"),
    "cherry-peak": ("1113:UT:SNTL", "1115:UT:SNTL"),
    "powder-mountain": ("1300:UT:SNTL", "332:UT:SNTL"),
    "nordic-valley": ("333:UT:SNTL", "582:UT:SNTL"),
    "snowbasin": ("332:UT:SNTL", "474:UT:SNTL"),
    "park-city": ("814:UT:SNTL", "366:UT:SNTL"),
    "deer-valley": ("814:UT:SNTL", "366:UT:SNTL"),
    "solitude": ("366:UT:SNTL", "628:UT:SNTL"),
    "brighton": ("366:UT:SNTL", "814:UT:SNTL"),
    "alta": ("766:UT:SNTL", "1308:UT:SNTL"),
    "snowbird": ("766:UT:SNTL", "1308:UT:SNTL"),
    "sundance": ("820:UT:SNTL", "1039:UT:SNTL"),
    "eagle-point": ("339:UT:SNTL", "621:UT:SNTL"),
    "brian-head": ("1154:UT:SNTL", "390:UT:SNTL"),
}


def get(path):
    with urllib.request.urlopen(BASE + path, timeout=110) as reply:
        return json.load(reply)


resorts = {r["slug"]: r for r in json.load(open(sys.argv[1]))}
ids = ",".join(sorted({s for pair in CHOICE.values() for s in pair}))
places = {s["stationTriplet"]: s for s in get(f"stations?stationTriplets={ids}")}
span = f"duration=DAILY&beginDate=1995-10-01&endDate={LAST_YEAR}-04-02"
typical = {}
for record in get(f"data?stationTriplets={ids}&elements=SNWD&{span}"):
    depth = {v["date"]: v.get("value") for v in record["data"][0]["values"]}
    row, years = [], set()
    for day in DAYS:
        found = {y: depth.get(f"{y}-{day}") for y in range(1996, LAST_YEAR + 1)}
        found = {y: v for y, v in found.items() if v is not None and v >= 0}
        years |= set(found)
        row.append(round(statistics.median(found.values()) * 0.0254, 2))
    typical[record["stationTriplet"]] = (row, min(years), max(years))

for slug, pair in CHOICE.items():
    print(f'  "{slug}": [')
    for key in pair:
        s, r = places[key], resorts[slug]
        east = (s["longitude"] - r["lon0"]) * 111.32 * math.cos(math.radians(r["lat0"]))
        north = (s["latitude"] - r["lat0"]) * 111.13
        row, first, last = typical[key]
        print(
            f'    {{ id: "{key}", name: "{s["name"]}", elevation: {round(s["elevation"] * 0.3048)}, '
            f"distanceKm: {math.hypot(east, north):.1f}, typical: {row}, years: [{first}, {last}] }},"
        )
    print("  ],")

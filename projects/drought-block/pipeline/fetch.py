"""Download the weekly Drought Monitor shapefiles, one file at a time.

Usage: python fetch.py WORK_DIR [--last-year 2026]

Files already on disk with the size the server reports are kept.
"""
import argparse
import datetime as dt
import json
import pathlib
import time
import urllib.parse
import urllib.request
import zipfile

USDM = "https://droughtmonitor.unl.edu/data/shapefiles_m/{}_USDM_M.zip"
WBD = "https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer/3/query"
TIGER = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/0/query"
COAST = "https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_state_500k.zip"
STATES = ("AZ", "CA", "CO", "ID", "MT", "NM", "NV", "OR", "UT", "WA", "WY")
AGENT = {"User-Agent": "Mozilla/5.0 (map pipeline)"}


def get(url, path):
    head = urllib.request.Request(url, method="HEAD", headers=AGENT)
    with urllib.request.urlopen(head, timeout=60) as reply:
        size = int(reply.headers["Content-Length"])
    if path.exists() and path.stat().st_size == size:
        print("have", path.name, size, flush=True)
        return
    part = path.with_suffix(".part")
    with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=300) as reply, open(part, "wb") as out:
        while chunk := reply.read(1 << 20):
            out.write(chunk)
    if part.stat().st_size != size:
        raise SystemExit(f"{url}: got {part.stat().st_size} of {size} bytes")
    part.rename(path)
    print("saved", path.name, size, flush=True)
    time.sleep(3)


def basins(path):
    if path.exists():
        print("have", path.name, flush=True)
        return
    features = []
    for region in range(14, 19):
        query = urllib.parse.urlencode({
            "where": f"huc6 LIKE '{region}%'", "outFields": "huc6,name,states,areasqkm",
            "outSR": 4269, "f": "geojson", "geometryPrecision": 6, "returnGeometry": "true",
        })
        request = urllib.request.Request(f"{WBD}?{query}", headers=AGENT)
        with urllib.request.urlopen(request, timeout=600) as reply:
            page = json.load(reply)
        if page.get("exceededTransferLimit") or "features" not in page:
            raise SystemExit(f"region {region}: incomplete answer from the WBD service")
        features += page["features"]
        print("region", region, len(page["features"]), flush=True)
        time.sleep(2)
    path.write_text(json.dumps({"type": "FeatureCollection", "features": features}))


def gaps(raw):
    """A yearly archive can lack a week that the site has as its own file. December 27, 2022 is one."""
    have = {n.split("_")[1] for source in sorted(raw.glob("[0-9]*_USDM_M.zip")) for n in zipfile.ZipFile(source).namelist()}
    week, last = dt.date(2000, 1, 4), dt.datetime.strptime(max(have), "%Y%m%d").date()
    (raw / "single").mkdir(exist_ok=True)
    while week <= last:
        name = f"{week:%Y%m%d}"
        if name not in have:
            get(USDM.format("USDM_" + name).replace("_USDM_M", "_M"), raw / "single" / f"USDM_{name}_M.zip")
        week += dt.timedelta(days=7)


def states(path):
    """The land area the posted Day 3 numbers are shares of: TIGERweb states, at the same 0.001 degree tolerance."""
    if path.exists():
        print("have", path.name, flush=True)
        return
    body = urllib.parse.urlencode({
        "where": "STUSAB IN (" + ",".join(f"'{s}'" for s in STATES) + ")", "outFields": "STUSAB",
        "returnGeometry": "true", "maxAllowableOffset": "0.001", "outSR": "4326", "f": "geojson",
    }).encode()
    with urllib.request.urlopen(urllib.request.Request(TIGER, data=body, headers=AGENT), timeout=300) as reply:
        page = json.load(reply)
    if len(page.get("features", [])) != len(STATES):
        raise SystemExit("incomplete answer from TIGERweb")
    path.write_text(json.dumps(page))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("work", type=pathlib.Path)
    parser.add_argument("--last-year", type=int, default=2026)
    args = parser.parse_args()
    raw = args.work / "raw"
    raw.mkdir(parents=True, exist_ok=True)
    basins(raw / "wbd-huc6.geojson")
    states(raw / "tiger-states.geojson")
    get(COAST, raw / "cb_2024_us_state_500k.zip")
    for year in range(2000, args.last_year + 1):
        get(USDM.format(year), raw / f"{year}_USDM_M.zip")
    gaps(raw)

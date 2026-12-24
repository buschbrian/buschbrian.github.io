# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "requests"]
# ///
"""Soil wetness before each storm, and hourly temperature by elevation during it.

Wetness: antecedent precipitation index (14 days, daily decay 0.88) averaged over the
park gauge and nearby SNOTEL sites. Temperature: a straight line through SNOTEL sites.
"""
import os, datetime as dt, json
from pathlib import Path
import numpy as np, requests

ROOT = Path(os.environ["ZION_FLOOD"])          # the working folder: source/ and work/
# storm start and end, UTC
EV = {"2021-07-31": ("2021-07-31T18", "2021-08-01T06"), "2021-08-18": ("2021-08-18T00", "2021-08-18T18"), "2022-09-13": ("2022-09-13T04", "2022-09-13T20"),
      "2025-08-27": ("2025-08-27T00", "2025-08-27T16"), "2026-08-31": ("2026-08-31T16", "2026-09-01T00"), "2026-11-01": ("2026-11-01T07", "2026-11-02T03"),
      "2026-11-17": ("2026-11-17T05", "2026-11-17T22"), "2018-07-11": ("2018-07-11T22", "2018-07-12T04"), "2013-08-25": ("2013-08-25T19", "2013-08-26T02"), "2010-12-21": ("2010-12-21T04", "2010-12-21T14")}
ACIS = {"ZNP": "429717 2", "WEBSTER": "USS0012M03S 6", "MIDWAY": "USS0012M23S 6", "KOLOB": "USS0013M05S 6"}
SNTL = {"561:UT:SNTL": 9250, "593:UT:SNTL": 7460, "626:UT:SNTL": 9830, "853:UT:SNTL": 9150}
out = {}
for ev, (a, b) in EV.items():
    t0 = dt.datetime.fromisoformat(a + ":00")
    local0 = (t0 - dt.timedelta(hours=7)).date()
    api, tot = {}, {}
    for name, sid in ACIS.items():
        r = requests.post("https://data.rcc-acis.org/StnData", json={"sid": sid, "sdate": str(local0 - dt.timedelta(days=14)), "edate": str(local0 - dt.timedelta(days=1)), "elems": "pcpn"}, timeout=60).json().get("data", [])
        v = [0.0 if x[1] in ("T", "S") else float(x[1].rstrip("AS")) if x[1] not in ("M", "") else np.nan for x in r]
        if len(v) == 14 and np.isfinite(v).sum() >= 12:
            v = np.nan_to_num(v) * 25.4
            api[name] = round(float((v * 0.88 ** np.arange(13, -1, -1)).sum()), 1)
            tot[name] = round(float(v.sum()), 1)
    temps = {}
    for s, el in SNTL.items():
        u = f"https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data?stationTriplets={s}&elements=TOBS&duration=HOURLY&beginDate={(t0 - dt.timedelta(hours=10)):%Y-%m-%d %H:%M}&endDate={(dt.datetime.fromisoformat(b + ':00') - dt.timedelta(hours=8)):%Y-%m-%d %H:%M}"
        try:
            for x in requests.get(u, timeout=60).json()[0]["data"][0]["values"]:
                if x.get("value") is not None:
                    temps.setdefault(x["date"], {})[el] = (x["value"] - 32) / 1.8
        except (LookupError, ValueError, requests.RequestException) as e:
            print("  no temperature", ev, s, type(e).__name__)
    fz = {}
    for k, d in sorted(temps.items()):
        if len(d) >= 3:
            el = np.array(list(d)) * 0.3048
            m, c = np.polyfit(el, list(d.values()), 1)
            m = min(m, -0.003)                      # keep it cooling with height
            c = np.mean(list(d.values())) - m * el.mean()
            fz[k] = dict(lapse=round(m, 5), t0=round(c, 2), freeze_m=round(-c / m))
    f = [x["freeze_m"] for x in fz.values()]
    out[ev] = dict(api_mm=round(float(np.mean(list(api.values()))), 1) if api else None, api_by_site=api, rain14_mm=tot, temp_time_utc8=fz)
    print(f"{ev}: wetness {out[ev]['api_mm']} mm {api}; freezing level {min(f, default=0)}-{max(f, default=0)} m ({len(f)} h)")
(ROOT / "work/wetness.json").write_text(json.dumps(out, indent=1))

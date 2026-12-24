# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy", "numba"]
# ///
"""Score rainfall methods through the runoff model against the Springdale gauge.

Leave one storm out: parameters for each storm are picked on the OTHER storms only, using
one reference rainfall, then frozen while every rainfall method is tried on that storm.
Benchmark to beat: guessing the typical (geometric mean) peak of the other storms.
"""
import datetime as dt, json, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from runoff import Basin, ROOT

EVENTS = ["2021-07-31", "2021-08-18", "2022-09-13", "2025-08-27", "2026-08-31", "2026-11-01", "2026-11-17"]
METHODS = ["mrms_rate", "mrms_radar15", "mrms_multi1h", "mrms_blend", "l2_zr_conv", "l2_zr_trop", "l2_kdp", "hrrr_f03"]
REF = "mrms_blend"
NSET = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 160
QUICK = "--quick" in sys.argv                     # reference rainfall family only, no per-method tuning
CFS = 35.3147
TAIL_H = 8
B = Basin(90)
OUT = [int(np.argmax(B.down < 0))]
WET = json.loads((ROOT / "work/wetness.json").read_text())
UTC = dt.timezone.utc


def load(ev, m):
    if m == "mrms_blend":                         # 15 min radar pattern, storm totals from the gauge-corrected product
        a, b = load(ev, "mrms_radar15"), load(ev, "mrms_multi1h")
        if a is None or b is None:
            return None
        a0, b0 = a["t0"], b["t0"]                 # totals over the hours both products cover
        lo = max(a0, b0)
        hi = min(a0 + dt.timedelta(minutes=len(a["rate"]) * a["dt"]), b0 + dt.timedelta(minutes=len(b["rate"]) * b["dt"]))
        cut = lambda r: r["rate"][round((lo - r["t0"]).total_seconds() / 60 / r["dt"]):round((hi - r["t0"]).total_seconds() / 60 / r["dt"])]
        ta, tb = cut(a).sum(0) * a["dt"] / 60, cut(b).sum(0) * b["dt"] / 60
        a["seen"], a["gap"] = min(a["seen"], b["seen"]), max(a["gap"], b["gap"])
        a["rate"] = a["rate"] * np.clip(np.where(ta > 1, tb / np.maximum(ta, 1), 1), 0.2, 5)[None]
        return a
    p = ROOT / f"work/rain/{ev}_{m}.npz"
    if not p.exists():
        return None
    r = np.load(p, allow_pickle=False)
    t = [dt.datetime.fromisoformat(str(x).replace("Z", "+00:00")) for x in r["t_end"]]
    t = [x if x.tzinfo else x.replace(tzinfo=UTC) for x in t]
    d, rate = int(r["dt_min"]), r["rate"].astype("f4")
    idx = B.rain_index(r)
    seen = np.isfinite(rate.reshape(len(t), -1)[:, np.unique(idx)]).mean()
    # put on an even time axis (gaps become dry), in blocks of at least 10 min
    step = d if d >= 10 else 10
    t0 = t[0] - dt.timedelta(minutes=d)
    n = int(np.ceil((t[-1] - t0).total_seconds() / 60 / step))
    g = np.zeros((n,) + rate.shape[1:], "f4")
    c = np.zeros_like(g)
    for x, f in zip(t, rate):
        k = min(int(((x - t0).total_seconds() / 60 - d / 2) // step), n - 1)
        g[k] += np.nan_to_num(f)
        c[k] += np.isfinite(f)
    g /= np.maximum(c, 1)
    return dict(rate=g, dt=step, t0=t0, idx=idx, seen=float(seen), gap=float((c.reshape(n, -1).max(1) == 0).mean()))


def gauge(ev):
    j = json.loads((ROOT / f"source/gauge/09405500_{ev.replace('-', '')}.json").read_text())
    s = next(s for s in j["value"]["timeSeries"] if s["variable"]["variableCode"][0]["value"] == "00060")
    v = [(dt.datetime.fromisoformat(x["dateTime"]).astimezone(UTC), float(x["value"])) for x in s["values"][0]["value"] if float(x["value"]) >= 0]
    return np.array([x[0].timestamp() for x in v]), np.array([x[1] for x in v])


def rainfall(ev, r):
    """Rain on basin cells after holding back snow, plus dry hours for the flood to drain."""
    f = r["rate"].reshape(len(r["rate"]), -1)[:, :]
    tab = {k: v for k, v in WET[ev]["temp_time_utc8"].items()}
    keys = np.array([dt.datetime.strptime(k, "%Y-%m-%d %H:%M").replace(tzinfo=dt.timezone(dt.timedelta(hours=-8))).timestamp() for k in tab])
    vals = list(tab.values())
    out = np.zeros((len(f) + TAIL_H * 60 // r["dt"], B.down.size), "f4")
    for i, row in enumerate(f):
        ts = r["t0"].timestamp() + (i + 0.5) * r["dt"] * 60
        v = vals[int(np.abs(keys - ts).argmin())]
        out[i] = row[r["idx"]] * B.rain_share(v["t0"], v["lapse"])
    return out


# never looked at while the model was being built or tuned; radar-only era, so Level II methods only
TEST = ["2010-12-21", "2013-08-25", "2018-07-11"]
OBS = {e: gauge(e) for e in EVENTS + TEST}


WIN = {}                                          # one scoring window per storm, shared by every method


def window(ev):
    return WIN[ev]


def run(ev, r, rain, p):
    q, d, v = B.simulate(rain, r["dt"], np.arange(B.down.size), OUT, api=WET[ev]["api_mm"], routing_s=120, **p)
    a, b = window(ev)
    t, o = OBS[ev]
    base = o[(t >= a - 3600) & (t <= a + 900)]
    base = float(np.median(base)) if base.size else float(o[np.abs(t - a).argmin()])
    ts = np.arange(a + 300, b + 1, 300.0)
    s = np.interp(ts, r["t0"].timestamp() + (np.arange(len(q)) + 1) * d, q[:, 0], left=0, right=0) * CFS + base
    d = 300.0
    k = (t >= a) & (t <= b)
    oi = np.interp(ts, t[k], o[k])
    return dict(peak=float(s.max()), obs_peak=float(o[k].max()), vol=float((s - base).sum() * d), obs_vol=float(np.maximum(oi - base, 0).sum() * d),
                lag_h=float((ts[s.argmax()] - t[k][o[k].argmax()]) / 3600), rain_mm=float(rain.mean(1).sum() * r["dt"] / 60),
                runoff=float(v[1] / max(v[0], 1)), sim=s, t=ts, obs=oi)


def score(x):
    """Peak and volume as log ratios, timing in units of 3 h. 0.69 on its own means a factor of 2."""
    return abs(np.log(x["peak"] / x["obs_peak"])) + 0.5 * min(abs(np.log(max(x["vol"], 1) / max(x["obs_vol"], 1))), 2.5) + min(abs(x["lag_h"]) / 3, 2) * 0.5


if __name__ == "__main__":
    data = {(e, m): load(e, m) for e in EVENTS for m in METHODS}
    data = {k: v for k, v in data.items() if v is not None and v["seen"] > 0.8 and (not QUICK or k[1].startswith("mrms"))}
    print("rain inputs:", {m: sum((e, m) in data for e in EVENTS) for m in METHODS})
    rain = {k: rainfall(k[0], v) for k, v in data.items()}
    for e in EVENTS:
        r = data.get((e, REF)) or next((data[e, m] for m in METHODS if (e, m) in data), None)
        if r:
            WIN[e] = (r["t0"].timestamp(), r["t0"].timestamp() + (len(r["rate"]) * r["dt"] / 60 + TAIL_H) * 3600)
    cal = [e for e in EVENTS if (e, REF) in data]
    rng = np.random.default_rng(7)                # Latin hypercube, fixed seed
    U = np.stack([(rng.permutation(NSET) + rng.random(NSET)) / NSET for _ in range(5)], 1)
    SETS = [dict(k=float(10 ** (-0.5 + 1.7 * u[0])), soil_mm=float(80 * 6 ** u[1]), nc=float(0.35 + 1.15 * u[2]), conn=float(0.04 * 25 ** u[3]), wet=float(1.2 * u[4])) for u in U]
    B.simulate(np.ones((1, B.down.size), "f4"), 10, np.arange(B.down.size), OUT)   # compile once
    with ThreadPoolExecutor(8) as ex:
        D = list(ex.map(lambda a: run(a[1], data[a[1], REF], rain[a[1], REF], SETS[a[0]]), [(i, e) for i in range(NSET) for e in cal]))
        S = np.array([score(x) for x in D]).reshape(NSET, len(cal))
        parts = np.array([[np.log(x["peak"] / x["obs_peak"]), np.log(max(x["vol"], 1) / max(x["obs_vol"], 1)), x["lag_h"]] for x in D]).reshape(NSET, len(cal), 3)
        prior = dict(ex.map(lambda e: (e, run(e, data[e, REF], rain[e, REF], {})), cal))
        rows, pick = [], {}
        for j, e in enumerate(cal):
            rest = np.delete(S, j, 1).mean(1)
            pick[e] = SETS[int(rest.argmin())]
        jobs = [(e, m) for e in cal for m in METHODS if (e, m) in data]
        # second track: each method tuned on its own rain, still leaving the scored storm out
        OWN = 0 if QUICK else min(NSET, 32)
        jo = [(i, e, m) for m in METHODS for e in cal if (e, m) in data for i in range(OWN)]
        so = dict(zip(jo, ex.map(lambda a: score(run(a[1], data[a[1], a[2]], rain[a[1], a[2]], SETS[a[0]])), jo)))
        own = {}
        for e, m in jobs:
            oth = [x for x in cal if x != e and (x, m) in data]
            if OWN and len(oth) >= 3:
                own[e, m] = SETS[min(range(OWN), key=lambda i: np.mean([so[i, x, m] for x in oth]))]
        ro = dict(zip(own, ex.map(lambda a: run(a[0], data[a], rain[a], own[a]), own)))
        res = dict(zip(jobs, ex.map(lambda a: run(a[0], data[a], rain[a], pick[a[0]]), jobs)))
    best = int(S.mean(1).argmin())
    print("\nbest set on all storms (fitted, not a test):", {k: round(v, 2) for k, v in SETS[best].items()}, "score", round(S[best].mean(), 2))
    print("picked per held-out storm:")
    for e in cal:
        print("  ", e, {k: round(v, 2) for k, v in pick[e].items()})
    print("fit of the best set, storm by storm: peak ratio, volume ratio, hours late")
    for j, e in enumerate(cal):
        print(f"   {e}  x{np.exp(parts[best, j, 0]):.2f}  x{np.exp(parts[best, j, 1]):.2f}  {parts[best, j, 2]:+.1f}")
    peaks = {e: res[e, REF]["obs_peak"] for e in cal}
    print("\nHELD-OUT peaks, cfs (hours late + / early -)")
    print(f"{'storm':12}{'gauge':>7}{'guess':>7}" + "".join(f"{m[:12]:>14}" for m in METHODS))
    tab = {}
    for e in cal:
        g = float(np.exp(np.mean([np.log(v) for k, v in peaks.items() if k != e])))
        tab[e] = g
        print(f"{e:12}{peaks[e]:7.0f}{g:7.0f}" + "".join(f"{res[e, m]['peak']:7.0f} ({res[e, m]['lag_h']:+.1f})".rjust(14) if (e, m) in res else f"{'-':>14}" for m in METHODS))
    common = [e for e in cal if all((e, m) in res for m in METHODS if any(k[1] == m for k in res))]
    print("\npeak error as a factor (median, worst), storms within a factor of 2 | same on storms every method has:", len(common))
    print("  mrms_multi1h and mrms_blend use gauges after the fact; hrrr_f03 is a forecast; the rest could run live")
    fac = lambda a, b: float(np.exp(abs(np.log(a / b))))
    for name, f in [("guess", [fac(tab[e], peaks[e]) for e in cal]), ("no tuning", [fac(prior[e]["peak"], peaks[e]) for e in cal])] + [(m, [fac(res[e, m]["peak"], peaks[e]) for e in cal if (e, m) in res]) for m in METHODS]:
        if f:
            c = [fac(res[e, name]["peak"], peaks[e]) for e in common if (e, name) in res]
            o = [fac(ro[e, name]["peak"], peaks[e]) for e in cal if (e, name) in ro]
            print(f"  {name:14} x{np.median(f):.2f}  x{max(f):.2f}  {sum(x <= 2 for x in f)}/{len(f)}" + (f" | common x{np.median(c):.2f}" if c else "") + (f" | own tuning x{np.median(o):.2f} x{max(o):.2f} {sum(x <= 2 for x in o)}/{len(o)}" if o else ""))
    fj = json.loads((ROOT / "work/rain/flash_benchmark.json").read_text())["events"]
    fl = {e: fj.get(e, {}).get("FLASH_CREST_MAXSTREAMFLOW_00.00", {}).get("peak_5x5") for e in cal}
    fl = {e: v * CFS for e, v in fl.items() if v}
    if fl:
        f = [fac(v, peaks[e]) for e, v in fl.items()]
        print(f"  {'NWS FLASH':14} x{np.median(f):.2f}  x{max(f):.2f}  {sum(x <= 2 for x in f)}/{len(f)}   peaks:", {e: round(v) for e, v in fl.items()})
    if not QUICK:
        print("\nUNSEEN STORMS, best set from the seven above, no changes")
        g = float(np.exp(np.mean(np.log(list(peaks.values())))))
        for e in TEST:
            for m in ("l2_zr_conv", "l2_zr_trop", "l2_kdp"):
                r = load(e, m)
                if r is None:
                    continue
                WIN[e] = (r["t0"].timestamp(), r["t0"].timestamp() + (len(r["rate"]) * r["dt"] / 60 + TAIL_H) * 3600)
                x = run(e, r, rainfall(e, r), SETS[best])
                res[e, m] = x
                print(f"  {e} {m:11} model {x['peak']:6.0f}  gauge {x['obs_peak']:6.0f}  guess {g:5.0f}  {x['lag_h']:+.1f} h  rain {x['rain_mm']:.0f} mm  radar seen {r['seen']:.0%}")
    print("\nrain reaching ground (mm) and runoff share, reference method")
    for e in cal:
        x = res[e, REF]
        print(f"  {e} rain {x['rain_mm']:.0f} mm, runoff {x['runoff']:.0%}, volume model/gauge {x['vol'] / max(x['obs_vol'], 1):.2f}")
    np.savez_compressed(ROOT / "work/evaluation.npz", sets=json.dumps(SETS), S=S, parts=parts, cal=cal, pick=json.dumps(pick), best=json.dumps(SETS[best]),
                        **{f"{e}|{m}|{k}": np.asarray(x[k]) for (e, m), x in res.items() for k in ("t", "sim", "obs")})
    (ROOT / "work/evaluation.json").write_text(json.dumps({f"{e}|{m}": {k: v for k, v in x.items() if k not in ("t", "sim", "obs")} for (e, m), x in res.items()}, indent=1))

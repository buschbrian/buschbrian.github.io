# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "matplotlib"]
# ///
"""Two figures: how well the model did, and flood height along the river."""
import os, csv, datetime as dt, json, sys
from pathlib import Path
import matplotlib
matplotlib.use("Agg")
import matplotlib.dates as md, matplotlib.pyplot as plt, numpy as np

ROOT = Path(os.environ["ZION_FLOOD"])          # the working folder: source/ and work/
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "work"
INK, SOFT, GRID, BASE, BLUE, ORANGE, AQUA = "#191919", "#666666", "#e7e7e7", "#c2c2c2", "#257de0", "#f47230", "#00b894"
plt.rcParams.update({"font.family": ["Segoe UI", "Arial", "DejaVu Sans"], "font.size": 11, "text.color": INK, "axes.labelcolor": SOFT, "xtick.color": SOFT, "ytick.color": SOFT,
                     "axes.edgecolor": BASE, "axes.spines.top": False, "axes.spines.right": False, "axes.grid": True, "grid.color": GRID, "grid.linewidth": 0.8, "axes.axisbelow": True})
ev = np.load(ROOT / "work/evaluation.npz")
R = json.loads((ROOT / "work/evaluation.json").read_text())
MDT = dt.timezone(dt.timedelta(hours=-6))

fig, (a, b) = plt.subplots(1, 2, figsize=(14, 6.4), gridspec_kw=dict(width_ratios=[1, 1.15], wspace=0.42))
k = "2026-08-31|"
T = lambda m: [dt.datetime.fromtimestamp(x, MDT) for x in ev[k + m + "|t"]]
a.plot(T("mrms_blend"), ev[k + "mrms_blend|obs"], color=INK, lw=2.6)
for m, c in (("mrms_blend", BLUE), ("mrms_radar15", AQUA)):
    a.plot(T(m), ev[k + m + "|sim"], color=c, lw=2)
a.set_xlim(dt.datetime(2026, 8, 31, 12, 30, tzinfo=MDT), dt.datetime(2026, 8, 31, 18, tzinfo=MDT))
a.set_ylim(0, 7600)
a.xaxis.set_major_locator(md.HourLocator(tz=MDT)); a.xaxis.set_major_formatter(md.DateFormatter("%-I PM" if sys.platform != "win32" else "%#I PM", tz=MDT))
a.yaxis.set_major_formatter(lambda v, _: f"{v:,.0f}")
a.set_ylabel("Flow at the Springdale gauge, cfs")
at = lambda h, mi: dt.datetime(2026, 8, 31, h, mi, tzinfo=MDT)
for y, c, s in ((6900, BLUE, "Model, gauge-adjusted radar"), (6350, INK, "Measured"), (5800, AQUA, "Model, live radar only")):
    a.plot([at(14, 55), at(15, 10)], [y, y], color=c, lw=2.6); a.text(at(15, 15), y, s, va="center", fontsize=10.5)
a.set_title("August 31, 2026, with settings chosen on the other storms", loc="left", fontsize=12.5, pad=12)

fl = json.loads((ROOT / "work/rain/flash_benchmark.json").read_text())["events"]
rows = [(e, "mrms_blend") for e in ("2021-07-31", "2021-08-18", "2022-09-13", "2025-08-27", "2026-08-31", "2026-11-01", "2026-11-17")] + [(e, "l2_zr_conv") for e in ("2010-12-21", "2013-08-25", "2018-07-11")]
b.axvspan(0.5, 2, color="#f3f3f3", lw=0); b.axvline(1, color=BASE, lw=1.2)
ys = []
for i, (e, m) in enumerate(rows):
    y = -i - (0.9 if i > 6 else 0)
    ys.append(y)
    x = R[f"{e}|{m}"]
    miss = e == "2010-12-21"
    b.plot(x["peak"] / x["obs_peak"], y, "o", ms=9, color="white" if miss else BLUE, mec=BLUE, mew=1.8, zorder=3)
    if miss:
        b.text(x["peak"] / x["obs_peak"] * 1.13, y, "storm missed: river level before rain", va="center", fontsize=9.5, color=SOFT)
    f = fl.get(e, {}).get("FLASH_CREST_MAXSTREAMFLOW_00.00", {}).get("peak_5x5")
    if f:
        b.plot(f * 35.3147 / x["obs_peak"], y, "D", ms=7.5, color=ORANGE, zorder=2)
b.set_yticks(ys, [f"{dt.date.fromisoformat(e):%b} {dt.date.fromisoformat(e).day}, {e[:4]}   {R[f'{e}|{m}']['obs_peak']:,.0f} cfs" for e, m in rows])
b.set_xscale("log"); b.set_xlim(0.09, 11); b.set_xticks([0.1, 0.2, 0.5, 1, 2, 5, 10], ["1/10", "1/5", "1/2", "exact", "2x", "5x", "10x"]); b.minorticks_off()
b.set_ylim(ys[-1] - 0.7, 1.5); b.grid(axis="y", visible=False); b.tick_params(axis="y", length=0)
b.set_xlabel("Predicted peak compared with measured (shaded: within a factor of 2; timing not shown)")
b.plot(0.1, 1.0, "o", ms=9, color=BLUE); b.text(0.115, 1.0, "This model, gauge-adjusted rain", va="center", fontsize=10.5)
b.plot(1.25, 1.0, "D", ms=7.5, color=ORANGE); b.text(1.42, 1.0, "NWS FLASH, live radar", va="center", fontsize=10.5)
b.text(0.092, (ys[6] + ys[7]) / 2, "Not used in building the model, radar only", fontsize=9.5, color=SOFT, va="center")
b.set_title("Ten floods: right size on some, badly off on others", loc="left", fontsize=12.5, pad=12)
fig.savefig(OUT / "model_vs_gauge.png", dpi=150, bbox_inches="tight", facecolor="white")

q = list(csv.DictReader(open(ROOT / "work/flush_line.csv")))
km = np.array([float(x["km_above_temple"]) for x in q])
fig, a = plt.subplots(figsize=(14, 5.8))
a.axvspan(1.6, km.max(), color="#f3f3f3", lw=0)
for flow, c in ((700, "#84b9f3"), (1560, "#519ced"), (3560, "#2370cd"), (5920, "#0f4a96")):
    v = np.array([float(x[f"rise_ft_{flow}"] or "nan") for x in q])
    s = np.array([np.nanmedian(v[max(i - 10, 0):i + 11]) for i in range(len(v))])
    a.plot(km, s, color=c, lw=2.2)
    a.text(km.max() + 0.12, s[-1], f"{flow:,} cfs", va="center", fontsize=10.5)
a.set_xlim(km.min(), km.max() + 1.7); a.set_ylim(0, None)
top = a.get_ylim()[1] * 1.08
a.set_ylim(0, top)
for x, s, ha in ((-12.6, "Springdale gauge", "left"), (-11.6, "Canyon Junction", "left"), (0, "Temple of Sinawava", "right")):
    a.axvline(x, color=BASE, lw=1); a.text(x + (0.1 if ha == "left" else -0.1), top * (0.985 if x != -11.6 else 0.94), s, va="top", ha=ha, fontsize=9.5, color=SOFT)
a.text(1.75, top * 0.985, "The Narrows: provisional, not yet checked against a known high-water mark.\nLeaves out 17 spots without a usable laser view of the channel.", va="top", fontsize=9.5, color=SOFT)
a.set_xlabel("Kilometers along the river from the Temple of Sinawava (upstream to the right)"); a.set_ylabel("Rise above low water, feet")
a.set_title("Modeled flood height along the river, typical value over each 500 m", loc="left", fontsize=12.5, pad=12)
fig.savefig(OUT / "flood_height.png", dpi=150, bbox_inches="tight", facecolor="white")

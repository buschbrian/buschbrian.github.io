# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy","matplotlib"]
# ///
"""Draws data/crossings.json as docs/screenshots/mule-deer-crossings.png. West is on the left, as on a map."""
import json
from pathlib import Path
import matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt, numpy as np
HERE = Path(__file__).parent; D = json.load(open(HERE.parent / "data/crossings.json")); P = D["profile"]; x = P["start"] + P["step"] * np.arange(len(P["deer"])) + P["step"] / 4
INK, SOFT, RULE, PAPER, BLUE, ORANGE, GRAY = "#191919", "#666666", "#e6e6e6", "#ffffff", "#257de0", "#f47230", "#c3c2b7"
plt.rcParams.update({"font.family": ["Helvetica Neue", "Arial", "DejaVu Sans"], "font.size": 11, "text.color": INK, "axes.labelcolor": SOFT, "xtick.color": SOFT, "ytick.color": SOFT})
fig, ax = plt.subplots(2, 1, figsize=(12, 6.8), dpi=150, sharex=True, facecolor=PAPER, gridspec_kw=dict(height_ratios=[1, 1.25], hspace=.36, top=.81, bottom=.12, left=.055, right=.98))
fig.text(.055, .945, "Away from the open crossings, tracked deer cross US 89 most often near mile 54", fontsize=17, weight="bold"); fig.text(.055, .9, f"{D['crossings']} crossings of US 89 by {D['deer']} collared deer, 2018 to 2020. Kanab is on the left.", color=SOFT)
for a, key, name in zip(ax, ("deer", "left"), ("Collared deer crossing per mile, each deer counted once", "Crossings the open structures do not serve, percent of the total per mile")):
    y = np.array(P[key]); a.set_facecolor(PAPER); a.axvspan(*D["fence"], color="#f0efec", lw=0); a.fill_between(x, y, color=BLUE, alpha=.14, lw=0); a.plot(x, y, color=BLUE, lw=2, solid_joinstyle="round"); a.set_title(name, loc="left", fontsize=12, weight="bold", pad=8)
    a.set_ylim(0, y.max() * (1.15 if key == "deer" else 1.45)); a.set_xlim(63, 30); a.grid(axis="y", color=RULE, lw=.8); a.set_axisbelow(True); a.tick_params(length=0); a.locator_params(axis="y", nbins=4); a.axhline(0, color=GRAY, lw=1)
    for s in a.spines.values(): s.set_visible(False)
ax[0].text(np.mean(D["fence"]), ax[0].get_ylim()[1] * .94, "Fenced since 2013", ha="center", va="top", color=SOFT)
for s, t, side, dx in zip(D["sites"], ("1. Johnson Wash Bridge", "2. East end of the fence", "3. Between two crossings"), ("center", "left", "right"), (0, 8, -4)):
    v = np.interp(s["mile"], x, P["left"]); ax[1].plot(s["mile"], v, "o", ms=10, mfc=ORANGE, mec=PAPER, mew=2, zorder=4); ax[1].annotate(f"{t}\npicked in {s['picked']:.0%} of test runs", (s["mile"], v), (dx, 12), textcoords="offset points", ha=side, va="bottom", color=INK, linespacing=1.35)
ax[1].plot(list(D["open"].values()), np.zeros(7), "^", ms=9, mfc=SOFT, mec=PAPER, mew=1.5, clip_on=False, zorder=5); ax[1].text(44.6, max(P["left"]) * .52, "Triangles are the seven open crossings", ha="center", color=SOFT)
ax[1].set_xlabel("Miles along US 89. Posted signs read about 0.1 lower.", labelpad=8); ax[1].set_xticks(range(30, 64, 3)); fig.savefig(HERE.parents[2] / "docs/screenshots/mule-deer-crossings.png")

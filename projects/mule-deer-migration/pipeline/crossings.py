# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy","scipy","pyproj","shapely","pyshp"]
# ///
"""Where new crossings would serve the most tracked deer on US 89 east of Kanab. Run crossings_fetch.py first. Writes data/crossings.json.

Need is where collared deer crossed, with each deer counted once. A crossing serves the need around it, falling to nothing REACH
miles away. Sites are picked one at a time, each serving the most need that the open crossings and the earlier picks leave.
Places are miles along UDOT's road measure. Posted milepost signs read 0.06 to 0.16 lower.
"""
import io, json, zipfile
from pathlib import Path
import numpy as np, shapefile
from pyproj import Transformer
from scipy.stats import spearmanr
from shapely import STRtree
from shapely.geometry import Point, Polygon
from crossings_fetch import HI, LO, RAW, stations
DATA = Path(__file__).parent.parent / "data"; CX, CY = 353_900, 4_126_900  # origin of scene.json
CELL, SPREAD, REACH, PICKS, RUNS, SEED = .05, .25, 1.0, 3, 1000, 89  # miles, miles, miles, sites, test runs
# Cramer and Hamlin 2019, tables 1 and 2: posted milepost, successful deer movements, success rate, September 2013 to June 2018
SEEN = {"Buckskin": (37, 12539, .89), "Telegraph": (39.5, 4056, .25), "East New": (40.5, 25355, .86), "Center New": (42.5, 10215, .79), "West New": (44, 10234, .85), "Petrified": (45.5, 10523, .91), "Seaman": (48.2, 5688, .89)}
FENCE = 36.1, 48.6  # posted
grid = np.arange(LO, HI, CELL) + CELL / 2; load = lambda n: json.load(open(RAW / f"{n}.json"))

def smooth(at, weight, h=SPREAD):
    """Weights spread along the road, mirrored at both ends so nothing leaks out."""
    k = lambda c: np.exp(-.5 * ((grid[:, None] - c[None]) / h) ** 2); d = k(at) + k(2 * LO - at) + k(2 * HI - at); return (d / d.sum(0) * weight).sum(1)
def need(at, deer, h=SPREAD, each=True, times=None):
    """Share of need in each cell. Each deer counts once, however often it crossed, times how often a test run drew it."""
    _, i, n = np.unique(deer, return_inverse=True, return_counts=True); w = 1 / n[i] if each else np.ones(len(at)); d = smooth(at, w if times is None else w * times, h); return d / d.sum()
serve = lambda site, reach: np.clip(1 - np.abs(grid - np.asarray(site)[..., None]) / reach, 0, 1)
def pick(need, have, k=PICKS, reach=REACH):
    """The best k sites, one at a time, with the share of need each one adds."""
    S = serve(grid, reach); have, out = have.copy(), []
    for _ in range(k): g = (np.maximum(S, have) - have) @ need; i = int(g.argmax()); out.append((float(grid[i]), float(g[i]))); have = np.maximum(have, S[i])
    return out
where = lambda sites: [q for q, _ in sites]

def main():
    m, p, nrm = stations(); ll = Transformer.from_crs(4326, 26912, always_xy=True); mile = lambda x, y: round(float(m[np.hypot(*(p - [x, y]).T).argmin()]), 3)
    sign = np.array(sorted({(int(f["attributes"]["LEGEND_NUM"]), f["attributes"]["MEASURE"]) for f in load("posts") if f["attributes"]["ROUTE_ID"] == "0089PM" and str(f["attributes"]["LEGEND_NUM"]).isdigit()})); posted = lambda q: np.interp(q, *sign.T)
    # tracked crossings from the scene, with the year of each trip from the USGS file the scene was made from
    S = json.load(open(DATA / "scene.json")); z = zipfile.ZipFile(RAW / "migrations-v2.zip"); trips = [r.as_dict() for r in shapefile.Reader(dbf=io.BytesIO(z.read("FnlRecordsFromScienceBase/MD_UT_Paunsaugunt_Routes_Ver3_2021.dbf"))).iterRecords()]; trips = [t for t in trips if 2018 <= int(t["year"]) <= 2020]
    assert len(trips) == len(S["routes"]) and all((t["season"] == "fa") == bool(r["f"]) for t, r in zip(trips, S["routes"]))
    at, deer, year = (np.array(v) for v in zip(*[(h[1], S["routes"][h[3]]["d"], int(trips[h[3]]["year"])) for h in S["hits"] if LO <= h[1] < HI])); herd = np.unique(deer)
    # the open crossings, placed by coordinates
    spans = {mile(*ll.transform(f["geometry"]["x"], f["geometry"]["y"]) if abs(f["geometry"]["x"]) < 180 else (f["geometry"]["x"], f["geometry"]["y"])): f["attributes"] for f in load("bridges") if f["attributes"]["FACILITY_CARRIED_007"].startswith("US-89") and "NORTH OF KANAB" not in f["attributes"]["LOCATION_009"]}
    spans = {k: v for k, v in spans.items() if LO + .1 < k < HI - .1}; placed = [*spans, *(mile(CX + x * 1000, CY - y * 1000) for x, y in S["under"])]; open_ = {}
    for k, (q, *_) in SEEN.items(): d = min(placed, key=lambda s: abs(s - posted(q))); open_[k] = d if abs(d - posted(q)) < .15 else round(float(posted(q)), 3)
    rate = {k: v[2] for k, v in SEEN.items()}; best = max(rate.values())
    now = lambda reach=REACH, **new: np.max([serve(open_[k], reach) * min(1, new.get(k, r) / best) for k, r in rate.items()], 0)  # one that turns deer away serves less
    # terrain: road height over the lower ground on both sides, in meters
    Z = np.load(RAW / "sections.npy"); o = np.arange(-80, 81); road = np.median(Z[:, np.abs(o) <= 3], 1); fill = road - np.maximum(Z[:, (o >= -45) & (o <= -12)].min(1), Z[:, (o >= 12) & (o <= 45)].min(1))
    top = lambda s, r=.1: float(fill[np.abs(m - s) <= r].max()); arch = np.mean([top(open_["East New"]), top(open_["Center New"])])  # what the 8.5 ft arches already on this road needed
    rings = [(Polygon(q), f["attributes"]["ADMIN_AGENCY_CODE"]) for f in load("land") for q in f["geometry"]["rings"]]; tree = STRtree([a for a, _ in rings])
    def owner(i, side): who = [rings[k][1] for k in tree.query(Point(p[i] + nrm[i] * side), predicate="within")]; return next((w for w in sorted({*who}) if who.count(w) % 2), "?")  # inside an odd number of rings, so not in a hole
    def bridge(s):
        i = int(np.abs(m - s).argmin()); a = spans[s]; deck = (np.median(Z[i - 8:i - 4, 77:84]) + np.median(Z[i + 5:i + 9, 77:84])) / 2; bed = max(Z[i - 6:i + 7, 50:69].min(), Z[i - 6:i + 7, 92:111].min())
        return dict(mile=round(s, 2), over=a["FEATURES_DESC_006A"].title(), built=int(a["YEAR_BUILT_027"]), span=a["MAX_SPAN_LEN_MT_048"], length=a["STRUCTURE_LEN_MT_049"], width=a["DECK_WIDTH_MT_052"], kind=a["STRUCTURE_KIND_043A"] + a["STRUCTURE_TYPE_043B"], condition=a["BRIDGE_CONDITION"], drop=round(float(deck - bed), 1))
    def build(site, within=.25):
        """The highest fill within a quarter mile, or a bridge already there."""
        b = [k for k in spans if abs(k - site) <= within and min(abs(k - q) for q in open_.values()) > .1]; w = np.nonzero(np.abs(m - site) <= within)[0]; i = int(np.abs(m - b[0]).argmin() if b else w[fill[w].argmax()]); land = [owner(i, -150), owner(i, 150)]
        return dict(land=land, bridge=bridge(b[0])) if b else dict(land=land, at=round(float(m[i]), 2), fill=round(float(fill[i]), 1), short=round(max(0., float(arch - fill[i])), 1))
    N, B = need(at, deer), now(); sites = pick(N, B)
    # the same picks with deer drawn again at random and other settings
    rng = np.random.default_rng(SEED); draw = lambda: np.bincount(rng.integers(len(herd), size=len(herd)), minlength=len(herd))[np.searchsorted(herd, deer)]; runs = []
    for _ in range(RUNS): reach = rng.uniform(.5, 1.5); runs.append(where(pick(need(at, deer, rng.uniform(.15, .5), times=draw()), now(reach), reach=reach)))
    runs = np.array(runs)
    # tests: sites picked from some deer, or some years, against the rest
    served = lambda s, n: float((np.maximum(serve(s, REACH).max(0), B) - B) @ n); luck = lambda n: float(np.median([served(rng.choice(grid, PICKS, replace=False), n) for _ in range(40)]))
    halves = []
    for _ in range(300): a = np.isin(deer, rng.permutation(herd)[: len(herd) // 2]); n = need(at[~a], deer[~a]); s = where(pick(need(at[a], deer[a]), B)); halves.append((served(s, n), served(where(pick(n, B)), n), luck(n), min(abs(q - sites[0][0]) for q in s) <= .5))
    old = year < 2020; n20 = need(at[~old], deer[~old]); s20 = where(pick(need(at[old], deer[old]), B)); halves = np.array(halves, float)
    # tracked crossings nearest each open crossing, against deer counted there by cameras
    inside = at[(at >= posted(FENCE[0])) & (at <= posted(FENCE[1]))]; tracked = np.bincount(np.abs(inside[:, None] - np.array([*open_.values()])).argmin(1), minlength=7).tolist()
    span = (grid >= posted(FENCE[0])) & (grid <= posted(FENCE[1]))
    other = {"every crossing counts": (need(at, deer, each=False), B), "whole fence served": (N, np.where(span, 1, B)), "Telegraph at 73%": (N, now(Telegraph=.73)), "service half a mile": (N, now(.5), .5), "service 1.5 miles": (N, now(1.5), 1.5), "spread 0.15": (need(at, deer, .15), B), "spread 0.5": (need(at, deer, .5), B), **{f"without {y}": (need(at[year != y], deer[year != y]), B) for y in (2018, 2019, 2020)}}
    wash = next(k for k, v in spans.items() if v["FEATURES_DESC_006A"] == "JOHNSON WASH"); used = pick(N, np.maximum(B, serve(wash, REACH) * rate["Buckskin"] / best))  # if deer already used that bridge as they use Buckskin
    near = lambda s: np.abs(at - s) <= .5; r = lambda v: round(float(v), 3); spot = lambda s: (lambda q: [r((q[0] - CX) / 1000), r((CY - q[1]) / 1000)])(p[np.abs(m - s).argmin()])  # where the scene draws it
    out = dict(years=[2018, 2020], deer=len(herd), crossings=len(at), settings=dict(spread=SPREAD, reach=REACH, runs=RUNS), arch_fill=round(float(arch), 1), served=r(B @ N),
        sites=[dict(mile=r(s), xz=spot(s), adds=r(g), picked=round(float((np.abs(runs - s).min(1) <= .5).mean()), 2), first=round(float((np.abs(runs[:, 0] - s) <= .5).mean()), 2), deer=len({*deer[near(s)]}), crossings=[int((near(s) & (year == y)).sum()) for y in (2018, 2019, 2020)], **build(s)) for s, g in sites],
        buckskin=bridge(open_["Buckskin"]), open={k: round(v, 2) for k, v in open_.items()}, fence=np.round(posted(FENCE), 2).tolist(), other={k: [round(q, 2) for q in where(pick(v[0], v[1], reach=v[2] if len(v) > 2 else REACH))] for k, v in other.items()},
        if_bridge_used=[round(q, 2) for q in where(used)], halves=dict(runs=len(halves), served=r(np.median(halves[:, 0])), best=r(np.median(halves[:, 1])), luck=r(np.median(halves[:, 2])), picked=round(float(halves[:, 3].mean()), 2)), year_2020=dict(deer=len({*deer[~old]}), seen_before=len({*deer[~old]} & {*deer[old]}), sites=np.round(s20, 2).tolist(), served=r(served(s20, n20)), best=r(served(where(pick(n20, B)), n20)), luck=r(luck(n20))),
        cameras=dict(tracked=tracked, counted=[v[1] for v in SEEN.values()], rho=round(float(spearmanr(tracked, [v[1] for v in SEEN.values()]).statistic), 2)),
        profile=dict(start=round(float(grid[0]), 3), step=2 * CELL, deer=np.round((N * len(herd) / CELL)[::2], 2).tolist(), left=np.round((N * (1 - B) * 100 / CELL)[::2], 2).tolist()))
    json.dump(out, open(DATA / "crossings.json", "w"), separators=(",", ":")); return out
if __name__ == "__main__": print(json.dumps({k: v for k, v in main().items() if k != "profile"}, indent=1))

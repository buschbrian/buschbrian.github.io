"""Builds the field atlas locator: a Utah map in the Day 13 Utah Albers projection.

Reads the Day 13 layers in assets/data (UGRC boundary, NPS parks, OpenStreetMap water and interstates, USGS 3DEP
relief), writes the cropped relief to assets/images/atlas-utah-relief.jpg and the map into the locator figure of
atlas/index.html. Run it again after changing a stop, a label or a layer:

    python3 scripts/build-atlas-locator.py
"""
import json
import math
import re
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "assets" / "data"
RELIEF_OUT = ROOT / "assets" / "images" / "atlas-utah-relief.jpg"
PAGE = ROOT / "atlas" / "index.html"

# Utah Albers (NAD83): GRS 1980, standard parallels 37.5 and 41.5, origin 39.5 N, 111.5 W. Snyder (1987), 14-3 to 14-4.
A, F = 6378137.0, 1 / 298.257222101
E2 = F * (2 - F)
E = math.sqrt(E2)


def _m(phi):
    return math.cos(phi) / math.sqrt(1 - E2 * math.sin(phi) ** 2)


def _q(phi):
    s = math.sin(phi)
    return (1 - E2) * (s / (1 - E2 * s * s) - math.log((1 - E * s) / (1 + E * s)) / (2 * E))


P1, P2, P0, L0 = map(math.radians, (37.5, 41.5, 39.5, -111.5))
N = (_m(P1) ** 2 - _m(P2) ** 2) / (_q(P2) - _q(P1))
C = _m(P1) ** 2 + N * _q(P1)
RHO0 = A * math.sqrt(C - N * _q(P0)) / N


def albers(lat, lon):
    rho = A * math.sqrt(C - N * _q(math.radians(lat))) / N
    theta = N * (math.radians(lon) - L0)
    return rho * math.sin(theta), RHO0 - rho * math.cos(theta)


# The frame: Utah with a margin, in projected metres, drawn at a fixed number of map units per metre.
X0, X1, Y0, Y1 = -252000, 244000, -300000, 302000
W = 680
S = W / (X1 - X0)
H = round((Y1 - Y0) * S)


def px(x, y):
    return round((x - X0) * S, 1), round((Y1 - y) * S, 1)


def simplify(points, tol):
    """Douglas-Peucker on pixel coordinates."""
    if len(points) < 3:
        return points
    (ax, ay), (bx, by) = points[0], points[-1]
    dx, dy = bx - ax, by - ay
    norm = math.hypot(dx, dy) or 1e-9
    far, index = 0.0, 0
    for i, (x, y) in enumerate(points[1:-1], 1):
        d = abs(dy * x - dx * y + bx * ay - by * ax) / norm
        if d > far:
            far, index = d, i
    if far <= tol:
        return [points[0], points[-1]]
    return simplify(points[: index + 1], tol)[:-1] + simplify(points[index:], tol)


def path(parts, closed, tol=0.6):
    out = []
    for part in parts:
        pts = [px(x, y) for x, y in part]
        if closed:
            # a ring ends where it starts: simplify it as two runs split at its farthest point
            k = max(range(len(pts)), key=lambda i: math.dist(pts[0], pts[i]))
            pts = simplify(pts[: k + 1], tol)[:-1] + simplify(pts[k:] + [pts[0]], tol)[:-1]
        else:
            pts = simplify(pts, tol)
        if len(pts) < 2:
            continue
        out.append("M" + " L".join(f"{x:g} {y:g}" for x, y in pts) + (" Z" if closed else ""))
    return " ".join(out)


def rows(name):
    return json.loads((DATA / f"day-13-{name}.json").read_text())["rows"]


def check_projection():
    towns = {row[0]: (row[1], row[2]) for row in json.loads((DATA / "day-13-towns.json").read_text())}
    points = json.loads((DATA / "day-13-points.json").read_text())["towns"]
    worst = max(math.dist(albers(*towns[name]), points[name]) for name in points if name in towns)
    assert worst < 50, f"projection is off by {worst:.0f} m against the Day 13 towns"
    return worst


def relief():
    meta = json.loads((DATA / "day-13-relief.json").read_text())
    image = Image.open(DATA / "day-13-relief.jpg").convert("L")
    cell = meta["cell_m"]
    box = tuple(round(v) for v in ((X0 - meta["xmin"]) / cell, (meta["ymax"] - Y1) / cell,
                                   (X1 - meta["xmin"]) / cell, (meta["ymax"] - Y0) / cell))
    crop = image.crop(box).resize((W, H), Image.LANCZOS)
    # The source is a pale hillshade for a dark overlay; deepen its shadows and print it on warm paper.
    crop = crop.point(lambda v: round(255 * (v / 255) ** 2.2))
    tinted = ImageOps.colorize(crop, black="#3c4652", white="#f3efe6")
    tinted.save(RELIEF_OUT, quality=80, optimize=True, progressive=True)


STOPS = {
    # Grosvenor Arch: the origin of the 3D model's scene file (projects/grosvenor-arch/assets/scene-meta.json).
    "grosvenor-arch": (37.456424, -111.831556),
    # Canyon Overlook: the rounded position in the map challenge explorer (assets/days.json, Day 5).
    "canyon-overlook": (37.213, -112.941),
}
# White Rim Road loops below the Island in the Sky mesa; the locator marks that region, not the camp.
WHITE_RIM = ((38.37, -109.93), 15000, 19000)
TOWNS = {"Salt Lake City": (40.7608, -111.891), "Moab": (38.5733, -109.5498), "St. George": (37.0965, -113.5684)}
RIVERS = ("Colorado River", "Green River", "San Juan River")
LAKES = ("Great Salt Lake", "North Bay", "South Bay", "Utah Lake", "Lake Powell", "Flaming Gorge Reservoir", "Bear Lake")


def svg():
    utah = path(rows("utah")[0][0], True, 0.4)
    lakes = path([ring for row in rows("lakes") if row[0] in LAKES for ring in row[2]], True)
    rivers = path([part for row in rows("rivers") if row[0] in RIVERS for part in row[2]], False)
    parks = path([ring for row in rows("parks") for ring in row[1]], True)
    roads = path([part for row in rows("roads") if row[0] == "interstate" for part in row[2]], False, 0.8)

    def at(latlon):
        return px(*albers(*latlon))

    g, c = at(STOPS["grosvenor-arch"]), at(STOPS["canyon-overlook"])
    (wx, wy), rx, ry = at(WHITE_RIM[0]), WHITE_RIM[1] * S, WHITE_RIM[2] * S
    slc, moab, stg = (at(TOWNS[k]) for k in ("Salt Lake City", "Moab", "St. George"))
    bar = 100000 * S
    utah_label = at((39.75, -113.35))
    lake_label = at((41.12, -112.62))   # on the open water of the lake   # the open west desert, clear of roads and towns
    f = lambda v: f"{v:g}"
    return f"""<svg viewBox="0 0 {W} {H}" role="group" aria-labelledby="locator-caption">
            <defs><clipPath id="locator-utah"><path d="{utah}"></path></clipPath></defs>
            <image href="/assets/images/atlas-utah-relief.jpg" width="{W}" height="{H}" opacity="0.35"></image>
            <g clip-path="url(#locator-utah)">
              <image href="/assets/images/atlas-utah-relief.jpg" width="{W}" height="{H}"></image>
              <path d="{parks}" fill="#6f8a55" fill-opacity="0.3" stroke="#5c7446" stroke-width="1"></path>
            </g>
            <g clip-path="url(#locator-utah)">
              <path d="{roads}" fill="none" stroke="#faf9f5" stroke-width="3" stroke-linejoin="round" opacity="0.8"></path>
              <path d="{roads}" fill="none" stroke="#7d6f62" stroke-width="1.3" stroke-linejoin="round"></path>
              <path d="{rivers}" fill="none" stroke="#5b86a6" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"></path>
              <path d="{lakes}" fill="#a9c3d4" stroke="#5b86a6" stroke-width="0.8"></path>
            </g>
            <path d="{utah}" fill="none" stroke="#142a42" stroke-width="2.5" stroke-linejoin="round"></path>
            <g font-size="20" fill="#142a42">
              <text x="{f(utah_label[0])}" y="{f(utah_label[1])}" text-anchor="middle" fill="#4a5868" font-size="28" letter-spacing="6" paint-order="stroke" stroke="#f3efe6" stroke-width="5">UTAH</text>
              <text x="{f(lake_label[0])}" y="{f(lake_label[1])}" text-anchor="middle" font-size="15" fill="#2d5674" font-style="italic"><tspan x="{f(lake_label[0])}">Great Salt</tspan><tspan x="{f(lake_label[0])}" dy="17">Lake</tspan></text>
            </g>
            <g fill="#142a42" font-size="19">
              <circle cx="{f(slc[0])}" cy="{f(slc[1])}" r="5" stroke="#faf9f5" stroke-width="2"></circle>
              <text x="{f(round(slc[0] + 12, 1))}" y="{f(round(slc[1] + 6, 1))}" paint-order="stroke" stroke="#f3efe6" stroke-width="4">Salt Lake City</text>
              <circle cx="{f(moab[0])}" cy="{f(moab[1])}" r="5" stroke="#faf9f5" stroke-width="2"></circle>
              <text x="{f(round(moab[0] + 10, 1))}" y="{f(round(moab[1] - 10, 1))}" paint-order="stroke" stroke="#f3efe6" stroke-width="4">Moab</text>
              <circle cx="{f(stg[0])}" cy="{f(stg[1])}" r="5" stroke="#faf9f5" stroke-width="2"></circle>
              <text x="{f(round(stg[0] + 4, 1))}" y="{f(round(stg[1] - 12, 1))}" text-anchor="middle" font-size="17" paint-order="stroke" stroke="#f3efe6" stroke-width="4">St. George</text>
            </g>
            <a href="#grosvenor-arch" aria-label="Grosvenor Arch, Grand Staircase-Escalante" data-stop-marker="grosvenor-arch">
              <circle cx="{f(g[0])}" cy="{f(g[1])}" r="12" fill="#974421" stroke="#faf9f5" stroke-width="3"></circle>
              <text x="{f(g[0])}" y="{f(round(g[1] - 22, 1))}" text-anchor="middle" fill="#142a42" font-size="22" font-weight="600" paint-order="stroke" stroke="#f3efe6" stroke-width="5">Grosvenor Arch</text>
            </a>
            <a href="#white-rim" aria-label="White Rim Road, Canyonlands, approximate region" data-stop-marker="white-rim">
              <ellipse cx="{f(wx)}" cy="{f(wy)}" rx="{rx:.1f}" ry="{ry:.1f}" fill="#974421" fill-opacity="0.22" stroke="#974421" stroke-width="3" stroke-dasharray="7 5"></ellipse>
              <text x="{f(round(wx - rx - 10, 1))}" y="{f(round(wy - 4, 1))}" text-anchor="end" fill="#142a42" font-size="22" font-weight="600" paint-order="stroke" stroke="#f3efe6" stroke-width="5">White Rim Road</text>
              <text x="{f(round(wx - rx - 10, 1))}" y="{f(round(wy + 18, 1))}" text-anchor="end" fill="#4a5868" font-size="17" paint-order="stroke" stroke="#f3efe6" stroke-width="4">approximate region</text>
            </a>
            <a href="#canyon-overlook" aria-label="Canyon Overlook Trail, Zion" data-stop-marker="canyon-overlook">
              <circle cx="{f(c[0])}" cy="{f(c[1])}" r="12" fill="#974421" stroke="#faf9f5" stroke-width="3"></circle>
              <text x="{f(c[0])}" y="{f(round(c[1] - 22, 1))}" text-anchor="middle" fill="#142a42" font-size="22" font-weight="600" paint-order="stroke" stroke="#f3efe6" stroke-width="5">Canyon Overlook</text>
            </a>
            <g transform="translate({W - 160} 70)" fill="#142a42" font-size="17">
              <rect x="-12" y="-36" width="{f(round(bar + 24, 1))}" height="62" fill="#faf9f5" opacity="0.85" rx="4"></rect>
              <line x1="0" y1="0" x2="{bar:.1f}" y2="0" stroke="#142a42" stroke-width="3"></line>
              <line x1="0" y1="-6" x2="0" y2="6" stroke="#142a42" stroke-width="2"></line>
              <line x1="{bar:.1f}" y1="-6" x2="{bar:.1f}" y2="6" stroke="#142a42" stroke-width="2"></line>
              <text x="0" y="-14">100 km</text>
              <text x="{bar:.1f}" y="-14" text-anchor="end" font-weight="600">N &#8593;</text>
            </g>
          </svg>"""


def main():
    worst = check_projection()
    relief()
    page = PAGE.read_text()
    new, count = re.subn(r'(<figure class="fa-locator">\s*)<svg.*?</svg>', lambda m: m.group(1) + svg(), page, flags=re.S)
    assert count == 1, "locator figure not found"
    PAGE.write_text(new)
    print(f"projection within {worst:.1f} m of the Day 13 towns; map {W}x{H}; relief {RELIEF_OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()

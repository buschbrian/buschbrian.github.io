"""Draw the two check figures for the story page: model against measurements, and model against a photo."""
import json
import math
import os
import sys

import cv2
import matplotlib
import numpy as np

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib import font_manager
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from common import DATA, ROOT
from film_data import ALT, AZ, FILM, WIDE

FONT = ROOT / "work" / "inter-static.ttf"
INK, SOFT = "#1b1f2a", "#5b6170"


def measured():
    sites = json.load(open(DATA / "validation.json"))["sites"]
    x, y = np.array([s["observed"] for s in sites]), np.array([s["modeled"] for s in sites])
    font_manager.fontManager.addfont(str(FONT))
    plt.rcParams["font.family"] = font_manager.FontProperties(fname=str(FONT)).get_name()
    fig, ax = plt.subplots(figsize=(8, 6.6), dpi=240)
    lim = np.array([0.006, 60])
    ax.fill_between(lim, lim / 2, lim * 2, color="#eceff4", lw=0, zorder=0)
    ax.plot(lim, lim, color="#9aa1ae", lw=1.2, zorder=1)
    ax.scatter(x, np.maximum(y, 0.0065), s=46, color="#2f63b8", edgecolor="white", linewidth=0.9, alpha=0.95, zorder=3)
    ax.set(xscale="log", yscale="log", xlim=lim, ylim=lim)
    ticks, names = [0.01, 0.1, 1, 10], ["1/100", "1/10", "equal", "10 times"]
    ax.set_xticks(ticks, names)
    ax.set_yticks(ticks, names)
    ax.minorticks_off()
    ax.grid(color="#e3e6ec", lw=0.8)
    ax.set_axisbelow(True)
    for side in ("top", "right", "left", "bottom"):
        ax.spines[side].set_visible(False)
    ax.tick_params(length=0, labelsize=12, colors=SOFT)
    ax.set_xlabel("Measured by the National Park Service", fontsize=13, color=INK, labelpad=10)
    ax.set_ylabel("Modeled", fontsize=13, color=INK, labelpad=8)
    for part, unit, name, dx, dy, ha in (("Burr Trail", "Capitol Reef", "Burr Trail, Capitol Reef", 11, 0, "left"), ("Dead Horse", "", "Dead Horse\nPoint", 0, 9, "center")):
        for s in sites:
            if part in s["site"] + s["unit"] and unit in s["unit"]:
                ax.annotate(name, (s["observed"], max(s["modeled"], 0.0065)), xytext=(dx, dy), textcoords="offset points", ha=ha, va="bottom" if dy else "center", fontsize=11.5, color=INK)
                break
    fig.text(0.02, 0.965, "Town light compared with a natural night sky, at 95 places in the western U.S.", fontsize=13.5, color=INK, va="center")
    fig.subplots_adjust(left=0.13, right=0.985, top=0.925, bottom=0.115)
    fig.savefig(ROOT / "print" / "check-measured.png")


def horizon():
    a = cv2.imread(str(FILM / "frame.jpg"))[..., ::-1]
    h, w = a.shape[:2]
    line = np.fromfile(FILM / "bryce-canyon-film.bin", "<i2")[:-360 * 48 // 2].astype(float) / 100
    f = w / 2 / math.tan(math.radians(WIDE / 2))
    az, al = math.radians(AZ), math.radians(ALT)
    fwd = np.array([math.sin(az) * math.cos(al), math.cos(az) * math.cos(al), math.sin(al)])
    right = np.array([math.cos(az), -math.sin(az), 0])
    up = np.cross(right, fwd)

    def pixel(b, e):
        b, e = np.radians(b), np.radians(e)
        v = np.stack([np.sin(b) * np.cos(e), np.cos(b) * np.cos(e), np.sin(e)], -1)
        z = v @ fwd
        return w / 2 + f * (v @ right) / z, h / 2 - f * (v @ up) / z

    # bearing of the brightest sky just above the land
    lum = cv2.GaussianBlur(a.astype("f4").mean(2), (0, 0), 14)
    look = np.arange(136, 148, 0.05)
    column = np.mean([[lum[int(v), int(u)] for u, v in zip(*pixel(look, line[(look / 360 * len(line)).astype(int)] + up_))] for up_ in (0.35, 0.5, 0.65, 0.8)], 0)
    column -= np.percentile(column, 30)
    keep = column > column.max() * 0.6
    found = float((look[keep] * column[keep]).sum() / column[keep].sum())
    print("glow in this frame", round(found, 2), "brightest", round(float(look[column.argmax()]), 2))
    x0, y0, cw, ch = 330, 1330, 2400, 750
    img = Image.fromarray(np.clip(a[y0:y0 + ch, x0:x0 + cw].astype("f4") * 1.35, 0, 255).astype("u1"))
    d = ImageDraw.Draw(img, "RGBA")
    big, small = ImageFont.truetype(str(FONT), 40), ImageFont.truetype(str(FONT), 32)
    b = np.arange(122, 178, 360 / len(line))
    px, py = pixel(b, line[(b / 360 * len(line)).astype(int)])
    d.line([(float(u - x0), float(v - y0)) for u, v in zip(px, py) if x0 - 9 < u < x0 + cw + 9], fill=(120, 220, 255, 235), width=4, joint="curve")
    for deg in range(130, 171, 5):
        u, v = pixel(np.array([float(deg)]), np.array([0.0]))
        u = float(u[0] - x0)
        if 60 < u < cw - 60:
            d.line([(u, ch - 78), (u, ch - 58)], fill=(255, 255, 255, 220), width=3)
            d.text((u, ch - 32), f"{deg}{chr(176)}", font=small, fill=(255, 255, 255, 235), anchor="mm")
    u, v = pixel(np.array([141.7]), np.array([3.2]))
    u, v = float(u[0] - x0), float(v[0] - y0)
    d.text((u, v - 96), "Page, Arizona", font=big, fill=(255, 255, 255, 255), anchor="mm")
    d.text((u, v - 48), f"model 141.7{chr(176)}, photo {found:.1f}{chr(176)}", font=small, fill=(255, 255, 255, 235), anchor="mm")
    d.line([(u, v - 16), (u, v + 52)], fill=(255, 255, 255, 235), width=3)
    img.save(ROOT / "print" / "check-photo.png")


if __name__ == "__main__":
    measured()
    horizon()

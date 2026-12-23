# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["pyproj"]
# ///
"""Lidar points around one crossing, read from the public cloud copy with PDAL: lidar_fetch.py NAME

The points were flown for southern Utah in 2018. The arch at milepost 68.2 was two years old then. The other
structures at these sites were built in 2019, so the lidar shows the road as it was before them. EPSG:26912.
"""
import json, os, subprocess, sys
from pathlib import Path
from pyproj import Transformer
SITES = {"arch": (-109.3369, 37.820553), "culvert": (-109.3383362, 37.8002832), "elk": (-109.3756765, 37.768774)}  # Utah DWR crossing layer. "culvert" is the 2019 arch beside the old culvert
SIZE = 2400; EPT = "https://s3-us-west-2.amazonaws.com/usgs-lidar-public/USGS_LPC_UT_Southern_B2_2018_LAS_2019/ept.json"
if __name__ == "__main__":
    name = sys.argv[1]; out = Path(os.environ["MONTICELLO"]) / "lidar"; out.mkdir(parents=True, exist_ok=True)
    x, y = (round(v / 10) * 10 for v in Transformer.from_crs(4326, 26912, always_xy=True).transform(*SITES[name])); h = SIZE / 2 + 5
    T = Transformer.from_crs(26912, 3857, always_xy=True); P = [T.transform(x + a * h, y + b * h) for a in (-1, 1) for b in (-1, 1)]; X, Y = zip(*P)
    job = [dict(type="readers.ept", filename=EPT, bounds=f"([{min(X)},{max(X)}],[{min(Y)},{max(Y)}])", requests=10), dict(type="filters.reprojection", in_srs="EPSG:3857", out_srs="EPSG:26912"), dict(type="filters.crop", bounds=f"([{x-h},{x+h}],[{y-h},{y+h}])"), dict(type="writers.las", filename=str(out / f"{name}.laz"), minor_version=4, dataformat_id=6, scale_x=.001, scale_y=.001, scale_z=.001, offset_x="auto", offset_y="auto", offset_z="auto")]
    subprocess.run(["pdal", "pipeline", "--stdin"], input=json.dumps(job), text=True, check=True); print(name, x, y, (out / f"{name}.laz").stat().st_size // 1_000_000, "MB")

# Land around the storm: elevation and imagery for 80 km square, and the balloon sounding.
from paths import W
import requests, json, io

b = (442000, 4195800, 522000, 4275800)
r = requests.get(
    "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage",
    params=dict(
        bbox=",".join(map(str, b)),
        bboxSR=26912,
        imageSR=26912,
        size="2000,2000",
        format="tiff",
        pixelType="F32",
        interpolation="RSP_BilinearInterpolation",
        f="image",
    ),
    timeout=300,
)
open(W + "source/wide_dem.tif", "wb").write(r.content)
print("dem", r.status_code, len(r.content))
import rasterio

z = rasterio.open(W + "source/wide_dem.tif").read(1)
print(z.shape, z.min(), z.max())
s = 2000
from PIL import Image

I = Image.new("RGB", (4000, 4000))
for i in range(2):
    for j in range(2):
        q = (b[0] + j * 40000, b[3] - (i + 1) * 40000, b[0] + (j + 1) * 40000, b[3] - i * 40000)
        r = requests.get(
            "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export",
            params=dict(
                bbox=",".join(map(str, q)), bboxSR=26912, imageSR=26912, size="2000,2000", format="jpg", f="image"
            ),
            timeout=300,
        )
        print("img", r.status_code, len(r.content))
        I.paste(Image.open(io.BytesIO(r.content)).convert("RGB"), (j * 2000, i * 2000))
I.save(W + "source/wide_img.jpg", quality=93)
for ts in ("202206231200", "202206240000"):
    r = requests.get("https://mesonet.agron.iastate.edu/json/raob.py", params=dict(ts=ts, station="KGJT"), timeout=60)
    j = r.json()
    p = j["profiles"][0]["profile"] if j.get("profiles") else []
    print(
        ts,
        len(p),
        [(q["pres"], q["hght"], q["tmpc"], q["dwpc"]) for q in p if q["tmpc"] is not None][:: max(1, len(p) // 14)],
    )
    json.dump(p, open(W + f"source/raob_{ts}.json", "w"))

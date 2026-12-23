import json, urllib.request, rasterio, sys, numpy as np
from rasterio.warp import reproject, Resampling
from rasterio.transform import from_origin
from concurrent.futures import ThreadPoolExecutor
import os; os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif", GDAL_HTTP_MULTIPLEX="YES")
q="https://planetarycomputer.microsoft.com/api/stac/v1/search?collections=naip&bbox=-112.9560,37.2835,-112.9386,37.3089&limit=50"
F=json.load(urllib.request.urlopen(q))["features"]
for f in F: print(f["id"], f["properties"]["datetime"], f["properties"].get("gsd"))
tok=json.load(urllib.request.urlopen("https://planetarycomputer.microsoft.com/api/sas/v1/token/naip"))["token"]
yr=max(f["properties"]["datetime"][:4] for f in F)
def grab(args):
    name,x0,y1,w,h,r=args
    dst=np.zeros((4,h,w),np.uint8); T=from_origin(x0,y1,r,r)
    q="https://planetarycomputer.microsoft.com/api/stac/v1/search?collections=naip&bbox=%s&limit=100&datetime=%s-01-01/%s-12-31"
    from pyproj import Transformer
    t=Transformer.from_crs(26912,4326,always_xy=True); a=t.transform(x0,y1-h*r); b=t.transform(x0+w*r,y1)
    fs=json.load(urllib.request.urlopen(q%(f"{a[0]},{a[1]},{b[0]},{b[1]}",yr,yr)))["features"]
    for f in fs:
        with rasterio.open(f["assets"]["image"]["href"]+"?"+tok) as s:
            tmp=np.zeros_like(dst)
            reproject(rasterio.band(s,[1,2,3,4]),tmp,dst_transform=T,dst_crs="EPSG:26912",resampling=Resampling.average if r>1 else Resampling.bilinear,src_nodata=0,dst_nodata=0)
            m=(dst.sum(0)==0)&(tmp.sum(0)>0); dst[:,m]=tmp[:,m]
    with rasterio.open(name,"w",driver="GTiff",width=w,height=h,count=4,dtype="uint8",crs="EPSG:26912",transform=T,compress="deflate") as o: o.write(dst)
    print(name,yr,len(fs),(dst.sum(0)>0).mean(),flush=True)
with ThreadPoolExecutor(2) as ex: list(ex.map(grab,[("naip1.tif",326400,4131100,3334,5834,0.6),("naip4.tif",322400,4135500,2500,3000,4.0)]))

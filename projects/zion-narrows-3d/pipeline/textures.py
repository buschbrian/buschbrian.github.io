"""Close-up scans from Poly Haven (CC0), stored as slope across, slope up and brightness. python textures.py OUT NAME=FILE ..."""
import sys, io, json, urllib.request, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
get=lambda u: urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":"curl/8"}),timeout=60).read()
for a in sys.argv[2:]:
    n,f=a.split("="); m=json.loads(get("https://api.polyhaven.com/files/"+n)); im=[np.asarray(Image.open(io.BytesIO(get(m[k]["1k"]["jpg"]["url"]))).convert("RGB")).astype(float) for k in ("Diffuse","nor_gl")]
    c=im[0]/255; c=np.where(c<.04045,c/12.92,((c+.055)/1.055)**2.4)@[.3,.59,.11]; b=c/gaussian_filter(c,150,mode="wrap"); b=np.sqrt(np.clip(b/np.median(b)/2.4,0,1))
    Image.fromarray(np.dstack([im[1][...,0],im[1][...,1],b*255]).clip(0,255).astype("u1")).save(f"{sys.argv[1]}/{f}.jpg",quality=80,subsampling=0); print(n,"done")

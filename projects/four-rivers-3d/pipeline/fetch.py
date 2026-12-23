"""Read each frame at 5 m from the USGS 1 m tiles on S3 and save it as <name>.npy."""
import json,sys,os
from concurrent.futures import ThreadPoolExecutor
import numpy as np, rasterio
from rasterio.windows import from_bounds
from rasterio.enums import Resampling
os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',GDAL_HTTP_MULTIRANGE='YES',GDAL_HTTP_TIMEOUT='40',GDAL_HTTP_MAX_RETRY='3')
F=json.load(open('frames.json'));F={k:v for k,v in F.items() if k in sys.argv[1:]} if sys.argv[1:] else F;C=5
B='/vsicurl/https://prd-tnm.s3.amazonaws.com/'
R='StagedProducts/Elevation/1m/Projects/'
#F['sacramento']['tiles']=[f'{R}CA_NoCAL_Wildfires_B2_2018/TIFF/USGS_1m_x{x}y{y}_CA_NoCAL_Wildfires_B2_2018.tif' for x in(58,59) for y in(439,440)]

def one(n,k):
  x0,y0,x1,y1=F[n]['box']
  with rasterio.open(B+k) as s:
    assert s.crs.to_epsg()==F[n]['epsg'],(k,s.crs)
    l,b,r,t=s.bounds
    # snap the overlap to the 5 m grid
    a=max(x0,int(np.ceil(l/5)*5));c=min(x1,int(np.floor(r/5)*5));d=max(y0,int(np.ceil(b/5)*5));e=min(y1,int(np.floor(t/5)*5))
    if a>=c or d>=e:return None
    z=s.read(1,window=from_bounds(a,d,c,e,s.transform),out_shape=((e-d)//C,(c-a)//C),resampling=Resampling.average,masked=True).filled(np.nan).astype('f4')
    z[(z<-100)|(z>5000)]=np.nan
    return k,(a-x0)//C,(y1-e)//C,z,s.overviews(1)
with ThreadPoolExecutor(12) as ex:
  J={n:[ex.submit(one,n,k) for k in F[n]['tiles']] for n in F}
  for n,js in J.items():
    x0,y0,x1,y1=F[n]['box'];g=np.full(((y1-y0)//C,(x1-x0)//C),np.nan,'f4');src=np.zeros(g.shape,'u1')
    for i,j in enumerate(js):
      r=j.result()
      if not r:continue
      k,c,w,z,o=r;v=g[w:w+z.shape[0],c:c+z.shape[1]];m=np.isnan(v)&~np.isnan(z)
      both=~np.isnan(v)&~np.isnan(z)
      if both.any():print('  overlap',k.split('/')[-1],int(both.sum()),'median diff',round(float(np.median((v-z)[both])),2))
      v[m]=z[m]
    np.save(n+'.npy',g);print(n,g.shape,'missing',int(np.isnan(g).sum()),np.nanmin(g),np.nanmax(g),o,flush=True)

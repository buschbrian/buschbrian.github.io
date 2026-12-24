import os
import numpy as np, rasterio, time
from scipy.spatial import cKDTree
from scipy.ndimage import map_coordinates
N=os.path.join(os.environ["NARROWS_WORK"],""); WEB=os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","data",""); BIG=os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","local","web","")   # BIG holds the large files, which bucket.py uploads
T0=time.time()
def say(*a): print(f"{time.time()-T0:6.1f}s",*a,flush=True)
class Raster:
    """A grid in block meters: x0 and y1 are the west and north edges."""
    def __init__(s,a,x0,y1,r): s.a,s.x0,s.y1,s.r=a,x0,y1,r
    def at(s,x,y,order=1): return map_coordinates(s.a,[(s.y1-np.asarray(y))/s.r-.5,(np.asarray(x)-s.x0)/s.r-.5],order=order,mode="nearest")
dem1=lambda: Raster(rasterio.open(N+"src/dem1.tif").read(1)-1337,-200,3200,1)
rivdist=lambda: Raster(np.load(N+"work/river_dist.npy"),-200,3200,1)
river=lambda: np.load(N+"work/river.npy")
def surface(tag=""):
    import glob
    V,T,o=[],[],0
    for f in sorted(glob.glob(N+"work/surf[0-9]*.npz"),key=lambda f:int(f.split("surf")[-1][:-4])):
        z=np.load(f); V.append(z["v"]); T.append(z["t"]+o); o+=len(z["v"])
    return np.concatenate(V),np.concatenate(T)
def normals(v,t):
    a,b,c=v[t[:,0]].astype("f8"),v[t[:,1]].astype("f8"),v[t[:,2]].astype("f8"); f=np.cross(b-a,c-a); n=np.stack([np.bincount(t.ravel(),np.repeat(f[:,k],3),len(v)) for k in range(3)],1)
    return (n/np.maximum(np.linalg.norm(n,axis=1),1e-12)[:,None]).astype("f4")

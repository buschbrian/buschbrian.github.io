"""Where the river is: ground within a hand's width of the river's level, joined to its line. Writes level, wet area, drawn depth, flow direction and steepness."""
from common import *
import os
from scipy.ndimage import label, gaussian_filter, distance_transform_edt, binary_closing, binary_opening, gaussian_filter1d
d=dem1(); R=river(); z=d.a; gx,gy=np.meshgrid(np.arange(-200,1800)+.5,3200-np.arange(3500)-.5)
dist,near=cKDTree(R[:,:2]).query(np.c_[gx.ravel(),gy.ravel()],workers=4); dist=dist.reshape(z.shape); near=near.reshape(z.shape)
wl=R[:,2]
# the level: median of the ground within 3 m of the line, kept falling downstream
g=np.array([np.percentile(d.at(R[i,0]+np.array([-2,-1,0,1,2,0,0,0,0]),R[i,1]+np.array([0,0,0,0,0,-2,-1,1,2])),30) for i in range(len(R))])
lev=np.minimum.accumulate(g[::-1])[::-1]; lev=gaussian_filter1d(lev,4); say("level minus lowest",np.percentile(lev-wl,[5,50,95]).round(2))
W=gaussian_filter(lev[near],1.5); rel=z-W
wet=(rel<.28)&(dist<32)
if os.path.exists(N+"work/fill.npz"): F=np.load(N+"work/fill.npz"); q=F["p"][F["bed"]]; wet[(3200-q[:,1]).astype(int),(q[:,0]+200).astype(int)]=True   # under leaning walls the ground model cannot show water
wet=binary_opening(wet,iterations=1); wet|=dist<1.6; L,_=label(wet); wet=L==L[(dist<.8)&wet][0]; wet=binary_closing(wet,iterations=2)
inside=distance_transform_edt(wet); rng=np.random.default_rng(14)
s=np.arange(len(R))*2.; slope=np.gradient(gaussian_filter1d(lev,6),2.); slope=np.clip(slope,0,.08); say("slope pct",np.percentile(slope,[5,25,50,75,95]).round(4))
# deeper where it is flat and slow, shallow where it is steep and fast. Lidar cannot see the bed, so the depth is drawn
bump=gaussian_filter(rng.standard_normal(z.shape),3); bump/=bump.std(); pool=np.clip(1-slope[near]/.018,.0,1)
depth=np.where(wet,np.minimum(inside*.13,.30+.45*pool+.10*bump),0).clip(0); depth=gaussian_filter(depth,.8)*wet
t=np.gradient(gaussian_filter1d(R[:,:2],8,axis=0),axis=0); t/=np.linalg.norm(t,axis=1)[:,None]; fx,fy=-t[near,0],-t[near,1]   # the line runs upstream, the water runs down
np.savez_compressed(N+"work/water.npz",W=W.astype("f4"),wet=wet,depth=depth.astype("f4"),slope=gaussian_filter(slope[near],2).astype("f4"),fx=gaussian_filter(fx,3).astype("f4"),fy=gaussian_filter(fy,3).astype("f4"),near=near.astype("i2"),lev=lev.astype("f4"))
w=np.array([wet[(near==i)&(dist<32)].sum()/2 for i in range(0,len(R),20)]); say("width every 40 m",w.round(0).tolist())
from PIL import Image
a=rasterio.open(N+"src/naip1.tif").read([1,2,3]).transpose(1,2,0)
for nm,(x0,y0,x1,y1) in {"a":(450,100,1100,900),"b":(600,1500,1150,2350)}.items():
    c=Image.fromarray(a).crop([int(v/.6) for v in (x0+200,3200-y1,x1+200,3200-y0)]).resize(((x1-x0)*2,(y1-y0)*2)); q=np.array(c)
    m=np.kron(wet[3200-y1:3200-y0,x0+200:x1+200],np.ones((2,2)))>0; e=m&~(np.roll(m,1,0)&np.roll(m,1,1)&np.roll(m,-1,0)&np.roll(m,-1,1)); q[e]=(0,255,255); Image.fromarray(q).save(N+f"wet_{nm}.jpg",quality=80)
say("done")

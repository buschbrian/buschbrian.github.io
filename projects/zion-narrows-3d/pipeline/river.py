"""The river's own line, from the elevation model: the lowest way up the slot, because the mapped trail line drifts into the walls."""
import os
import json, numpy as np, rasterio
from skimage.graph import MCP_Geometric
from scipy.ndimage import gaussian_filter1d, minimum_filter1d
N=os.path.join(os.environ["NARROWS_WORK"],""); SITE=os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","..","")
z=rasterio.open(N+"src/dem1.tif").read(1)-1337
R=np.array(json.load(open(SITE+"30-day-map-challenge-explorer/assets/explore/day14.json"))["route"])
rc=lambda x,y:(int(3200-y),int(x+200))
# cost grows with height above a plane that rises along the river; use local height above the lowest ground within 40 m
from scipy.ndimage import minimum_filter
low=minimum_filter(z,size=61); h=np.clip(z-low,0,60)
from scipy.ndimage import distance_transform_edt
wall=distance_transform_edt(z-low<2.0)
cost=.25+ (h*1.2)**1.5 + 3/np.maximum(wall,.5)
m=MCP_Geometric(cost)
a=rc(690,250); b=rc(871,2990)
# start and end at the lowest cell nearby
def snap(p,r=40):
    w=z[p[0]-r:p[0]+r,p[1]-r:p[1]+r]; i=np.unravel_index(w.argmin(),w.shape); return (p[0]-r+i[0],p[1]-r+i[1])
a=snap(a); b=snap(b,25); print("ends",a,b,z[a],z[b])
# below the shuttle stop the river takes a wide bend that an old channel cuts across. These places on the 2024 photo hold the line in the river
way=[rc(748,112),rc(850,133),rc(915,170),rc(945,228),rc(925,285),rc(880,312),b]; P=[]
for p,q in zip(way,way[1:]):
    m=MCP_Geometric(cost if q==b else np.ones_like(cost)); m.find_costs([p],[q]); P+=m.traceback(q)[(1 if P else 0):]
P=np.array(P,float)
xy=np.c_[P[:,1]-200+.5,3200-P[:,0]-.5]
xy=gaussian_filter1d(xy,5,axis=0,mode="nearest")
d=np.r_[0,np.cumsum(np.hypot(*np.diff(xy,axis=0).T))]; s=np.arange(0,d[-1],2.0); xy=np.c_[np.interp(s,d,xy[:,0]),np.interp(s,d,xy[:,1])]
iz=np.array([z[rc(*p)] for p in xy]); wl=np.minimum.accumulate(minimum_filter1d(iz,9)[::-1])[::-1]; wl=gaussian_filter1d(wl,3)
np.save(N+"work/river.npy",np.c_[xy,wl]); print("river",len(s),d[-1],"m, falls",wl[-1]-wl[0],"max above line",(iz-wl).max())
# where the trail line's places fall on it
for x,y,nm in((733.6,403.7,"Temple"),(724.6,1652.5,"End RW"),(1052.5,1956.4,"Mystery"),(871.6,2886.2,"Orderville")):
    k=np.hypot(xy[:,0]-x,xy[:,1]-y).argmin(); print(nm,"river m",s[k],"off",np.hypot(*(xy[k]-(x,y))).round(1), xy[k])
import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
g=np.hypot(*np.gradient(z)); fig,ax=plt.subplots(figsize=(8,14)); ax.imshow(np.clip(g,0,4),cmap="gray_r",extent=(-200,1800,-300,3200)); ax.plot(xy[:,0],xy[:,1],c="r",lw=1); ax.plot(R[:,0],R[:,1],c="b",lw=.6)
for k in range(0,len(s),250): ax.text(*xy[k],f"{int(s[k])}",fontsize=8,color="r")
ax.set_xlim(300,1400); ax.set_ylim(0,3100); fig.tight_layout(); fig.savefig(N+"river.png",dpi=70)

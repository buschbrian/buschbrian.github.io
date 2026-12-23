"""Tell rock from leaves by local shape. Points are sorted into 32 m squares, and each square is worked out on its own core.
Moments of the raw points in half-meter cells give the thickness and direction of the surface around each point."""
import os
import numpy as np, numba as nb, rasterio, time, sys
from scipy.spatial import cKDTree
N=os.path.join(os.environ["NARROWS_WORK"],"")
t0=time.time(); say=lambda *a: print(f"{time.time()-t0:6.1f}s",*a,flush=True)
T=["12SUG255280","12SUG255295","12SUG270280","12SUG270295"]
xyz=np.concatenate([np.load(N+f"work/{t}_xyz.npy") for t in T]); say(len(xyz))
S=32.; NX=int(1720/S)+1; NY=int(3120/S)+1
@nb.njit(parallel=True)
def tid(xyz,S,NX):
    o=np.empty(len(xyz),nb.int32)
    for i in nb.prange(len(xyz)): o[i]=int((xyz[i,1]+60)/S)*NX+int((xyz[i,0]+60)/S)
    return o
@nb.njit
def bucket(t,n):
    c=np.zeros(n+1,nb.int64)
    for v in t: c[v+1]+=1
    c=np.cumsum(c); o=np.empty(len(t),nb.int64); w=c.copy()
    for i in range(len(t)): o[w[t[i]]]=i; w[t[i]]+=1
    return c,o
t=tid(xyz,S,NX); start,order=bucket(t,NX*NY); xyz=xyz[order]; say("sorted")
@nb.njit(inline="always")
def slot(K,k,mask):
    i=((k*2654435761)>>11)&mask
    while K[i]>=0 and K[i]!=k: i=(i+1)&mask
    return i
CELL=.5
@nb.njit(parallel=True,schedule="dynamic") if False else nb.njit(parallel=True)
def shape(xyz,start,NX,NY,S,CELL):
    F=np.full((len(xyz),5),np.nan,nb.float32); nt=NX*NY; W=int(S/CELL)+4
    # hand the squares out in a scattered order, so that every core gets both canyon and open ground
    for q in nb.prange(nt):
        t=(q*7919)%nt; a0,a1=start[t],start[t+1]
        if a1==a0: continue
        tx=t%NX; ty=t//NX; x0=tx*S-60-2*CELL; y0=ty*S-60-2*CELL
        n=0
        for dy in range(-1,2):
            for dx in range(-1,2):
                if 0<=tx+dx<NX and 0<=ty+dy<NY: u=(ty+dy)*NX+tx+dx; n+=start[u+1]-start[u]
        b=12
        while (1<<b)<2*(a1-a0)+4096: b+=1
        mask=(1<<b)-1; K=np.full(1<<b,-1,nb.int64); M=np.zeros((1<<b,10),nb.float64); L=np.empty(1<<b,nb.int64); m=0
        for dy in range(-1,2):
            for dx in range(-1,2):
                if not(0<=tx+dx<NX and 0<=ty+dy<NY): continue
                u=(ty+dy)*NX+tx+dx
                for p in range(start[u],start[u+1]):
                    x=xyz[p,0]-x0; y=xyz[p,1]-y0; z=xyz[p,2]+20
                    a=int(np.floor(x/CELL)); c=int(np.floor(y/CELL))
                    if a<0 or c<0 or a>=W or c>=W: continue
                    d=int(z/CELL)+1; k=(d*W+c)*W+a; i=slot(K,k,mask)
                    if K[i]<0:
                        if m*10>9*(mask+1): continue
                        K[i]=k; L[m]=i; m+=1
                    e=x-(a+.5)*CELL; f=y-(c+.5)*CELL; g=z-(d-.5)*CELL; r=M[i]
                    r[0]+=1; r[1]+=e; r[2]+=f; r[3]+=g; r[4]+=e*e; r[5]+=e*f; r[6]+=e*g; r[7]+=f*f; r[8]+=f*g; r[9]+=g*g
        G=np.full((1<<b,5),np.nan,nb.float32); s=np.empty(10); C=np.empty((3,3))
        for j in range(m):
            i=L[j]; k=K[i]; a=k%W; c=(k//W)%W; d=k//(W*W)
            if a<2 or c<2 or a>=W-2 or c>=W-2: continue
            s[:]=0
            for dz in range(-1,2):
                for dy in range(-1,2):
                    for dx in range(-1,2):
                        h=slot(K,((d+dz)*W+c+dy)*W+a+dx,mask)
                        if K[h]<0: continue
                        r=M[h]; w=r[0]; e=dx*CELL; f=dy*CELL; g=dz*CELL
                        s[0]+=w; s[1]+=r[1]+w*e; s[2]+=r[2]+w*f; s[3]+=r[3]+w*g
                        s[4]+=r[4]+2*e*r[1]+w*e*e; s[5]+=r[5]+e*r[2]+f*r[1]+w*e*f; s[6]+=r[6]+e*r[3]+g*r[1]+w*e*g
                        s[7]+=r[7]+2*f*r[2]+w*f*f; s[8]+=r[8]+f*r[3]+g*r[2]+w*f*g; s[9]+=r[9]+2*g*r[3]+w*g*g
            w=s[0]; G[i,4]=w
            if w<5: continue
            x,y,z=s[1]/w,s[2]/w,s[3]/w
            C[0,0]=s[4]/w-x*x; C[0,1]=C[1,0]=s[5]/w-x*y; C[0,2]=C[2,0]=s[6]/w-x*z; C[1,1]=s[7]/w-y*y; C[1,2]=C[2,1]=s[8]/w-y*z; C[2,2]=s[9]/w-z*z
            v,V=np.linalg.eigh(C); G[i,0]=np.sqrt(max(v[0],0.)); G[i,1]=V[0,0]; G[i,2]=V[1,0]; G[i,3]=V[2,0]
        for p in range(a0,a1):
            a=int(np.floor((xyz[p,0]-x0)/CELL)); c=int(np.floor((xyz[p,1]-y0)/CELL)); d=int((xyz[p,2]+20)/CELL)+1
            i=slot(K,(d*W+c)*W+a,mask)
            if K[i]>=0: F[p]=G[i]
    return F
F=shape(xyz,start,NX,NY,S,CELL); say("shape", np.isfinite(F[:,0]).mean())
np.save(N+"work/xyz.npy",xyz); np.save(N+"work/order.npy",order); np.save(N+"work/start.npy",start); np.save(N+"work/shape.npy",F)
dem=rasterio.open(N+"src/dem1.tif").read(1)-1337
gy,gx=np.gradient(dem); steep=np.hypot(gx,gy).astype("f4"); riv=np.load(N+"work/river.npy")
gxs,gys=np.meshgrid(np.arange(-200,1800)+.5,3200-np.arange(3500)-.5); dr=cKDTree(riv[:,:2]).query(np.c_[gxs.ravel(),gys.ravel()],workers=-1)[0].reshape(3500,2000).astype("f4"); np.save(N+"work/river_dist.npy",dr)
@nb.njit(parallel=True)
def per(xyz,dem,steep,dr):
    r=np.empty((len(xyz),3),nb.float32)
    for p in nb.prange(len(xyz)):
        fx=xyz[p,0]+199.5; fy=3199.5-xyz[p,1]; c=min(max(int(fx),0),1998); q=min(max(int(fy),0),3498); u=min(max(fx-c,0.),1.); v=min(max(fy-q,0.),1.)
        r[p,0]=xyz[p,2]-((dem[q,c]*(1-u)+dem[q,c+1]*u)*(1-v)+(dem[q+1,c]*(1-u)+dem[q+1,c+1]*u)*v); r[p,1]=steep[q,c]; r[p,2]=dr[q,c]
    return r
r=per(xyz,dem,steep,dr); np.save(N+"work/per.npy",r); say("per")
for lo,hi in((0,.5),(.5,1.2),(1.2,3),(3,99)):
    k=(r[::50,1]>=lo)&(r[::50,1]<hi); say("steep",lo,hi,k.sum()*50,"thick pct",np.nanpercentile(F[::50][k,0],[10,50,90]).round(3),"up pct",np.percentile(r[::50][k,0],[1,50,90,99]).round(2))

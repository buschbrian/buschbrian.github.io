"""Rock points with normals that face the aircraft, thinned finely by the river and coarsely elsewhere. Leaves are kept apart."""
import os
import numpy as np, numba as nb, time
N=os.path.join(os.environ["NARROWS_WORK"],"")
t0=time.time(); say=lambda *a: print(f"{time.time()-t0:6.1f}s",*a,flush=True)
T=["12SUG255280","12SUG255295","12SUG270280","12SUG270295"]; order=np.load(N+"work/order.npy")
get=lambda n: np.concatenate([np.load(N+f"work/{t}_{n}.npy") for t in T])
xyz=np.load(N+"work/xyz.npy"); F=np.load(N+"work/shape.npy",mmap_mode="r"); per=np.load(N+"work/per.npy",mmap_mode="r")
# beams: the first and last returns of one pulse lie on one straight line back to the aircraft
raw=np.concatenate([np.load(N+f"work/{t}_xyz.npy",mmap_mode="r")[::1] for t in T]); g=get("gps"); src=get("src"); ang=get("ang")*.006; nr=get("nr"); rn=get("rn")
side={}
for s in np.unique(src):
    k=np.flatnonzero((src==s)&(nr>=2)); k=k[np.argsort(g[k],kind="stable")][:3_000_000]
    a,b=k[:-1],k[1:]; m=(g[a]==g[b]); a,b=a[m],b[m]; d=raw[a]-raw[b]; d*=np.sign(d[:,2])[:,None]; l=np.linalg.norm(d,axis=1); m=(l>6)&(d[:,2]>4); d=d[m]/l[m,None]; q=np.radians(ang[a][m])
    if m.sum()<200: print(s,"few",m.sum()); continue
    h=np.sin(q); w=abs(h)>.08; v=np.median(d[w,:2]/h[w,None],axis=0); v/=np.linalg.norm(v)
    e=np.c_[v[0]*h,v[1]*h,np.cos(q)]; side[int(s)]=v; print(s,m.sum(),"side",v.round(3),"median error deg",np.degrees(np.median(np.arccos(np.clip((e*d).sum(1),-1,1)))).round(2))
del raw,g,rn,nr; say("beams")
V=np.zeros((65536,2),"f4"); 
for s,v in side.items(): V[s]=v
src=src[order]; q=np.radians(ang[order]).astype("f4"); B=np.c_[V[src]*np.sin(q)[:,None],np.cos(q)].astype("f4"); del ang
np.save(N+"work/beam.npy",B); say("beam saved")
thick,up,steep,dr=np.array(F[:,0]),np.array(per[:,0]),np.array(per[:,1]),np.array(per[:,2])
gentle=steep<1.2
rock=np.where(gentle,(up<.4)&(thick<.25),((thick<.16)|((up<.5)&(thick<.25))))&np.isfinite(thick)
leaf=~rock&(up>.6)&((thick>.17)|gentle|~np.isfinite(thick))
print("rock",rock.mean().round(3),"leaf",leaf.mean().round(3)); np.save(N+"work/kind.npy",(rock*1+leaf*2).astype("u1")); say()
n=np.array(F[:,1:4]); f=(n*B).sum(1); n*=np.sign(f)[:,None]
@nb.njit
def thin(x,n,w,cell):
    k=np.empty(len(x),nb.int64)
    for i in range(len(x)): k[i]=((int((x[i,2]+20)/cell)*20000)+int((x[i,1]+64)/cell))*20000+int((x[i,0]+64)/cell)
    return k
def thinned(m,cell):
    x=xyz[m]; v=n[m]; w=1/np.maximum(thick[m],.03)**2; k=thin(x,v,w,cell); u,i=np.unique(k,return_inverse=True)
    W=np.bincount(i,w); P=np.stack([np.bincount(i,w*x[:,j])/W for j in range(3)],1); Q=np.stack([np.bincount(i,w*v[:,j])/W for j in range(3)],1); l=np.linalg.norm(Q,axis=1)
    return P.astype("f4"),(Q/np.maximum(l,1e-6)[:,None]).astype("f4"),l.astype("f4"),np.bincount(i).astype("u2")
from concurrent.futures import ThreadPoolExecutor
with ThreadPoolExecutor(2) as ex: A,C=ex.map(lambda a: thinned(*a),[(rock&(dr<95),.33),(rock&(dr>=95),1.1)])
say("near",len(A[0]),"far",len(C[0]))
np.savez(N+"work/rock_near.npz",p=A[0],n=A[1],l=A[2],c=A[3]); np.savez(N+"work/rock_far.npz",p=C[0],n=C[1],l=C[2],c=C[3]); say("done")

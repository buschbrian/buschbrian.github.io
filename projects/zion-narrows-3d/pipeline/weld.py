"""Bring the edges of neighboring pieces together, and drop loose bits that float in the air.
Each piece was solved on its own, so it can miss the next piece by a few centimeters, or by more where there were few points. In a band 8 m wide one eases into the other."""
from common import *
import sys, open3d as o3d
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from multiprocessing import get_context
REACH=12.; FAR=6.; FLOAT=14.; LAP=4.; X0,Y0,X1,Y1=-55.,101.5,1655.,3055.
box=lambda i: np.load(N+f"work/surf{i}.npz")["box"]
def edge_points(t,n):
    e=np.sort(np.concatenate([t[:,[0,1]],t[:,[1,2]],t[:,[2,0]]]),1); k=e[:,0].astype("i8")*n+e[:,1]; u,c=np.unique(k,return_counts=True); u=u[c==1]; return np.unique(np.r_[u//n,u%n])
def run(i):
    s=np.load(N+f"work/surf{i}.npz"); v,t,b=s["v"].copy(),s["t"],s["box"]; lo,hi=b[:2],b[2:]; V,T,o=[],[],0
    for j in range(32):
        if j==i: continue
        q=box(j)
        if (q[:2]>hi+1).any() or (q[2:]<lo-1).any(): continue
        z=np.load(N+f"work/surf{j}.npz"); w,f=z["v"],z["t"]; k=((w[:,:2]>lo-REACH)&(w[:,:2]<hi+REACH)).all(1); f=f[k[f].all(1)]; u,m=np.unique(f,return_inverse=True); V.append(w[u]); T.append(m.reshape(-1,3)+o); o+=len(u)
    S=o3d.t.geometry.RaycastingScene(nthreads=2); S.add_triangles(o3d.core.Tensor(np.concatenate(V).astype("f4")),o3d.core.Tensor(np.concatenate(T).astype("u4")))
    # inside is how far a point lies within its own rectangle. From 4 m outside to 4 m inside, this piece takes over from the others
    e=edge_points(t,len(v))   # at a rim of the whole block only the other directions count
    w=v[:,0]; u=v[:,1]; d0=np.where((lo[0]<=X0)&(w<(lo[0]+hi[0])/2),99,w-lo[0]); d1=np.where((hi[0]>=X1)&(w>(lo[0]+hi[0])/2),99,hi[0]-w); d2=np.where((lo[1]<=Y0)&(u<(lo[1]+hi[1])/2),99,u-lo[1]); d3=np.where((hi[1]>=Y1)&(u>(lo[1]+hi[1])/2),99,hi[1]-u); inside=np.minimum(np.minimum(d0,d1),np.minimum(d2,d3))
    q=np.flatnonzero(inside<LAP); d=S.compute_closest_points(o3d.core.Tensor(v[q]),nthreads=2)["points"].numpy()-v[q]; l=np.linalg.norm(d,axis=1); stats=np.percentile(l,[50,90,99]).round(3),float((l>FAR).mean().round(4))
    own=np.clip((inside[q]+LAP)/(2*LAP),0,1); own=own*own*(3-2*own); v[q]+=(d*((1-own)*np.clip(2-l/FAR,0,1))[:,None]).astype("f4")
    # loose bits: small pieces that touch neither the edge nor the rest
    n=len(v); _,c=connected_components(coo_matrix((np.ones(len(t)*2,"i1"),(np.r_[t[:,0],t[:,1]],np.r_[t[:,1],t[:,2]])),shape=(n,n)),directed=False); K=c.max()+1
    a=np.stack([np.full(K,1e9)]*3,1); z=-a.copy()
    for q in range(3): np.minimum.at(a[:,q],c,v[:,q]); np.maximum.at(z[:,q],c,v[:,q])
    edge=np.zeros(K,bool); edge[c[e]]=True; size=(z-a).max(1); band=np.zeros(K,bool); band[c[inside>=LAP]]=True; drop=(size<FLOAT)&(~edge|~band)|(size<1.5); f=t[~drop[c[t[:,0]]]]; u,m=np.unique(f,return_inverse=True)
    np.savez(N+f"work/weld{i}.npz",v=v[u],t=m.reshape(-1,3).astype("i4"),box=b); return i,stats,"loose bits",int(drop.sum()),"faces dropped",len(t)-len(f)
if __name__=="__main__":
    with get_context("spawn").Pool(4,maxtasksperchild=4) as q:
        for r in q.imap_unordered(run,range(32)): say(*r)

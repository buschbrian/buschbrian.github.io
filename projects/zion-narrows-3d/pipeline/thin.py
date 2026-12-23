"""Find lumps near the river that a first surface wraps around stray points in trees: closed shapes less than a few meters through, in every direction. Their points are left out of the final surface.
Boulders pass, because a line down through a boulder goes on into the ground."""
from common import *
import open3d as o3d
from multiprocessing import get_context
THICK=5.5; HIGH=45.
def run(i):
    s=np.load(N+f"work/surf{i}.npz"); v,t=s["v"],s["t"]; w=np.load(N+"work/water.npz"); W=Raster(w["W"],-200,3200,1); h=v[:,2]-W.at(v[:,0],v[:,1]); k=(rivdist().at(v[:,0],v[:,1])<85)&(h<HIGH)&(h>.8)
    if k.sum()<50: return i,np.zeros((0,3),"f4")
    n=normals(v,t); S=o3d.t.geometry.RaycastingScene(nthreads=2); S.add_triangles(o3d.core.Tensor(v),o3d.core.Tensor(t.astype("u4"))); q=np.flatnonzero(k); thin=np.zeros(len(q))
    # the inward line, and four that lean away from it
    a=np.cross(n[q],np.where(np.abs(n[q,2:3])>.9,[[1.,0,0]],[[0,0,1.]])); a/=np.linalg.norm(a,axis=1)[:,None]; b=np.cross(n[q],a)
    for d in (np.zeros_like(a),a*.7,-a*.7,b*.7,-b*.7):
        r=-n[q]+d; r/=np.linalg.norm(r,axis=1)[:,None]; thin+=S.cast_rays(o3d.core.Tensor(np.c_[v[q]-n[q]*.08,r].astype("f4")),nthreads=2)["t_hit"].numpy()<THICK
    f=(thin>=4).astype("f4"); T=cKDTree(v[q]); u=np.flatnonzero(f>0); near=T.query_ball_point(v[q][u],1.8,workers=2); share=np.array([f[x].mean() for x in near]) if len(u) else np.zeros(0); return i,v[q][u[share>.55]]
if __name__=="__main__":
    out=[]
    with get_context("spawn").Pool(4) as p:
        for i,v in p.imap_unordered(run,range(32)): out.append(v)
    v=np.concatenate(out); A=np.load(N+"work/rock_near.npz")["p"]; d,_=cKDTree(v[::2]).query(A,distance_upper_bound=.7,workers=4); drop=np.isfinite(d); np.save(N+"work/thin.npy",drop); say("lump points",len(v),"rock points left out",int(drop.sum()),"of",len(A))
    c=A[drop]; h,x,y=np.histogram2d(c[:,0],c[:,1],bins=[np.arange(400,1300,20),np.arange(100,3060,20)]); j=np.argsort(h.ravel())[::-1][:14]; print([(int(x[a//h.shape[1]]),int(y[a%h.shape[1]]),int(h.ravel()[a])) for a in j])

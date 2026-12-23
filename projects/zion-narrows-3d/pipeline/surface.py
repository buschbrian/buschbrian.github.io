"""A closed surface through the rock points (screened Poisson), so that overhangs stay overhangs.
The block is split into rectangles with about the same number of points. Each one is solved on its own core with a margin wide enough that neighbors fill the same gap in the scan the same way, then cut to its rectangle."""
import numpy as np, sys, time, math, os
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from multiprocessing import get_context
N=os.path.join(os.environ["NARROWS_WORK"],"")
M=45.; LAP=4.; CELL=.42; BOX=(-55.,101.5,1655.,3055.)   # the lidar tiles begin at y = 100
def load(extra=("fill","fill2")):
    from common import dem1,rivdist,Raster; from scipy.ndimage import maximum_filter
    A=np.load(N+"work/rock_near.npz"); B=np.load(N+"work/rock_far.npz"); k=[A["l"]>.5,B["l"]>.5]; p=A["p"]
    # near the river, points that float more than 1 m over the bare-earth model are plants, and so are the lumps that thin.py found
    M=Raster(maximum_filter(dem1().a,size=5),-200,3200,1); W=Raster(np.load(N+"work/water.npz")["W"],-200,3200,1); up=(p[:,2]>M.at(p[:,0],p[:,1],0)+1)&(rivdist().at(p[:,0],p[:,1])<70)&(p[:,2]<W.at(p[:,0],p[:,1])+30); k[0]&=~up
    if os.path.exists(N+"work/thin.npy"): k[0]&=~np.load(N+"work/thin.npy")
    P,Q=[A["p"][k[0]],B["p"][k[1]]],[A["n"][k[0]],B["n"][k[1]]]
    for f in extra:      # from fill.py and walls.py
        if os.path.exists(N+f"work/{f}.npz"): F=np.load(N+f"work/{f}.npz"); P.append(F["p"]); Q.append(F["n"])
    return np.concatenate(P),np.concatenate(Q)
def split(p,box,k):
    if k==0: return [box]
    a=int(box[3]-box[1]>box[2]-box[0]); c=float(np.median(p[:,a])); m=p[:,a]<c; l=list(box); h=list(box); l[a+2]=c; h[a]=c
    return split(p[m],tuple(l),k-1)+split(p[~m],tuple(h),k-1)
def solve(job):
    i,box=job; import open3d as o3d; t0=time.time(); p,n=np.load(N+f"work/part{i}.npy",allow_pickle=False),np.load(N+f"work/partn{i}.npy")
    size=max(box[2]-box[0]+2*M,box[3]-box[1]+2*M,float(np.ptp(p[:,2]))); R=np.load(N+"work/river.npy"); gap=np.hypot(np.maximum(np.maximum(box[0]-R[:,0],R[:,0]-box[2]),0),np.maximum(np.maximum(box[1]-R[:,1],R[:,1]-box[3]),0)).min()
    depth=math.ceil(math.log2(size*1.02/(CELL if gap<90 else 2*CELL)))     # finer near the river
    pc=o3d.geometry.PointCloud(o3d.utility.Vector3dVector(p.astype(float))); pc.normals=o3d.utility.Vector3dVector(n.astype(float))
    m,d=o3d.geometry.TriangleMesh.create_from_point_cloud_poisson(pc,depth=depth,scale=1.02,linear_fit=False,n_threads=1)
    v=np.asarray(m.vertices).astype("f4"); t=np.asarray(m.triangles).astype("i4"); d=np.asarray(d).astype("f4")
    c=v[t].mean(1); k=(c[:,0]>box[0]-LAP)&(c[:,1]>box[1]-LAP)&(c[:,0]<box[2]+LAP)&(c[:,1]<box[3]+LAP); t=t[k]; u,j=np.unique(t,return_inverse=True)
    np.savez(N+f"work/surf{i}.npz",v=v[u],t=j.reshape(-1,3).astype("i4"),d=d[u],box=np.array(box)); os.remove(N+f"work/part{i}.npy"); os.remove(N+f"work/partn{i}.npy")
    print(i,"depth",depth,"points",len(p),"verts",len(u),"tris",len(t),f"{time.time()-t0:.0f}s",flush=True); return i
if __name__=="__main__":
    t0=time.time(); p,n=load(); only=[int(a) for a in os.environ.get("ONLY","").split(",") if a]
    boxes=[tuple(np.load(N+f"work/surf{i}.npz")["box"].tolist()) for i in range(32)] if only else split(p,BOX,5)
    for i,b in enumerate(boxes):
        k=(p[:,0]>b[0]-M)&(p[:,1]>b[1]-M)&(p[:,0]<b[2]+M)&(p[:,1]<b[3]+M); np.save(N+f"work/part{i}.npy",p[k]); np.save(N+f"work/partn{i}.npy",n[k])
    print(len(p),boxes if len(boxes)<3 else len(boxes),f"{time.time()-t0:.0f}s",flush=True); del p,n
    todo=[(i,b) for i,b in enumerate(boxes) if not only or i in only]
    with get_context("spawn").Pool(int(os.environ.get("CORES",4)),maxtasksperchild=1) as q: list(q.imap_unordered(solve,todo))
    print(f"all {time.time()-t0:.0f}s")

"""One piece of the surface, simplified at three levels: fine by the river, medium on the upper walls, coarse everywhere for the view from above.
Edges between areas keep every vertex, so the levels meet without cracks."""
from common import *
import meshoptimizer as mo, sys, os
from scipy.ndimage import distance_transform_edt
from scipy.sparse import coo_matrix
CH=150.   # meters of river in one part of the walk
i=int(sys.argv[1]); s=np.load(N+f"work/weld{i}.npz"); v,t=s["v"].copy(),s["t"]
w=np.load(N+"work/water.npz"); mk=lambda a: Raster(a.astype("f4"),-200,3200,1)
W,dep,near,dr=mk(w["W"]),mk(w["depth"]),mk(w["near"]),rivdist()
x,y=v[:,0],v[:,1]; lev=W.at(x,y); D=dep.at(x,y); st_=near.at(x,y,0)*2.; r=dr.at(x,y)
# where thin brush was taken for rock the surface is lumpy, like popcorn. Even it out there, and leave clean walls and boulders alone
e=np.concatenate([t[:,[0,1]],t[:,[1,2]],t[:,[2,0]]]); L=len(v); A=coo_matrix((np.ones(len(e)*2,"f4"),(np.r_[e[:,0],e[:,1]],np.r_[e[:,1],e[:,0]])),shape=(L,L)).tocsr(); A.data[:]=1; deg=np.maximum(np.asarray(A.sum(1)).ravel(),1)[:,None].astype("f4"); mean=lambda a: (A@a)/deg
n0=normals(v,t); m=n0
for _ in range(5): m=mean(m)
rough=1-np.linalg.norm(m,axis=1)[:,None]
for _ in range(12): rough=mean(rough)
edge=np.minimum(v[:,:2]-s["box"][:2],s["box"][2:]-v[:,:2]).min(1); keep=np.clip((edge-0)/6,0,1)   # neighbors must still meet
w_=(np.clip((rough[:,0]-.07)/.12,0,1)*keep*np.where(v[:,2]-lev<8,.35,1.)).astype("f4")[:,None]*.6
for _ in range(16): v=v+(mean(v)-v)*w_
x,y=v[:,0],v[:,1]; say(i,"evened out",float((w_>.05).mean().round(3)))
# low bars slope down to the water. The lidar ground ends there with a small step
wet=w["wet"]; beyond=Raster(distance_transform_edt(~wet).astype("f4"),-200,3200,1).at(x,y); n0=normals(v,t); low=(dem1().at(x,y,0)<lev+1.3)|(n0[:,2]>.5); k=low&(beyond>0)&(beyond<9)&(v[:,2]<lev+1.6)&(n0[:,2]>.15)
v[k,2]=np.minimum(v[k,2],lev[k]-.02+.085*beyond[k]+.012*beyond[k]**2)
sink=(D>0)&(v[:,2]<lev+.45)
# small things that stand alone in the water, such as a log or a person, are only a few returns. They go, and the scene draws its own stones
up=(D>0)&~sink; j=np.flatnonzero(up)
if len(j):
    from scipy.sparse.csgraph import connected_components
    K,c=connected_components(A[j][:,j],directed=False); top=np.full(K,-1e9); np.maximum.at(top,c,v[j,2]-lev[j]); a0=np.full((K,2),1e9); a1=-a0
    for q in(0,1): np.minimum.at(a0[:,q],c,v[j,q]); np.maximum.at(a1[:,q],c,v[j,q])
    on=np.zeros(K,bool); e_=np.r_[e,e[:,::-1]]; back=np.full(len(v),-1); back[j]=c; f_=(back[e_[:,0]]>=0)&~up[e_[:,1]]&~sink[e_[:,1]]; on[back[e_[f_,0]]]=True      # touches dry ground or a wall
    alone=((a1-a0).max(1)<2.6)&(top<3.5)&~on; sink[j[alone[c]]]=True; say(i,"stood alone in the water",int(alone.sum()),"of",K)
rise=v[:,2]-lev; low_=np.where(D>0,np.clip((1.35-rise)/.9,0,1),0); low_[sink]=1      # a wall keeps its foot: the surface goes down to the bed little by little, not in one step
v[:,2]+=(low_*(np.minimum(v[:,2],lev)-D-v[:,2])).astype("f4")      # the bed, drawn below the water
n=normals(v,t); c=t[:,0]; h=v[c,2]-lev[c]; reg=np.where(r[c]>=80,0,1+2*np.floor(st_[c]/CH).astype(int)+(h>=42))
def simp(t,err):
    if len(t)<30: return t
    ix=t.ravel().astype("u4"); out=np.zeros(len(ix),"u4"); m=mo.simplify(out,ix,v,target_index_count=0,target_error=err,options=mo.SIMPLIFY_LOCK_BORDER|mo.SIMPLIFY_SPARSE|mo.SIMPLIFY_ERROR_ABSOLUTE); return out[:m].reshape(-1,3)
E=dict(outer=1.0,inner=float(sys.argv[2]) if len(sys.argv)>2 else .07,upper=.40,far=.85); P={}
for q in np.unique(reg):
    f=t[reg==q]
    if q==0: P["0_0"]=simp(f,E["outer"])
    else: P[f"{q}_1"]=simp(f,E["inner" if q%2 else "upper"])
cor=np.where(reg>0,(reg-1)//2,-1)
for q in np.unique(cor[cor>=0]): P[f"{q}_2"]=simp(t[cor==q],E["far"])
cnt={k:0 for k in "012"}
for a,f in P.items(): cnt[a[-1]]+=len(f)
# large triangles take their direction from their own shape. That of the fine surface would change from one corner to the next
fine_=np.zeros(len(v),bool)
for a,f in P.items():
    if a[-1]=="1" and int(a.split("_")[0])%2: fine_[f.ravel()]=True
for lv in("12","0"):       # levels 1 and 2 first, and then the outer walls
    f=np.concatenate([f for a,f in P.items() if a[-1] in lv and not(a[-1]=="1" and int(a.split("_")[0])%2)] or [np.zeros((0,3),"i4")])
    if len(f): g_=normals(v,f); k=np.zeros(len(v),bool); k[f.ravel()]=True; k&=~fine_; n[k]=g_[k]; fine_|=k
u=np.unique(np.concatenate([f.ravel() for f in P.values()])); m=np.zeros(len(v),"i4"); m[u]=np.arange(len(u))
np.savez(N+f"work/simp{i}.npz",v=v[u],n=n[u],**{"t"+a:m[f] for a,f in P.items()}); say(i,"faces in",len(t),"outer",cnt["0"],"fine",cnt["1"],"far corridor",cnt["2"])

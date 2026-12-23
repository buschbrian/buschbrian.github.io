"""Every return came down an open line from the aircraft. Where a first surface crosses such a line above the river, it has closed a gap that is open.
At those stations the walls are joined, straight, from the foot at the water to the lowest wall points above it. Writes fill2.npz. Run with 'count' to only count."""
from common import *
import open3d as o3d, os, sys, surface
R=river(); w=np.load(N+"work/water.npz"); lev=w["lev"]; near=Raster(w["near"].astype("f4"),-200,3200,1); per=np.load(N+"work/per.npy",mmap_mode="r"); n=len(R)
xyz=np.load(N+"work/xyz.npy",mmap_mode="r"); B=np.load(N+"work/beam.npy",mmap_mode="r"); k=np.flatnonzero(np.asarray(per[:,2])<22); x=np.asarray(xyz[k]); b=np.asarray(B[k]); s=near.at(x[:,0],x[:,1],0).astype(int); h=x[:,2]-lev[s]; m=(h>-.5)&(h<12); x,b,s,h=x[m],b[m],s[m],h[m]
S=o3d.t.geometry.RaycastingScene(); v,t=__import__("common").surface(); S.add_triangles(o3d.core.Tensor(v),o3d.core.Tensor(t.astype("u4")))
X_,B_,S_=x,b,s; x,b,s=x[::3],b[::3],s[::3]; cast=lambda p,q: S.cast_rays(o3d.core.Tensor(np.c_[p,q].astype("f4")))["t_hit"].numpy()
d=cast(x+b*1.2,b)+1.2; j=np.flatnonzero(d<45); e=np.minimum(cast(x[j]+b[j]*(d[j,None]+.05),b[j]),30); deep=S.compute_distance(o3d.core.Tensor((x[j]+b[j]*(d[j]+e/2)[:,None]).astype("f4"))).numpy(); bad=np.zeros(len(x),bool); bad[j]=deep>1   # a line that only grazes a wall does not count
count=np.bincount(s[bad],minlength=n); al=np.bincount(s,minlength=n); say("pulses that reach the river's edge",len(x),"cross the surface",int(bad.sum()),float(bad.mean().round(4)))
share=count/np.maximum(al,1); from scipy.ndimage import maximum_filter1d; # where few pulses get down, half of them blocked is enough
low=(np.abs(X_[:,2]-lev[S_])<.6)&(np.hypot(*(X_[:,:2]-R[S_,:2]).T)<5); xl,bl,sl_=X_[low],B_[low],S_[low]; shut=cast(xl+bl*1.2,bl)<44; c0,c1=np.bincount(sl_[shut],minlength=n),np.bincount(sl_,minlength=n)
st=np.flatnonzero(maximum_filter1d((((count>4)&(share>.04))|((c0>=2)&(c0>.5*c1))).astype(int),7)); f_=N+"work/stations.npy"; st=np.union1d(st,np.load(f_)) if os.path.exists(f_) and "count" not in sys.argv else st; say("stations",len(st),np.split(st,np.flatnonzero(np.diff(st)>1)+1).__len__(),[(int(g[0]),int(g[-1])) for g in np.split(st,np.flatnonzero(np.diff(st)>1)+1)])
if "count" in sys.argv: sys.exit()
np.save(f_,st)     # a gap that is open now must stay open when a piece is solved again, so the list only grows. Delete it to start over
p,q=surface.load(('fill',)); z=np.load(N+"work/fill.npz"); span=z["span"]; T=cKDTree(p[:,:2]); tt=np.gradient(R[:,:2],axis=0); tt/=np.linalg.norm(tt,axis=1)[:,None]; o=np.c_[-tt[:,1],tt[:,0]]; P,Q=[],[]; TX=cKDTree(X_[:,:2])
for k in st:
    # the open lines at this station, and the ground that they reach: the foot of each wall is the last return before a gap of 3 m
    j=np.array(TX.query_ball_point(R[k,:2],24)); g=X_[j]-[*R[k,:2],lev[k]]; m=np.abs(g[:,:2]@tt[k])<2; g,ray=g[m],B_[j[m]]; ga,gh,run=g[:,:2]@o[k],g[:,2],(ray[:,:2]@o[k])/ray[:,2]; y=np.sort(ga[gh<5]); foot=[0.,0.]
    if len(y)>8:
        c=np.searchsorted(y,0); up_=y[c:]; dn=y[:c][::-1]; f=lambda q: q[np.flatnonzero(np.r_[np.abs(np.diff(q)),99]>3)[0]] if len(q) and abs(q[0])<6 else 0.; foot=[min(f(dn),span[k][0]),max(f(up_),span[k][1])]
    inside=(ga>foot[0]-.3)&(ga<foot[1]+.3)
    j=np.array(T.query_ball_point(R[k,:2],24)); r=p[j]-[*R[k,:2],lev[k]]; u=q[j]; a=r[:,:2]@tt[k]; m=(np.abs(a)<1.8)&(r[:,2]>.5)&(r[:,2]<48); r,u=r[m],u[m]; ac=r[:,:2]@o[k]; un=u[:,:2]@o[k]
    for side in(-1,1):       # -1: the wall at negative distance, which faces the positive way
        f=-side*un>.35; y,hh=ac[f],r[f,2]; e=foot[0 if side<0 else 1]; prof=[(0.,e)] if e else []
        last=e if prof else None
        for lo in np.arange(.5,46,1.5):
            c=y[(hh>=lo)&(hh<lo+1.5)]
            if len(c)<2: continue
            c=np.sort(c); g=[np.median(i) for i in np.split(c,np.flatnonzero(np.diff(c)>2)+1)]; i=min(g,key=lambda v:abs(v-last)) if last is not None else min(g,key=abs)
            if last is not None and abs(i-last)>12: continue
            prof.append((lo+.75,i)); last=i
        for (h0,y0),(h1,y1) in zip(prof[:-1],prof[1:]):
            if h1-h0<2.3: continue
            hs=np.arange(h0+.8,h1-.4,.8); ys=y0+(y1-y0)*(hs-h0)/(h1-h0)
            for i,hz in enumerate(hs):                    # no wall may stand in the way of an open line
                q_=(ga+run*(hz-gh))[inside&(gh<hz-1)]
                if len(q_)>10: ys[i]=min(ys[i],np.percentile(q_,3)-.3) if side<0 else max(ys[i],np.percentile(q_,97)+.3)
            ys=np.convolve(np.pad(ys,2,mode="edge"),np.ones(5)/5,"valid"); sl=np.gradient(ys,.8) if len(ys)>1 else np.zeros(len(ys))
            for hz,yy,g_ in zip(hs,ys,sl):
                nv=np.array([1,-g_])*(-side); nv/=np.linalg.norm(nv)
                for al_ in(-.5,.5): P.append([*(R[k,:2]+o[k]*yy+tt[k]*al_),lev[k]+hz]); Q.append([*(o[k]*nv[0]),nv[1]])
P,Q=np.array(P,"f4"),np.array(Q,"f4"); say("joining points",len(P)); np.savez(N+"work/fill2.npz",p=P,n=Q)

"""Close the openings that a visitor could see through.
A wide shadow in the lidar can leave a hole in a high wall. This stands at places all along the walk, looks for rays that meet the back of a surface, and stretches rock across each opening from its own edges.
A patch stays only if it looks right from every place: its back must not show, and it must not stand in front of good rock. The page draws what is left open as rock in deep shade.
Run it once, after mesh.py. "python patch.py look" only counts."""
from common import *
import os, sys, open3d as o3d
from scipy.ndimage import label, binary_dilation
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve
STEP=.5; LOW,HIGH=-6.,84.; tensor=o3d.core.Tensor
def scene(v,t): s=o3d.t.geometry.RaycastingScene(); s.add_triangles(tensor(v.astype("f4")),tensor(t.astype("u4"))); return s
def cast(s,p,d): a=s.cast_rays(tensor(np.concatenate([np.broadcast_to(p,d.shape),d],-1).astype("f4"))); t=a["t_hit"].numpy(); return t,np.isfinite(t)&((a["primitive_normals"].numpy()*d).sum(-1)>0)
def eyes(every):
    """On the walking line and to each side of it, 1.65 m above the ground."""
    R=river(); f=N+"work/ground.npz"; G=np.load(f) if os.path.exists(f) else dict(way=np.zeros(len(R)),wid=np.full(len(R),6.),g8=np.full((len(R),69),30,"u1")); lev=np.load(N+"work/water.npz")["lev"]; from scipy.ndimage import gaussian_filter1d
    t=np.gradient(gaussian_filter1d(R[:,:2],6,axis=0,mode="nearest"),axis=0); t/=np.linalg.norm(t,axis=1)[:,None]; out=[]
    for k in range(0,2395,every):
        for s in(0,-1,1):
            o=G["way"][k]+s*np.clip(G["wid"][k]/2-1.5,0,6); g=G["g8"][k,int(np.clip(round(34+o),0,68))]
            if s and (g==255 or abs(o-G["way"][k])<1): continue
            h=max(-.5,g*.04-1.2) if g<255 else 0; out.append((R[k,0]-t[k,1]*o,R[k,1]+t[k,0]*o,lev[k]+h+1.65,k))
    return np.array(out)
def look(s,E):
    """Every ray that meets a back side, grouped into openings."""
    az=np.radians(np.arange(0,360,STEP)); al=np.radians(np.arange(LOW,HIGH,STEP)); D=np.stack([np.cos(al)[:,None]*np.sin(az),np.cos(al)[:,None]*np.cos(az),np.repeat(np.sin(al)[:,None],len(az),1)],-1).astype("f4"); I,Q,T,C,n=[],[],[],[],0
    for i,e in enumerate(E):
        t,b=cast(s,e[:3],D)
        if b.mean()>.3: continue      # this place is inside a bank
        if b.any(): c,m=label(b,np.ones((3,3))); I.append(np.full(b.sum(),i)); Q.append(D[b]); T.append(t[b]); C.append(c[b]+n); n+=m+1
    return np.concatenate(I),np.concatenate(Q),np.concatenate(T),np.concatenate(C)
def cover(s,e,d):
    """Rock across the opening seen from e in the directions d: the distance is carried over from its edges, so that flat walls stay flat."""
    f=d.mean(0); f/=np.linalg.norm(f); r=np.cross(f,[0,0,1.]); r/=np.linalg.norm(r); u=np.cross(r,f); a=np.arccos(np.clip(d@f,-1,1)).max()+np.radians(1); h=np.tan(min(a,.6))*1.5
    for n in(48,0):       # first a rough look, and then cells of about 0.4 m
        if not n: n=int(np.clip(2*h*far/.4,32,110))
        x=(np.arange(n)+.5)/n*2-1; w=f+h*x[None,:,None]*r-h*x[:,None,None]*u; l=np.linalg.norm(w,axis=2); t,b=cast(s,e,(w/l[...,None]).astype("f4")); z=t/l; near=binary_dilation(b,np.ones((3,3)),3)&~b; front=near&np.isfinite(t)
        if not b.any() or front.sum()<4: return None
        far=np.percentile(z[front],70)
    if 2*h*far>90: return None
    ok=front&(z>.72*far)&(z<1.3*far); gap=b|(front&(z<=.72*far)); ids=np.full((n,n),-1); ids[gap]=np.arange(gap.sum())
    if ok.sum()<4: return None
    I,J,X,y=[],[],[],np.zeros(gap.sum()); dg=np.full(gap.sum(),1e-9); y+=1e-9/far
    for dy,dx in((0,1),(0,-1),(1,0),(-1,0)):
        q=np.argwhere(gap); p=q+[dy,dx]; k=((p>=0)&(p<n)).all(1); q,p=q[k],p[k]; me=ids[q[:,0],q[:,1]]; it=ids[p[:,0],p[:,1]]; g=it>=0; I.append(me[g]); J.append(it[g]); X.append(-np.ones(g.sum())); np.add.at(dg,me[g],1); g=ok[p[:,0],p[:,1]]; np.add.at(dg,me[g],1); np.add.at(y,me[g],1/z[p[g,0],p[g,1]])
    A=coo_matrix((np.concatenate(X+[dg]),(np.concatenate(I+[np.arange(len(dg))]),np.concatenate(J+[np.arange(len(dg))]))),shape=(len(dg),)*2).tocsc(); q=1/np.maximum(np.atleast_1d(spsolve(A,y)),1e-6); Z=z.copy(); Z[gap]=np.clip(q,.6*far,1.5*far); Z[ok]+=.12      # it tucks in behind the edge
    use=gap|ok; m=np.full((n,n),-1); m[use]=np.arange(use.sum()); v=(e+w*np.where(use,Z,0)[...,None])[use]; c=np.stack([m[:-1,:-1],m[1:,:-1],m[1:,1:],m[:-1,1:]],-1).reshape(-1,4); c=c[(c>=0).all(1)]; g=gap[use]; c=c[g[c].any(1)]
    if not len(c): return None
    t=np.concatenate([c[:,[0,1,2]],c[:,[0,2,3]]]); a,b_,c_=v[t[0]]; t=t if np.cross(b_-a,c_-a)@f<0 else t[:,::-1]; k,j=np.unique(t,return_inverse=True); return v[k],j.reshape(-1,3)
def fair(s,v,t,E):
    """How much of the opening a patch closes, and how much harm it does, added up over every place to stand (in square degrees)."""
    c=v[t].mean(1); m=np.cross(v[t[:,1]]-v[t[:,0]],v[t[:,2]]-v[t[:,0]])/2; k=np.random.default_rng(1).permutation(len(t))[:160]; c,m=c[k],m[k]*len(t)/len(k); near=E[np.linalg.norm(E[:,:3]-c.mean(0),axis=1)<1100]; good=bad=0.
    for a in range(0,len(near),200):
        p=near[a:a+200,None,:3]; d=c-p; l=np.linalg.norm(d,axis=2); d=d/l[...,None]; h,b=cast(s,p,d.astype("f4")); seen=h>l-.05; face=(d*m).sum(-1)/l**2*3283; front=seen&(face<0)
        good+=-face[front&b].sum(); bad+=face[seen&(face>0)].sum()-face[front&~b&np.isfinite(h)&(h-l>1.2)].sum()-face[front&~np.isfinite(h)].sum()      # its back, rock it would hide, and sky it would hide
    return good,bad
if __name__=="__main__":
    only=len(sys.argv)>1; Z=[dict(np.load(N+f"work/simp{i}.npz")) for i in range(32)]; off=np.r_[0,np.cumsum([len(z["v"]) for z in Z])]; V=np.concatenate([z["v"] for z in Z]); E=eyes(6); PV,PT,PL,o=[],[],[],0; say(len(E),"places to stand")
    for lv in "12":
        T=np.concatenate([z[k]+off[i] for i,z in enumerate(Z) for k in z if k=="t0_0" or k.endswith("_"+lv)]); s=scene(V,T); I,D,t,C=look(s,E); alive=np.ones(len(I),bool)
        def again():
            global alive
            if PT: h=scene(np.concatenate(PV),np.concatenate(PT)).cast_rays(tensor(np.c_[E[I,:3],D].astype("f4")))["t_hit"].numpy(); alive&=~(h<t)
        again(); n=np.bincount(C[alive]) if alive.any() else np.zeros(1,int); say("level",lv,"rays that meet a back",int(alive.sum()),"openings of 3 rays or more",int((n>2).sum()),"largest",sorted(n.tolist())[-8:],"seen from",sorted(set(E[I[alive&(n[np.minimum(C,len(n)-1)]>9)],3].astype(int).tolist()))[:60])
        if only: continue
        tried=set(); tally={True:0,False:0}
        for turn in range(14):
            n=np.bincount(C[alive],minlength=C.max()+1); best=[c for c in np.argsort(-n) if n[c]>2 and c not in tried][:400]; done=[]; made=0
            for c in best:
                k=np.flatnonzero((C==c)&alive); e=E[I[k[0]],:3]; at=e+D[k].mean(0)*np.median(t[k])
                if any(np.linalg.norm(at-q)<30 for q in done): continue      # one opening is seen from many places
                tried.add(c); wide=2*np.sqrt(len(k)/np.pi)*np.radians(STEP)*np.linalg.norm(at-e)
                if wide<1: continue
                done.append(at); p=cover(s,e,D[k])
                if not p: continue
                good,bad=fair(s,p[0],p[1],E); tally[good>4*bad]+=1
                if good>4*bad: PV.append(p[0]); PT.append(p[1]+o); PL.append(lv); o+=len(p[0]); made+=1
            if not done: break
            again()
        n=np.bincount(C[alive],minlength=1); say("level",lv,"closed with",PL.count(lv),"patches, and turned down",tally[False],". Left:",int(alive.sum()),"rays, openings of 3 or more",int((n>2).sum()))
    if not only and PV:
        # each patch joins the piece and the part of its nearest neighbor
        near={k:np.full(len(V),-1,"i4") for k in "1"}; names=[]
        for i,z in enumerate(Z):
            for k in z:
                if k=="t0_0" or k.endswith("_1"): names.append((i,k)); near["1"][z[k].ravel()+off[i]]=len(names)-1
        own=np.flatnonzero(near["1"]>=0); tree=cKDTree(V[own]); add={}; b=0
        for v,t_ in zip(PV,PT):
            t_=t_-b; b+=len(v); i,k=names[near["1"][own[tree.query(v.mean(0))[1]]]]; add.setdefault((i,k),[]).append((v,t_))
        for (i,k),L in add.items():
            z=Z[i]
            for v,t_ in L:
                t_=(t_+len(z["v"])).astype(z[k].dtype); z["n"]=np.concatenate([z["n"],normals(v,t_-len(z["v"]))]); z["v"]=np.concatenate([z["v"],v.astype(z["v"].dtype)]); z[k]=np.concatenate([z[k],t_])
                if k!="t0_0": c=f"t{(int(k[1:].split('_')[0])-1)//2}_2"; z[c]=np.concatenate([z[c],t_]) if c in z else t_
        for i in {i for i,_ in add}: np.savez(N+f"work/simp{i}.npz",**Z[i])
        say("patches",len(PV),"faces",sum(map(len,PT)),"in",len(add),"parts")

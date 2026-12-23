"""Light in the canyon, worked out once with traced rays and stored on the surface's own points.
  sky     how much open sky each point sees, and how much skylight reaches it off the rock
  bounce  sunlight that has come off other rock, for 6 seasons by about 27 hours of the day, kept as a few shared patterns
Sunlight that falls straight on the rock is not stored. The page works that out as it draws."""
from common import *
import open3d as o3d, numba as nb, sys, glob, json, os
nb.set_num_threads(int(os.environ.get("THREADS",6)))
RAYS=int(os.environ.get("RAYS",64)); K=15; LAT=np.radians(37.297)
files=sorted(glob.glob(N+"work/simp[0-9]*.npz"),key=lambda f:int(f.split("simp")[-1][:-4]))
V,Nn,occ,own,o=[],[],[],[],0
for f in files:
    z=np.load(f); V.append(z["v"]); Nn.append(z["n"]); own.append(len(z["v"]))
    occ+=[z[k]+o for k in z.files if k[0]=="t" and k[-1] in "01"]; o+=len(z["v"])
nb0=o; V=np.concatenate(V); Nn=np.concatenate(Nn); T=np.concatenate(occ)
# land beyond the block, so that far rims cast their shadows too: 20 m steps to 5 km, from the 10 m model
r10=rasterio.open(N+"src/dem10.tif"); F=Raster(r10.read(1)-1337,r10.bounds.left-326600,r10.bounds.top-4127900,10.)
gx,gy=np.meshgrid(np.arange(-6000,8001,20.),np.arange(-6000,9001,20.)); gz=F.at(gx,gy); H,L=gx.shape
fv=np.c_[gx.ravel(),gy.ravel(),gz.ravel()].astype("f4"); q=np.arange(H*L).reshape(H,L); a,b,c,d=q[:-1,:-1].ravel(),q[:-1,1:].ravel(),q[1:,:-1].ravel(),q[1:,1:].ravel()
ft=np.r_[np.c_[a,b,d],np.c_[a,d,c]]; m=fv[ft].mean(1); ft=ft[~((m[:,0]>-45)&(m[:,0]<1645)&(m[:,1]>110)&(m[:,1]<3045))]
fn=normals(fv,ft); P=np.r_[V,fv]; Q=np.r_[Nn,fn]; T=np.r_[T,ft+nb0].astype("u4"); say("points",nb0,"far",len(fv),"faces",len(T))
S=o3d.t.geometry.RaycastingScene(nthreads=int(os.environ.get("THREADS",6))); S.add_triangles(o3d.core.Tensor(P.astype("f4")),o3d.core.Tensor(T))
near=(P[:,0]>-60)&(P[:,0]<1660)&(P[:,1]>-60)&(P[:,1]<3060); act=np.flatnonzero(near); A=P[act]+Q[act]*.2; say("scene")
# rays: cosine-weighted, the same well-spread set turned by a random angle at each point
rng=np.random.default_rng(14); i=np.arange(RAYS); u1=(i+.5)/RAYS; ph=i*2.399963
@nb.njit(parallel=True)
def dirs(n,rot,u1,ph,j0,j1):
    o=np.empty((len(n)*(j1-j0),3),nb.float32)
    for v in nb.prange(len(n)):
        x=float(n[v,0]); y=float(n[v,1]); z=float(n[v,2]); s=1. if z>=0 else -1.; a=-1/(s+z); b=x*y*a; t=np.array([1+s*x*x*a,s*b,-s*x]); w=np.array([b,s+y*y*a,-y])
        for j in range(j0,j1):
            r=np.sqrt(u1[j]); c=np.cos(ph[j]+rot[v])*r; d=np.sin(ph[j]+rot[v])*r; h=np.sqrt(1-u1[j]); k=v*(j1-j0)+j-j0
            for e in range(3): o[k,e]=c*t[e]+d*w[e]+h*n[v,e]
    return o
rot=rng.random(len(act))*6.283; HIT=np.empty((len(act),RAYS),"i4"); SKY=np.zeros(len(act),"f4"); BENT=np.zeros((len(act),3),"f4"); B=8
for j in range(0,RAYS,B):
    D=dirs(Q[act],rot,u1,ph,j,j+B); h=S.cast_rays(o3d.core.Tensor(np.c_[np.repeat(A,B,0),D].astype("f4")),nthreads=int(os.environ.get("THREADS",6)))
    p=h["primitive_ids"].numpy().astype("i8"); uv=h["primitive_uvs"].numpy(); miss=p==4294967295; p[miss]=0
    g=rng.random(len(p)); w=np.where(g<uv[:,0],1,np.where(g<uv[:,0]+uv[:,1],2,0)); hit=T[p,w].astype("i4"); hit[miss]=-1; HIT[:,j:j+B]=hit.reshape(-1,B)
    up=miss&(D[:,2]>-.02); SKY+=up.reshape(-1,B).sum(1); BENT+=(D*up[:,None]).reshape(-1,B,3).sum(1)
SKY/=RAYS; say("hits, mean sky",SKY.mean())
# rock color for the bounce: orange low in the canyon, cream on the high domes. Reflected light only needs the broad color
lev=np.interp(P[:,1],river()[:,1][np.argsort(river()[:,1])],river()[:,2][np.argsort(river()[:,1])]); hh=np.clip((P[:,2]-lev-140)/220,0,1)[:,None]
rho=(np.array([.46,.265,.165])*(1-hh)+np.array([.56,.475,.375])*hh).astype("f4"); RI=np.full(len(P),-1,"i4"); RI[act]=np.arange(len(act))
@nb.njit(parallel=True,fastmath=True)
def gather(HIT,B,E):
    R=HIT.shape[1]; m=B.shape[1]
    for v in nb.prange(len(HIT)):
        for k in range(m): E[v,k]=0
        for r in range(R):
            h=HIT[v,r]
            if h>=0:
                for k in range(m): E[v,k]+=B[h,k]
        for k in range(m): E[v,k]/=R
# neighbors along the surface, to take the speckle out
ed=np.unique(np.sort(np.r_[T[:,[0,1]],T[:,[1,2]],T[:,[2,0]]].astype("i8"),1),axis=0); ed=ed[(RI[ed]>=0).all(1)]; ed=RI[ed]; e=np.r_[ed,ed[:,::-1]]; e=e[np.argsort(e[:,0],kind="stable")]; ptr=np.searchsorted(e[:,0],np.arange(len(act)+1)); adj=e[:,1].astype("i4"); nq=Q[act]
@nb.njit(parallel=True,fastmath=True)
def smooth(E,ptr,adj,n):
    O=np.empty_like(E); m=E.shape[1]
    for v in nb.prange(len(E)):
        w=1.; 
        for k in range(m): O[v,k]=E[v,k]
        for i in range(ptr[v],ptr[v+1]):
            a=adj[i]; c=n[v,0]*n[a,0]+n[v,1]*n[a,1]+n[v,2]*n[a,2]
            if c<.5: continue
            w+=c
            for k in range(m): O[v,k]+=c*E[a,k]
        for k in range(m): O[v,k]/=w
    return O
# skylight off the rock
b=np.zeros((len(P),3),"f4"); far_sky=np.clip(.5+.5*Q[:,2],0,1); E=np.zeros((len(act),3),"f4")
for it in range(5):
    tot=np.repeat(far_sky[:,None],3,1).astype("f4"); tot[act]=SKY[:,None]+E; b[:]=rho*tot; gather(HIT,b,E)
SB=smooth(smooth(E,ptr,adj,nq),ptr,adj,nq); SK=smooth(SKY[:,None],ptr,adj,nq)[:,0]; say("sky bounce",SB.mean(0))
# the sun, by declination and hour angle
DEC=np.linspace(-23.44,23.44,6); HA=np.arange(-108,109,6.); nodes=[]
for d in np.radians(DEC):
    for hdeg in HA:
        h=np.radians(hdeg); alt=np.arcsin(np.sin(LAT)*np.sin(d)+np.cos(LAT)*np.cos(d)*np.cos(h)); e_=-np.cos(d)*np.sin(h); n_=np.cos(LAT)*np.sin(d)-np.sin(LAT)*np.cos(d)*np.cos(h)
        if alt>np.radians(-1): nodes.append((np.degrees(d),hdeg,e_,n_,np.sin(alt)))
nodes=np.array(nodes); J=len(nodes); say("sun places",J); ES=np.lib.format.open_memmap(N+"work/esun.npy","w+","f2",(len(act),J*3)); PO=P+Q*.2; BT=16
for j0 in range(0,J,BT):
    js=nodes[j0:j0+BT]; m=len(js); dirc=np.zeros((len(P),m),"f4")
    for k,s in enumerate(js):
        c=(Q@s[2:5]).clip(0); f=np.flatnonzero(c>0); oc=S.test_occlusions(o3d.core.Tensor(np.c_[PO[f],np.repeat(s[None,2:5],len(f),0)].astype("f4")),nthreads=int(os.environ.get("THREADS",6))).numpy(); dirc[f,k]=c[f]*~oc
    D3=np.repeat(dirc,3,1); r3=np.tile(rho,(1,m)); b=r3*D3; E=np.zeros((len(act),m*3),"f4")
    for it in range(4): gather(HIT,b,E); b=r3*D3; b[act]+=r3[act]*E
    ES[:,j0*3:(j0+m)*3]=smooth(smooth(E,ptr,adj,nq),ptr,adj,nq); say("sun",j0+m)
# shared patterns: each point keeps its own brightness and 15 weights
sc=np.maximum(np.asarray(ES).max(1).astype("f4"),1e-4); C=np.zeros((J*3,J*3))
for a in range(0,len(act),100000): x=np.asarray(ES[a:a+100000],"f4")/sc[a:a+100000,None]; C+=x.T@x
w,U=np.linalg.eigh(C); U=U[:,::-1][:,:K]; say("kept share",w[::-1][:K].sum()/w.sum()); W=np.empty((len(act),K),"f4")
for a in range(0,len(act),100000): W[a:a+100000]=(np.asarray(ES[a:a+100000],"f4")/sc[a:a+100000,None])@U
lo,hi=np.percentile(W,[.01,99.99],axis=0); W=((W-lo)/(hi-lo)).clip(0,1)
k=rng.choice(len(act),20000); x=np.asarray(ES[np.sort(k)],"f4"); y=((W[np.sort(k)]*(hi-lo)+lo)@U.T)*sc[np.sort(k),None]; say("error, share of each point's brightest: median, 95th",np.percentile(np.abs(x-y)/sc[np.sort(k),None],[50,95]).round(4))
z=lambda a,s: np.concatenate([a,np.zeros((nb0-0,)+a.shape[1:],a.dtype)])[:0]
idx=RI[:nb0]; ok=idx>=0; g=lambda a: np.where(ok.reshape((-1,)+(1,)*(a.ndim-1)),a[np.maximum(idx,0)],0)
np.savez(N+"work/light.npz",sky=g(SK),skyb=g(SB),bent=g(BENT),scale=g(sc),w=g((W*255).round().astype("u1")),U=U.astype("f4"),lo=lo,hi=hi,nodes=nodes,dec=DEC,ha=HA,own=np.array(own))
np.savez(N+"work/occluders.npz",P=P.astype("f4"),T=T); say("done")

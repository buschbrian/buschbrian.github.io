"""What the river line knows: the horizon at each place, the ground you can walk on, how far apart and how high the walls are, and the water."""
from common import *
import open3d as o3d, gzip, json, os
from codec import *
from scipy.ndimage import binary_dilation, gaussian_filter1d
R=river(); d=dem1(); w=np.load(N+"work/water.npz"); mk=lambda a: Raster(a.astype("f4"),-200,3200,1); lev=w["lev"]; n=len(R)
t=np.gradient(gaussian_filter1d(R[:,:2],6,axis=0,mode="nearest"),axis=0); t/=np.linalg.norm(t,axis=1)[:,None]; side=np.c_[-t[:,1],t[:,0]]   # side: to the left when you look upstream
O=np.load(N+"work/occluders.npz"); S=o3d.t.geometry.RaycastingScene(); S.add_triangles(o3d.core.Tensor(O["P"]),o3d.core.Tensor(O["T"]))
# ground across the river, every 1 m to 34 m each side, as height above the water in 4 cm steps
off=np.arange(-34,35.); gx=R[:,None,0]+side[:,None,0]*off; gy=R[:,None,1]+side[:,None,1]*off
# traced from below: the first surface over the river's depth is the ground, also under a low overhang. There must be room to stand on it
def up(z): return S.cast_rays(o3d.core.Tensor(np.c_[gx.ravel(),gy.ravel(),z.ravel(),np.zeros(gx.size),np.zeros(gx.size),np.ones(gx.size)].astype("f4")))["t_hit"].numpy().reshape(gx.shape)
L=np.repeat(lev[:,None],len(off),1); h=up(L-3)-3; room=up(np.where(np.isfinite(h)&(h<9),L+h+.06,L+99)); g8=np.where(~(h<5.5)|(room<1.9),255,((h+1.2)/.04).clip(0,254)).round().astype("u1"); say("ground")
# the mapped line can run into a wall where the water does. Find the nearest way beside it with room on both sides
LAST=2394     # the walk ends a little above Orderville Canyon
def find_way(g8,reach=14):
    G=np.where(g8==255,9.,g8*.04-1.2); h=(G.shape[1]-1)//2; o=np.arange(-reach,reach+1); here=G[:,h+o]; beside=np.maximum(G[:,h+o-1],G[:,h+o+1]); own=.006*o**2+np.where(here>1.4,30+20*here,np.where(here>.4,.5,0))+np.where(beside>1.6,4,0); m=len(o); C=own[0].copy(); F=np.zeros((len(G),m),int)
    for i in range(1,len(G)):
        q=np.stack([np.where((np.arange(m)+s>=0)&(np.arange(m)+s<m),C[np.clip(np.arange(m)+s,0,m-1)],1e9)+.35*s*s for s in (-2,-1,0,1,2)]); F[i]=np.clip(np.arange(m)+q.argmin(0)-2,0,m-1); C=q.min(0)+own[i]
    j=int(C.argmin()); w=np.zeros(len(G))
    for i in range(len(G)-1,-1,-1): w[i]=o[j]; j=F[i,j]
    return gaussian_filter1d(w,1.5,mode="nearest"),w
way,w_=find_way(g8); own=np.clip((34+w_).astype(int),0,68); here=g8[np.arange(n),own]
for i in range(n):     # leave no hole under the way itself
    for a in (i-1,i,i+1):
        if 0<=a<n:
            for b in (int(np.floor(34+way[i])),int(np.floor(34+way[i]))+1):
                if g8[a,b]==255 or int(g8[a,b])>int(here[a])+45: g8[a,b]=here[a] if here[a]<255 else 20
Q=R[:,:2]+side*way[:,None]; say("way: beside the line by up to",np.abs(way).max().round(1),"m, more than 2 m at",float((np.abs(way)>2).mean().round(3)))
# horizon: the lowest and highest angle of the largest opening, every 2 degrees of azimuth, at each 4 m of river, 0.3 m above the water. Under an overhang the opening stops short of straight up
st=np.arange(0,n,2); az=np.radians(np.arange(0,360,2)); alt=np.radians(np.arange(0,90,1.)); j=(34+way).round().astype(int); gw=np.where(g8==255,0,g8*.04-1.2); under=gw[np.arange(n),j]; P=np.c_[Q[st],lev[st]+np.maximum(.3,under[st]+.25)]; hor=np.zeros((len(st),180),"f4"); roof=np.zeros((len(st),180),"f4"); skyshare=np.zeros(len(st)); wa=np.cos(alt)
for a in range(0,len(st),200):
    p=P[a:a+200]; q=np.array([[np.cos(e)*np.sin(z),np.cos(e)*np.cos(z),np.sin(e)] for z in az for e in alt],"f4"); r=np.c_[np.repeat(p,len(q),0),np.tile(q,(len(p),1))].astype("f4")
    oc=S.test_occlusions(o3d.core.Tensor(r)).numpy().reshape(len(p),180,90); skyshare[a:a+200]=((~oc)*wa).sum((1,2))/wa.sum()/180; run=np.zeros(oc.shape[:2],int); best=run.copy(); top=run.copy()
    for e in range(90): run=np.where(oc[:,:,e],0,run+1); better=run>=np.maximum(best,1); best=np.where(better,run,best); top=np.where(better,e+1,top)
    hor[a:a+200]=np.where(best>0,top-best,90); roof[a:a+200]=top
say("horizon, median",np.median(hor),"under a roof",float((roof<90).mean().round(3))); say("share of the sky dome open: min, median, max",skyshare.min().round(4),np.median(skyshare).round(3),skyshare.max().round(3))
# how wide the walls stand 3 m up, and how high the ground gets within 150 m
r=np.concatenate([np.c_[Q,lev+3,s*side[:,0],s*side[:,1],np.zeros(n)] for s in (1,-1)]).astype("f4"); th=S.cast_rays(o3d.core.Tensor(r))["t_hit"].numpy().reshape(2,n); wid=np.minimum(th.sum(0),999)
yy,xx=np.mgrid[-150:151:3,-150:151:3]; k=(xx**2+yy**2)<150**2; high=np.array([d.at(R[i,0]+xx[k],R[i,1]+yy[k],0).max()-lev[i] for i in range(0,n,2)]); say("width 3 m up: min, median",wid.min().round(1),np.median(wid).round(1),"wall height max",high.max().round())
# miles by the mapped trail, tied at the four places of the card
pl=[("Temple of Sinawava",733.6,403.7,0.),("End of the Riverside Walk",724.6,1652.5,.9),("Mystery Canyon",1052.5,1956.4,1.2),("Orderville Canyon",871.6,2886.2,2.5)]; ks=[int(np.hypot(R[:,0]-x,R[:,1]-y).argmin()) for _,x,y,_ in pl]
b=u16(np.c_[(R[:,0]*20).round(),(R[:,1]*20).round(),(lev*100).round()].astype("i8"))+u8((hor*2).round().astype("u1"))+u8((roof*2).round().astype("u1"))+u8(g8)+u16(np.c_[(wid*10).round()].astype("i8"))+u16(np.c_[(high*10).round()].astype("i8"))+u8(np.c_[(way*8+128).round()].astype("i8"))+u8((skyshare*255).round().astype("u1")[:,None])
open(WEB+"river.bin.gz","wb").write(gzip.compress(b,9,mtime=0))
# light on the river itself, from the surface points close to each place, coded as in pack.py. The water, the leaves and the loose stones use it
if os.path.exists(N+"work/light.npz"):
    import glob
    L=np.load(N+"work/light.npz"); M=json.load(open(WEB+"mesh.json")); V=np.concatenate([np.load(f)["v"] for f in sorted(glob.glob(N+"work/simp[0-9]*.npz"),key=lambda f:int(f.split("simp")[-1][:-4]))]); rng_=L["hi"]-L["lo"]
    k=rivdist().at(V[:,0],V[:,1])<12; k&=V[:,2]<70; k=np.flatnonzero(k); T=cKDTree(V[k]); dd,j=T.query(np.c_[R[st,:2],lev[st]],k=24); w_=1/(1+dd)*L["scale"][k][j]; W_=L["w"][k][j]/255*rng_; Wm=(W_*w_[...,None]).sum(1)/np.maximum(w_.sum(1),1e-9)[:,None]
    u=1/(1+dd); av=lambda a: (a[k][j]*u).sum(1)/u.sum(1); o=np.zeros((len(st),20),"u1"); o[:,:15]=(Wm/M["step"]).round().clip(0,255); o[:,15]=(np.sqrt((av(L["scale"])/M["scale"]).clip(0,1))*255); o[:,16]=(np.sqrt(av(L["sky"]).clip(0,1))*255); o[:,17]=(np.sqrt((av(L["skyb"][:,0])/M["skyb"]).clip(0,1))*255); o[:,19]=255
    open(WEB+"riverlight.bin.gz","wb").write(gzip.compress(o.tobytes(),9,mtime=0)); say("river light")
# water: 1.25 m squares over the wet ground and a little under its banks
wet=binary_dilation(w["wet"],iterations=2); D,F1,F2,SL,W=mk(w["depth"]),mk(w["fx"]),mk(w["fy"]),mk(w["slope"]),mk(w["W"]); c=1.25; X,Y=np.arange(300,1400,c),np.arange(60,3040,c); GX,GY=np.meshgrid(X,Y); m=mk(wet).at(GX,GY,0)>.5; cell=m[:-1,:-1]|m[1:,:-1]|m[:-1,1:]|m[1:,1:]
nx=len(X); j,i=np.nonzero(cell); a=j*nx+i; T=np.r_[np.c_[a,a+1,a+nx+1],np.c_[a,a+nx+1,a+nx]]; T=T[np.argsort(np.r_[a,a],kind="stable")]; u,q=np.unique(T,return_inverse=True); q=q.reshape(-1,3); x,y=GX.ravel()[u],GY.ravel()[u]
import meshoptimizer as mo
ix=q.astype("u4").ravel(); o=np.zeros_like(ix); mo.optimize_vertex_cache(o,ix,len(ix),len(u)); _,fi=np.unique(o,return_index=True); order=np.argsort(fi); rk=np.empty(len(u),"i8"); rk[order]=np.arange(len(u)); q=rk[o].reshape(-1,3); x,y=x[order],y[order]
near=mk(w["near"]).at(x,y,0); b=u16(np.c_[(x*20).round(),(y*20).round(),(W.at(x,y)*500).round(),near].astype("i8"))+u8(np.c_[(F1.at(x,y)*127+128),(F2.at(x,y)*127+128),(np.sqrt(SL.at(x,y).clip(0,.08)/.08)*255),(D.at(x,y)*200).clip(0,255)].round().astype("u1"))+idx(q)
open(WEB+"water.bin.gz","wb").write(gzip.compress(b,9,mtime=0))
json.dump(dict(n=n,last=LAST,step=2,hor=len(st),off=len(off),water=dict(v=len(x),t=len(q)),places=[dict(name=nm,k=k,mi=mi) for (nm,_,_,mi),k in zip(pl,ks)]),open(WEB+"river.json","w"),separators=(",",":")); say("water",len(x),len(q),[os.path.getsize(WEB+f)//1000 for f in("river.bin.gz","water.bin.gz")],"kB")
if __name__=="__main__" and os.environ.get("CHECK"):
    bad=np.flatnonzero(wid<4.5); say("narrow stations",bad.tolist()[:80],wid[bad].round(1).tolist()[:80],"way",way[bad].round(1).tolist()[:40]); say("dark stations",(st[skyshare<.02]).tolist()[:80])
np.savez(N+"work/ground.npz",g8=g8,way=way,wid=wid)      # for patch.py

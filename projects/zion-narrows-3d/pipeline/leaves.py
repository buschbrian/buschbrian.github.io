"""Leaves: laser returns that make no surface. Near the river one is kept in each half meter; elsewhere only tall trees, more thinly.
Each keeps its place, the way it faces out of its crown, how deep it sits in the crown and how much sky it sees. Trunks are placed under tall crowns."""
from common import *
from codec import *
import gzip, json, os, glob, open3d as o3d
from scipy.ndimage import maximum_filter, gaussian_filter
xyz=np.load(N+"work/xyz.npy",mmap_mode="r"); kind=np.load(N+"work/kind.npy"); per=np.load(N+"work/per.npy",mmap_mode="r"); F=np.load(N+"work/shape.npy",mmap_mode="r")
up=np.array(per[:,0]); dr=rivdist(); k=np.flatnonzero(kind==2); p=np.array(xyz[k]); u=up[k]; st=np.array(per[k,1]); r=dr.at(p[:,0],p[:,1],0); say("leaf points",len(p))
# plants reflect near infrared, rock does not. Where the photo is lit, use it to check
nv=rasterio.open(N+"src/naip1.tif").read([1,4]).astype("f4"); nd=(nv[1]-nv[0])/(nv.sum(0)+1); lit=nv.sum(0)>150; ci=np.clip(((p[:,0]+200)/.6).astype(int),0,nd.shape[1]-1); ri=np.clip(((3200-p[:,1])/.6).astype(int),0,nd.shape[0]-1); ndm=maximum_filter(nd,5); say("ndvi of leaf points",np.percentile(nd[ri,ci][lit[ri,ci]][::50],[5,25,50,75,95]).round(2))
bad=lit[ri,ci]&(ndm[ri,ci]<.02); print("dropped as bare",bad.mean().round(3)); keep=~bad&(p[:,0]>-40)&(p[:,0]<1640)&(p[:,1]>-40)&(p[:,1]<3040)
p,u,st,r,k=p[keep],u[keep],st[keep],r[keep],k[keep]
def key(p,c): q=((p+[64,64,20])/c).astype("i8"); return (q[:,2]*20000+q[:,1])*20000+q[:,0]
# a leaf needs company: at least half of what is around it is leaf too
def crowd(p,c):
    kl=key(p,c); uq,inv,cnt=np.unique(kl,return_inverse=True,return_counts=True); return uq,inv,cnt
nearm=r<130; tall=(~nearm)&(u>2.6); out=[]; kept=np.zeros(len(kind),bool)
rk=np.flatnonzero((kind==1)&(np.array(per[:,2])<150)); kr=np.sort(key(np.array(xyz[rk]),1.5)); say("rock keys")
for m,c,least in ((nearm,.5,5),(tall,1.9,6)):
    a=p[m]; uq,inv,cnt=crowd(a,1.5); ok=cnt[inv]>=least
    if c==.5: b=np.searchsorted(kr,uq,"right")-np.searchsorted(kr,uq,"left"); ok&=(cnt/(cnt+b))[inv]>np.where(st[m]>1.2,.72,.45)
    kept[k[m][ok]]=True; a=a[ok]; _,i=np.unique(key(a,c),return_index=True); a=a[i]; out.append((a,u[m][ok][i])); say("kept",len(a))
np.save(N+"work/plants.npy",kept)     # points.py colors these green
def finish(a,uu,rad):
    # out of the crown: away from the middle of the leaves around and a little below; deep: how crowded it is
    T=cKDTree(a); d,j=T.query(a,k=25,workers=6); w=(d<rad); c=(a[j]*w[...,None]).sum(1)/w.sum(1)[:,None]; n=a-c+np.array([0,0,rad*.35]); n/=np.maximum(np.linalg.norm(n,axis=1),1e-6)[:,None]; deep=np.clip((c[:,2]+rad*.25-a[:,2])/rad+.35,0,1)*np.clip(w.sum(1)/14,0,1)
    O=np.load(N+"work/occluders.npz"); S=o3d.t.geometry.RaycastingScene(); S.add_triangles(o3d.core.Tensor(O["P"]),o3d.core.Tensor(O["T"])); g=np.arange(14); z=(g+.5)/14; ph=g*2.399963; D=np.c_[np.sqrt(1-z**2)*np.cos(ph),np.sqrt(1-z**2)*np.sin(ph),z].astype("f4"); sky=np.zeros(len(a),"f4")
    for e in D: sky+=(~S.test_occlusions(o3d.core.Tensor(np.c_[a+[0,0,.3],np.repeat(e[None],len(a),0)].astype("f4"))).numpy())*e[2]
    return n,deep,sky/D[:,2].sum()
R=river(); tot=0; meta={}
for f in glob.glob(BIG+"leaf*.gz"): os.remove(f)
def put(name,a,n,deep,sky,lo,q,hh):
    s=np.argsort(key(a,6.)*1); a,n,deep,sky,hh=a[s],n[s],deep[s],sky[s],hh[s]; b=u16(((a-lo)*q).round().astype("i8"))+u8(np.c_[octa(n),(sky*255).round(),(deep*255).round(),(hh*6).clip(0,255)].round().astype("u1")); d=gzip.compress(b,9,mtime=0); open(BIG+name,"wb").write(d); return len(d)
a,hh=out[0]; n,deep,sky=finish(a,hh,2.2); say("near light"); ch=(cKDTree(R[:,:2]).query(a[:,:2],workers=6)[1]*2/150).astype(int)
for c in np.unique(ch):
    m=ch==c; lo=a[m].min(0); lo=np.floor(lo); meta[int(c)]=dict(n=int(m.sum()),lo=lo.tolist(),bytes=put(f"leaf{c:02d}.bin.gz",a[m],n[m],deep[m],sky[m],lo,64,hh[m])); tot+=meta[int(c)]["bytes"]
say("near leaves",len(a),tot/1e6,"MB"); a,hh=out[1]; n,deep,sky=finish(a,hh,4.5); lo=np.floor(a.min(0)); b=put("leaffar.bin.gz",a,n,deep,sky,lo,20,hh); say("far leaves",len(a),b/1e6,"MB")
# the same trees by the river, thinner, for the view from above
a,hh=out[0]; _,i=np.unique(key(a,1.7),return_index=True); a,hh=a[i],hh[i]; n,deep,sky=finish(a,hh,4.5); mlo=np.floor(a.min(0)); b=put("leafmid.bin.gz",a,n,deep,sky,mlo,20,hh); mid=dict(n=len(a),lo=mlo.tolist()); say("thinned",len(a),b/1e6,"MB")
# trunks: the tops of tall crowns by the river
a,hh=out[0]; g=np.zeros((3120,1720),"f4"); x=(a[:,0]+60).astype(int); y=(a[:,1]+60).astype(int); np.maximum.at(g,(y,x),hh); s=gaussian_filter(g,1.); top=(s==maximum_filter(s,7))&(g>4.5); yy,xx=np.nonzero(top); tx,ty=xx-59.5,yy-59.5; d=dem1(); tz=d.at(tx,ty); q=np.stack([d.at(tx+i,ty+j) for i in (-3,0,3) for j in (-3,0,3)]); ok=(dr.at(tx,ty)<110)&(np.ptp(q,axis=0)<5)   # trees stand on ground, not on walls
tr=np.c_[tx,ty,tz,g[yy,xx]][ok]; say("trunks",len(tr)); open(WEB+"trunks.bin.gz","wb").write(gzip.compress(u16(np.c_[tr[:,0]*16+1024,tr[:,1]*16+1024,tr[:,2]*32,tr[:,3]*32].round().astype("i8")),9,mtime=0))
json.dump(dict(near=meta,far=dict(n=int(len(out[1][0])),lo=lo.tolist()),mid=mid,trunks=len(tr)),open(WEB+"leaves.json","w"),separators=(",",":")); say("done")

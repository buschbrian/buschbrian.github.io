"""Pack the surface, its light and the river for the page. Numbers are stored as differences, low and high bytes apart, then gzipped."""
from common import *
import gzip, json, os, glob, sys
import meshoptimizer as mo
from codec import *
os.makedirs(WEB,exist_ok=True); os.makedirs(BIG,exist_ok=True); CH=150.
Lt=np.load(N+"work/light.npz"); own=Lt["own"]; off=np.r_[0,np.cumsum(own)]; files=sorted(glob.glob(N+"work/simp[0-9]*.npz"),key=lambda f:int(f.split("simp")[-1][:-4]))
lo,hi=Lt["lo"],Lt["hi"]; rng_=hi-lo; step=max(rng_)/255*1.0; Wv=Lt["w"].astype("f4")/255*rng_; W8=(Wv/step).round().clip(0,255).astype("u1")
sky,skyb,sc=Lt["sky"],Lt["skyb"],Lt["scale"]; SB=max(.05,float(np.percentile(skyb[:,0],99.9))); SC=max(.05,float(np.percentile(sc,99.95)))
att=np.c_[(np.sqrt(sky.clip(0,1))*255).round(),(np.sqrt((skyb[:,0]/SB).clip(0,1))*255).round(),octa(Lt["bent"]+np.array([0,0,1e-3])),(np.sqrt((sc/SC).clip(0,1))*255).round()].astype("u1")
parts={}
for i,f in enumerate(files):
    z=np.load(f)
    for k in z.files:
        if k[0]=="t" and len(z[k]):
            q,l=k[1:].split("_"); c=-1 if l=="0" else (int(q) if l=="2" else (int(q)-1)//2); parts.setdefault((c,l),[]).append((z[k]+off[i]))
V=np.concatenate([np.load(f)["v"] for f in files]); NR=np.concatenate([np.load(f)["n"] for f in files])
def border(T):
    t=np.concatenate(T).astype("i8"); n=len(V); e=np.sort(np.concatenate([t[:,[0,1]],t[:,[1,2]],t[:,[2,0]]]),1); u,k=np.unique(e[:,0]*n+e[:,1],return_counts=True); u=u[k==1]; return np.unique(np.r_[u//n,u%n])
onedge=np.zeros(len(V),bool)
for T in parts.values(): onedge[border(T)]=True
def unit(T,c):
    t=np.concatenate(T).astype("u4"); u,j=np.unique(t,return_inverse=True); ix=j.astype("u4").ravel(); o=np.zeros_like(ix); mo.optimize_vertex_cache(o,ix,len(ix),len(u)); _,fi=np.unique(o,return_index=True); order=np.argsort(fi,kind="stable"); rank=np.empty(len(u),"i8"); rank[order]=np.arange(len(u)); t=rank[o].reshape(-1,3); u=u[order]
    # Every part counts in the same steps (1/128 m, or 1/16 m for the large one), and points on the edge of a part keep to the coarse steps, so that neighbors meet exactly
    g=16 if c<0 else 128; v=np.where(onedge[u][:,None],(V[u]*16).round()/16,(V[u]*g).round()/g); a=np.floor(v.min(0)); q=((v-a)*g).round().astype("i8"); assert q.max()<65536
    return dict(v=len(u),t=len(t),lo=[int(x) for x in a],hi=[int(np.ceil(x)) for x in v.max(0)],grid=g),u16(q)+octa(NR[u]).T.tobytes()+u8(att[u])+u8(W8[u])+idx(t)
def put(name,b): d=gzip.compress(b,9,mtime=0); open(BIG+name,"wb").write(d); return len(d)
R=river(); meta=dict(chunk=CH,step=step,skyb=SB,scale=SC); 
b=b""; far=[]
for (c,l),T in sorted(parts.items()):
    if l in "02": m,d=unit(T,c); m["part"]=c; m["at"]=len(b); b+=d; far.append(m)
meta["far"]=far; n=put("block.bin.gz",b); say("block",n/1e6,"MB",sum(m["v"] for m in far),"points",sum(m["t"] for m in far),"faces"); tot=n; near={}
for f in glob.glob(BIG+"near*.gz"): os.remove(f)
for (c,l),T in sorted(parts.items()):
    if l=="1": m,d=unit(T,c); m["bytes"]=put(f"near{c:02d}.bin.gz",d); near[c]=m; tot+=m["bytes"]
meta["near"]=near; say("near",(tot-n)/1e6,"MB",sum(m["v"] for m in near.values()),"points",sum(m["t"] for m in near.values()),"faces")
# sun patterns: for each sun place, 15 numbers for each color, and the offset
U=Lt["U"]; nodes=Lt["nodes"]; J=len(nodes); C=U.T.reshape(-1,J,3); base=np.einsum("k,kjc->jc",lo,C)
json.dump(dict(dec=Lt["dec"].tolist(),ha=Lt["ha"].tolist(),nodes=[[round(float(n[0]),2),int(n[1])] for n in nodes],coef=[[round(float(x),4) for x in np.r_[base[j],(C[:,j]*step*255).ravel()]] for j in range(J)]),open(WEB+"sun.json","w"),separators=(",",":"))
json.dump(meta,open(WEB+"mesh.json","w"),separators=(",",":")); say("total",tot/1e6)

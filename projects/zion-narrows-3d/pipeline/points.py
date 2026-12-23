"""The laser returns themselves, for the page's lidar view. In each small cube one real return is kept, with how bright it came back. Nothing is averaged."""
from common import *
from codec import *
import gzip, json, os, glob, numba as nb
T=["12SUG255280","12SUG255295","12SUG270280","12SUG270295"]; CH=150.
order=np.load(N+"work/order.npy"); I=np.concatenate([np.load(N+f"work/{t}_int.npy") for t in T])[order]; del order
xyz=np.load(N+"work/xyz.npy",mmap_mode="r"); plant=np.load(N+"work/plants.npy"); say("read",len(I)); R=river(); D=rivdist(); w=np.load(N+"work/water.npz"); lev=w["W"]; near=w["near"]
@nb.njit
def pick(xyz,dist,lev,cell,reach,high,x0,y1):
    """The first return in each cube. Points come in 32 m squares, so a cube's returns are close together in the list."""
    seen=set(); o=[]
    for i in range(len(xyz)):
        x,y,z=xyz[i,0],xyz[i,1],xyz[i,2]
        if x<-54 or x>1654 or y<101 or y>3054: continue
        if reach<1000:
            a=int(y1-y); b=int(x-x0)
            if dist[a,b]>reach or z-lev[a,b]>high: continue
        k=(int((z+20)/cell)*20000+int((y+64)/cell))*20000+int((x+64)/cell)
        if k in seen: continue
        seen.add(k); o.append(i)
    return np.array(o)
def spread(a):
    a=a.astype("u8")&0x1fffff
    for s,m in ((32,0x1f00000000ffff),(16,0x1f0000ff0000ff),(8,0x100f00f00f00f00f),(4,0x10c30c30c30c30c3),(2,0x1249249249249249)): a=(a|(a<<np.uint64(s)))&np.uint64(m)
    return a
def pack(i,g,lo):
    p=np.array(xyz[i]); q=((p-lo)*g).round().astype("i8"); m=spread(q[:,0])|(spread(q[:,1])<<np.uint64(1))|(spread(q[:,2])<<np.uint64(2)); s=np.argsort(m); q=q[s]; i=i[s]
    b=np.sqrt(np.clip(I[i]/22000,0,1))*255; return gzip.compress(u16(q)+u8(np.c_[b.round(),plant[i]*200].astype("i8")),9,mtime=0)
for f in glob.glob(BIG+"dots*.gz"): os.remove(f)
i=pick(xyz,D.a,lev,.5,62.,140.,-200.,3200.); p=np.array(xyz[i]); say("by the river",len(i)); ch=(near[(3200-p[:,1]).astype(int),(p[:,0]+200).astype(int)]*2/CH).astype(int); meta={}; tot=0
for c in np.unique(ch):
    j=i[ch==c]; lo=np.floor(np.array(xyz[j]).min(0)); b=pack(j,32,lo); open(BIG+f"dots{c:02d}.bin.gz","wb").write(b); meta[int(c)]=dict(n=len(j),lo=lo.tolist(),bytes=len(b)); tot+=len(b)
say("parts",len(meta),tot/1e6,"MB"); j=pick(xyz,D.a,lev,3.4,9999.,0.,-200.,3200.); lo=np.floor(np.array(xyz[j]).min(0)); b=pack(j,20,lo); open(BIG+"dots.bin.gz","wb").write(b); say("all",len(j),len(b)/1e6,"MB")
json.dump(dict(near=meta,grid=32,all=dict(n=len(j),lo=lo.tolist(),grid=20,bytes=len(b))),open(WEB+"dots.json","w"),separators=(",",":"))

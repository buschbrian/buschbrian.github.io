"""The land around the block, 10 by 12 km, from the elevation models, so that the canyon does not end in empty air."""
from relight import *
import gzip, json, os, meshoptimizer as mo
from PIL import Image
from codec import *
r=rasterio.open(N+"src/dem10.tif"); D10=Raster(r.read(1)-1337,r.bounds.left-326600,r.bounds.top-4127900,10.); D1=dem1(); XA,XB,YA,YB=-4200,5800,-4400,7600   # the photo's frame
def ground(x,y):
    """The 1 m model where there is one, eased into the 10 m model over its last 60 m."""
    e=np.minimum(np.minimum(x+198,1798-x),np.minimum(y+298,3198-y)); w=np.clip(e/60,0,1); return D10.at(x,y)*(1-w)+D1.at(x,y)*w
def grid(x,y): X,Y=np.meshgrid(x,y); n=len(x); q=np.arange(X.size).reshape(X.shape); a,b,c,d=q[:-1,:-1].ravel(),q[:-1,1:].ravel(),q[1:,:-1].ravel(),q[1:,1:].ravel(); return X.ravel(),Y.ravel(),np.r_[np.c_[a,b,d],np.c_[a,d,c]]
# 10 m squares outside, 2.5 m squares in the ring next to the block
x,y,t=grid(np.arange(XA,XB+1,10.),np.arange(YA,YB+1,10.)); I=(-200,-300,1800,3200); m=np.c_[x,y][t].mean(1); t=t[~((m[:,0]>I[0])&(m[:,0]<I[2])&(m[:,1]>I[1])&(m[:,1]<I[3]))]
u,v,s=grid(np.arange(I[0],I[2]+.1,2.5),np.arange(I[1],I[3]+.1,2.5)); m=np.c_[u,v][s].mean(1); s=s[~((m[:,0]>-52.5)&(m[:,0]<1652.5)&(m[:,1]>105)&(m[:,1]<3052.5))]
z=ground(x,y); w=ground(u,v); e=(u==I[0])|(u==I[2])|(v==I[1])|(v==I[3])                    # on the shared edge both sides follow the 10 m squares
ax=np.where((v==I[1])|(v==I[3]),u,v); lo=np.floor(ax/10)*10; f=(ax-lo)/10; on=(v==I[1])|(v==I[3]); za=ground(np.where(on,lo,u),np.where(on,v,lo)); zb=ground(np.where(on,lo+10,u),np.where(on,v,lo+10)); w[e]=(za*(1-f)+zb*f)[e]
def simp(P,T,err,keep):
    P=P.astype("f4"); ix=T.ravel().astype("u4"); o=np.zeros(len(ix),"u4"); n=mo.simplify(o,ix,P,target_index_count=0,target_error=err,options=mo.SIMPLIFY_LOCK_BORDER|mo.SIMPLIFY_ERROR_ABSOLUTE); T=o[:n].reshape(-1,3); a,j=np.unique(T,return_inverse=True); return P[a],j.reshape(-1,3)
A,ta=simp(np.c_[x,y,z],t,2.6,0); B,tb=simp(np.c_[u,v,w],s,.7,0); V=np.r_[A,B]; T=np.r_[ta,tb+len(A)]; say("faces",len(ta),len(tb))
O=np.load(N+"work/occluders.npz"); S=o3d.t.geometry.RaycastingScene(nthreads=5); S.add_triangles(o3d.core.Tensor(O["P"]),o3d.core.Tensor(O["T"]))
NN=normals(V,T); n=48; i=np.arange(n); up_=(i+.5)/n; ph=i*2.399963; Z=np.c_[np.cos(ph)*np.sqrt(1-up_**2),np.sin(ph)*np.sqrt(1-up_**2),up_].astype("f4"); sky=np.zeros(len(V)); q=V+NN*1.5+np.array([0,0,3.],"f4")
for a in range(0,len(V),20000):
    p=q[a:a+20000]; h=S.test_occlusions(o3d.core.Tensor(np.c_[np.repeat(p,n,0),np.tile(Z,(len(p),1))].astype("f4")),nthreads=5).numpy().reshape(-1,n); c=(NN[a:a+20000]@Z.T).clip(0); sky[a:a+20000]=((~h)*c).sum(1)/n*2
say("sky, median",np.median(sky).round(3))
ix=T.astype("u4").ravel(); o=np.zeros_like(ix); mo.optimize_vertex_cache(o,ix,len(ix),len(V)); _,fi=np.unique(o,return_index=True); order=np.argsort(fi); rk=np.empty(len(V),"i8"); rk[order]=np.arange(len(V)); T=rk[o].reshape(-1,3); V,NN,sky=V[order],NN[order],sky[order]
b=u16(np.c_[(V[:,0]-XA)*4,(V[:,1]-YA)*4,(V[:,2]+400)*16].round().astype("i8"))+u8(np.c_[octa(NN),(np.sqrt(sky.clip(0,1))*255).round()].astype("i8"))+idx(T); b=gzip.compress(b,9,mtime=0); open(BIG+"far.bin.gz","wb").write(b); say("far.bin.gz",len(b)/1e6,"MB",len(V),"points")
a=rasterio.open(N+"src/naip4.tif").read([1,2,3]).astype("f4")/255; res=5.; W,H=int((XB-XA)/res),int((YB-YA)/res); gx,gy=np.meshgrid(XA+(np.arange(W)+.5)*res,YB-(np.arange(H)+.5)*res); p=[(YB-gy)/4-.5,(gx-XA)/4-.5]; s=np.stack([map_coordinates(gaussian_filter(c,.5),p,order=1) for c in a],-1)
gz=ground(gx,gy); gyy,gxx=np.gradient(gz,res); L=np.sqrt(gxx**2+gyy**2+1); g,_=relight(s,gx,gy,gz,np.stack([-gxx/L,gyy/L,1/L],-1),S,res); im=Image.fromarray((g.clip(0,1)*255).round().astype("u1")); im.save(BIG+"far.webp",quality=80,method=6); im.resize((800,960)).save(N+"far_flat.jpg",quality=85)
json.dump(dict(v=len(V),t=len(T),lo=[XA,YA,-400],step=[4,4,16],box=[XA,YA,XB-XA,YB-YA]),open(WEB+"far.json","w"),separators=(",",":")); say("far.webp",os.path.getsize(BIG+"far.webp")/1e6,"MB")

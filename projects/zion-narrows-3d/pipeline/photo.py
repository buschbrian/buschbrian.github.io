"""The aerial photograph over the block with its sunlight taken out, and the small grid of river levels and distances."""
from relight import *
import gzip, os
from PIL import Image
X0,Y0,WW,HH=-60,-60,1720,3120; a=rasterio.open(N+"src/naip1.tif").read([1,2,3]).astype("f4")/255
gx,gy=np.meshgrid(np.arange(WW)+X0+.5,Y0+HH-np.arange(HH)-.5); q=[(3200-gy)/.6-.5,(gx+200)/.6-.5]; s=np.stack([map_coordinates(gaussian_filter(c,.6),q,order=1) for c in a],-1)
O=np.load(N+"work/occluders.npz"); S=o3d.t.geometry.RaycastingScene(); S.add_triangles(o3d.core.Tensor(O["P"]),o3d.core.Tensor(O["T"])); d=dem1(); gyy,gxx=np.gradient(d.a)
nx=-Raster(gxx,-200,3200,1).at(gx,gy); ny=Raster(gyy,-200,3200,1).at(gx,gy); L=np.sqrt(nx**2+ny**2+1); g,val=relight(s,gx,gy,d.at(gx,gy),np.stack([nx/L,ny/L,1/L],-1),S)
Image.fromarray((np.dstack([g,val]).clip(0,1)*255).round().astype("u1"),"RGBA").save(BIG+"photo.webp",quality=82,alpha_quality=60,method=6); say("photo.webp",os.path.getsize(BIG+"photo.webp")/1e6)
Image.fromarray((g*255).astype("u1")).resize((860,1560)).save(N+"photo_flat.jpg",quality=85)
R=river(); w_=np.load(N+"work/water.npz"); Gx,Gy=np.meshgrid(-200+np.arange(200)*10+5.,-300+np.arange(350)*10+5.); dd,k=cKDTree(R[:,:2]).query(np.c_[Gx.ravel(),Gy.ravel()]); lv=gaussian_filter(w_["lev"][k].reshape(350,200),1.); b=np.stack([(lv*4).round().clip(0,255),dd.reshape(350,200).clip(0,255)],-1).astype("u1"); open(WEB+"level.bin.gz","wb").write(gzip.compress(b.tobytes(),9,mtime=0)); say("done")

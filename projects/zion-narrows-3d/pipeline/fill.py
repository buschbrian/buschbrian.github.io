"""Points for the places the first sort leaves bare: the feet of tight walls and the river bed under them, where only a few pulses get down.
A wall point counts when its wider neighborhood is flat. The bed is filled in between water returns on the two sides."""
from common import *
import surface
from scipy.ndimage import maximum_filter
def main():
    R=river(); w=np.load(N+"work/water.npz"); lev=w["lev"]; near=Raster(w["near"].astype("f4"),-200,3200,1); per=np.load(N+"work/per.npy",mmap_mode="r")
    xyz=np.load(N+"work/xyz.npy",mmap_mode="r"); B=np.load(N+"work/beam.npy",mmap_mode="r"); k=np.flatnonzero(np.asarray(per[:,2])<32); x=np.asarray(xyz[k]); b=np.asarray(B[k]); s=near.at(x[:,0],x[:,1],0).astype(int); h=x[:,2]-lev[s]; m=(h>-.7)&(h<70); x,b,s,h=x[m],b[m],s[m],h[m]; say("raw points by the river",len(x))
    c=np.floor(x/.33).astype("i8")+400; key=(c[:,2]*40000+c[:,1])*40000+c[:,0]; _,i,cnt=np.unique(key,return_index=True,return_counts=True); a,ab,as_,ah=x[i],b[i],s[i],h[i]; say("cells",len(a))
    p,n=surface.load(()); q=(p[:,0]>300)&(p[:,0]<1400); T0_=cKDTree(p[q]); d,_=T0_.query(a,distance_upper_bound=1.3,workers=4); bare=np.flatnonzero(~np.isfinite(d)); say("bare cells",len(bare))
    T=cKDTree(a); _,j=T.query(a[bare],k=22,distance_upper_bound=2.4,workers=4); ok=j<len(a); g=np.where(ok[...,None],a[np.minimum(j,len(a)-1)],0); nn=ok.sum(1); mean=g.sum(1)/nn[:,None]; e=(g-mean[:,None])*ok[...,None]; C=np.einsum("nki,nkj->nij",e,e)/nn[:,None,None]; l,V=np.linalg.eigh(C); l=np.sqrt(np.maximum(l,0)); v=V[:,:,0].copy()
    to=np.c_[R[as_[bare],:2]-a[bare,:2],np.zeros(len(bare))]; to/=np.maximum(np.linalg.norm(to,axis=1),.3)[:,None]
    line=(l[:,1]<.3); u=V[:,:,2]; vl=to-(to*u).sum(1)[:,None]*u; ll=np.linalg.norm(vl,axis=1); v[line]=vl[line]/np.maximum(ll[line],1e-3)[:,None]
    f=(v*ab[bare]).sum(1); f=np.where(np.abs(f)>.2,f,(v*to).sum(1)); v*=np.where(f<0,-1,1)[:,None]
    good=(nn>=6)&np.where(line,(ll>.75)&(np.abs(u[:,2])>.6),l[:,0]<np.minimum(.30,.42*l[:,1]))&(ah[bare]>.35)
    d=dem1(); gy,gx=np.gradient(d.a); good&=Raster(maximum_filter(np.hypot(gx,gy),size=7),-200,3200,1).at(a[bare,0],a[bare,1],0)>1.4   # walls stand where the ground model is steep. Elsewhere these are plants
    say("wall points added",int(good.sum()),"left out",int((~good).sum())); P,Q=a[bare][good],v[good]
    # the bed between water returns
    # the tops of boulders face up, and the bed does not run under them
    t=np.gradient(R[:,:2],axis=0); t/=np.linalg.norm(t,axis=1)[:,None]; o=np.c_[-t[:,1],t[:,0]]; W=x[np.abs(h)<.4]; foot=x[(h>.4)&(h<3.5)]; TX=cKDTree(foot[:,:2]); TW=cKDTree(W[:,:2]); hi=(ah>.7)&(ah<2.6); ph=p[q][:,2]-lev[near.at(p[q][:,0],p[q][:,1],0).astype(int)]; top=(n[q][:,2]>.45)&(ph>.7)&(ph<7); TH=cKDTree(np.r_[a[hi][:,:2],p[q][top][:,:2]]); out=[]; span=np.zeros((len(R),2))
    for k in range(len(R)):
        r=W[TW.query_ball_point(R[k,:2],18)][:,:2]-R[k,:2]; r=r[np.abs(r@t[k])<1.6]; y=np.sort(r@o[k])
        if len(y)<4: continue
        g=np.split(y,np.flatnonzero(np.diff(y)>7)+1); g=min(g,key=lambda z:max(z[0],-z[-1],0)+.01*(len(z)<4)); lo,up=g[0],g[-1]
        r=foot[TX.query_ball_point(R[k,:2],20)][:,:2]-R[k,:2]; y=np.sort(r[np.abs(r@t[k])<1.6]@o[k]); q_=y[(y<lo+.5)&(y>lo-9)]; lo=min(lo,q_[len(q_)//2]) if len(q_)>3 else lo; q_=y[(y>up-.5)&(y<up+9)]; up=max(up,q_[len(q_)//2]) if len(q_)>3 else up; span[k]=lo,up; g=(lo,up)
        for al in(-.75,-.25,.25,.75): z=np.arange(g[0]+.2,g[-1]-.1,.5); out.append(np.c_[R[k,:2]+al*t[k]+z[:,None]*o[k],np.full(len(z),lev[k]-.08)])
    # past the end of the walk the river line leaves the channel and few pulses get down, so the two walls were read from cross-sections
    G=[]; GN=[]
    for k in range(2396,2412):
        lo,up=np.interp(k,[2396,2400,2404,2408,2411],[-8,-10,-10.5,-11,-10]),np.interp(k,[2396,2400,2404,2408,2411],[2.5,0,-.3,1,3])
        for al in(-.75,-.25,.25,.75):
            c_=R[k,:2]+al*t[k]; z=np.arange(lo+.4,up-.3,.5); out.append(np.c_[c_+z[:,None]*o[k],np.full(len(z),lev[k]-.08)])
            for y_,hz,sg in((lo,np.arange(.6,28,.6),1),(up,np.arange(.6,12,.6),-1)): G.append(np.c_[np.tile(c_+y_*o[k],(len(hz),1)),lev[k]+hz]); GN.append(np.tile([*(sg*o[k]),0],(len(hz),1)))
    G,GN=np.concatenate(G).astype("f4"),np.concatenate(GN).astype("f4"); d,_=cKDTree(np.r_[p[q],P]).query(G,distance_upper_bound=1.2,workers=4); d=~np.isfinite(d); P,Q=np.r_[P,G[d]],np.r_[Q,GN[d]]; say("walls past the end",int(d.sum()))
    F=np.concatenate(out).astype("f4"); d,_=cKDTree(p[q]).query(F,distance_upper_bound=1.0,workers=4); e,_=TH.query(F[:,:2],distance_upper_bound=.55,workers=4); m=~np.isfinite(d)&~np.isfinite(e); F=F[m]; say("bed points added",len(F),"of",len(m))
    np.savez(N+"work/fill.npz",p=np.r_[P,F].astype("f4"),n=np.r_[Q,np.tile([0,0,1.],(len(F),1))].astype("f4"),bed=np.r_[np.zeros(len(P),"?"),np.ones(len(F),"?")],span=span)
if __name__=="__main__": main()

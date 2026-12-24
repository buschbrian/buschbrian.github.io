"""Take the sun out of an aerial photograph, so the page can light it again. Finds when it was taken from its own shadows."""
from common import *
import datetime as dt, open3d as o3d
from scipy.ndimage import gaussian_filter, binary_erosion, binary_dilation
LUM=np.array([.25,.6,.15],"f4"); up=lambda s: np.where(s<.04045,s/12.92,((s+.055)/1.055)**2.4).astype("f4"); back=lambda o: np.where(o<.0031308,o*12.92,1.055*np.maximum(o,1e-9)**(1/2.4)-.055)
def sun(hour):  # July 5, 2024, clock time in Utah
    t=dt.datetime(2024,7,5,tzinfo=dt.timezone.utc)+dt.timedelta(hours=hour+6); n=(t-dt.datetime(2000,1,1,12,tzinfo=dt.timezone.utc)).total_seconds()/86400; r=np.radians; g=r(357.528+.9856003*n); l=r(280.46+.9856474*n+1.915*np.sin(g)+.02*np.sin(2*g)); e=r(23.439)
    ra=np.arctan2(np.cos(e)*np.sin(l),np.cos(l)); dc=np.arcsin(np.sin(e)*np.sin(l)); h=r((280.46061837+360.98564736629*n-112.948)%360)-ra; f=r(37.297); return np.array([-np.cos(dc)*np.sin(h),np.cos(f)*np.sin(dc)-np.sin(f)*np.cos(dc)*np.cos(h),np.sin(f)*np.sin(dc)+np.cos(f)*np.cos(dc)*np.cos(h)],"f4")
def relight(srgb,gx,gy,gz,nrm,S,m=1.,bright=.33):
    """srgb: the photo on the grid gx, gy with ground gz and normals. S: what casts shadows. m: meters in a pixel, up to 1. Returns color and how far to trust it."""
    lin=up(srgb); lum=lin@LUM; j=max(1,round(10/m))
    def shadow(v,st):
        p=np.stack([gx[::st,::st],gy[::st,::st],gz[::st,::st]],-1).reshape(-1,3)+nrm[::st,::st].reshape(-1,3)*1.2*m; r=np.c_[p,np.repeat(v[None],len(p),0)].astype("f4"); return S.test_occlusions(o3d.core.Tensor(r),nthreads=5).numpy().reshape(gx[::st,::st].shape)
    best=(-1,0); lg=np.log(lum[::j,::j]+.01); fit=lambda h: (np.corrcoef(shadow(sun(h),j).ravel(),-lg.ravel())[0,1],h)
    for h in np.arange(8,17.01,.25): best=max(best,fit(h))
    for h in np.arange(best[1]-.2,best[1]+.21,.05): best=max(best,fit(h))
    v=sun(best[1]); say("taken about",round(best[1],2),"h, match",round(best[0],3),"sun height",np.degrees(np.arcsin(v[2])).round(1))
    s=lambda px: px/m; sh=shadow(v,1); lit=(nrm@v).clip(0); dark=gaussian_filter((lum<.035).astype("f4"),1)>.5; shade=binary_dilation(sh,iterations=1)|dark
    model=.80*lit*(~sh)+.20*(.5+.5*nrm[...,2]); flat=.80*v[2]+.20; alb=lin*np.minimum(flat/np.maximum(model,.22),1.9)[...,None]; ok=~shade&(lit>.12); med=np.median(lum[ok]); say("lit share",ok.mean().round(3),"median",med.round(3))
    # the median of the lit ground becomes a set brightness. Plants stay as they are against it
    alb*=bright/med; f=ok.astype("f4"); w=np.clip((gaussian_filter(f,1.2)-.45)/.45,0,1); wide=gaussian_filter(f,s(14)); far=np.stack([gaussian_filter(alb[...,k]*ok,s(14)) for k in range(3)],-1)/np.maximum(wide,1e-3)[...,None]
    # in shadow, keep the photo's own contrast if there is enough light in it
    sg=np.maximum(gaussian_filter(lum*sh,s(10))/np.maximum(gaussian_filter(sh.astype("f4"),s(10)),1e-3),.004); s2=np.clip(lin/sg[...,None],.3,2.2)*far*.92; use=sh&~ok&(sg>.012)&(wide>.05); out=np.where(use[...,None],s2,alb); out=out*w[...,None]+np.where(use[...,None],s2,far)*(1-w[...,None])
    return back(out.clip(0,1)),np.maximum(w,gaussian_filter(use.astype("f4"),1.5)*.75)

"""How the page's numbers are packed: differences between neighbors, folded so small ones stay small, low bytes first and then high bytes."""
import numpy as np
def u16(a):
    a=np.asarray(a).astype("i8"); assert a.min()>=0 and a.max()<65536,(a.min(0),a.max(0))
    d=np.diff(a,prepend=0,axis=0)&65535; d=((d<<1)^(-(d>>15)))&65535; return (d&255).astype("u1").T.tobytes()+(d>>8).astype("u1").T.tobytes()
def u8(a):
    d=np.diff(np.asarray(a).astype("i8"),prepend=0,axis=0)&255; d=((d<<1)^(-(d>>7)))&255; return d.astype("u1").T.tobytes()
def octa(n):
    """A direction in two bytes."""
    n=n/np.maximum(np.abs(n).sum(1,keepdims=True),1e-9); f=n[:,2]<0; xy=n[:,:2].copy(); s=np.where(n[:,:2]>=0,1,-1); xy[f]=((1-np.abs(n[:,1::-1]))*s)[f]; return ((xy*.5+.5)*255).round().clip(0,255).astype("u1")
def idx(t):
    """Corners, counted back from the newest point so far."""
    r=np.asarray(t).ravel().astype("i8"); m=np.maximum.accumulate(np.r_[-1,r])[:-1]+1; o=m-r; return b"".join(((o>>s)&255).astype("u1").reshape(-1,3).T.tobytes() for s in (0,8,16))

# The storm from space: GOES-17 cloud pictures (0.5 km visible, 2 km infrared) and lightning, cut to the area around Capitol Reef.
from paths import W
import s3fs, h5netcdf, numpy as np, re
from concurrent.futures import ThreadPoolExecutor

fs = s3fs.S3FileSystem(anon=True, default_block_size=2**20, default_fill_cache=True)
BOX = (-112.6, 37.4, -109.9, 39.1)


def tmin(n):
    m = re.search(r"_s2022174(\d\d)(\d\d)(\d\d)", n)
    return int(m[1]) * 60 + int(m[2]) + int(m[3]) / 60 - 360  # local daylight time


def grid(h):
    p = h.variables["goes_imager_projection"].attrs
    H = float(p["perspective_point_height"]) + float(p["semi_major_axis"])
    a = float(p["semi_major_axis"])
    b = float(p["semi_minor_axis"])
    l0 = np.radians(float(p["longitude_of_projection_origin"]))
    return H, a, b, l0


def fwd(lon, lat, g, z=0.0):
    H, a, b, l0 = g
    lon, lat = np.radians(lon), np.radians(lat)
    pc = np.arctan(b * b / a / a * np.tan(lat))
    e2 = (a * a - b * b) / a / a
    rc = b / np.sqrt(1 - e2 * np.cos(pc) ** 2) + z
    sx = H - rc * np.cos(pc) * np.cos(lon - l0)
    sy = -rc * np.cos(pc) * np.sin(lon - l0)
    sz = rc * np.sin(pc)
    return np.arcsin(-sy / np.sqrt(sx * sx + sy * sy + sz * sz)), np.arctan(sz / sx)


def abi(f, ch):
    with fs.open(f) as fo, h5netcdf.File(fo, "r") as h:
        g = grid(h)
        X = h.variables["x"]
        Y = h.variables["y"]
        x = X[:] * float(X.attrs["scale_factor"]) + float(X.attrs["add_offset"])
        y = Y[:] * float(Y.attrs["scale_factor"]) + float(Y.attrs["add_offset"])
        c = np.array([fwd(o, l, g) for o in BOX[0::2] for l in BOX[1::2]])
        i0, i1 = [int(np.abs(y - v).argmin()) for v in (c[:, 1].max(), c[:, 1].min())]
        j0, j1 = [int(np.abs(x - v).argmin()) for v in (c[:, 0].min(), c[:, 0].max())]
        v = h.variables["CMI"]
        d = np.asarray(v[i0 : i1 + 1, j0 : j1 + 1]).astype("f4") * float(v.attrs["scale_factor"]) + float(
            v.attrs["add_offset"]
        )
        return tmin(f), d, x[j0 : j1 + 1], y[i0 : i1 + 1], np.array(g)


def ls(p):
    return [f for h in ("17", "18", "19", "20") for f in fs.glob(p % h)]


for ch in ("13", "02"):
    F = [
        f
        for f in ls("noaa-goes17/ABI-L2-CMIPC/2022/174/%s/OR_ABI-L2-CMIPC-M6C" + ch + "_G17_*.nc")
        if 690 <= tmin(f) <= 866
    ]
    print(ch, len(F), flush=True)
    with ThreadPoolExecutor(6) as ex:
        r = sorted(ex.map(lambda f: abi(f, ch), F), key=lambda a: a[0])
    np.savez_compressed(
        W + f"work/abi_{ch}.npz",
        t=np.array([q[0] for q in r]),
        d=np.stack([q[1] for q in r]),
        x=r[0][2],
        y=r[0][3],
        g=r[0][4],
    )
    print(ch, r[0][1].shape, [round(q[0], 1) for q in r][:4], np.nanmin([q[1].min() for q in r]), flush=True)


def glm(f):
    with fs.open(f) as fo, h5netcdf.File(fo, "r") as h:
        V = h.variables
        out = []

        def sc(n):
            v = V[n]
            a = np.asarray(v[:])
            if a.dtype.kind == "i" and str(v.attrs.get("_Unsigned", "")).lower() in ("true", "b'true'", "['true']"):
                a = a.view("u" + a.dtype.str[1:])
            return a * float(np.ravel(v.attrs.get("scale_factor", 1))[0]) + float(
                np.ravel(v.attrs.get("add_offset", 0))[0]
            )

        la, lo = np.asarray(V["group_lat"][:]), np.asarray(V["group_lon"][:])
        k = (lo > BOX[0]) & (lo < BOX[2]) & (la > BOX[1]) & (la < BOX[3])
        if not k.any():
            return np.zeros((0, 5))
        return np.stack(
            [
                tmin(f) + sc("group_time_offset")[k] / 60,
                lo[k],
                la[k],
                sc("group_energy")[k] * 1e15,
                np.asarray(V["group_parent_flash_id"][:])[k].astype(float),
            ],
            1,
        )


F = [f for f in ls("noaa-goes17/GLM-L2-LCFA/2022/174/%s/*.nc") if 712 <= tmin(f) <= 862]
print("lightning files", len(F), flush=True)
with ThreadPoolExecutor(12) as ex:
    r = np.concatenate(list(ex.map(glm, F)))
np.save(W + "work/lightning.npy", r)
d = np.hypot((r[:, 1] + 111.21) * 87.4, (r[:, 2] - 38.26) * 111)
print(
    "groups",
    len(r),
    "flashes",
    len(np.unique(r[:, 4])),
    "within 10 km of the wash",
    len(np.unique(r[d < 10, 4])),
    "first/last near",
    r[d < 10, 0].min() if (d < 10).any() else None,
    r[d < 10, 0].max() if (d < 10).any() else None,
)

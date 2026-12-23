# Draw the lidar surface as a solid from a fitted camera.
from paths import W
from camfit import *


@njit(parallel=True)
def cast(T, cx, cy, cz, yaw, pit, rol, f, w, h):
    D = np.full((h, w), np.nan, np.float32)
    cw, sw, cp, sp = np.cos(yaw), np.sin(yaw), np.cos(pit), np.sin(pit)
    cr, sr = np.cos(rol), np.sin(rol)
    ny, nx = T.shape
    for v in prange(h):
        for u in range(w):
            a = (u + 0.5 - w / 2) / (f * h)
            b = (h / 2 - v - 0.5) / (f * h)
            rt = a * cr + b * sr
            up = -a * sr + b * cr
            fw = cp - up * sp
            dz = sp + up * cp
            n = np.sqrt(rt * rt + fw * fw + dz * dz)
            dx = (fw * sw + rt * cw) / n
            dy = (fw * cw - rt * sw) / n
            dz /= n
            s = 1.0
            ls = 1.0
            while s < 1300:
                x = cx + dx * s + 299.5
                y = cy + dy * s + 299.5
                z = cz + dz * s
                i = int(y)
                j = int(x)
                if i < 0 or j < 0 or i >= ny - 1 or j >= nx - 1:
                    break
                p = x - j
                q = y - i
                t = (T[i, j] * (1 - p) + T[i, j + 1] * p) * (1 - q) + (T[i + 1, j] * (1 - p) + T[i + 1, j + 1] * p) * q
                if t > z:
                    lo = ls
                    hi = s
                    for _ in range(8):
                        m = (lo + hi) / 2
                        x = cx + dx * m + 299.5
                        y = cy + dy * m + 299.5
                        z = cz + dz * m
                        i = int(y)
                        j = int(x)
                        p = x - j
                        q = y - i
                        if (T[i, j] * (1 - p) + T[i, j + 1] * p) * (1 - q) + (
                            T[i + 1, j] * (1 - p) + T[i + 1, j + 1] * p
                        ) * q > z:
                            hi = m
                        else:
                            lo = m
                    D[v, u] = hi
                    break
                ls = s
                s += max(0.25, min(1.2, (z - t) * 0.25)) if s < 200 else max(0.5, min(4.0, (z - t) * 0.3))
    return D


def edges(D):
    a = np.nan_to_num(D, nan=3000)
    g = np.maximum(np.abs(np.diff(a, axis=0, prepend=a[:1])), np.abs(np.diff(a, axis=1, prepend=a[:, :1])))
    return g > np.maximum(4, a * 0.05)


if __name__ == "__main__":
    tag, photo, out = sys.argv[1:4]
    j = json.load(open(W + f"work/cam_{tag}.json"))
    c = j["cam"]
    w, h = j["size"]
    D = cast(H, *c[:3], *c[3:6], c[6], w, h)
    im = Image.open(photo).convert("RGB").resize((w, h))
    a = np.asarray(im).copy()
    e = edges(D)
    a[e] = (255, 0, 0)
    s = np.clip(np.nan_to_num(np.log(D) / np.log(900)), 0, 1)
    gy, gx = np.gradient(np.nan_to_num(D, nan=900))
    b = (s * 200)[..., None].repeat(3, -1)
    b[np.isnan(D)] = (120, 170, 220)
    b[e] = (255, 60, 60)
    o = Image.new("RGB", (w * 2, h))
    o.paste(Image.fromarray(a), (0, 0))
    o.paste(Image.fromarray(b.astype("u1")), (w, 0))
    o.save(out)
    print("depth at base row", [round(float(D[int(h * 0.76), int(w * k)]), 1) for k in (0.1, 0.3, 0.5, 0.7, 0.9)])

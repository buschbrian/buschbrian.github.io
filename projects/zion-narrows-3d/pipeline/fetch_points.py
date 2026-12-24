"""Download the four lidar tiles in parallel pieces. Safe to stop and start again."""
import json, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
out = sys.argv[1]
B = "https://usgslidareuwest.blob.core.windows.net/usgs-3dep-copc/usgs-copc/USGS_LPC_UT_ZionNP_QL2_2016_LAS_2017/copc/USGS_LPC_UT_ZionNP_QL2_2016_%s_LAS_2017.copc.laz"
tok = json.load(urllib.request.urlopen("https://planetarycomputer.microsoft.com/api/sas/v1/token/usgslidareuwest/usgs-3dep-copc"))["token"]
C = 8 << 20
jobs = []
for t in ["12SUG255280", "12SUG255295", "12SUG270280", "12SUG270295"]:
    u = B % t + "?" + tok
    n = int(urllib.request.urlopen(urllib.request.Request(u, method="HEAD")).headers["Content-Length"])
    p = f"{out}/{t}.copc.laz"
    if not os.path.exists(p) or os.path.getsize(p) != n:
        with open(p, "wb") as f: f.truncate(n)
    done = set(open(p + ".done").read().split()) if os.path.exists(p + ".done") else set()
    jobs += [(u, p, a, min(n, a + C)) for a in range(0, n, C) if str(a) not in done]
print(len(jobs), "pieces left", flush=True)
def get(j):
    u, p, a, b = j
    for k in range(5):
        try:
            d = urllib.request.urlopen(urllib.request.Request(u, headers={"Range": f"bytes={a}-{b-1}"}), timeout=120).read()
            assert len(d) == b - a
            fd = os.open(p, os.O_WRONLY); os.pwrite(fd, d, a); os.close(fd)
            with open(p + ".done", "a") as f: f.write(f"{a}\n")
            return len(d)
        except Exception as e:
            if k == 4: raise
            time.sleep(2 ** k)
t0 = time.time(); s = 0; k = 0
with ThreadPoolExecutor(24) as ex:
    for n in ex.map(get, jobs):
        s += n; k += 1
        if k % 40 == 0: print(k, f"{s/1e6:.0f} MB {s/1e6/(time.time()-t0):.1f} MB/s", flush=True)
print("done", flush=True)

"""Download manifest.json, or the manifest named on the command line. Resumable: finished files are skipped, partials continue."""
import os, json, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ["ZION_FLOOD"])          # the working folder: source/ and work/
files = json.loads((HERE / (sys.argv[1] if len(sys.argv) > 1 else "manifest.json")).read_text())["files"]

LIDAR = "usgslidareuwest.blob.core.windows.net"


def signed(url):
    """Planetary Computer files need a short-lived anonymous token."""
    if urlsplit(url).hostname != LIDAR:
        return url
    api = "https://planetarycomputer.microsoft.com/api/sas/v1/token/3dep-lidar-copc"
    with urllib.request.urlopen(api, timeout=60) as r:
        return url + "?" + json.load(r)["token"]


def fetch(f):
    out = ROOT / f["dest"]
    if out.exists() and out.stat().st_size == f["size"]:
        return None
    out.parent.mkdir(parents=True, exist_ok=True)
    part = out.with_name(out.name + ".part")
    err = "size mismatch"
    for attempt in range(5):
        have = part.stat().st_size if part.exists() else 0
        if have > f["size"]:
            part.unlink()
            have = 0
        try:
            if have < f["size"]:
                req = urllib.request.Request(signed(f["url"]), headers={"Range": f"bytes={have}-"} if have else {})
                with urllib.request.urlopen(req, timeout=60) as r, open(part, "ab" if r.status == 206 else "wb") as w:
                    while chunk := r.read(1 << 20):
                        w.write(chunk)
            if part.stat().st_size == f["size"]:
                part.replace(out)
                return None
            err = f"size {part.stat().st_size} != {f['size']}"
        except Exception as e:
            err = repr(e)
        time.sleep(2 ** attempt)
    return f"{f['dest']}: {err}"


def run(group, workers):
    t = time.time()
    with ThreadPoolExecutor(workers) as ex:
        bad = [r for r in ex.map(fetch, group) if r]
    print(f"{len(group) - len(bad)}/{len(group)} ok, {sum(f['size'] for f in group)/1e9:.1f} GB listed, {time.time()-t:.0f}s", flush=True)
    return bad


lidar = [f for f in files if urlsplit(f["url"]).hostname == LIDAR]
aws = [f for f in files if f not in lidar]
with ThreadPoolExecutor(2) as ex:
    a, b = ex.submit(run, aws, 12), ex.submit(run, lidar, 8)
    bad = a.result() + b.result()
print("FAILED:", *bad, sep="\n") if bad else print("ALL OK")
sys.exit(bool(bad))

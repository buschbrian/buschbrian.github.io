# Move the scene's files between this computer and Cloudflare R2. Needs Node, and "npx wrangler login" for the private bucket.
#   bucket.py pull                 everything in manifest.json: source, model results and page data (about 2 GB)
#   bucket.py pull web             only the page data, from the public address, with no sign-in
#   bucket.py push-web v2          upload local/web as a new version and point the page at it
#   bucket.py push-work work-model zip local/work or part of local/source again and replace it in the private bucket
import hashlib, json, re, shutil, subprocess, sys, tempfile, time, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from paths import W

PAGE = Path(__file__).resolve().parent.parent
PUBLIC, PRIVATE = "buschbrian-portfolio-assets", "grand-wash-flood-work"
ROOT = Path(W)
LIST = Path(__file__).with_name("manifest.json")
# each archive stays under wrangler's 300 MB limit for one file
PARTS = {
    "source-lidar-1": ["source/laz/80*.laz", "source/laz/8134.laz"],
    "source-lidar-2": ["source/laz/8135_ok.laz", "source/laz/82*.laz"],
    "source-radar-1": ["source/kicx/*_1[5-7]*_V06"],
    "source-radar-2": ["source/kicx/*_1[89]*_V06", "source/kicx/*_2*_V06"],
    "source-rain": ["source/mrms/*.gz", "source/qpe1h/*.gz"],
    "source-other": ["source/*.*", "source/photos/*", "source/trail/*.json", "source/trail/full/*"],
    "source-trail": ["source/trail/*.*"],
    "source-vehicles": ["source/vehicles/*.glb"],
    "work-ground": ["work/dem*.npz", "work/points.npy", "work/basin10.npz", "work/far/*", "work/*.json"],
    "work-storm": ["work/abi_*.npz", "work/radar3d.npz", "work/rain*.npz", "work/lightning.npy"],
    "work-model": ["work/crop_a??.npz", "work/flood_a??.npz", "work/nest_lot_a??.npz", "work/nest_wash_a??.npz"],
    "work-trail": ["work/nest_trail_a50.npz"],
    "work-trail-clog": ["work/nest_trail_a50clog.npz"],
    "work-trail-other": ["work/trail_zone.npz", "work/books_a50.npz", "work/river_*.npz", "work/nest_*_a50trail.npz"],
}
TYPES = {".json": "application/json", ".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png"}


def digest(path):
    with open(path, "rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def wrangler(*args):
    npx = shutil.which("npx") or sys.exit("Install Node.js first")
    for wait in (3, 10, None):
        r = subprocess.run(
            [npx, "--yes", "wrangler@4", "r2", "object", *args, "--remote"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        if r.returncode == 0:
            return
        if wait:
            time.sleep(wait)
    sys.exit(f"wrangler could not finish {args[:2]}:\n{(r.stdout + r.stderr)[-1500:]}")


def base(version):
    return re.search(r"https://pub-[^$]+", (PAGE / "data.js").read_text(encoding="utf-8"))[0] + version + "/"


def pull_web(m):
    def one(item):
        name, (size, sha) = item
        path = ROOT / "web" / name
        if path.exists() and digest(path) == sha:
            return 0
        path.parent.mkdir(parents=True, exist_ok=True)
        # the public address turns away Python's default agent name
        ask = urllib.request.Request(base(m["version"]) + name, headers={"User-Agent": "curl/8"})
        with urllib.request.urlopen(ask, timeout=300) as r:
            path.write_bytes(r.read())
        if digest(path) != sha:
            sys.exit(name + " does not match its checksum")
        return size

    with ThreadPoolExecutor(6) as ex:
        print("page data: %.0f MB downloaded" % (sum(ex.map(one, m["web"].items())) / 1e6))


def pull_work(m):
    for name, (size, sha) in m["work"].items():
        mark = ROOT / ".pulled" / name
        if mark.exists() and mark.read_text() == sha:
            print(name, "already here")
            continue
        with tempfile.TemporaryDirectory() as t:
            path = Path(t) / (name + ".zip")
            wrangler("get", f"{PRIVATE}/{name}.zip", "--file", str(path))
            if digest(path) != sha:
                sys.exit(name + " does not match its checksum")
            with zipfile.ZipFile(path) as z:
                z.extractall(ROOT)
        mark.parent.mkdir(exist_ok=True)
        mark.write_text(sha)
        print(name, "%.0f MB" % (size / 1e6), flush=True)


def push_web(m, version):
    if not re.fullmatch(r"v\d+", version) or (m["web"] and version == m["version"]):
        sys.exit("Use a new version, such as v2. Browsers keep each version for a year.")
    files = sorted(p for d in ("data", "tex") for p in (ROOT / "web" / d).iterdir() if not p.name.startswith("_"))

    def one(p):
        name = p.relative_to(ROOT / "web").as_posix()
        kind = TYPES.get(p.suffix, "application/octet-stream")
        wrangler(
            "put",
            f"{PUBLIC}/grand-wash-flood/{version}/{name}",
            "--file",
            str(p),
            "--content-type",
            kind,
            "--cache-control",
            "public, max-age=31536000, immutable",
        )
        return name, [p.stat().st_size, digest(p)]

    with ThreadPoolExecutor(4) as ex:
        m["web"] = dict(ex.map(one, files))
    m["version"] = version
    js = PAGE / "data.js"
    js.write_text(
        re.sub(r'VERSION = "v\d+"', f'VERSION = "{version}"', js.read_text(encoding="utf-8")),
        encoding="utf-8",
        newline="\n",
    )
    print(len(files), "files are at", base(version))


def push_work(m, names):
    for name in names or PARTS:
        files = sorted({p for g in PARTS[name] for p in ROOT.glob(g) if p.is_file()})
        with tempfile.TemporaryDirectory(dir=ROOT) as t:
            path = Path(t) / (name + ".zip")
            with zipfile.ZipFile(path, "w", zipfile.ZIP_STORED) as z:
                for p in files:
                    z.write(p, p.relative_to(ROOT).as_posix())
            size = path.stat().st_size
            if size > 300e6:
                sys.exit(f"{name} is {size / 1e6:.0f} MB. Split it in PARTS.")
            wrangler("put", f"{PRIVATE}/{name}.zip", "--file", str(path), "--content-type", "application/zip")
            m["work"][name] = [size, digest(path)]
        print(name, len(files), "files, %.0f MB" % (size / 1e6), flush=True)
        save(m)


def save(m):
    LIST.write_text(json.dumps(m, indent=1) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    m = json.loads(LIST.read_text(encoding="utf-8")) if LIST.exists() else {"version": "v1", "web": {}, "work": {}}
    what, rest = (sys.argv + [""])[1], sys.argv[2:]
    if what == "pull":
        pull_web(m)
        if rest != ["web"]:
            pull_work(m)
    elif what == "push-web" and rest:
        push_web(m, rest[0])
        save(m)
    elif what == "push-work":
        push_work(m, rest)
    else:
        sys.exit("Use pull, pull web, push-web v2 or push-work")

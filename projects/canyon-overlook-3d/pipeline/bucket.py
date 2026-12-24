"""Move the scene's data between this computer and the site's public Cloudflare R2 bucket.

python bucket.py pull       get the files in manifest.json from the public address, with no sign-in
python bucket.py push v2    upload ../local/web as a new version. Needs Node, and "npx wrangler@4 login" first
"""
import hashlib
import json
import re
import subprocess
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

here = Path(__file__).resolve().parent
web, page, listing = here.parent / "local/web", here.parent / "scene.js", here / "manifest.json"
BUCKET = "buschbrian-portfolio-assets"
TYPES = {".webp": "image/webp", ".png": "image/png", ".gz": "application/octet-stream"}  # .gz is not named gzip, or the browser would unpack it first
digest = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()


def pull(m):
  root = re.search(r"https://pub-[^$]+", page.read_text())[0] + m["version"] + "/"
  web.mkdir(parents=True, exist_ok=True)

  def one(item):
    name, (_, sha) = item
    path = web / name
    if path.exists() and digest(path) == sha:
      return
    # The public address turns away Python's default agent name.
    with urllib.request.urlopen(urllib.request.Request(root + name, headers={"User-Agent": "curl/8"}), timeout=120) as reply:
      data = reply.read()
    if hashlib.sha256(data).hexdigest() != sha:
      raise SystemExit(name + " does not match its checksum")
    path.write_bytes(data)

  with ThreadPoolExecutor(6) as pool:
    list(pool.map(one, m["files"].items()))
  print(len(m["files"]), "files match", listing.name)


def push(m, version):
  if not re.fullmatch(r"v\d+", version) or (m["uploaded"] and version == m["version"]):
    raise SystemExit("Use a new version, such as v2. Browsers keep each version for a year.")

  def one(path):
    for last in (False, False, True):
      done = subprocess.run(["npx", "--yes", "wrangler@4", "r2", "object", "put", f"{BUCKET}/canyon-overlook-3d/{version}/{path.name}", "--file", str(path), "--remote",
                             "--content-type", TYPES[path.suffix], "--cache-control", "public, max-age=31536000, immutable"], capture_output=True, text=True)
      if done.returncode == 0:
        return
      if last:
        raise SystemExit((done.stdout + done.stderr)[-1500:])

  with ThreadPoolExecutor(4) as pool:
    list(pool.map(one, sorted(web.iterdir())))
  page.write_text(re.sub(r'VERSION = "v\d+"', f'VERSION = "{version}"', page.read_text()))
  save({"version": version, "uploaded": True})


def save(m):
  m["files"] = {p.name: [p.stat().st_size, digest(p)] for p in sorted(web.iterdir())}
  listing.write_text(json.dumps(m, indent=1) + "\n")
  print(len(m["files"]), "files,", round(sum(size for size, _ in m["files"].values()) / 1e6, 1), "MB,", m["version"])


if __name__ == "__main__":
  m = json.loads(listing.read_text()) if listing.exists() else {"version": "v1", "uploaded": False, "files": {}}
  what = sys.argv[1:]
  if what == ["pull"]:
    pull(m)
  elif len(what) == 2 and what[0] == "push":
    push(m, what[1])
  elif what == ["list"]:
    save({"version": m["version"], "uploaded": m["uploaded"]})
  else:
    raise SystemExit(__doc__)

"""Copy the site's videos and large models between this computer and Cloudflare R2.

python bucket.py check        compare every file in files.json with its public copy
python bucket.py pull FOLDER  download every file, with no sign-in
python bucket.py add FILE...  upload new files. Needs Node, and "npx wrangler@4 login" first

A file is video/<name> for .mp4 and splats/<name> for .spz. Browsers keep each file for a year, so
a changed file needs a new name.
"""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import time
import urllib.error
import urllib.request

ROOT = "https://assets.dustandstarlight.com/site/v1/"
BUCKET = "buschbrian-portfolio-assets"
KINDS = {".mp4": ("video", "video/mp4"), ".spz": ("splats", "application/octet-stream")}
listing = Path(__file__).with_name("files.json")
files = json.loads(listing.read_text())


def read(name):
  # The bucket turns away Python's default agent name.
  with urllib.request.urlopen(urllib.request.Request(ROOT + name, headers={"User-Agent": "curl/8"}), timeout=180) as reply:
    return reply.read()


def fetch(name):
  data = read(name)
  if hashlib.sha256(data).hexdigest() != files[name][1]:
    raise SystemExit(name + " does not match its checksum")
  return data


def exists(name):
  # The time makes each address new. Otherwise Cloudflare would remember "not found" and hide the new file.
  address = f"{ROOT}{name}?{time.time_ns()}"
  try:
    urllib.request.urlopen(urllib.request.Request(address, method="HEAD", headers={"User-Agent": "curl/8"}), timeout=60).close()
    return True
  except urllib.error.HTTPError as error:
    if error.code == 404:
      return False
    raise


def add(path):
  folder, kind = KINDS[path.suffix]
  name = f"{folder}/{path.name}"
  if name in files or exists(name):
    raise SystemExit(name + " is already in the bucket. Use a new name.")
  # Browsers ignore the download attribute on links to another address, so the file asks to be saved.
  # A video still plays in the page.
  subprocess.run(["npx", "--yes", "wrangler@4", "r2", "object", "put", f"{BUCKET}/site/v1/{name}", "--file", str(path), "--remote",
                  "--content-type", kind, "--content-disposition", "attachment", "--cache-control", "public, max-age=31536000, immutable"], check=True)
  files[name] = [path.stat().st_size, hashlib.sha256(path.read_bytes()).hexdigest()]
  listing.write_text(json.dumps(dict(sorted(files.items())), indent=1) + "\n")


if __name__ == "__main__":
  what, rest = sys.argv[1:2], sys.argv[2:]
  if what == ["check"] and not rest or what == ["pull"] and len(rest) == 1:
    def one(name):
      data = fetch(name)
      if rest:
        path = Path(rest[0]) / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    with ThreadPoolExecutor(6) as pool:
      list(pool.map(one, files))
    print(len(files), "files match", listing.name)
  elif what == ["add"] and rest:
    for item in rest:
      add(Path(item))
  else:
    raise SystemExit(__doc__)

"""Run from the archived Day 19 staircase-bryce-east folder. Redirect stdout to block.bin."""
import gzip
import sys

import numpy as np

# Keep every 40 m vegetation cell. Sample terrain every 120 m for the mesh.
cover = np.load("top-scent-key.npy")[:750, :2390]
feet = np.load("block-ft.npy")[:750:3, :2390:3]
assert cover.shape == (750, 2390) and set(np.unique(cover)) == set(range(13))
assert feet.shape == (250, 797) and 4000 < feet.min() < feet.max() < 10000
payload = np.rint(feet).astype("<u2").tobytes() + cover.astype("u1").tobytes()
sys.stdout.buffer.write(gzip.compress(payload, mtime=0))

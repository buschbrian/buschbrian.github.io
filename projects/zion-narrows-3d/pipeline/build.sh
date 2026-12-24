#!/bin/sh
# Steps 5 to 14 in README.md, from the sorted points to the page's files.
# Set NARROWS_WORK first. PIECES="3 7" limits the second surface.py run to those pieces.
set -e
cd "$(dirname "$0")"
P=${PYTHON:-python}
$P water.py
$P fill.py
$P water.py
$P surface.py
$P walls.py
ONLY=$(echo "${PIECES:-}" | tr " " ",") $P surface.py
$P weld.py
seq 0 31 | xargs -P 5 -I {} $P mesh.py {} .12
$P patch.py
$P light.py
$P pack.py
$P along.py
$P photo.py
$P leaves.py
$P far.py
$P points.py
$P pack_first.py

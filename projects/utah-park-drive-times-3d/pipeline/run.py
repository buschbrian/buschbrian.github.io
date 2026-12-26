"""Runs one step with an isolated Python, so nothing in the work folder can be imported.
Usage: python -I run.py ground|people|graph|roads|routes <work folder>"""
import sys
from importlib import import_module
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
step = sys.argv.pop(1)
if step not in ("ground", "people", "graph", "roads", "routes"):
    sys.exit(__doc__)
import_module(step)

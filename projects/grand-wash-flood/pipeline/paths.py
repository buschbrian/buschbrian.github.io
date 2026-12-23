"""Where the working files are. Set GRAND_WASH to use a folder other than projects/grand-wash-flood/local."""

import os
from pathlib import Path

W = Path(os.environ.get("GRAND_WASH") or Path(__file__).resolve().parent.parent / "local").as_posix() + "/"
O = W + "web/data/"

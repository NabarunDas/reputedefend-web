#!/usr/bin/env python3
"""Compatibility wrapper. Hangup metering is telloya_routing_hangup.py."""

from __future__ import annotations

import sys
from pathlib import Path

AGI = Path(__file__).resolve().parent
ROOT = AGI.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(AGI) not in sys.path:
    sys.path.insert(0, str(AGI))

from telloya_routing_hangup import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())

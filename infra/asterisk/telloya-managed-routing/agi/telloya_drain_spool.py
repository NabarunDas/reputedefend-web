#!/usr/bin/env python3
"""Retry durable routing ingest events. Install as a cron or systemd timer."""

from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from telloya_routing.client import RoutingConfigError, ingest, load_config
from telloya_routing.spool import drain


def main() -> int:
    spool = Path(os.environ.get("TELLOYA_ROUTING_SPOOL") or "/var/spool/asterisk/telloya-routing")
    try:
        config = load_config()
    except RoutingConfigError:
        return 1
    drain(spool, config, ingest)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

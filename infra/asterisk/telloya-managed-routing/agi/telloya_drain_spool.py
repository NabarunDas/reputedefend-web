#!/usr/bin/env python3
"""Retry durable routing ingest events. Hangup path never calls this."""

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
    except RoutingConfigError as error:
        print(f"telloya-routing-drain: config {error}", file=sys.stderr)
        return 1
    conflict_dir = spool / "conflict"
    try:
        sent = drain(spool, config, ingest)
    except Exception as error:  # noqa: BLE001 — worker must report the failure
        print(f"telloya-routing-drain: failed {error}", file=sys.stderr)
        return 1
    remaining = list(spool.glob("*.json"))
    quarantined = list(conflict_dir.glob("*.json")) if conflict_dir.exists() else []
    print(
        f"telloya-routing-drain: sent={len(sent)} remaining={len(remaining)} quarantined={len(quarantined)}",
        file=sys.stderr,
    )
    if remaining:
        return 2
    if quarantined:
        return 3
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

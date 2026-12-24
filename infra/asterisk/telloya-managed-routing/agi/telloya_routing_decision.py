#!/usr/bin/env python3
"""AGI: ask Telloya whether to ring the verified mobile, start AI, or fail closed."""

from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from telloya_routing.agi_io import read_env, set_variable  # noqa: E402
from telloya_routing.client import RoutingConfigError, decide, load_config  # noqa: E402
from telloya_routing.metering import routing_call_id  # noqa: E402


def main() -> int:
    agi = read_env()
    number = os.environ.get("TELLOYA_ASSIGNED_NUMBER") or agi.get("agi_dnid") or agi.get("agi_extension") or ""
    unique = agi.get("agi_uniqueid") or ""
    purpose = os.environ.get("TELLOYA_ROUTING_PURPOSE") or "operational"
    call_id = routing_call_id(unique)
    try:
        config = load_config()
        result = decide(config, number, call_id, purpose)
    except RoutingConfigError:
        result = {"action": "unavailable", "admitAi": False}
    action = result.get("action") if isinstance(result.get("action"), str) else "unavailable"
    if action not in {"ring_mobile", "ai_receptionist", "unavailable"}:
        action = "unavailable"
    consume = result.get("consumeRoutingAllowance") is True
    settle = action == "ring_mobile" and bool(result.get("subscriptionId")) and (
        consume or result.get("reason") == "connected_call_continues"
    )
    set_variable("TELLOYA_CALLID", call_id)
    set_variable("TELLOYA_ACTION", action)
    set_variable("TELLOYA_SUBSCRIPTION", str(result.get("subscriptionId") or ""))
    set_variable("TELLOYA_DESTINATION", str(result.get("destinationMobileE164") or "") if action == "ring_mobile" else "")
    set_variable("TELLOYA_CONSUME", "1" if consume else "0")
    set_variable("TELLOYA_SETTLE", "1" if settle else "0")
    set_variable("TELLOYA_ADMIT_AI", "1" if result.get("admitAi") is True else "0")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

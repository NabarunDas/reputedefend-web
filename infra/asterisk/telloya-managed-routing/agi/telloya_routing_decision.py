#!/usr/bin/env python3
"""AGI: admit the caller before any mobile or AI dial."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from telloya_routing.agi_io import get_variable, read_env, set_variable  # noqa: E402
from telloya_routing.client import RoutingConfigError, decide, load_config  # noqa: E402
from telloya_routing.did import normalise_uk_e164, resolve_assigned_number  # noqa: E402
from telloya_routing.endpoints import mobile_dial_string, retell_endpoint, voipline_endpoint  # noqa: E402
from telloya_routing.metering import routing_call_id  # noqa: E402
from telloya_routing.privacy import is_withheld  # noqa: E402


def _closed() -> None:
    set_variable("TELLOYA_ACTION", "unavailable")
    set_variable("TELLOYA_DESTINATION", "")
    set_variable("TELLOYA_MOBILE_DIAL", "")
    set_variable("TELLOYA_CONSUME", "0")
    set_variable("TELLOYA_SETTLE", "0")
    set_variable("TELLOYA_ADMIT_AI", "0")


def main() -> int:
    agi = read_env()
    presented = (
        get_variable("TELLOYA_PRESENTED_DID")
        or agi.get("agi_dnid")
        or agi.get("agi_extension")
        or ""
    )
    number = resolve_assigned_number(presented)
    unique = agi.get("agi_uniqueid") or ""
    call_id = routing_call_id(unique)
    caller = get_variable("CALLERID(num)") or agi.get("agi_callerid") or ""
    privacy = (
        get_variable("CALLERID(pres)")
        or get_variable("CHANNEL(pjsip,from_privacy)")
        or get_variable("CHANNEL(pjsip,privacy)")
        or agi.get("agi_calleridname")
        or ""
    )
    withheld = is_withheld(caller, privacy)
    caller_e164 = None if withheld else normalise_uk_e164(caller)
    voipline = voipline_endpoint()
    retell = retell_endpoint()
    set_variable("TELLOYA_CALLID", call_id)
    set_variable("TELLOYA_ASSIGNED_NUMBER", number or "")
    set_variable("TELLOYA_VOIPLINE_ENDPOINT", voipline or "")
    set_variable("TELLOYA_RETELL_ENDPOINT", retell or "")
    if not number or not voipline or not retell:
        _closed()
        return 0
    try:
        config = load_config()
        result = decide(
            config,
            number,
            call_id,
            "operational",
            caller_e164,
            withheld,
        )
    except RoutingConfigError:
        result = {"action": "unavailable", "admitAi": False}
    action = result.get("action") if isinstance(result.get("action"), str) else "unavailable"
    if action not in {"ring_mobile", "ai_receptionist", "unavailable"}:
        action = "unavailable"
    destination = str(result.get("destinationMobileE164") or "") if action == "ring_mobile" else ""
    mobile_dial = mobile_dial_string(destination) if destination else None
    if action == "ring_mobile" and not mobile_dial:
        action = "unavailable"
        destination = ""
    controlled = result.get("controlledTest") is True
    consume = (not controlled) and result.get("consumeRoutingAllowance") is True
    settle = action == "ring_mobile" and bool(result.get("subscriptionId"))
    set_variable("TELLOYA_ACTION", action)
    set_variable("TELLOYA_SUBSCRIPTION", str(result.get("subscriptionId") or ""))
    set_variable("TELLOYA_DESTINATION", destination)
    set_variable("TELLOYA_MOBILE_DIAL", mobile_dial or "")
    set_variable("TELLOYA_CONSUME", "1" if consume else "0")
    set_variable("TELLOYA_SETTLE", "1" if settle else "0")
    set_variable("TELLOYA_ADMIT_AI", "1" if result.get("admitAi") is True else "0")
    set_variable("TELLOYA_CONTROLLED_TEST", "1" if controlled else "0")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

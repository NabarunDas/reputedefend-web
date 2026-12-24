#!/usr/bin/env python3
"""AGI: admit the AI receptionist through existing operational inbound controls."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from telloya_routing.agi_io import get_variable, read_env, set_variable  # noqa: E402
from telloya_routing.client import RoutingConfigError, admit_ai, load_config  # noqa: E402
from telloya_routing.did import normalise_uk_e164  # noqa: E402
from telloya_routing.privacy import is_withheld  # noqa: E402


def main() -> int:
    agi = read_env()
    number = get_variable("TELLOYA_ASSIGNED_NUMBER") or agi.get("agi_dnid") or ""
    call_id = get_variable("TELLOYA_CALLID")
    caller = get_variable("CALLERID(num)") or agi.get("agi_callerid") or ""
    privacy = (
        get_variable("CALLERID(pres)")
        or get_variable("CHANNEL(pjsip,from_privacy)")
        or get_variable("CHANNEL(pjsip,privacy)")
        or ""
    )
    withheld = is_withheld(caller, privacy)
    caller_e164 = None if withheld else normalise_uk_e164(caller)
    try:
        config = load_config()
        result = admit_ai(config, number, call_id, caller_e164, withheld)
    except RoutingConfigError:
        result = {"admitted": False}
    admitted = result.get("admitted") is True
    set_variable("TELLOYA_AI_ADMITTED", "1" if admitted else "0")
    set_variable("TELLOYA_AGENT_ID", str(result.get("agentId") or "") if admitted else "")
    set_variable("TELLOYA_ADMISSION_ID", str(result.get("admissionId") or "") if admitted else "")
    set_variable(
        "TELLOYA_AGENT_VERSION",
        str(result.get("agentVersion")) if admitted and result.get("agentVersion") is not None else "",
    )
    set_variable("TELLOYA_CONTROLLED_TEST", "1" if result.get("controlledTest") is True else "0")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

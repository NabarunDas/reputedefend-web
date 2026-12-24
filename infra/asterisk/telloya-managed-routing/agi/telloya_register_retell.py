#!/usr/bin/env python3
"""AGI: register a Retell SIP call using the authorised agent from Telloya admission.

Does not replace register-retell.py. Do not hard-code an agent id.
Supplies direction=inbound and validates the returned call ID before Dial.
"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from telloya_routing.agi_io import get_variable, read_env, set_variable  # noqa: E402
from telloya_routing.endpoints import retell_dial_string  # noqa: E402
from telloya_routing.privacy import is_withheld  # noqa: E402
from telloya_routing.register_retell import RetellRegisterError, register_phone_call  # noqa: E402


def main() -> int:
    agi = read_env()
    agent_id = get_variable("TELLOYA_AGENT_ID")
    admission_id = get_variable("TELLOYA_ADMISSION_ID")
    version = get_variable("TELLOYA_AGENT_VERSION")
    caller = get_variable("CALLERID(num)") or agi.get("agi_callerid") or ""
    privacy = get_variable("CALLERID(pres)") or ""
    withheld = is_withheld(caller, privacy)
    assigned = get_variable("TELLOYA_ASSIGNED_NUMBER") or agi.get("agi_dnid") or ""
    try:
        parsed_version = int(version) if version.isdigit() else None
        call_id = register_phone_call({
            "agentId": agent_id,
            "admissionId": admission_id,
            "agentVersion": parsed_version,
            "fromNumber": None if withheld else caller,
            "toNumber": assigned,
            "withheld": withheld,
        })
        dial = retell_dial_string(call_id)
        if not dial:
            raise RetellRegisterError("retell_call_missing")
        set_variable("TELLOYA_RETELL_CALL_ID", call_id)
        set_variable("TELLOYA_RETELL_DIAL", dial)
        set_variable("TELLOYA_RETELL_OK", "1")
    except (RetellRegisterError, ValueError):
        set_variable("TELLOYA_RETELL_CALL_ID", "")
        set_variable("TELLOYA_RETELL_DIAL", "")
        set_variable("TELLOYA_RETELL_OK", "0")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

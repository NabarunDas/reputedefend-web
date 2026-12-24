#!/usr/bin/env python3
"""AGI: register a Retell SIP call using the authorised agent from Telloya admission.

Does not replace register-retell.py. Do not hard-code an agent id.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from telloya_routing.agi_io import get_variable, read_env, set_variable  # noqa: E402
from telloya_routing.register_retell import RetellRegisterError, register_phone_call  # noqa: E402


def main() -> int:
    agi = read_env()
    agent_id = get_variable("TELLOYA_AGENT_ID")
    admission_id = get_variable("TELLOYA_ADMISSION_ID")
    version = get_variable("TELLOYA_AGENT_VERSION")
    caller = agi.get("agi_callerid") or ""
    withheld = caller in {"", "anonymous", "restricted", "unknown"}
    try:
        call_id = register_phone_call({
            "agentId": agent_id,
            "admissionId": admission_id,
            "agentVersion": int(version) if version else None,
            "fromNumber": None if withheld else caller,
            "toNumber": os.environ.get("TELLOYA_ASSIGNED_NUMBER") or agi.get("agi_dnid"),
        })
        set_variable("TELLOYA_RETELL_CALL_ID", call_id)
        set_variable("TELLOYA_RETELL_OK", "1")
    except (RetellRegisterError, ValueError):
        set_variable("TELLOYA_RETELL_CALL_ID", "")
        set_variable("TELLOYA_RETELL_OK", "0")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

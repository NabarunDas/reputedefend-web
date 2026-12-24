"""Register an authorised Retell SIP call.

Preserves the working PoC protections: direction=inbound and a validated
returned call ID. The agent id must come from Telloya admission.
"""

from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request
from typing import Any

from .did import normalise_uk_e164
from .privacy import is_withheld

CALL_ID = re.compile(r"^[A-Za-z0-9._-]{8,128}$")
AGENT_ID = re.compile(r"^[A-Za-z0-9_-]{8,128}$")
ADMISSION = re.compile(r"^adm_[0-9a-f]{32}$")


class RetellRegisterError(RuntimeError):
    pass


def register_phone_call(input: dict[str, Any], env: dict[str, str] | None = None) -> str:
    source = env if env is not None else os.environ
    api_base = (source.get("TELLOYA_RETELL_API_BASE") or "https://api.retellai.com").rstrip("/")
    api_key = (source.get("TELLOYA_RETELL_DEV_API_KEY") or "").strip()
    agent_id = input.get("agentId")
    admission_id = input.get("admissionId")
    if not api_key:
        raise RetellRegisterError("retell_unconfigured")
    if not isinstance(agent_id, str) or not AGENT_ID.fullmatch(agent_id):
        raise RetellRegisterError("agent_missing")
    if not isinstance(admission_id, str) or not ADMISSION.fullmatch(admission_id):
        raise RetellRegisterError("admission_missing")
    version = input.get("agentVersion")
    if version is not None and (not isinstance(version, int) or version < 0):
        raise RetellRegisterError("agent_version_invalid")
    payload: dict[str, Any] = {
        "agent_id": agent_id,
        "direction": "inbound",
        "metadata": {"admission_id": admission_id},
    }
    if isinstance(version, int):
        payload["agent_version"] = version
    from_number = input.get("fromNumber")
    withheld = input.get("withheld") is True or is_withheld(str(from_number or ""))
    if withheld:
        pass
    elif isinstance(from_number, str) and from_number.strip():
        normalised = normalise_uk_e164(from_number)
        if not normalised:
            raise RetellRegisterError("caller_invalid")
        payload["from_number"] = normalised
    to_number = input.get("toNumber")
    if isinstance(to_number, str):
        assigned = normalise_uk_e164(to_number)
        if assigned:
            payload["to_number"] = assigned
    body = json.dumps(payload, separators=(",", ":"))
    request = urllib.request.Request(
        api_base + "/v2/register-phone-call",
        data=body.encode("utf-8"),
        method="POST",
        headers={
            "content-type": "application/json",
            "authorization": f"Bearer {api_key}",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=5) as response:
            parsed = json.loads(response.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as error:
        raise RetellRegisterError("retell_unavailable") from error
    call_id = parsed.get("call_id") if isinstance(parsed, dict) else None
    if not isinstance(call_id, str) or not CALL_ID.fullmatch(call_id):
        raise RetellRegisterError("retell_call_missing")
    return call_id

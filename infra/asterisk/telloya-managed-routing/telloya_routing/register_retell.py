"""Register an authorised Retell SIP call.

The agent id must come from Telloya admission. This module does not fall back
to a configured default agent.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from typing import Any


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
    if not isinstance(agent_id, str) or len(agent_id) < 8:
        raise RetellRegisterError("agent_missing")
    if not isinstance(admission_id, str) or not admission_id.startswith("adm_"):
        raise RetellRegisterError("admission_missing")
    payload: dict[str, Any] = {
        "agent_id": agent_id,
        "metadata": {"admission_id": admission_id},
    }
    if input.get("fromNumber"):
        payload["from_number"] = input["fromNumber"]
    if input.get("toNumber"):
        payload["to_number"] = input["toNumber"]
    if isinstance(input.get("agentVersion"), int):
        payload["agent_version"] = input["agentVersion"]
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
    if not isinstance(call_id, str) or len(call_id) < 8:
        raise RetellRegisterError("retell_call_missing")
    return call_id

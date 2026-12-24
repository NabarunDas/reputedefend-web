"""Working Asterisk 20 PJSIP dial strings for this host."""

from __future__ import annotations

import re

from .did import validated_pjsip_endpoint

VOIPLINE_ENDPOINT = "voipline-outbound"
RETELL_ENDPOINT = "retell-rd"
MOBILE_E164 = re.compile(r"^\+447[0-9]{9}$")
RETELL_CALL_ID = re.compile(r"^[A-Za-z0-9._-]{8,128}$")


def voipline_endpoint(env: dict[str, str] | None = None) -> str | None:
    return validated_pjsip_endpoint("TELLOYA_VOIPLINE_ENDPOINT", VOIPLINE_ENDPOINT, env)


def retell_endpoint(env: dict[str, str] | None = None) -> str | None:
    return validated_pjsip_endpoint("TELLOYA_RETELL_ENDPOINT", RETELL_ENDPOINT, env)


def mobile_dial_string(mobile_e164: str, env: dict[str, str] | None = None) -> str | None:
    """PJSIP/<mobile>@voipline-outbound — carrier-compatible E.164 user part."""
    if not MOBILE_E164.fullmatch(mobile_e164 or ""):
        return None
    endpoint = voipline_endpoint(env)
    if not endpoint:
        return None
    return f"PJSIP/{mobile_e164}@{endpoint}"


def retell_dial_string(call_id: str, env: dict[str, str] | None = None) -> str | None:
    """PJSIP/<Retell call ID>@retell-rd"""
    if not RETELL_CALL_ID.fullmatch(call_id or ""):
        return None
    endpoint = retell_endpoint(env)
    if not endpoint:
        return None
    return f"PJSIP/{call_id}@{endpoint}"

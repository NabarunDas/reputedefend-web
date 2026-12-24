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


def uk_national_mobile(mobile_e164: str) -> str | None:
    """UK national digits for the working VoIPline trunk, e.g. +447700900444 → 07700900444."""
    if not MOBILE_E164.fullmatch(mobile_e164 or ""):
        return None
    return "0" + mobile_e164[3:]


def mobile_dial_string(mobile_e164: str, env: dict[str, str] | None = None) -> str | None:
    """PJSIP/<UK national mobile>@voipline-outbound — the working host dial format."""
    national = uk_national_mobile(mobile_e164)
    if not national:
        return None
    endpoint = voipline_endpoint(env)
    if not endpoint:
        return None
    return f"PJSIP/{national}@{endpoint}"


def retell_dial_string(call_id: str, env: dict[str, str] | None = None) -> str | None:
    """PJSIP/<Retell call ID>@retell-rd"""
    if not RETELL_CALL_ID.fullmatch(call_id or ""):
        return None
    endpoint = retell_endpoint(env)
    if not endpoint:
        return None
    return f"PJSIP/{call_id}@{endpoint}"

"""Resolve the inbound DID without a global assigned-number override.

A single TELLOYA_ASSIGNED_NUMBER would route a different customer's incoming
number onto this customer. Aliases are an explicit presented-DID to assigned
E.164 map for the existing inbound context only.
"""

from __future__ import annotations

import json
import os
import re

E164 = re.compile(r"^\+[1-9][0-9]{7,14}$")
SAFE_TOKEN = re.compile(r"^[A-Za-z0-9+_-]+$")
UK_NATIONAL = re.compile(r"^0([1-9][0-9]{8,9})$")
UK_CC = re.compile(r"^44([1-9][0-9]{8,9})$")
UK_INTL = re.compile(r"^0044([1-9][0-9]{8,9})$")


def normalise_uk_e164(presented: str) -> str | None:
    raw = (presented or "").strip()
    if E164.fullmatch(raw):
        return raw
    digits = re.sub(r"[^\d+]", "", raw)
    if E164.fullmatch(digits):
        return digits
    if UK_NATIONAL.fullmatch(digits):
        return "+44" + digits[1:]
    if UK_CC.fullmatch(digits):
        return "+" + digits
    if UK_INTL.fullmatch(digits):
        return "+44" + digits[4:]
    return None


def did_alias_map(env: dict[str, str] | None = None) -> dict[str, str]:
    source = env if env is not None else os.environ
    raw = (source.get("TELLOYA_DID_ALIASES") or "").strip()
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        return {}
    if not isinstance(parsed, dict):
        return {}
    aliases: dict[str, str] = {}
    for key, value in parsed.items():
        if not isinstance(key, str) or not isinstance(value, str):
            continue
        assigned = normalise_uk_e164(value)
        presented = key.strip()
        if assigned and presented:
            aliases[presented] = assigned
            normalised = normalise_uk_e164(presented)
            if normalised:
                aliases[normalised] = assigned
    return aliases


def resolve_assigned_number(
    presented: str,
    env: dict[str, str] | None = None,
) -> str | None:
    """Map the presented inbound DID. Never replace an unknown DID with a global assigned number."""
    aliases = did_alias_map(env)
    raw = (presented or "").strip()
    if raw in aliases:
        return aliases[raw]
    normalised = normalise_uk_e164(raw)
    if normalised and normalised in aliases:
        return aliases[normalised]
    return normalised


def process_env_value(name: str, env: dict[str, str] | None = None) -> str:
    source = env if env is not None else os.environ
    return (source.get(name) or "").strip()


def validated_pjsip_endpoint(name: str, default: str, env: dict[str, str] | None = None) -> str | None:
    """Asterisk channel variables are not process environment. Resolve and validate here."""
    value = process_env_value(name, env) or default
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", value):
        return None
    return value

"""HMAC client for Telloya Managed Business Number routing.

Credentials are read from the process environment. This module never prints
secrets, full telephone numbers, or agent identifiers.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import urllib.error
import urllib.request
from typing import Any

DECISION_PATH = "/api/telloya/managed-routing/decision"
ADMIT_PATH = "/api/telloya/managed-routing/admit-ai"
INGEST_PATH = "/api/telloya/managed-routing/ingest"


class RoutingConfigError(RuntimeError):
    pass


def load_config(env: dict[str, str] | None = None) -> dict[str, str]:
    source = env if env is not None else os.environ
    base = (source.get("TELLOYA_ROUTING_API_BASE") or "").strip().rstrip("/")
    secret = (source.get("TELLOYA_MANAGED_ROUTING_INGEST_SECRET") or "").strip()
    enabled = (source.get("TELLOYA_MANAGED_ROUTING_INGEST_ENABLED") or "").strip()
    if enabled != "true":
        raise RoutingConfigError("routing_disabled")
    if len(secret) < 32:
        raise RoutingConfigError("routing_unconfigured")
    if not base.startswith("https://"):
        raise RoutingConfigError("routing_base_invalid")
    return {"base": base, "secret": secret}


def sign_body(body: str, secret: str) -> str:
    return hmac.new(secret.encode("utf-8"), body.encode("utf-8"), hashlib.sha256).hexdigest()


def post_json(url: str, payload: dict[str, Any], secret: str, timeout: int = 5) -> tuple[int, dict[str, Any]]:
    body = json.dumps(payload, separators=(",", ":"))
    request = urllib.request.Request(
        url,
        data=body.encode("utf-8"),
        method="POST",
        headers={
            "content-type": "application/json",
            "x-telloya-routing-signature": sign_body(body, secret),
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read().decode("utf-8")
            parsed = json.loads(raw) if raw else {}
            if not isinstance(parsed, dict):
                return response.status, {"ok": False, "reason": "unavailable"}
            return response.status, parsed
    except urllib.error.HTTPError as error:
        raw = error.read().decode("utf-8") if error.fp else ""
        try:
            parsed = json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            parsed = {}
        if not isinstance(parsed, dict):
            parsed = {}
        return error.code, parsed
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError):
        return 503, {"ok": False, "action": "unavailable", "admitAi": False, "reason": "unavailable"}


def decide(
    config: dict[str, str],
    number_e164: str,
    call_id: str,
    purpose: str = "operational",
    from_number: str | None = None,
    withheld: bool = False,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "numberE164": number_e164,
        "callId": call_id,
        "reserveMinutes": 1,
        "purpose": purpose,
        "withheld": withheld,
    }
    if from_number and not withheld:
        payload["fromNumber"] = from_number
    status, body = post_json(config["base"] + DECISION_PATH, payload, config["secret"])
    if status >= 500:
        return {"ok": False, "action": "unavailable", "admitAi": False, "reason": "unavailable"}
    action = body.get("action")
    if action not in {"ring_mobile", "ai_receptionist", "unavailable"}:
        return {"ok": False, "action": "unavailable", "admitAi": False, "reason": body.get("reason") or "unavailable"}
    if action == "ai_receptionist" and body.get("admitAi") is not True:
        return {"ok": False, "action": "unavailable", "admitAi": False, "reason": body.get("reason") or "unavailable"}
    if action == "ring_mobile" and not body.get("destinationMobileE164"):
        return {"ok": False, "action": "unavailable", "admitAi": False, "reason": body.get("reason") or "unavailable"}
    return body


def admit_ai(config: dict[str, str], number_e164: str, call_id: str, from_number: str | None, withheld: bool) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "numberE164": number_e164,
        "callId": call_id,
        "withheld": withheld,
    }
    if from_number and not withheld:
        payload["fromNumber"] = from_number
    status, body = post_json(config["base"] + ADMIT_PATH, payload, config["secret"])
    if status >= 500 or body.get("admitted") is not True or not body.get("agentId") or not body.get("admissionId"):
        return {"ok": False, "admitted": False, "admitAi": False, "reason": body.get("reason") or "denied"}
    return body


def ingest(config: dict[str, str], event: dict[str, Any]) -> dict[str, Any]:
    status, body = post_json(config["base"] + INGEST_PATH, event, config["secret"])
    if status == 409:
        return {"ok": False, "conflict": True, "status": status}
    if status >= 500:
        return {"ok": False, "retry": True, "status": status}
    if body.get("ok") is True:
        return {"ok": True, "duplicate": body.get("duplicate") is True, "status": status}
    return {"ok": False, "retry": status >= 500, "status": status}

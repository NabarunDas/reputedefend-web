"""Mobile-leg metering. Asterisk CDR and CEL stay disabled."""

from __future__ import annotations

import re

ACCEPTED = "accepted"
NO_ANSWER = "no_answer"
REJECTED = "rejected"
UNACCEPTED = "voicemail_or_unaccepted"
INVALID_DTMF = "invalid_dtmf"
MISSING_DTMF = "missing_dtmf"

_SAFE = re.compile(r"[^A-Za-z0-9_-]")


def mobile_leg_outcome(dial_status: str, dtmf: str | None) -> str:
    status = (dial_status or "").strip().upper()
    if status in {"BUSY", "DONTCALL"}:
        return REJECTED
    if status != "ANSWER":
        return NO_ANSWER
    digit = (dtmf or "").strip()
    if digit == "":
        return MISSING_DTMF
    if digit == "1":
        return ACCEPTED
    return INVALID_DTMF


def mobile_billable_seconds(outcome: str, answered_at_ms: int | None, ended_at_ms: int | None) -> int:
    if outcome != ACCEPTED:
        return 0
    if answered_at_ms is None or ended_at_ms is None:
        return 0
    if ended_at_ms < answered_at_ms:
        return 0
    return min(86_400, (ended_at_ms - answered_at_ms) // 1000)


def mobile_billable_seconds_from_answered_time(outcome: str, answered_time: int | None) -> int:
    """CHANNEL(billsec)/ANSWEREDTIME after an accepted Dial. CDR stays off."""
    if outcome != ACCEPTED or answered_time is None or answered_time < 0:
        return 0
    return min(86_400, int(answered_time))


def routing_call_id(asterisk_unique_id: str) -> str:
    safe = _SAFE.sub("", asterisk_unique_id)[:120]
    identifier = f"call_{safe}"
    if len(identifier) < 8:
        identifier = f"call_{safe}00000000"
    return identifier[:128]


def routing_event_id(call_id: str, outcome: str) -> str:
    safe_call = _SAFE.sub("", call_id)[:80]
    return f"evt_{safe_call}_{outcome}"[:128]

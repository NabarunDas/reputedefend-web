"""Mobile-leg metering. Asterisk CDR and CEL stay disabled.

Customer allowance policy: only an accepted press-1 conversation counts
against the 1,000 included routing minutes.

Carrier-billable duration: ANSWEREDTIME of the VoIPline B-leg, including
answered voicemail and unaccepted DTMF. Those seconds are recorded for
reconcile. Whether they later count against the customer allowance is
commercially unresolved and is not assumed to be zero at the carrier.

One stable event identity per mobile leg: evt_<callId>_mobile.
"""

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


def mobile_allowance_seconds(outcome: str, answered_time: int | None) -> int:
    """Customer routing minutes: accepted press-1 conversation only."""
    if outcome != ACCEPTED or answered_time is None or answered_time < 0:
        return 0
    return min(86_400, int(answered_time))


def mobile_carrier_seconds(answered_time: int | None) -> int:
    """VoIPline B-leg answered time, including voicemail and unaccepted DTMF."""
    if answered_time is None or answered_time < 0:
        return 0
    return min(86_400, int(answered_time))


def mobile_billable_seconds(outcome: str, answered_at_ms: int | None, ended_at_ms: int | None) -> int:
    if outcome != ACCEPTED:
        return 0
    if answered_at_ms is None or ended_at_ms is None:
        return 0
    if ended_at_ms < answered_at_ms:
        return 0
    return min(86_400, (ended_at_ms - answered_at_ms) // 1000)


def mobile_billable_seconds_from_answered_time(outcome: str, answered_time: int | None) -> int:
    return mobile_allowance_seconds(outcome, answered_time)


def routing_call_id(asterisk_unique_id: str) -> str:
    safe = _SAFE.sub("", asterisk_unique_id)[:120]
    identifier = f"call_{safe}"
    if len(identifier) < 8:
        identifier = f"call_{safe}00000000"
    return identifier[:128]


def routing_event_id(call_id: str, outcome: str | None = None) -> str:
    """One stable identity per mobile leg, independent of final outcome."""
    del outcome
    safe_call = _SAFE.sub("", call_id)[:80]
    return f"evt_{safe_call}_mobile"[:128]

"""SIP privacy. Never fabricate a withheld number."""

from __future__ import annotations

PRIVACY_TOKENS = {
    "",
    "anonymous",
    "restricted",
    "unknown",
    "unavailable",
    "withheld",
    "<unknown>",
    "privacy",
}


def is_withheld(caller: str, privacy: str = "") -> bool:
    number = (caller or "").strip().lower()
    header = (privacy or "").strip().lower()
    if number in PRIVACY_TOKENS:
        return True
    if header in {"id", "user", "header", "critical", "yes", "true"}:
        return True
    if "id" in header.split(";"):
        return True
    return False

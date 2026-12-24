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

PRIVACY_HEADERS = {
    "id",
    "user",
    "header",
    "critical",
    "yes",
    "true",
    "prohibited",
    "unavailable",
    "anonymous",
    "restricted",
    "full",
}


def is_withheld(caller: str, privacy: str = "") -> bool:
    number = (caller or "").strip().lower()
    header = (privacy or "").strip().lower()
    if number in PRIVACY_TOKENS:
        return True
    if header in PRIVACY_HEADERS:
        return True
    tokens = [part.strip() for part in header.replace(",", ";").split(";")]
    if "id" in tokens or "user" in tokens or "header" in tokens:
        return True
    return False

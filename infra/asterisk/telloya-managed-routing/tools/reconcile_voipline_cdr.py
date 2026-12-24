#!/usr/bin/env python3
"""Compare Telloya routing ingest events with a VoIPline CDR export.

Expected CSV columns (case-insensitive): uniqueid, billsec, disposition.
Matching is by uniqueid == callId without the call_ prefix, or uniqueid in eventId.
This script never stores audio and never prints full telephone numbers.
"""

from __future__ import annotations

import csv
import json
import sys
from pathlib import Path


def mask(value: str) -> str:
    digits = "".join(ch for ch in value if ch.isdigit())
    if len(digits) < 6:
        return "redacted"
    return f"...{digits[-4:]}"


def load_events(path: Path) -> list[dict[str, object]]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(payload, dict):
        rows = payload.get("events")
        payload = rows if isinstance(rows, list) else [payload]
    if not isinstance(payload, list):
        raise ValueError("events_invalid")
    return [row for row in payload if isinstance(row, dict)]


def main() -> int:
    if len(sys.argv) != 3:
        sys.stderr.write("usage: reconcile_voipline_cdr.py events.json cdr.csv\n")
        return 2
    events = load_events(Path(sys.argv[1]))
    mismatches = 0
    with Path(sys.argv[2]).open(encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        cdr_rows = list(reader)
    for event in events:
        call_id = str(event.get("callId") or "")
        carrier = int(
            event.get("carrierBillableSeconds")
            if event.get("carrierBillableSeconds") is not None
            else event.get("carrierSeconds") or 0
        )
        matched = [
            row for row in cdr_rows
            if call_id and call_id.replace("call_", "") in "".join(ch for ch in str(row.get("uniqueid") or row.get("UniqueID") or "") if ch.isalnum() or ch in "._-")
        ]
        if not matched:
            sys.stdout.write(f"missing_cdr {call_id}\n")
            mismatches += 1
            continue
        cdr_seconds = int(float(matched[0].get("billsec") or matched[0].get("Billsec") or 0))
        if abs(cdr_seconds - carrier) > 2:
            sys.stdout.write(f"mismatch {call_id} ingest={carrier} cdr={cdr_seconds} dest={mask(str(event.get('numberE164') or ''))}\n")
            mismatches += 1
    if mismatches:
        return 1
    sys.stdout.write("reconciled\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

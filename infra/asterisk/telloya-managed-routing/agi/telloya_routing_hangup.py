#!/usr/bin/env python3
"""Hangup-path enqueue for one mobile-leg metering event. No network retries."""

from __future__ import annotations

import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from telloya_routing.agi_io import get_variable, read_env  # noqa: E402
from telloya_routing.metering import (  # noqa: E402
    mobile_allowance_seconds,
    mobile_carrier_seconds,
    mobile_leg_outcome,
    routing_event_id,
)
from telloya_routing.spool import enqueue  # noqa: E402


def main() -> int:
    read_env()
    if get_variable("TELLOYA_SETTLE") != "1" and get_variable("TELLOYA_CONSUME") != "1":
        return 0
    if get_variable("TELLOYA_MOBILE_ENQUEUED") == "1":
        return 0
    subscription = get_variable("TELLOYA_SUBSCRIPTION")
    number = get_variable("TELLOYA_ASSIGNED_NUMBER")
    call_id = get_variable("TELLOYA_CALLID")
    if not subscription or not number or not call_id:
        return 0
    outcome = mobile_leg_outcome(
        get_variable("TELLOYA_DIALSTATUS") or get_variable("DIALSTATUS"),
        get_variable("TELLOYA_DTMF") or None,
    )
    answered_raw = get_variable("TELLOYA_ANSWEREDTIME") or get_variable("ANSWEREDTIME")
    answered = int(answered_raw) if answered_raw.isdigit() else None
    controlled = get_variable("TELLOYA_CONTROLLED_TEST") == "1"
    allowance = 0 if controlled else mobile_allowance_seconds(outcome, answered)
    carrier = mobile_carrier_seconds(answered)
    ended = int(time.time())
    started = ended - max(allowance, carrier, 0)
    event = {
        "eventId": routing_event_id(call_id),
        "subscriptionId": subscription,
        "numberE164": number,
        "callId": call_id,
        "billableSeconds": allowance,
        "allowanceSeconds": allowance,
        "carrierBillableSeconds": carrier,
        "outcome": outcome,
        "controlledTest": controlled,
        "startedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(started)),
        "endedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(ended)),
    }
    spool = Path(os.environ.get("TELLOYA_ROUTING_SPOOL") or "/var/spool/asterisk/telloya-routing")
    try:
        enqueue(spool, event)
    except ValueError:
        pass
    from telloya_routing.agi_io import set_variable
    set_variable("TELLOYA_MOBILE_ENQUEUED", "1")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

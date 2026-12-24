#!/usr/bin/env python3
"""AGI: settle the mobile-routing reservation. Zero-duration outcomes are sent."""

from __future__ import annotations

import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from telloya_routing.agi_io import get_variable, read_env  # noqa: E402
from telloya_routing.client import RoutingConfigError, ingest, load_config  # noqa: E402
from telloya_routing.metering import (  # noqa: E402
    mobile_billable_seconds_from_answered_time,
    mobile_leg_outcome,
    routing_event_id,
)
from telloya_routing.spool import drain, enqueue  # noqa: E402


def main() -> int:
    read_env()
    if get_variable("TELLOYA_SETTLE") != "1" and get_variable("TELLOYA_CONSUME") != "1":
        return 0
    subscription = get_variable("TELLOYA_SUBSCRIPTION")
    number = os.environ.get("TELLOYA_ASSIGNED_NUMBER") or get_variable("TELLOYA_ASSIGNED_NUMBER")
    call_id = get_variable("TELLOYA_CALLID")
    if not subscription or not number or not call_id:
        return 0
    outcome = mobile_leg_outcome(get_variable("TELLOYA_DIALSTATUS") or get_variable("DIALSTATUS"), get_variable("TELLOYA_DTMF") or None)
    answered = get_variable("TELLOYA_ANSWEREDTIME") or get_variable("ANSWEREDTIME")
    seconds = mobile_billable_seconds_from_answered_time(outcome, int(answered) if answered.isdigit() else None)
    ended = int(time.time())
    started = ended - seconds
    event = {
        "eventId": routing_event_id(call_id, outcome),
        "subscriptionId": subscription,
        "numberE164": number,
        "callId": call_id,
        "billableSeconds": seconds,
        "startedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(started)),
        "endedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(ended)),
    }
    spool = Path(os.environ.get("TELLOYA_ROUTING_SPOOL") or "/var/spool/asterisk/telloya-routing")
    try:
        config = load_config()
        enqueue(spool, event)
        drain(spool, config, ingest)
    except RoutingConfigError:
        enqueue(spool, event)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

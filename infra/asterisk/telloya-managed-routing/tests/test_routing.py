#!/usr/bin/env python3
from __future__ import annotations

import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from telloya_routing.agi_io import get_variable, read_env, set_variable
from telloya_routing.client import RoutingConfigError, decide, ingest, load_config, sign_body
from telloya_routing.metering import (
    mobile_billable_seconds,
    mobile_billable_seconds_from_answered_time,
    mobile_leg_outcome,
    routing_event_id,
)
from telloya_routing.register_retell import RetellRegisterError, register_phone_call
from telloya_routing.spool import drain, enqueue


class MeteringTests(unittest.TestCase):
    def test_accepted_mobile_seconds(self) -> None:
        self.assertEqual(mobile_leg_outcome("ANSWER", "1"), "accepted")
        self.assertEqual(mobile_billable_seconds("accepted", 1000, 61000), 60)
        self.assertEqual(mobile_billable_seconds_from_answered_time("accepted", 73), 73)

    def test_zero_for_unanswered_and_dtmf_failures(self) -> None:
        self.assertEqual(mobile_leg_outcome("NOANSWER", None), "no_answer")
        self.assertEqual(mobile_leg_outcome("BUSY", None), "rejected")
        self.assertEqual(mobile_leg_outcome("ANSWER", ""), "missing_dtmf")
        self.assertEqual(mobile_leg_outcome("ANSWER", "9"), "invalid_dtmf")
        self.assertEqual(mobile_billable_seconds("no_answer", 1, 20000), 0)
        self.assertEqual(mobile_billable_seconds_from_answered_time("missing_dtmf", 12), 0)

    def test_stable_event_ids(self) -> None:
        self.assertEqual(routing_event_id("call_1a2b3c4d", "accepted"), "evt_call_1a2b3c4d_accepted")


class ClientTests(unittest.TestCase):
    def test_hmac_length(self) -> None:
        self.assertEqual(len(sign_body("{}", "k" * 32)), 64)

    def test_load_config_fails_closed(self) -> None:
        with self.assertRaises(RoutingConfigError):
            load_config({"TELLOYA_MANAGED_ROUTING_INGEST_ENABLED": "true"})
        with self.assertRaises(RoutingConfigError):
            load_config({
                "TELLOYA_MANAGED_ROUTING_INGEST_ENABLED": "true",
                "TELLOYA_MANAGED_ROUTING_INGEST_SECRET": "k" * 32,
                "TELLOYA_ROUTING_API_BASE": "http://admin.example",
            })

    def test_ineligible_decision_is_unavailable(self) -> None:
        with patch("telloya_routing.client.post_json", return_value=(200, {
            "ok": True,
            "action": "unavailable",
            "admitAi": False,
            "reason": "suspended",
            "subscriptionId": "11111111-1111-4111-8111-111111111111",
        })):
            result = decide({"base": "https://admin.example", "secret": "k" * 32}, "+441632960444", "call_test01")
        self.assertEqual(result["action"], "unavailable")
        self.assertFalse(result.get("admitAi"))

    def test_exhausted_allowance_may_start_ai(self) -> None:
        with patch("telloya_routing.client.post_json", return_value=(200, {
            "ok": True,
            "action": "ai_receptionist",
            "admitAi": True,
            "reason": "routing_exhausted_ai_available",
            "subscriptionId": "11111111-1111-4111-8111-111111111111",
        })):
            result = decide({"base": "https://admin.example", "secret": "k" * 32}, "+441632960444", "call_test02")
        self.assertEqual(result["action"], "ai_receptionist")
        self.assertTrue(result["admitAi"])

    def test_ai_without_admit_flag_fails_closed(self) -> None:
        with patch("telloya_routing.client.post_json", return_value=(200, {
            "ok": True,
            "action": "ai_receptionist",
            "admitAi": False,
            "reason": "not_released",
        })):
            result = decide({"base": "https://admin.example", "secret": "k" * 32}, "+441632960444", "call_test03")
        self.assertEqual(result["action"], "unavailable")
        self.assertFalse(result["admitAi"])


class SpoolTests(unittest.TestCase):
    def test_retry_and_idempotent_success(self) -> None:
        event = {
            "eventId": "evt_call_retry01_no_answer",
            "subscriptionId": "11111111-1111-4111-8111-111111111111",
            "numberE164": "+441632960444",
            "callId": "call_retry01",
            "billableSeconds": 0,
            "startedAt": "2026-12-24T12:00:00.000Z",
            "endedAt": "2026-12-24T12:00:15.000Z",
        }
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            enqueue(directory, event)
            attempts = {"n": 0}

            def post(_config, payload):
                attempts["n"] += 1
                if attempts["n"] == 1:
                    return {"ok": False, "retry": True, "status": 503}
                self.assertEqual(payload["eventId"], event["eventId"])
                return {"ok": True, "duplicate": attempts["n"] > 2}

            self.assertEqual(drain(directory, {"secret": "k" * 32}, post), [])
            self.assertTrue((directory / "evt_call_retry01_no_answer.json").exists())
            self.assertEqual(drain(directory, {"secret": "k" * 32}, post), ["evt_call_retry01_no_answer"])
            self.assertFalse(any(directory.glob("*.json")))

    def test_conflict_does_not_overwrite(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            enqueue(directory, {"eventId": "evt_same_01", "billableSeconds": 0})
            with self.assertRaises(ValueError):
                enqueue(directory, {"eventId": "evt_same_01", "billableSeconds": 9})


class RegisterTests(unittest.TestCase):
    def test_refuses_missing_authorised_agent(self) -> None:
        with self.assertRaises(RetellRegisterError):
            register_phone_call(
                {"agentId": "", "admissionId": "adm_" + "ab" * 16},
                {"TELLOYA_RETELL_DEV_API_KEY": "key-value-here"},
            )


class AgiIoTests(unittest.TestCase):
    def test_read_set_and_get_variable(self) -> None:
        stdin = io.StringIO("agi_uniqueid: 1766580000.12\nagi_dnid: +441632960444\n\n200 result=1\n200 result=1 (call_abc)\n")
        stdout = io.StringIO()
        env = read_env(stdin)
        self.assertEqual(env["agi_uniqueid"], "1766580000.12")
        set_variable("TELLOYA_CALLID", "call_abc", stdin, stdout)
        self.assertEqual(get_variable("TELLOYA_CALLID", stdin, stdout), "call_abc")
        self.assertIn('SET VARIABLE TELLOYA_CALLID "call_abc"', stdout.getvalue())


class IngestRetryTests(unittest.TestCase):
    def test_ingest_marks_server_errors_for_retry(self) -> None:
        with patch("telloya_routing.client.post_json", return_value=(503, {"ok": False})):
            self.assertEqual(ingest({"base": "https://admin.example", "secret": "k" * 32}, {"eventId": "evt_x"}), {
                "ok": False,
                "retry": True,
                "status": 503,
            })


if __name__ == "__main__":
    unittest.main()

#!/usr/bin/env python3
from __future__ import annotations

import io
import json
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from telloya_routing.agi_io import get_variable, read_env, set_variable
from telloya_routing.client import RoutingConfigError, decide, ingest, load_config, sign_body
from telloya_routing.did import normalise_uk_e164, resolve_assigned_number
from telloya_routing.endpoints import mobile_dial_string, retell_dial_string, uk_national_mobile
from telloya_routing.metering import (
    mobile_allowance_seconds,
    mobile_billable_seconds,
    mobile_billable_seconds_from_answered_time,
    mobile_carrier_seconds,
    mobile_leg_outcome,
    routing_event_id,
)
from telloya_routing.privacy import is_withheld
from telloya_routing.register_retell import RetellRegisterError, register_phone_call
from telloya_routing.spool import drain, enqueue


class MeteringTests(unittest.TestCase):
    def test_accepted_mobile_seconds(self) -> None:
        self.assertEqual(mobile_leg_outcome("ANSWER", "1"), "accepted")
        self.assertEqual(mobile_billable_seconds("accepted", 1000, 61000), 60)
        self.assertEqual(mobile_billable_seconds_from_answered_time("accepted", 73), 73)
        self.assertEqual(mobile_allowance_seconds("accepted", 73), 73)

    def test_zero_allowance_for_unanswered_and_dtmf_failures(self) -> None:
        self.assertEqual(mobile_leg_outcome("NOANSWER", None), "no_answer")
        self.assertEqual(mobile_leg_outcome("BUSY", None), "rejected")
        self.assertEqual(mobile_leg_outcome("ANSWER", ""), "missing_dtmf")
        self.assertEqual(mobile_leg_outcome("ANSWER", "9"), "invalid_dtmf")
        self.assertEqual(mobile_billable_seconds("no_answer", 1, 20000), 0)
        self.assertEqual(mobile_billable_seconds_from_answered_time("missing_dtmf", 12), 0)
        self.assertEqual(mobile_carrier_seconds(12), 12)
        self.assertEqual(mobile_allowance_seconds("missing_dtmf", 12), 0)

    def test_stable_event_ids_independent_of_outcome(self) -> None:
        self.assertEqual(routing_event_id("call_1a2b3c4d", "accepted"), "evt_call_1a2b3c4d_mobile")
        self.assertEqual(routing_event_id("call_1a2b3c4d", "no_answer"), "evt_call_1a2b3c4d_mobile")
        self.assertEqual(routing_event_id("call_1a2b3c4d"), "evt_call_1a2b3c4d_mobile")


class DialStringTests(unittest.TestCase):
    def test_working_pjsip_syntax(self) -> None:
        self.assertEqual(uk_national_mobile("+447700900444"), "07700900444")
        self.assertEqual(mobile_dial_string("+447700900444"), "PJSIP/07700900444@voipline-outbound")
        self.assertEqual(retell_dial_string("call_retell01"), "PJSIP/call_retell01@retell-rd")
        self.assertIsNone(mobile_dial_string("+441632960444"))
        self.assertIsNone(retell_dial_string("short"))

    def test_did_aliases_do_not_override_unknown_numbers(self) -> None:
        env = {"TELLOYA_DID_ALIASES": json.dumps({"441632960444": "+441632960444"})}
        self.assertEqual(resolve_assigned_number("441632960444", env), "+441632960444")
        self.assertEqual(resolve_assigned_number("+441632960999", env), "+441632960999")
        self.assertNotEqual(resolve_assigned_number("+441632960999", env), "+441632960444")
        self.assertEqual(normalise_uk_e164("07700900444"), "+447700900444")

    def test_privacy_never_fabricates_a_number(self) -> None:
        self.assertTrue(is_withheld("anonymous"))
        self.assertTrue(is_withheld("", "id"))
        self.assertTrue(is_withheld("", "prohibited"))
        self.assertTrue(is_withheld("unavailable", "id;user"))
        self.assertFalse(is_withheld("+447700900111"))
        self.assertEqual(mobile_dial_string("+447700900444"), "PJSIP/07700900444@voipline-outbound")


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
        })) as posted:
            result = decide(
                {"base": "https://admin.example", "secret": "k" * 32},
                "+441632960444",
                "call_test01",
                from_number="+447700900111",
            )
            payload = posted.call_args.args[1]
            self.assertEqual(payload["fromNumber"], "+447700900111")
            self.assertEqual(payload["purpose"], "operational")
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
            "eventId": "evt_call_retry01_mobile",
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
            self.assertTrue((directory / "evt_call_retry01_mobile.json").exists())
            self.assertEqual(drain(directory, {"secret": "k" * 32}, post), ["evt_call_retry01_mobile"])
            self.assertFalse(any(directory.glob("*.json")))

    def test_conflict_does_not_overwrite_or_delete_on_http_409(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            enqueue(directory, {"eventId": "evt_same_01", "billableSeconds": 0})
            with self.assertRaises(ValueError):
                enqueue(directory, {"eventId": "evt_same_01", "billableSeconds": 9})

            def conflict(_config, _payload):
                return {"ok": False, "conflict": True, "status": 409}

            drain(directory, {"secret": "k" * 32}, conflict)
            self.assertFalse((directory / "evt_same_01.json").exists())
            self.assertTrue((directory / "conflict" / "evt_same_01.json").exists())

    def test_concurrent_enqueue(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            errors: list[BaseException] = []

            def write(seconds: int) -> None:
                try:
                    enqueue(directory, {"eventId": "evt_concurrent_01", "billableSeconds": seconds})
                except BaseException as error:  # noqa: BLE001
                    errors.append(error)

            first = threading.Thread(target=write, args=(0,))
            second = threading.Thread(target=write, args=(0,))
            first.start()
            second.start()
            first.join()
            second.join()
            self.assertEqual(errors, [])
            self.assertTrue((directory / "evt_concurrent_01.json").exists())

    def test_drain_does_not_hold_the_lock_during_http(self) -> None:
        event = {
            "eventId": "evt_lock_http01",
            "subscriptionId": "11111111-1111-4111-8111-111111111111",
            "numberE164": "+441632960444",
            "callId": "call_lock01",
            "billableSeconds": 0,
            "carrierBillableSeconds": 12,
            "controlledTest": True,
            "outcome": "missing_dtmf",
            "startedAt": "2026-12-24T12:00:00.000Z",
            "endedAt": "2026-12-24T12:00:12.000Z",
        }
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            enqueue(directory, event)
            during_post = {"enqueued": False}

            def post(_config, payload):
                enqueue(directory, {**event, "eventId": "evt_lock_http02"})
                during_post["enqueued"] = (directory / "evt_lock_http02.json").exists()
                self.assertEqual(payload["controlledTest"], True)
                self.assertEqual(payload["carrierBillableSeconds"], 12)
                self.assertEqual(payload["billableSeconds"], 0)
                return {"ok": True}

            self.assertEqual(drain(directory, {"secret": "k" * 32}, post), ["evt_lock_http01"])
            self.assertTrue(during_post["enqueued"])
            self.assertTrue((directory / "evt_lock_http02.json").exists())

    def test_decision_to_hangup_payload_keeps_carrier_seconds_off_allowance(self) -> None:
        self.assertEqual(mobile_allowance_seconds("accepted", 73), 73)
        self.assertEqual(mobile_carrier_seconds(73), 73)
        self.assertEqual(mobile_allowance_seconds("missing_dtmf", 12), 0)
        self.assertEqual(mobile_carrier_seconds(12), 12)
        self.assertEqual(routing_event_id("call_seq_0001"), "evt_call_seq_0001_mobile")


class RegisterTests(unittest.TestCase):
    def test_refuses_missing_authorised_agent(self) -> None:
        with self.assertRaises(RetellRegisterError):
            register_phone_call(
                {"agentId": "", "admissionId": "adm_" + "ab" * 16},
                {"TELLOYA_RETELL_DEV_API_KEY": "key-value-here"},
            )

    def test_supplies_inbound_direction_and_validates_call_id(self) -> None:
        captured: dict[str, object] = {}

        class Response:
            def read(self) -> bytes:
                return b'{"call_id":"call_retell_ok1"}'

            def __enter__(self) -> Response:
                return self

            def __exit__(self, *_args: object) -> None:
                return None

        def fake_urlopen(request, timeout=5):
            captured["body"] = json.loads(request.data.decode("utf-8"))
            captured["timeout"] = timeout
            return Response()

        with patch("telloya_routing.register_retell.urllib.request.urlopen", fake_urlopen):
            call_id = register_phone_call(
                {
                    "agentId": "agent_authorised_01",
                    "admissionId": "adm_" + "ab" * 16,
                    "agentVersion": 2,
                    "fromNumber": "07700900111",
                    "toNumber": "+441632960444",
                },
                {"TELLOYA_RETELL_DEV_API_KEY": "key-value-here"},
            )
        self.assertEqual(call_id, "call_retell_ok1")
        self.assertEqual(captured["body"]["direction"], "inbound")
        self.assertEqual(captured["body"]["from_number"], "+447700900111")
        self.assertEqual(captured["body"]["agent_version"], 2)
        self.assertEqual(captured["body"]["metadata"]["admission_id"], "adm_" + "ab" * 16)

    def test_withheld_caller_is_omitted(self) -> None:
        captured: dict[str, object] = {}

        class Response:
            def read(self) -> bytes:
                return b'{"call_id":"call_retell_ok2"}'

            def __enter__(self) -> Response:
                return self

            def __exit__(self, *_args: object) -> None:
                return None

        def fake_urlopen(request, timeout=5):
            captured["body"] = json.loads(request.data.decode("utf-8"))
            return Response()

        with patch("telloya_routing.register_retell.urllib.request.urlopen", fake_urlopen):
            register_phone_call(
                {
                    "agentId": "agent_authorised_01",
                    "admissionId": "adm_" + "ab" * 16,
                    "fromNumber": "anonymous",
                    "withheld": True,
                },
                {"TELLOYA_RETELL_DEV_API_KEY": "key-value-here"},
            )
        self.assertNotIn("from_number", captured["body"])


class AgiIoTests(unittest.TestCase):
    def test_read_set_and_get_variable(self) -> None:
        stdin = io.StringIO("agi_uniqueid: 1766580000.12\nagi_dnid: +441632960444\n\n200 result=1\n200 result=1 (call_abc)\n")
        stdout = io.StringIO()
        env = read_env(stdin)
        self.assertEqual(env["agi_uniqueid"], "1766580000.12")
        set_variable("TELLOYA_CALLID", "call_abc", stdin, stdout)
        self.assertEqual(get_variable("TELLOYA_CALLID", stdin, stdout), "call_abc")
        self.assertIn('SET VARIABLE TELLOYA_CALLID "call_abc"', stdout.getvalue())


class DialplanTests(unittest.TestCase):
    def test_failed_retell_sip_plays_ss_noservice(self) -> None:
        source = (ROOT / "dialplan" / "extensions_telloya_mbn.conf").read_text(encoding="utf-8")
        self.assertIn("Dial(${TELLOYA_RETELL_DIAL},20,L(600000))", source)
        self.assertIn('GotoIf($["${DIALSTATUS}" = "ANSWER"]?hangup,1)', source)
        self.assertIn("Goto(unavailable,1)", source)
        self.assertIn("Playback(ss-noservice)", source)
        self.assertNotRegex(
            source,
            r"Dial\(\$\{TELLOYA_RETELL_DIAL\},20,L\(600000\)\)\n same => n,Hangup\(\)",
        )


class ReconcileTests(unittest.TestCase):
    def test_compares_carrier_seconds_including_voicemail_and_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            events = Path(tmp) / "events.json"
            cdr = Path(tmp) / "cdr.csv"
            events.write_text(
                json.dumps([
                    {"callId": "call_vm01", "billableSeconds": 0, "carrierBillableSeconds": 18, "numberE164": "+441216306954"},
                    {"callId": "call_rj01", "billableSeconds": 0, "carrierBillableSeconds": 8, "numberE164": "+441216306954"},
                    {"callId": "call_ok01", "billableSeconds": 60, "carrierBillableSeconds": 61, "numberE164": "+441216306954"},
                ]),
                encoding="utf-8",
            )
            cdr.write_text(
                "uniqueid,billsec,disposition\n"
                "vm01,18,ANSWERED\n"
                "rj01,8,BUSY\n"
                "ok01,61,ANSWERED\n",
                encoding="utf-8",
            )
            result = subprocess.run(
                [sys.executable, str(ROOT / "tools" / "reconcile_voipline_cdr.py"), str(events), str(cdr)],
                check=False,
                capture_output=True,
                text=True,
            )
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertIn("reconciled", result.stdout)


class IngestRetryTests(unittest.TestCase):
    def test_ingest_marks_server_errors_for_retry(self) -> None:
        with patch("telloya_routing.client.post_json", return_value=(503, {"ok": False})):
            self.assertEqual(ingest({"base": "https://admin.example", "secret": "k" * 32}, {"eventId": "evt_x"}), {
                "ok": False,
                "retry": True,
                "status": 503,
            })

    def test_ingest_quarantines_conflict_without_ok(self) -> None:
        with patch("telloya_routing.client.post_json", return_value=(409, {"ok": False})):
            self.assertEqual(ingest({"base": "https://admin.example", "secret": "k" * 32}, {"eventId": "evt_x"}), {
                "ok": False,
                "conflict": True,
                "status": 409,
            })


def load_preflight():
    import importlib.util

    path = ROOT / "tools" / "preflight_modules.py"
    spec = importlib.util.spec_from_file_location("preflight_modules", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("preflight_modules.py is missing")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class PreflightModulesTests(unittest.TestCase):
    def test_required_list_covers_the_failed_first_call_modules(self) -> None:
        preflight = load_preflight()

        self.assertEqual(
            preflight.REQUIRED_MODULES,
            (
                "app_exec",
                "func_callerid",
                "func_channel",
                "func_logic",
                "app_dial",
                "app_read",
                "app_stack",
                "app_playback",
                "res_agi",
            ),
        )
        for name in ("Dial", "Read", "Playback", "AGI", "ExecIf", "Return"):
            self.assertIn(name, preflight.REQUIRED_APPLICATIONS)
        for name in ("CALLERID", "CHANNEL", "IF"):
            self.assertIn(name, preflight.REQUIRED_FUNCTIONS)

    def test_preflight_fails_when_exec_or_callerid_is_missing(self) -> None:
        preflight = load_preflight()

        modules = "\n".join(
            f"{name}.so  Running  loaded"
            for name in preflight.REQUIRED_MODULES
            if name != "app_exec"
        )
        applications = "\n".join(f"  {name}: present" for name in preflight.REQUIRED_APPLICATIONS)
        functions = "\n".join(f"  {name}  present" for name in preflight.REQUIRED_FUNCTIONS)
        problems = preflight.check(modules, applications, functions)
        self.assertIn("missing module: app_exec", problems)
        complete_modules = modules + "\napp_exec.so  Running  loaded"
        self.assertEqual(preflight.check(complete_modules, applications, functions), [])
        without_callerid = functions.replace("CALLERID  present\n", "")
        self.assertIn(
            "missing function: CALLERID",
            preflight.check(complete_modules, applications, without_callerid),
        )

    def test_cli_list_and_saved_output_refuse_cutover(self) -> None:
        script = ROOT / "tools" / "preflight_modules.py"
        listed = subprocess.run(
            [sys.executable, str(script), "--list"],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertIn("app_exec", listed.stdout)
        self.assertIn("app_dial", listed.stdout)
        conf = (ROOT / "config" / "modules-telloya-mbn.conf").read_text()
        for name in (
            "app_exec.so",
            "func_callerid.so",
            "func_channel.so",
            "func_logic.so",
            "app_dial.so",
            "app_read.so",
            "app_stack.so",
            "app_playback.so",
            "res_agi.so",
        ):
            self.assertIn(f"load => {name}", conf)
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            (tmp_path / "modules.txt").write_text("res_pjsip.so  Running\napp_dial.so  Running\n")
            (tmp_path / "apps.txt").write_text("  Dial: Place a call\n  AGI: AGI\n")
            (tmp_path / "funcs.txt").write_text("  CALLERID  Caller ID\n")
            failed = subprocess.run(
                [
                    sys.executable,
                    str(script),
                    "--module-show",
                    str(tmp_path / "modules.txt"),
                    "--application-show",
                    str(tmp_path / "apps.txt"),
                    "--function-show",
                    str(tmp_path / "funcs.txt"),
                ],
                check=False,
                capture_output=True,
                text=True,
            )
            self.assertEqual(failed.returncode, 1, failed.stdout + failed.stderr)
            self.assertIn("refuse inbound Goto cutover", failed.stderr)
            self.assertIn("missing module: app_exec", failed.stderr)
        runbook = (ROOT.parents[2] / "docs" / "telloya" / "asterisk-managed-routing-runbook.md").read_text()
        self.assertIn("tools/preflight_modules.py", runbook)
        self.assertIn("Do not rewrite [voipline-inbound-test] to Goto telloya-mbn-inbound unless", runbook)
        self.assertIn("app_exec", runbook)
        self.assertIn("func_callerid", runbook)
        self.assertIn("modules-telloya-mbn.conf", runbook)


if __name__ == "__main__":
    unittest.main()

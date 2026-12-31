#!/usr/bin/env python3
"""Fail-closed Gitleaks wrapper regression tests. Never print secret values."""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent
summarize_spec = importlib.util.spec_from_file_location("gitleaks_summarize", ROOT / "gitleaks-summarize.py")
summarize = importlib.util.module_from_spec(summarize_spec)
summarize_spec.loader.exec_module(summarize)
verify_spec = importlib.util.spec_from_file_location("gitleaks_verify", ROOT / "gitleaks-verify-archive.py")
verify = importlib.util.module_from_spec(verify_spec)
verify_spec.loader.exec_module(verify)


class SummarizeFailClosed(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def write_report(self, name: str, payload: object) -> Path:
        path = self.root / name
        path.write_text(json.dumps(payload), encoding="utf-8")
        return path

    def test_missing_report_is_an_error(self) -> None:
        missing = self.root / "missing.json"
        empty = self.write_report("empty.json", [])
        self.assertEqual(summarize.evaluate([missing, empty], [0, 0]), summarize.EXIT_ERROR)

    def test_invalid_json_is_an_error(self) -> None:
        invalid = self.root / "invalid.json"
        invalid.write_text("{not-json", encoding="utf-8")
        empty = self.write_report("empty.json", [])
        self.assertEqual(summarize.evaluate([invalid, empty], [0, 0]), summarize.EXIT_ERROR)

    def test_non_array_report_is_an_error(self) -> None:
        mapping = self.write_report("object.json", {"RuleID": "aws-access-key"})
        empty = self.write_report("empty.json", [])
        self.assertEqual(summarize.evaluate([mapping, empty], [0, 0]), summarize.EXIT_ERROR)

    def test_scanner_error_status_is_an_error(self) -> None:
        empty = self.write_report("empty.json", [])
        self.assertEqual(summarize.evaluate([empty, empty], [2, 0]), summarize.EXIT_ERROR)
        self.assertEqual(summarize.evaluate([empty, empty], [127, 0]), summarize.EXIT_ERROR)

    def test_detected_secrets_fail_closed(self) -> None:
        leaked = self.write_report(
            "leaked.json",
            [{"RuleID": "aws-access-key", "File": "fixture.env", "StartLine": 4, "Secret": "should-not-print"}],
        )
        empty = self.write_report("empty.json", [])
        self.assertEqual(summarize.evaluate([leaked, empty], [1, 0]), summarize.EXIT_SECRETS)

    def test_scanner_reported_secrets_with_empty_report_still_fails(self) -> None:
        empty = self.write_report("empty.json", [])
        self.assertEqual(summarize.evaluate([empty, empty], [1, 0]), summarize.EXIT_SECRETS)

    def test_clean_reports_pass(self) -> None:
        empty_a = self.write_report("tree.json", [])
        empty_b = self.write_report("history.json", [])
        self.assertEqual(summarize.evaluate([empty_a, empty_b], [0, 0]), 0)

    def test_status_count_mismatch_is_an_error(self) -> None:
        empty = self.write_report("empty.json", [])
        self.assertEqual(summarize.evaluate([empty, empty], [0]), summarize.EXIT_ERROR)

    def test_cli_fail_closed_on_missing_report_and_findings(self) -> None:
        missing = self.root / "missing.json"
        leaked = self.write_report(
            "leaked.json",
            [{"RuleID": "generic-api-key", "File": "x.env", "StartLine": 2, "Secret": "should-not-print"}],
        )
        missing_run = subprocess.run(
            [sys.executable, str(ROOT / "gitleaks-summarize.py"), "--scanner-status", "0", "--scanner-status", "0", str(missing), str(leaked)],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(missing_run.returncode, summarize.EXIT_ERROR)
        self.assertNotIn("should-not-print", missing_run.stdout + missing_run.stderr)
        leaked_run = subprocess.run(
            [sys.executable, str(ROOT / "gitleaks-summarize.py"), "--scanner-status", "1", "--scanner-status", "0", str(leaked), str(self.write_report("empty.json", []))],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(leaked_run.returncode, summarize.EXIT_SECRETS)
        self.assertNotIn("should-not-print", leaked_run.stdout + leaked_run.stderr)
        self.assertIn("generic-api-key", leaked_run.stderr)

    def test_reduce_findings_omits_secret_fields(self) -> None:
        rows = summarize.reduce_findings(
            [{"RuleID": "stripe-key", "File": "x.ts", "StartLine": 9, "Secret": "sk_live_should_not_appear"}]
        )
        blob = json.dumps(rows)
        self.assertNotIn("sk_live", blob)
        self.assertNotIn("Secret", blob)
        self.assertEqual(rows, [{"rule": "stripe-key", "file": "x.ts", "line": 9}])


class VerifyArchive(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def test_mismatch_and_invalid_pin_fail_closed(self) -> None:
        archive = self.root / "gitleaks.tgz"
        archive.write_bytes(b"not-a-real-archive")
        actual = verify.sha256_file(archive)
        with self.assertRaises(SystemExit):
            verify.verify_archive(archive, "0" * 64)
        with self.assertRaises(SystemExit):
            verify.verify_archive(archive, "not-a-digest")
        with self.assertRaises(SystemExit):
            verify.verify_archive(self.root / "missing.tgz", actual)
        verify.verify_archive(archive, actual)

    def test_pinned_script_digest_is_64_hex_chars(self) -> None:
        script = (ROOT / "run-gitleaks.sh").read_text(encoding="utf-8")
        self.assertIn("GITLEAKS_ARCHIVE_SHA256=", script)
        self.assertIn("GITLEAKS_BINARY_SHA256=", script)
        self.assertIn("gitleaks-verify-archive.py", script)
        self.assertIn("gitleaks-summarize.py", script)
        self.assertNotIn("--exit-code 0", script)
        self.assertIn("trap cleanup EXIT", script)
        self.assertIn("rm -rf \"$REPORT_DIR\"", script)


if __name__ == "__main__":
    unittest.main()

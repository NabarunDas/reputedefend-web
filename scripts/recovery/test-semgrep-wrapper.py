#!/usr/bin/env python3
"""Fail-closed Semgrep wrapper regression tests. Never print secret values."""

from __future__ import annotations

import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent
summarize_spec = importlib.util.spec_from_file_location("semgrep_summarize", ROOT / "semgrep-summarize.py")
summarize = importlib.util.module_from_spec(summarize_spec)
summarize_spec.loader.exec_module(summarize)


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
        self.assertEqual(summarize.evaluate(self.root / "missing.json", 0), summarize.EXIT_ERROR)

    def test_invalid_json_is_an_error(self) -> None:
        invalid = self.root / "invalid.json"
        invalid.write_text("{not-json", encoding="utf-8")
        self.assertEqual(summarize.evaluate(invalid, 0), summarize.EXIT_ERROR)

    def test_non_object_report_is_an_error(self) -> None:
        report = self.write_report("list.json", [])
        self.assertEqual(summarize.evaluate(report, 0), summarize.EXIT_ERROR)

    def test_missing_results_is_an_error(self) -> None:
        report = self.write_report("object.json", {"errors": []})
        self.assertEqual(summarize.evaluate(report, 0), summarize.EXIT_ERROR)

    def test_scanner_error_status_is_an_error(self) -> None:
        report = self.write_report("empty.json", {"results": [], "errors": []})
        self.assertEqual(summarize.evaluate(report, 2), summarize.EXIT_ERROR)
        self.assertEqual(summarize.evaluate(report, 127), summarize.EXIT_ERROR)

    def test_json_scanner_errors_fail_even_when_status_is_zero(self) -> None:
        report = self.write_report(
            "errors.json",
            {
                "results": [],
                "errors": [
                    {
                        "type": "SourceParseError",
                        "level": "error",
                        "path": "apps/admin/lib/x.ts",
                        "message": "eval(secret_should_not_appear)",
                    }
                ],
            },
        )
        self.assertEqual(summarize.evaluate(report, 0), summarize.EXIT_ERROR)

    def test_invalid_severity_is_an_error(self) -> None:
        report = self.write_report(
            "severity.json",
            {
                "results": [
                    {
                        "check_id": "javascript.lang.security.audit.eval-detected",
                        "path": "apps/admin/lib/x.ts",
                        "start": {"line": 4},
                        "extra": {"severity": "BANANA", "lines": "eval(secret_should_not_appear)"},
                    }
                ],
                "errors": [],
            },
        )
        self.assertEqual(summarize.evaluate(report, 0), summarize.EXIT_ERROR)

    def test_missing_severity_is_an_error(self) -> None:
        report = self.write_report(
            "no-severity.json",
            {
                "results": [
                    {
                        "check_id": "javascript.lang.security.audit.eval-detected",
                        "path": "apps/admin/lib/x.ts",
                        "start": {"line": 8},
                        "extra": {"lines": "eval(secret_should_not_appear)"},
                    }
                ],
                "errors": [],
            },
        )
        self.assertEqual(summarize.evaluate(report, 0), summarize.EXIT_ERROR)

    def test_high_critical_findings_fail_closed(self) -> None:
        report = self.write_report(
            "leaked.json",
            {
                "results": [
                    {
                        "check_id": "javascript.lang.security.audit.eval-detected",
                        "path": "apps/admin/lib/x.ts",
                        "start": {"line": 12},
                        "extra": {"severity": "ERROR", "lines": "eval(userInput) should-not-print"},
                    }
                ],
                "errors": [],
            },
        )
        self.assertEqual(summarize.evaluate(report, 1), summarize.EXIT_FINDINGS)

    def test_scanner_reported_findings_with_empty_report_still_fails(self) -> None:
        report = self.write_report("empty.json", {"results": [], "errors": []})
        self.assertEqual(summarize.evaluate(report, 1), summarize.EXIT_FINDINGS)

    def test_warning_only_does_not_block(self) -> None:
        report = self.write_report(
            "warn.json",
            {
                "results": [
                    {
                        "check_id": "javascript.lang.security.audit.info-rule",
                        "path": "apps/admin/lib/x.ts",
                        "start": {"line": 3},
                        "extra": {"severity": "WARNING"},
                    }
                ],
                "errors": [],
            },
        )
        self.assertEqual(summarize.evaluate(report, 1), 0)

    def test_clean_report_passes(self) -> None:
        report = self.write_report("clean.json", {"results": [], "errors": []})
        self.assertEqual(summarize.evaluate(report, 0), 0)

    def test_reduce_errors_omits_message_text(self) -> None:
        rows = summarize.reduce_errors(
            [
                {
                    "type": "SourceParseError",
                    "level": "error",
                    "path": "x.ts",
                    "message": "eval(secret_should_not_appear)",
                }
            ]
        )
        blob = json.dumps(rows)
        self.assertNotIn("secret_should_not_appear", blob)
        self.assertEqual(rows, ["x.ts:error:SourceParseError"])

    def test_reduce_findings_omits_matched_text(self) -> None:
        rows = summarize.reduce_findings(
            [
                {
                    "check_id": "javascript.lang.security.detect-eval-with-expression",
                    "path": "x.ts",
                    "start": {"line": 9},
                    "extra": {"severity": "ERROR", "lines": "eval(secret_should_not_appear)"},
                }
            ]
        )
        blob = json.dumps(rows)
        self.assertNotIn("secret_should_not_appear", blob)
        self.assertNotIn("lines", blob)
        self.assertEqual(
            rows,
            [
                {
                    "rule": "javascript.lang.security.detect-eval-with-expression",
                    "file": "x.ts",
                    "line": 9,
                    "severity": "ERROR",
                }
            ],
        )


class WrapperContract(unittest.TestCase):
    def test_pinned_script_uses_checksum_and_fail_closed(self) -> None:
        script = (ROOT / "run-semgrep.sh").read_text(encoding="utf-8")
        self.assertIn("SEMGREP_WHEEL_SHA256=", script)
        self.assertIn("gitleaks-verify-archive.py", script)
        self.assertIn("semgrep-summarize.py", script)
        self.assertIn("trap cleanup EXIT", script)
        self.assertIn("pip install --target", script)
        self.assertIn("p/javascript", script)
        self.assertIn("p/security-audit", script)
        self.assertNotIn("--error", script)
        self.assertNotIn("python3 -m venv", script)


if __name__ == "__main__":
    unittest.main()

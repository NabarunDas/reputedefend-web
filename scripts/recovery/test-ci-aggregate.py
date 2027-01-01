#!/usr/bin/env python3
"""Regression tests for the required verify aggregate."""

from __future__ import annotations

import copy
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
AGGREGATE_PATH = Path(__file__).resolve().parent / "verify-ci-aggregate.py"
CLASSIFY_PATH = Path(__file__).resolve().parent / "classify-ci-impact.py"
spec = importlib.util.spec_from_file_location("verify_ci_aggregate", AGGREGATE_PATH)
aggregate = importlib.util.module_from_spec(spec)
assert spec.loader is not None
sys.modules[spec.name] = aggregate
spec.loader.exec_module(aggregate)

classify_spec = importlib.util.spec_from_file_location("classify_ci_impact", CLASSIFY_PATH)
classify_mod = importlib.util.module_from_spec(classify_spec)
assert classify_spec.loader is not None
sys.modules[classify_spec.name] = classify_mod
classify_spec.loader.exec_module(classify_mod)


def success_results(classification: dict) -> dict[str, dict[str, str]]:
    results = {}
    for name, record in classification["jobs"].items():
        if name == "verify":
            continue
        results[name] = {
            "result": "success" if record["run"] else "skipped",
            "seconds": "12" if record["run"] else "0",
        }
    return results


class AggregateRegression(unittest.TestCase):
    def telloya_classification(self) -> dict:
        return classify_mod.classify(
            [classify_mod.ChangedFile("apps/telloya/app/how-it-works/page.tsx", "M")],
            classify_mod.ClassificationContext(event="pull_request", base_ref="develop"),
            classify_mod.build_impact_graph(ROOT),
        )

    def full_classification(self) -> dict:
        return classify_mod.classify(
            [classify_mod.ChangedFile("lib/countries.ts", "M")],
            classify_mod.ClassificationContext(event="pull_request", base_ref="develop"),
            classify_mod.build_impact_graph(ROOT),
        )

    def test_telloya_only_accepts_classified_skips(self) -> None:
        classification = self.telloya_classification()
        code, lines = aggregate.evaluate(classification, success_results(classification))
        self.assertEqual(code, 0)
        self.assertTrue(any("telloya: required" in line for line in lines))
        self.assertTrue(any("admin: skipped" in line for line in lines))

    def test_failed_change_detection(self) -> None:
        with self.assertRaises(aggregate.AggregateError) as raised:
            aggregate.evaluate({"ok": False, "reason": "git diff failed", "schema_version": 1}, {})
        self.assertIn("change detection did not complete successfully", str(raised.exception))

    def test_missing_classification(self) -> None:
        with self.assertRaises(aggregate.AggregateError) as raised:
            aggregate.load_classification(None, None)
        self.assertIn("missing", str(raised.exception))

    def test_invalid_classification_json(self) -> None:
        with self.assertRaises(aggregate.AggregateError) as raised:
            aggregate.load_classification(None, "{not-json")
        self.assertIn("invalid", str(raised.exception))

    def test_unexpected_skipped_job(self) -> None:
        classification = self.telloya_classification()
        results = success_results(classification)
        results["telloya"] = {"result": "skipped", "seconds": "0"}
        with self.assertRaises(aggregate.AggregateError) as raised:
            aggregate.evaluate(classification, results)
        self.assertIn("unexpected skipped job: telloya", str(raised.exception))

    def test_failed_required_job(self) -> None:
        classification = self.telloya_classification()
        results = success_results(classification)
        results["security"] = {"result": "failure", "seconds": "9"}
        with self.assertRaises(aggregate.AggregateError) as raised:
            aggregate.evaluate(classification, results)
        self.assertIn("required job security result is failure", str(raised.exception))

    def test_cancelled_required_job(self) -> None:
        classification = self.telloya_classification()
        results = success_results(classification)
        results["change_impact"] = {"result": "cancelled", "seconds": "1"}
        with self.assertRaises(aggregate.AggregateError) as raised:
            aggregate.evaluate(classification, results)
        self.assertIn("change detection did not complete successfully", str(raised.exception))

    def test_cancelled_application_job(self) -> None:
        classification = self.telloya_classification()
        results = success_results(classification)
        results["telloya"] = {"result": "cancelled", "seconds": "3"}
        with self.assertRaises(aggregate.AggregateError) as raised:
            aggregate.evaluate(classification, results)
        self.assertIn("required job telloya result is cancelled", str(raised.exception))

    def test_mutated_full_classification_cannot_skip_admin(self) -> None:
        classification = copy.deepcopy(self.full_classification())
        classification["jobs"]["admin"]["run"] = False
        classification["skipped_jobs"] = ["admin"]
        classification["selected_jobs"] = [name for name in classification["selected_jobs"] if name != "admin"]
        results = success_results(self.full_classification())
        results["admin"] = {"result": "skipped", "seconds": "0"}
        with self.assertRaises(aggregate.AggregateError) as raised:
            aggregate.evaluate(classification, results)
        self.assertIn("full classification omitted required job admin", str(raised.exception))

    def test_mandatory_flag_false_is_rejected(self) -> None:
        classification = copy.deepcopy(self.telloya_classification())
        classification["jobs"]["security"]["run"] = False
        classification["selected_jobs"] = [name for name in classification["selected_jobs"] if name != "security"]
        classification["skipped_jobs"] = [*classification["skipped_jobs"], "security"]
        with self.assertRaises(aggregate.AggregateError) as raised:
            aggregate.evaluate(classification, success_results(classification))
        self.assertIn("mandatory job security must run", str(raised.exception))

    def test_inconsistent_selected_list_is_rejected(self) -> None:
        classification = copy.deepcopy(self.telloya_classification())
        classification["selected_jobs"] = ["security", "change_impact", "verify"]
        with self.assertRaises(aggregate.AggregateError) as raised:
            aggregate.evaluate(classification, success_results(self.telloya_classification()))
        self.assertIn("selected_jobs", str(raised.exception))

    def test_forced_full_missing_job(self) -> None:
        classification = copy.deepcopy(self.telloya_classification())
        workflow = aggregate.WorkflowContext(event="pull_request", base_ref="main", ref="refs/heads/feature")
        with self.assertRaises(aggregate.AggregateError) as raised:
            aggregate.evaluate(classification, success_results(classification), workflow)
        self.assertIn("pull requests targeting main", str(raised.exception))

    def test_manual_full_rejects_selective(self) -> None:
        classification = copy.deepcopy(self.telloya_classification())
        workflow = aggregate.WorkflowContext(event="workflow_dispatch", force_full=True)
        with self.assertRaises(aggregate.AggregateError) as raised:
            aggregate.evaluate(classification, success_results(classification), workflow)
        self.assertIn("full verification was requested manually", str(raised.exception))

    def test_cli_failed_detection(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            classification = Path(temp) / "classification.json"
            classification.write_text(json.dumps({"ok": False, "reason": "git failed", "schema_version": 1}))
            completed = subprocess.run(
                [
                    "python3",
                    str(AGGREGATE_PATH),
                    "--classification-file",
                    str(classification),
                    "--job",
                    "change_impact,failure,1",
                    "--job",
                    "security,skipped,0",
                ],
                cwd=ROOT,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(completed.returncode, 1)
            self.assertIn("change detection did not complete successfully", completed.stderr)

    def test_cli_unexpected_skip(self) -> None:
        classification = self.telloya_classification()
        jobs = []
        for name, record in classification["jobs"].items():
            if name == "verify":
                continue
            result = "skipped" if name == "telloya" or not record["run"] else "success"
            jobs.extend(["--job", f"{name},{result},10"])
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "classification.json"
            path.write_text(json.dumps(classification))
            completed = subprocess.run(
                ["python3", str(AGGREGATE_PATH), "--classification-file", str(path), *jobs],
                cwd=ROOT,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(completed.returncode, 1)
            self.assertIn("unexpected skipped job: telloya", completed.stderr)

    def test_full_suite_success_cli(self) -> None:
        classification = self.full_classification()
        jobs = []
        for name, record in classification["jobs"].items():
            if name == "verify":
                continue
            jobs.extend(["--job", f"{name},success,20"])
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "classification.json"
            summary = Path(temp) / "summary.md"
            path.write_text(json.dumps(classification))
            completed = subprocess.run(
                [
                    "python3",
                    str(AGGREGATE_PATH),
                    "--classification-file",
                    str(path),
                    "--summary",
                    str(summary),
                    "--event",
                    "pull_request",
                    "--base-ref",
                    "develop",
                    *jobs,
                ],
                cwd=ROOT,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(completed.returncode, 0, completed.stderr)
            self.assertIn("PASS: required verification jobs succeeded", completed.stdout)
            self.assertIn("full", summary.read_text())


if __name__ == "__main__":
    unittest.main()

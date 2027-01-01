#!/usr/bin/env python3
"""Fail-closed aggregate for the required `verify` GitHub Actions check."""

from __future__ import annotations

import argparse
import json
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

SCHEMA_VERSION = 1
ALWAYS_JOBS = ("security", "change_impact", "verify")
SELECTIVE_JOBS = ("database", "core", "admin", "customer", "telloya")
ALL_JOBS = ALWAYS_JOBS + SELECTIVE_JOBS
APPS = ("core", "admin", "customer", "telloya")
FAILURE_RESULTS = {"failure", "cancelled", "timed_out", "action_required", "stale"}


class AggregateError(RuntimeError):
    """The required verify check must fail."""


@dataclass(frozen=True)
class WorkflowContext:
    event: str = ""
    base_ref: str = ""
    ref: str = ""
    force_full: bool = False


def parse_job_arg(value: str) -> tuple[str, str, str]:
    parts = value.split(",", 2)
    if len(parts) != 3 or not parts[0]:
        raise AggregateError(f"invalid --job value {value!r}; expected name,result,seconds")
    return parts[0], parts[1], parts[2]


def load_classification(path: Path | None, raw: str | None) -> dict[str, object]:
    if raw and raw.strip():
        try:
            loaded = json.loads(raw)
        except json.JSONDecodeError as error:
            raise AggregateError(f"classification JSON is invalid: {error}") from error
    elif path is not None:
        if not path.is_file():
            raise AggregateError(f"classification file is missing: {path}")
        try:
            loaded = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as error:
            raise AggregateError(f"classification JSON is invalid: {error}") from error
    else:
        raise AggregateError("classification output is missing")
    if not isinstance(loaded, dict):
        raise AggregateError("classification output must be a JSON object")
    return loaded


def _as_bool(value: object, label: str) -> bool:
    if not isinstance(value, bool):
        raise AggregateError(f"{label} must be a boolean")
    return value


def _as_list(value: object, label: str) -> list[str]:
    if not isinstance(value, list) or any(not isinstance(item, str) or not item for item in value):
        raise AggregateError(f"{label} must be a list of non-empty strings")
    if len(value) != len(set(value)):
        raise AggregateError(f"{label} contains duplicates")
    return value


def requires_full(workflow: WorkflowContext) -> str | None:
    if workflow.force_full:
        return "full verification was requested manually"
    event = (workflow.event or "").lower()
    if event == "workflow_dispatch":
        return "workflow_dispatch requires the complete verification suite"
    if event == "push" and (workflow.ref.endswith("/main") or workflow.ref == "main"):
        return "pushes to main require the complete verification suite"
    if (workflow.base_ref or "").lower() == "main":
        return "pull requests targeting main require the complete verification suite"
    return None


def require_classification(loaded: dict[str, object], workflow: WorkflowContext | None = None) -> dict[str, object]:
    if loaded.get("ok") is not True:
        raise AggregateError(
            f"change detection did not complete successfully: {loaded.get('reason') or 'ok is not true'}"
        )
    if loaded.get("schema_version") != SCHEMA_VERSION:
        raise AggregateError(
            f"classification schema_version is missing or invalid: {loaded.get('schema_version')!r}"
        )
    jobs = loaded.get("jobs")
    if not isinstance(jobs, dict) or not jobs:
        raise AggregateError("classification jobs mapping is missing or invalid")
    extra = [name for name in jobs if name not in ALL_JOBS]
    if extra:
        raise AggregateError(f"classification has unknown jobs: {', '.join(extra)}")
    for name in ALL_JOBS:
        record = jobs.get(name)
        if not isinstance(record, dict) or "run" not in record:
            raise AggregateError(f"classification is missing job {name}")
        _as_bool(record.get("run"), f"jobs.{name}.run")
        if not record.get("reason") or not isinstance(record.get("reason"), str):
            raise AggregateError(f"classification job {name} is missing a reason")
    mode = loaded.get("mode")
    if mode not in {"full", "selective", "docs_only"}:
        raise AggregateError(f"classification mode is missing or invalid: {mode!r}")
    selected = _as_list(loaded.get("selected_jobs"), "selected_jobs")
    skipped = _as_list(loaded.get("skipped_jobs"), "skipped_jobs")
    if set(selected) & set(skipped):
        raise AggregateError("selected_jobs and skipped_jobs overlap")
    if sorted(selected + skipped) != sorted(ALL_JOBS):
        raise AggregateError("selected_jobs and skipped_jobs must partition the mandatory job set")
    for name in ALL_JOBS:
        should_run = bool(jobs[name]["run"])
        if should_run and name not in selected:
            raise AggregateError(f"selected_jobs is missing required job {name}")
        if not should_run and name not in skipped:
            raise AggregateError(f"skipped_jobs is missing unaffected job {name}")
        if should_run and name in skipped:
            raise AggregateError(f"job {name} is marked both required and skipped")
    for name in ALWAYS_JOBS:
        if jobs[name]["run"] is not True:
            raise AggregateError(f"mandatory job {name} must run")
    affected = _as_list(loaded.get("affected_apps") or [], "affected_apps")
    extra_apps = [name for name in affected if name not in APPS]
    if extra_apps:
        raise AggregateError(f"affected_apps has unknown applications: {', '.join(extra_apps)}")
    if mode == "full":
        missing = [name for name in SELECTIVE_JOBS if jobs[name]["run"] is not True]
        if missing:
            raise AggregateError(f"full classification omitted required job {missing[0]}")
        if skipped:
            raise AggregateError("full classification cannot skip application jobs")
    elif mode == "docs_only":
        extra_run = [name for name in SELECTIVE_JOBS if jobs[name]["run"] is True]
        if extra_run:
            raise AggregateError("docs_only classification cannot run application jobs")
        if affected:
            raise AggregateError("docs_only classification cannot list affected applications")
        if jobs["database"]["run"] is True:
            raise AggregateError("docs_only classification cannot run the database job")
    else:
        if not affected:
            raise AggregateError("selective classification must list affected applications")
        if jobs["database"]["run"] is True:
            raise AggregateError("selective classification cannot run the database job")
        for name in APPS:
            expected = name in affected
            if bool(jobs[name]["run"]) != expected:
                raise AggregateError(f"selective classification job {name} does not match affected_apps")
    forced = requires_full(workflow or WorkflowContext())
    if forced and mode != "full":
        raise AggregateError(forced)
    return jobs


def int_or_none(value: str) -> int | None:
    text = (value or "").strip()
    if text == "" or text.lower() in {"unknown", "null", "none"}:
        return None
    try:
        return int(text)
    except ValueError:
        return None


def estimated_wall_seconds(results: dict[str, dict[str, str]]) -> int | None:
    durations = {}
    for name in ALL_JOBS:
        if name == "verify":
            continue
        seconds = int_or_none(results.get(name, {}).get("seconds", ""))
        if seconds is None:
            continue
        durations[name] = seconds
    if not durations:
        return None
    change = durations.get("change_impact", 0)
    security = durations.get("security", 0)
    selective = [durations[name] for name in SELECTIVE_JOBS if name in durations]
    after_change = change + (max(selective) if selective else 0)
    return max(security, after_change)


def evaluate(
    classification: dict[str, object],
    results: dict[str, dict[str, str]],
    workflow: WorkflowContext | None = None,
) -> tuple[int, list[str]]:
    lines: list[str] = []
    jobs = require_classification(classification, workflow)
    extra_results = [name for name in results if name not in ALL_JOBS]
    if extra_results:
        raise AggregateError(f"unknown job results: {', '.join(extra_results)}")
    duplicates = [name for name in results if list(results).count(name) > 1]
    if duplicates:
        raise AggregateError(f"duplicate job results: {', '.join(sorted(set(duplicates)))}")
    change_result = (results.get("change_impact") or {}).get("result", "")
    if change_result != "success":
        raise AggregateError(
            f"change detection did not complete successfully: change_impact result is {change_result or 'missing'}"
        )

    failures: list[str] = []
    for name in ALL_JOBS:
        if name == "verify":
            continue
        record = jobs[name]
        should_run = bool(record["run"])
        actual = (results.get(name) or {}).get("result", "")
        seconds = (results.get(name) or {}).get("seconds", "")
        reason = str(record.get("reason") or "")
        display_seconds = seconds if seconds else "unknown"
        if should_run:
            status = actual or "missing"
            lines.append(f"{name}: required, result={status}, duration={display_seconds}s, reason={reason}")
            if actual != "success":
                if actual == "skipped":
                    failures.append(f"unexpected skipped job: {name}")
                elif actual in FAILURE_RESULTS or actual == "failure":
                    failures.append(f"required job {name} result is {actual}")
                elif not actual:
                    failures.append(f"required job {name} result is missing")
                else:
                    failures.append(f"required job {name} result is {actual}")
        else:
            lines.append(f"{name}: skipped, result={actual or 'missing'}, duration={display_seconds}s, reason={reason}")
            if actual != "skipped":
                failures.append(
                    f"job {name} was classified as unaffected but result is {actual or 'missing'} instead of skipped"
                )

    mode = classification.get("mode")
    affected = classification.get("affected_apps") or []
    selected = classification.get("selected_jobs") or []
    skipped = classification.get("skipped_jobs") or []
    lines.append(f"mode: {mode}")
    lines.append(f"affected_apps: {', '.join(affected) if affected else '(none)'}")
    lines.append(f"selected_jobs: {', '.join(selected)}")
    lines.append(f"skipped_jobs: {', '.join(skipped) if skipped else '(none)'}")
    lines.append(f"reason: {classification.get('reason')}")
    wall = estimated_wall_seconds(results)
    if wall is not None:
        lines.append(f"estimated_wall_seconds: {wall}")
    runner = 0
    known_runner = True
    for name in ALL_JOBS:
        if name == "verify":
            continue
        seconds = int_or_none((results.get(name) or {}).get("seconds", ""))
        if seconds is None:
            if jobs[name]["run"]:
                known_runner = False
            continue
        runner += seconds
    if known_runner:
        lines.append(f"runner_seconds: {runner}")
    if failures:
        raise AggregateError("; ".join(failures) + "\n" + "\n".join(lines))
    return 0, lines


def render_summary(lines: Iterable[str], classification: dict[str, object], results: dict[str, dict[str, str]]) -> str:
    jobs = classification.get("jobs") if isinstance(classification.get("jobs"), dict) else {}
    out = [
        "## Change-aware verification",
        "",
        f"- Mode: `{classification.get('mode')}`",
        f"- Affected applications: {', '.join(classification.get('affected_apps') or []) or '(none)'}",
        f"- Reason: {classification.get('reason')}",
        "",
        "| Job | Required | Result | Duration | Reason |",
        "| --- | --- | --- | --- | --- |",
    ]
    for name in ALL_JOBS:
        if name == "verify":
            continue
        record = jobs.get(name) if isinstance(jobs, dict) else {}
        required = "yes" if isinstance(record, dict) and record.get("run") else "no"
        actual = (results.get(name) or {}).get("result", "missing")
        seconds = (results.get(name) or {}).get("seconds", "unknown")
        reason = record.get("reason") if isinstance(record, dict) else ""
        out.append(f"| {name} | {required} | {actual} | {seconds or 'unknown'}s | {reason} |")
    return "\n".join(out) + "\n" + "\n".join(f"- {line}" for line in lines) + "\n"


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--classification-file", default="")
    parser.add_argument("--classification-json", default="")
    parser.add_argument("--job", action="append", default=[], help="name,result,seconds")
    parser.add_argument("--summary", default="")
    parser.add_argument("--event", default="")
    parser.add_argument("--base-ref", default="")
    parser.add_argument("--ref", default="")
    parser.add_argument("--force-full", default="false")
    return parser.parse_args(argv)


def truthy(value: str) -> bool:
    return value.strip().lower() in {"1", "true", "yes", "on"}


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    results: dict[str, dict[str, str]] = {}
    workflow = WorkflowContext(
        event=args.event,
        base_ref=args.base_ref,
        ref=args.ref,
        force_full=truthy(args.force_full),
    )
    try:
        seen: set[str] = set()
        for item in args.job:
            name, result, seconds = parse_job_arg(item)
            if name in seen:
                raise AggregateError(f"duplicate job results: {name}")
            seen.add(name)
            results[name] = {"result": result, "seconds": seconds}
        change_result = (results.get("change_impact") or {}).get("result", "")
        if change_result != "success":
            raise AggregateError(
                f"change detection did not complete successfully: change_impact result is {change_result or 'missing'}"
            )
        classification = load_classification(
            Path(args.classification_file) if args.classification_file else None,
            args.classification_json or None,
        )
        _, lines = evaluate(classification, results, workflow)
    except AggregateError as error:
        print(str(error), file=sys.stderr)
        print("FAIL: required verification did not pass")
        return 1
    summary = render_summary(lines, classification, results)
    print(summary)
    if args.summary:
        Path(args.summary).write_text(summary, encoding="utf-8")
    print("PASS: required verification jobs succeeded")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

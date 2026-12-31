#!/usr/bin/env python3
"""Fail-closed Semgrep report reduction. Never print secret values or matched snippets."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

EXIT_FINDINGS = 1
EXIT_ERROR = 2
FAIL_SEVERITIES = {"ERROR", "CRITICAL", "HIGH"}
KNOWN_SEVERITIES = FAIL_SEVERITIES | {"WARNING", "INFO", "MEDIUM", "LOW"}


class ReportError(Exception):
    pass


def load_report(path: Path) -> dict:
    if not path.is_file():
        raise ReportError(f"missing Semgrep report: {path.name}")
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ReportError(f"invalid Semgrep report {path.name}: {error.__class__.__name__}") from error
    if not isinstance(data, dict):
        raise ReportError(f"invalid Semgrep report {path.name}: not a JSON object")
    results = data.get("results")
    errors = data.get("errors")
    if results is None:
        raise ReportError(f"invalid Semgrep report {path.name}: missing results")
    if not isinstance(results, list):
        raise ReportError(f"invalid Semgrep report {path.name}: results is not a list")
    if errors is None:
        errors = []
    if not isinstance(errors, list):
        raise ReportError(f"invalid Semgrep report {path.name}: errors is not a list")
    return data


def reduce_findings(results: list) -> list[dict[str, object]]:
    rows: list[dict[str, object]] = []
    for item in results:
        if not isinstance(item, dict):
            raise ReportError("invalid Semgrep finding: not an object")
        extra = item.get("extra") if isinstance(item.get("extra"), dict) else {}
        start = item.get("start") if isinstance(item.get("start"), dict) else {}
        rows.append(
            {
                "rule": item.get("check_id") or extra.get("fingerprint") or "unknown",
                "file": item.get("path") or "",
                "line": start.get("line") or 0,
                "severity": str(extra.get("severity") or "unknown").upper(),
            }
        )
    return rows


def reduce_errors(errors: list) -> list[str]:
    rows: list[str] = []
    for item in errors:
        if not isinstance(item, dict):
            rows.append("invalid-error-entry")
            continue
        kind = item.get("type") or item.get("code") or "unknown"
        level = item.get("level") or ""
        path = ""
        if isinstance(item.get("path"), str):
            path = item["path"]
        elif isinstance(item.get("span"), dict) and isinstance(item["span"].get("file"), str):
            path = item["span"]["file"]
        rows.append(f"{path}:{level}:{kind}")
    return rows


def evaluate(report: Path, scanner_status: int) -> int:
    if scanner_status not in (0, 1):
        print(f"ERROR: semgrep scanner error (exit {scanner_status})", file=sys.stderr)
        return EXIT_ERROR
    try:
        data = load_report(report)
        errors = data.get("errors") or []
        if errors:
            print(f"ERROR: semgrep report listed {len(errors)} scanner errors", file=sys.stderr)
            for row in reduce_errors(errors):
                print(row, file=sys.stderr)
            return EXIT_ERROR
        rows = reduce_findings(data["results"])
    except ReportError as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return EXIT_ERROR
    invalid = [row for row in rows if row["severity"] not in KNOWN_SEVERITIES]
    if invalid:
        print("ERROR: invalid Semgrep severity", file=sys.stderr)
        for row in invalid:
            print(f"{row['file']}:{row['line']}:{row['severity']}:{row['rule']}", file=sys.stderr)
        return EXIT_ERROR
    blocking = [row for row in rows if row["severity"] in FAIL_SEVERITIES]
    if scanner_status == 1 and not rows:
        print("ERROR: scanner reported findings but the report listed none", file=sys.stderr)
        return EXIT_FINDINGS
    if blocking:
        print("SEMGREP_FINDINGS", len(blocking), file=sys.stderr)
        for row in blocking:
            print(f"{row['file']}:{row['line']}:{row['severity']}:{row['rule']}", file=sys.stderr)
        return EXIT_FINDINGS
    print(f"PASS: semgrep (redacted, {len(rows)} non-blocking, 0 high/critical)")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Fail-closed Semgrep report reduction")
    parser.add_argument("report", type=Path)
    parser.add_argument("--scanner-status", type=int, required=True)
    args = parser.parse_args(argv)
    return evaluate(args.report, args.scanner_status)


if __name__ == "__main__":
    raise SystemExit(main())

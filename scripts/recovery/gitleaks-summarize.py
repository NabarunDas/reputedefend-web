#!/usr/bin/env python3
"""Fail-closed Gitleaks report reduction. Never print secret values."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

EXIT_SECRETS = 1
EXIT_ERROR = 2


class ReportError(Exception):
    pass


def load_report(path: Path) -> list:
    if not path.is_file():
        raise ReportError(f"missing Gitleaks report: {path.name}")
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ReportError(f"invalid Gitleaks report {path.name}: {error.__class__.__name__}") from error
    if not isinstance(data, list):
        raise ReportError(f"invalid Gitleaks report {path.name}: not a JSON array")
    return data


def reduce_findings(data: list) -> list[dict[str, object]]:
    rows: list[dict[str, object]] = []
    for item in data:
        if not isinstance(item, dict):
            raise ReportError("invalid Gitleaks finding: not an object")
        rows.append(
            {
                "rule": item.get("RuleID") or item.get("Description") or "unknown",
                "file": item.get("File") or item.get("Path") or "",
                "line": item.get("StartLine") or 0,
            }
        )
    return rows


def evaluate(reports: list[Path], scanner_statuses: list[int]) -> int:
    if len(scanner_statuses) != len(reports):
        print("ERROR: scanner status count does not match report count", file=sys.stderr)
        return EXIT_ERROR
    for status in scanner_statuses:
        if status not in (0, 1):
            print(f"ERROR: gitleaks scanner error (exit {status})", file=sys.stderr)
            return EXIT_ERROR
    rows: list[dict[str, object]] = []
    try:
        for path in reports:
            rows.extend(reduce_findings(load_report(path)))
    except ReportError as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return EXIT_ERROR
    secrets_reported = any(status == 1 for status in scanner_statuses) or bool(rows)
    if secrets_reported:
        print("GITLEAKS_FINDINGS", len(rows), file=sys.stderr)
        for row in rows:
            print(f"{row['file']}:{row['line']}:{row['rule']}", file=sys.stderr)
        if not rows:
            print("ERROR: scanner reported secrets but the report listed none", file=sys.stderr)
        return EXIT_SECRETS
    print("PASS: gitleaks tree and history (redacted, no findings)")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Fail-closed Gitleaks report reduction")
    parser.add_argument("reports", nargs="+", type=Path)
    parser.add_argument(
        "--scanner-status",
        dest="scanner_statuses",
        type=int,
        action="append",
        required=True,
        help="Exit code from the matching Gitleaks invocation (0 clean, 1 secrets, anything else error).",
    )
    args = parser.parse_args(argv)
    return evaluate(args.reports, args.scanner_statuses)


if __name__ == "__main__":
    raise SystemExit(main())

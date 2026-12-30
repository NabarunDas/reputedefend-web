#!/usr/bin/env python3
"""CloudShell-local dump-vs-overlay trigger review. Never prints dump SQL.

Classifies unmatched CREATE TRIGGER identities against the 42-row overlay
catalog. Reports mismatch categories and hashes only. Harmless pg_dump
formatting candidates are labelled, not allowlisted. Genuine schema
differences stay BLOCKED. This is not a restore and not a blanket allowlist.
"""

from __future__ import annotations

import argparse
import json
import sys
import tarfile
import tempfile
from collections import Counter
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from overlay_sql_catalog import (  # noqa: E402
    CREATE_EVENT_TRIGGER_START_RE,
    classify_dump_trigger,
    extract_create_trigger_statements,
    fragment_sha256,
    load_overlay_catalog,
    parse_create_trigger,
)

DUMP_SQL_FILES = ("schema.sql", "history_schema.sql", "roles.sql")
SQL_LEAK_TOKENS = (
    "CREATE TRIGGER",
    "CREATE CONSTRAINT",
    "EXECUTE FUNCTION",
    "EXECUTE PROCEDURE",
    "INITIALLY DEFERRED",
    "INITIALLY IMMEDIATE",
    "REFERENCING OLD",
    "REFERENCING NEW",
    "WHEN (",
)


def extract_archive(archive: Path, dest: Path) -> None:
    allowed = {
        "roles.sql",
        "schema.sql",
        "data.sql",
        "history_schema.sql",
        "history_data.sql",
        "manifest.json",
    }
    with tarfile.open(archive, "r:gz") as tar:
        names = []
        for member in tar.getmembers():
            if (
                member.name not in allowed
                or member.issym()
                or member.islnk()
                or not member.isfile()
                or "/" in member.name
            ):
                raise SystemExit("unsafe-member")
            names.append(member.name)
        if sorted(names) != sorted(allowed):
            raise SystemExit("members")
        try:
            tar.extractall(dest, filter="data")
        except TypeError:
            tar.extractall(dest)


def collect_dump_triggers(directory: Path) -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    parsed: list[dict[str, str]] = []
    unsupported: list[dict[str, str]] = []
    for name in DUMP_SQL_FILES:
        path = directory / name
        if not path.is_file():
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        for statement in extract_create_trigger_statements(text):
            if CREATE_EVENT_TRIGGER_START_RE.search(statement):
                continue
            item = parse_create_trigger(statement)
            if item is None:
                unsupported.append({"statement_sha256": fragment_sha256(statement)})
                continue
            parsed.append(item)
    return parsed, unsupported


def public_row(row: dict[str, object]) -> dict[str, object]:
    allowed = {
        "category",
        "dump_id",
        "overlay_id",
        "overlay_candidate_ids",
        "dump_trigger",
        "dump_table",
        "dump_function",
        "format_fields",
        "unverified_fields",
        "genuine_fields",
        "dump_when_sha256",
        "overlay_when_sha256",
        "dump_args_sha256",
        "overlay_args_sha256",
        "statement_sha256",
    }
    return {key: value for key, value in row.items() if key in allowed}


def review_dir(directory: Path, repo_root: Path) -> dict[str, object]:
    catalog = load_overlay_catalog(repo_root)
    overlay_records = list(catalog.get("trigger_records") or [])
    dump_triggers, unsupported = collect_dump_triggers(directory)
    dump_ids = {item["id"] for item in dump_triggers}
    overlay_ids = {item["id"] for item in overlay_records}
    classified = [classify_dump_trigger(item, overlay_records) for item in dump_triggers]
    unmatched = [public_row(row) for row in classified if row["category"] != "exact_match"]
    source_only = [
        {"overlay_id": item["id"], "trigger": item["trigger"], "table": item["table"], "function": item["function"]}
        for item in overlay_records
        if item["id"] not in dump_ids
    ]
    counts = Counter(row["category"] for row in classified)
    counts["unsupported_advanced_definition"] = len(unsupported)
    counts["source_only"] = len(source_only)
    format_only = {"format_schema_qualification", "format_event_order", "format_pg_dump"}
    unmatched_categories = {row["category"] for row in unmatched}
    if unsupported or unmatched_categories - format_only:
        status = "BLOCKED"
    elif unmatched:
        status = "FORMAT_CANDIDATES"
    elif not dump_triggers:
        status = "NO_DUMP_TRIGGERS"
    else:
        status = "ALIGNED"
    return {
        "status": status,
        "note": (
            "Hashes, identities, and mismatch categories only. Dump SQL is not printed. "
            "Format candidates are not an allowlist and not a restore authorisation."
        ),
        "summary": {
            "overlay_triggers": len(overlay_ids),
            "dump_parsed": len(dump_triggers),
            "exact_match": counts.get("exact_match", 0),
            "format_schema_qualification": counts.get("format_schema_qualification", 0),
            "format_event_order": counts.get("format_event_order", 0),
            "format_pg_dump": counts.get("format_pg_dump", 0),
            "when_expression_unverified": counts.get("when_expression_unverified", 0),
            "mixed_unverified": counts.get("mixed_unverified", 0),
            "genuine_field_mismatch": counts.get("genuine_field_mismatch", 0),
            "dump_only": counts.get("dump_only", 0),
            "ambiguous_overlay_candidates": counts.get("ambiguous_overlay_candidates", 0),
            "unsupported_advanced_definition": counts.get("unsupported_advanced_definition", 0),
            "source_only": counts.get("source_only", 0),
        },
        "unmatched": unmatched,
        "unsupported_advanced_definition": unsupported,
        "source_only": source_only,
    }


def assert_no_sql_leak(payload: str) -> None:
    upper = payload.upper()
    for token in SQL_LEAK_TOKENS:
        if token in upper:
            raise SystemExit("sql-leak")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dir", help="Already-extracted dump directory")
    parser.add_argument("--archive", help="Private local tar.gz; extracted to a temp dir and deleted")
    parser.add_argument("--repo", default=str(SCRIPT_DIR.parents[1]))
    args = parser.parse_args()
    repo_root = Path(args.repo).resolve()
    if args.dir:
        result = review_dir(Path(args.dir), repo_root)
    elif args.archive:
        with tempfile.TemporaryDirectory(prefix="step22b-trigger-review-") as tmp:
            dest = Path(tmp) / "extract"
            dest.mkdir()
            extract_archive(Path(args.archive), dest)
            result = review_dir(dest, repo_root)
    else:
        print(json.dumps({"status": "BLOCKED", "reason": "supply --dir or --archive"}))
        raise SystemExit(2)
    encoded = json.dumps(result, sort_keys=True)
    assert_no_sql_leak(encoded)
    sys.stdout.write(encoded + "\n")
    raise SystemExit(0 if result["status"] == "ALIGNED" else 2)


if __name__ == "__main__":
    main()

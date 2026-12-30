#!/usr/bin/env python3
"""Fail-closed Production schema_migrations ledger classifier.

Reads either `version|name` lines or a pg_dump COPY of
supabase_migrations.schema_migrations. Unexpected rows abort. Multiple
schema_migrations COPY blocks abort, including extra blocks after a
valid ledger. Never filters malformed lines away.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from typing import Iterable

EXPECTED_OVERLAY_DIGEST = "4d5649d3a8f0c412efb2f471839ca36c0072ef537cdac779836e35c1f9f466d2"
HISTORICAL_CANONICAL_DIGEST = "0cda43e307616842bef9d2301fa2e9d893f3c2e55015ae27bbd2aa82ffff84d9"
OVERLAY_HEAD = "20261017114946|get_help_legacy_country_match_prod_v1"
PREVIOUS_HEAD = "20261014170000|evidence_content_sha256_v1"
ROW_RE = re.compile(r"^([0-9]{14})\|([A-Za-z0-9_-]+)$")
_IDENT = r'(?:"[^"]+"|[A-Za-z_][A-Za-z0-9_]*)'
COPY_RE = re.compile(
    rf"^COPY\s+(?P<name>(?:{_IDENT}\.){{0,2}}{_IDENT})\s*\((?P<cols>[^)]+)\)\s+FROM\s+stdin\s*;\s*$",
    re.IGNORECASE,
)
ALLOWED_COPY_SCHEMAS = {"public", "supabase_migrations"}


def fail(message: str, code: int = 2) -> None:
    print(f"ERROR: {message}", file=sys.stderr)
    raise SystemExit(code)


def parse_lines(text: str) -> list[tuple[str, str]]:
    rows: list[tuple[str, str]] = []
    for lineno, raw in enumerate(text.splitlines(), 1):
        line = raw.replace("\r", "").strip()
        if not line:
            continue
        match = ROW_RE.fullmatch(line)
        if not match:
            fail(f"unexpected ledger line {lineno}: {line}")
        rows.append((match.group(1), match.group(2)))
    if not rows:
        fail("ledger is empty")
    return rows


def unquote_ident(value: str) -> str:
    value = value.strip()
    if len(value) >= 2 and value[0] == '"' and value[-1] == '"':
        return value[1:-1].replace('""', '"')
    return value.lower()


def unescape_copy_field(value: str) -> str:
    if value == r"\N":
        return ""
    out: list[str] = []
    index = 0
    while index < len(value):
        if value[index] != "\\" or index + 1 >= len(value):
            out.append(value[index])
            index += 1
            continue
        nxt = value[index + 1]
        mapping = {"t": "\t", "n": "\n", "r": "\r", "b": "\b", "f": "\f", "\\": "\\"}
        out.append(mapping.get(nxt, nxt))
        index += 2
    return "".join(out)


def schema_migrations_copy_headers(lines: Iterable[str]) -> list[tuple[int, list[str], list[str]]]:
    headers: list[tuple[int, list[str], list[str]]] = []
    for index, line in enumerate(lines):
        match = COPY_RE.match(line.strip())
        if not match:
            continue
        parts = [unquote_ident(part) for part in match.group("name").split(".")]
        if parts[-1] != "schema_migrations":
            continue
        columns = [unquote_ident(part) for part in match.group("cols").split(",")]
        headers.append((index, parts, columns))
    return headers


def parse_copy(text: str) -> list[tuple[str, str]]:
    lines = [raw.replace("\r", "") for raw in text.splitlines()]
    headers = schema_migrations_copy_headers(lines)
    if not headers:
        fail("history dump is not a schema_migrations COPY")
    if len(headers) > 1:
        fail(
            "history dump contains multiple schema_migrations COPY blocks"
            f" ({len(headers)} found)"
        )
    header_index, parts, columns = headers[0]
    if len(parts) > 1 and parts[-2] not in ALLOWED_COPY_SCHEMAS:
        fail(f"schema_migrations COPY schema is not allowed: {'.'.join(parts)}")
    start = header_index + 1
    try:
        version_idx = columns.index("version")
        name_idx = columns.index("name")
    except ValueError:
        fail(f"schema_migrations COPY is missing version/name columns: {columns}")

    rows: list[tuple[str, str]] = []
    for lineno, line in enumerate(lines[start:], start + 1):
        if line == r"\.":
            break
        if not line.strip():
            fail(f"blank COPY row at line {lineno}")
        fields = [unescape_copy_field(part) for part in line.split("\t")]
        if len(fields) != len(columns):
            fail(f"COPY row {lineno} has {len(fields)} fields, expected {len(columns)}")
        version = fields[version_idx]
        name = fields[name_idx]
        if not ROW_RE.fullmatch(f"{version}|{name}"):
            fail(f"unexpected COPY ledger row {lineno}: {version}|{name}")
        rows.append((version, name))
    else:
        fail("schema_migrations COPY is missing terminator")
    if not rows:
        fail("schema_migrations COPY contained no rows")
    return rows


def classify(rows: Iterable[tuple[str, str]]) -> dict[str, object]:
    material = "\n".join(f"{version}|{name}" for version, name in rows)
    digest = hashlib.sha256(material.encode()).hexdigest()
    row_list = list(rows)
    count = len(row_list)
    head = f"{row_list[-1][0]}|{row_list[-1][1]}" if row_list else ""
    if digest == EXPECTED_OVERLAY_DIGEST and count == 42 and head == OVERLAY_HEAD:
        policy, aligned = "current_overlay_baseline", True
    elif digest == HISTORICAL_CANONICAL_DIGEST and count == 41 and head == PREVIOUS_HEAD:
        policy, aligned = "historical_canonical_head", False
    else:
        policy, aligned = "rejected", False
    return {
        "digest": digest,
        "row_count": count,
        "policy": policy,
        "migration_aligned": aligned,
        "current_restore_eligible": aligned,
        "head": head,
        "overlay_version": "20261017114946" if aligned else "",
        "previous_canonical": "20261014170000" if aligned else "",
    }


def read_input(path: str | None) -> str:
    if path:
        with open(path, encoding="utf-8") as handle:
            return handle.read()
    return sys.stdin.read()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("lines", "copy"))
    parser.add_argument("path", nargs="?", help="Input file; stdin when omitted")
    parser.add_argument("--require-policy", default="")
    parser.add_argument("--require-digest", default="")
    parser.add_argument("--match-digest", default="")
    args = parser.parse_args()
    text = read_input(args.path)
    rows = parse_copy(text) if args.mode == "copy" else parse_lines(text)
    result = classify(rows)
    if args.require_policy and result["policy"] != args.require_policy:
        fail(f"ledger policy is {result['policy']}, required {args.require_policy}")
    if args.require_digest and result["digest"] != args.require_digest:
        fail("ledger digest does not match the required pin")
    if args.match_digest and result["digest"] != args.match_digest:
        fail("ledger digest does not match the comparison digest")
    json.dump(result, sys.stdout, sort_keys=True)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()

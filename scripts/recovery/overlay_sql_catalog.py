#!/usr/bin/env python3
"""Overlay-approved source catalog for Step 22B SQL inspection.

Compares dump findings against the 42-row Production overlay migrations and
the published country-match fixture. This is not a blanket allowlist:
unrecognised EXECUTE/DO remains BLOCKED. Dump SQL is never printed.
"""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

LEDGER_REL = Path("apps/admin/lib/recovery/production-baseline-ledger.json")
OVERLAY_FIXTURE_REL = Path("docs/customer/proposed-intake-country-key-v1.sql")
OVERLAY_VERSION = "20261017114946"

CREATE_FUNCTION_RE = re.compile(
    r"CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+"
    r"(?P<name>(?:\"[^\"]+\"|[A-Za-z_][A-Za-z0-9_]*)(?:\s*\.\s*(?:\"[^\"]+\"|[A-Za-z_][A-Za-z0-9_]*))?)",
    re.IGNORECASE,
)
TRIGGER_EXECUTE_NAME_RE = re.compile(
    r"EXECUTE\s+(?:FUNCTION|PROCEDURE)\s+"
    r"(?P<name>(?:\"[^\"]+\"|[A-Za-z_][A-Za-z0-9_]*)(?:\s*\.\s*(?:\"[^\"]+\"|[A-Za-z_][A-Za-z0-9_]*))?)",
    re.IGNORECASE,
)
DYNAMIC_EXECUTE_RE = re.compile(r"\bEXECUTE\b", re.IGNORECASE)
DYNAMIC_DO_BLOCK_RE = re.compile(r"\bDO\s+\$", re.IGNORECASE)
IDENT_UNQUOTE = re.compile(r'^"(.*)"$')


def unquote_ident(value: str) -> str:
    value = value.strip()
    match = IDENT_UNQUOTE.fullmatch(value)
    if match:
        return match.group(1).replace('""', '"').lower()
    return value.lower()


def relation_name(raw: str) -> str:
    parts = [unquote_ident(part) for part in re.split(r"\s*\.\s*", raw)]
    return ".".join(parts)


def catalog_id(name: str) -> str:
    return hashlib.sha256(name.encode("utf-8")).hexdigest()[:16]


def skip_dollar_quote(text: str, start: int) -> int | None:
    if start >= len(text) or text[start] != "$":
        return None
    end_tag = text.find("$", start + 1)
    if end_tag == -1:
        return None
    tag = text[start : end_tag + 1]
    close = text.find(tag, end_tag + 1)
    if close == -1:
        return None
    return close + len(tag)


def execute_kind(sql: str, match: re.Match[str]) -> str | None:
    before = re.sub(r"\s+", " ", sql[: match.start()]).rstrip().lower()
    if before.endswith("grant") or before.endswith("revoke"):
        return None
    rest = sql[match.end() :]
    rest = re.sub(r"/\*.*?\*/", " ", rest, flags=re.DOTALL)
    rest = re.sub(r"--[^\n]*", " ", rest)
    rest_norm = re.sub(r"\s+", " ", rest).strip().lower()
    if rest_norm.startswith("function") or rest_norm.startswith("procedure"):
        return "trigger_execute"
    if rest_norm.startswith("on functions") or rest_norm.startswith("on function"):
        return None
    return "dynamic_execute"


def overlay_sql_files(repo_root: Path) -> list[Path]:
    ledger_path = repo_root / LEDGER_REL
    payload = json.loads(ledger_path.read_text(encoding="utf-8"))
    files: list[Path] = []
    for row in payload["ledger"]:
        version = row["version"]
        name = row["name"]
        if version == OVERLAY_VERSION:
            files.append(repo_root / OVERLAY_FIXTURE_REL)
            continue
        candidate = repo_root / "supabase" / "migrations" / f"{version}_{name}.sql"
        if not candidate.is_file():
            raise FileNotFoundError(f"overlay migration missing: {version}_{name}")
        files.append(candidate)
    return files


def function_body_hashes(text: str) -> dict[str, str]:
    hashes: dict[str, str] = {}
    for match in CREATE_FUNCTION_RE.finditer(text):
        name = relation_name(match.group("name"))
        rest = text[match.end() :]
        dollar = rest.find("$")
        if dollar == -1:
            continue
        abs_dollar = match.end() + dollar
        end = skip_dollar_quote(text, abs_dollar)
        if end is None:
            continue
        body = text[abs_dollar:end]
        hashes[name] = hashlib.sha256(body.encode("utf-8", errors="replace")).hexdigest()
    return hashes


def plpgsql_execute_functions_from_text(text: str) -> set[str]:
    names: set[str] = set()
    for match in CREATE_FUNCTION_RE.finditer(text):
        name = relation_name(match.group("name"))
        rest = text[match.end() :]
        dollar = rest.find("$")
        if dollar == -1:
            continue
        abs_dollar = match.end() + dollar
        end = skip_dollar_quote(text, abs_dollar)
        if end is None:
            continue
        body = text[abs_dollar:end]
        for ematch in DYNAMIC_EXECUTE_RE.finditer(body):
            if execute_kind(body, ematch) == "dynamic_execute":
                names.add(name)
                break
    return names


def load_overlay_catalog(repo_root: Path) -> dict[str, object]:
    trigger_functions: set[str] = set()
    plpgsql_functions: set[str] = set()
    body_hashes: dict[str, str] = {}
    anonymous_do_files: list[str] = []
    for path in overlay_sql_files(repo_root):
        text = path.read_text(encoding="utf-8")
        rel = str(path.relative_to(repo_root))
        for match in TRIGGER_EXECUTE_NAME_RE.finditer(text):
            trigger_functions.add(relation_name(match.group("name")))
        if DYNAMIC_DO_BLOCK_RE.search(text):
            anonymous_do_files.append(rel)
        body_hashes.update(function_body_hashes(text))
        plpgsql_functions.update(plpgsql_execute_functions_from_text(text))
    return {
        "trigger_functions": sorted(trigger_functions),
        "trigger_ids": {catalog_id(name): name for name in sorted(trigger_functions)},
        "plpgsql_execute_functions": sorted(plpgsql_functions),
        "function_body_hashes": body_hashes,
        "anonymous_do_files": anonymous_do_files,
        "overlay_fixture": str(OVERLAY_FIXTURE_REL),
        "overlay_version": OVERLAY_VERSION,
    }

#!/usr/bin/env python3
"""Overlay-approved source catalog for Step 22B SQL inspection.

Compares dump findings against the 42-row Production overlay migrations and
the published country-match fixture. This is not a blanket allowlist:
unrecognised EXECUTE/DO remains BLOCKED. Dump SQL is never printed.

Trigger matching uses the complete definition (schema, table, timing, events,
scope, function, arguments). Function-name matching alone is not sufficient.
Overloaded functions are keyed by exact signature. Constraint triggers,
REFERENCING, FROM-referenced tables, and INITIALLY IMMEDIATE/DEFERRED are
unsupported and fail closed; they are not encoded into identity.
Trigger OR-event order is canonicalised to pg_dump order (INSERT, DELETE,
UPDATE, TRUNCATE). UPDATE OF column sets stay distinct from UPDATE.
WHEN clauses are compared after an independently verified pg_dump
pretty=false deparse of AND/OR, IS DISTINCT FROM, and simple equality.
IN → ANY(ARRAY[...::text]) applies only to the independently verified
text-typed expression on cases_revoke_case_access / public.cases /
NEW.status IN ('CLOSED','CANCELLED'). Unverified column types and
unknown WHEN expressions are not rewritten.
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
CREATE_TRIGGER_HEAD_RE = re.compile(
    r"CREATE\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?TRIGGER\s+"
    r"(?P<trigger>(?:\"[^\"]+\"|[A-Za-z_][A-Za-z0-9_]*))\s+"
    r"(?P<timing>BEFORE|AFTER|INSTEAD\s+OF)\s+",
    re.IGNORECASE,
)
DYNAMIC_EXECUTE_RE = re.compile(r"\bEXECUTE\b", re.IGNORECASE)
DYNAMIC_DO_BLOCK_RE = re.compile(
    r"\bDO(?:\s+LANGUAGE\s+[A-Za-z_][\w.]*)?\s+\$",
    re.IGNORECASE,
)
ANONYMOUS_DO_TAIL_RE = re.compile(
    r"\bDO(?:\s+LANGUAGE\s+[A-Za-z_][\w.]*)?\s*$",
    re.IGNORECASE,
)
ON_CONFLICT_DO_RE = re.compile(
    r"\bON\s+CONFLICT(?:\s*\((?:[^()]|\([^()]*\))*\))?\s+DO\s+(?:NOTHING|UPDATE)\b",
    re.IGNORECASE | re.DOTALL,
)
IDENT_UNQUOTE = re.compile(r'^"(.*)"$')
IDENT_TOKEN_RE = re.compile(
    r"^(?:\"[^\"]+\"|[A-Za-z_][A-Za-z0-9_]*)(?:\s*\.\s*(?:\"[^\"]+\"|[A-Za-z_][A-Za-z0-9_]*))?",
)


def unquote_ident(value: str) -> str:
    value = value.strip()
    match = IDENT_UNQUOTE.fullmatch(value)
    if match:
        return match.group(1).replace('""', '"').lower()
    return value.lower()


def canonical_ident(token: str) -> str:
    raw = token.strip()
    match = IDENT_UNQUOTE.fullmatch(raw)
    if match:
        inner = match.group(1).replace('""', '"')
        if inner == inner.lower() and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", inner):
            return inner
        return '"' + inner.replace('"', '""') + '"'
    return raw.lower()


def relation_name(raw: str) -> str:
    parts = [unquote_ident(part) for part in re.split(r"\s*\.\s*", raw)]
    return ".".join(parts)


def canonical_relation_name(raw: str) -> str:
    parts = [canonical_ident(part) for part in re.split(r"\s*\.\s*", raw.strip()) if part.strip()]
    return ".".join(parts)


def catalog_id(name: str) -> str:
    return hashlib.sha256(name.encode("utf-8")).hexdigest()[:16]


def fragment_sha256(text: str | None) -> str:
    return hashlib.sha256((text or "").encode("utf-8")).hexdigest()[:16]


def qualify_relation(name: str) -> str:
    relation = canonical_relation_name(name)
    if not relation or "." in relation:
        return relation
    return f"public.{relation}"


def event_set(events: str) -> list[str]:
    return sorted(part.strip() for part in (events or "").split(" or ") if part.strip())


def _event_rank(event: str) -> tuple[int, str]:
    # pg_get_triggerdef / pg_dump emit INSERT, DELETE, UPDATE, TRUNCATE.
    if event == "insert":
        return (0, event)
    if event == "delete":
        return (1, event)
    if event == "update" or event.startswith("update of "):
        return (2, event)
    if event == "truncate":
        return (3, event)
    return (9, event)


def canonical_trigger_events(events: list[str]) -> str:
    return " or ".join(sorted(events, key=_event_rank))


def _when_tokens(text: str) -> list[str]:
    tokens: list[str] = []
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if ch.isspace():
            i += 1
            continue
        if ch == "'" :
            j = skip_quoted(text, i, "'")
            tokens.append(text[i:j])
            i = j
            continue
        if ch == '"' :
            j = skip_quoted(text, i, '"')
            tokens.append(text[i:j])
            i = j
            continue
        if text.startswith("::", i):
            tokens.append("::")
            i += 2
            continue
        if ch.isalnum() or ch == "_" or ch == ".":
            j = i + 1
            while j < n and (text[j].isalnum() or text[j] in "._"):
                j += 1
            tokens.append(text[i:j])
            i = j
            continue
        tokens.append(ch)
        i += 1
    return tokens


class _WhenParseError(Exception):
    pass


def _parse_when_tokens(tokens: list[str]):
    i = 0

    def peek() -> str | None:
        return tokens[i] if i < len(tokens) else None

    def take(expected: str | None = None) -> str:
        nonlocal i
        if i >= len(tokens):
            raise _WhenParseError("eof")
        token = tokens[i]
        if expected is not None and token != expected:
            raise _WhenParseError("token")
        i += 1
        return token

    def parse_operand() -> dict[str, object]:
        token = peek()
        if token is None:
            raise _WhenParseError("operand")
        if token in ("true", "false"):
            take()
            return {"kind": "bool", "value": token}
        if token.startswith("'"):
            take()
            return {"kind": "string", "value": token}
        if token.startswith("new.") or token.startswith("old."):
            take()
            return {"kind": "ref", "value": token}
        raise _WhenParseError("operand")

    def parse_primary() -> dict[str, object]:
        if peek() == "(":
            take("(")
            node = parse_or()
            take(")")
            return node
        left = parse_operand()
        if peek() == "is" and i + 2 < len(tokens) and tokens[i + 1] == "distinct" and tokens[i + 2] == "from":
            take("is")
            take("distinct")
            take("from")
            right = parse_operand()
            return {"kind": "distinct", "left": left, "right": right}
        if peek() == "in":
            take("in")
            take("(")
            values = [parse_operand()]
            while peek() == ",":
                take(",")
                values.append(parse_operand())
            take(")")
            if any(item["kind"] != "string" for item in values):
                raise _WhenParseError("in-list")
            return {"kind": "in", "left": left, "values": values}
        if peek() == "=":
            take("=")
            if peek() == "any":
                take("any")
                take("(")
                if peek() != "array":
                    raise _WhenParseError("any")
                take("array")
                take("[")
                values = []
                while True:
                    item = parse_operand()
                    if item["kind"] != "string":
                        raise _WhenParseError("array")
                    if peek() == "::":
                        take("::")
                        typ = take()
                        if typ != "text":
                            raise _WhenParseError("cast")
                    values.append(item)
                    if peek() == ",":
                        take(",")
                        continue
                    break
                take("]")
                take(")")
                return {"kind": "in", "left": left, "values": values}
            right = parse_operand()
            return {"kind": "eq", "left": left, "right": right}
        return left

    def parse_and() -> dict[str, object]:
        nodes = [parse_primary()]
        while peek() == "and":
            take("and")
            nodes.append(parse_primary())
        if len(nodes) == 1:
            return nodes[0]
        return {"kind": "and", "items": nodes}

    def parse_or() -> dict[str, object]:
        nodes = [parse_and()]
        while peek() == "or":
            take("or")
            nodes.append(parse_and())
        if len(nodes) == 1:
            return nodes[0]
        return {"kind": "or", "items": nodes}

    tree = parse_or()
    if i != len(tokens):
        raise _WhenParseError("trailing")
    return tree


# Independently verified with pg_get_triggerdef(oid, false) on public.cases.status
# (text). Do not extend ::text to other columns, tables, or IN lists.
_VERIFIED_TEXT_IN_TRIGGER = "cases_revoke_case_access"
_VERIFIED_TEXT_IN_TABLE = "public.cases"
_VERIFIED_TEXT_IN_LEFT = "new.status"
_VERIFIED_TEXT_IN_VALUES = ("'CLOSED'", "'CANCELLED'")


def _is_verified_text_in(
    node: dict[str, object], *, trigger: str, table: str
) -> bool:
    if trigger != _VERIFIED_TEXT_IN_TRIGGER:
        return False
    if qualify_relation(table) != _VERIFIED_TEXT_IN_TABLE:
        return False
    left = node.get("left")
    if not isinstance(left, dict) or left.get("kind") != "ref":
        return False
    if left.get("value") != _VERIFIED_TEXT_IN_LEFT:
        return False
    values = node.get("values")
    if not isinstance(values, list):
        return False
    got = tuple(
        item.get("value") if isinstance(item, dict) else None for item in values
    )
    return got == _VERIFIED_TEXT_IN_VALUES


def _emit_when_operand(node: dict[str, object]) -> str:
    kind = node["kind"]
    if kind in ("bool", "string", "ref"):
        return str(node["value"])
    raise _WhenParseError("emit-operand")


def _emit_when_node(
    node: dict[str, object], *, trigger: str = "", table: str = ""
) -> str:
    kind = node["kind"]
    if kind in ("bool", "string", "ref"):
        return _emit_when_operand(node)
    if kind == "distinct":
        return f"{_emit_when_operand(node['left'])} is distinct from {_emit_when_operand(node['right'])}"
    if kind == "eq":
        return f"{_emit_when_operand(node['left'])} = {_emit_when_operand(node['right'])}"
    if kind == "in":
        if not _is_verified_text_in(node, trigger=trigger, table=table):
            raise _WhenParseError("unverified-in-type")
        values = node["values"]
        inner = ", ".join(f"{item['value']}::text" for item in values)
        return f"{_emit_when_operand(node['left'])} = any (array[{inner}])"
    if kind in ("and", "or"):
        joiner = f" {kind} "
        parts = [
            f"({_emit_when_node(item, trigger=trigger, table=table)})"
            for item in node["items"]
        ]
        return f"({joiner.join(parts)})"
    raise _WhenParseError("emit")


def canonicalize_when_clause(
    when_clause: str, *, trigger: str = "", table: str = ""
) -> str:
    """Map overlay WHEN SQL to pg_dump pretty=false form when independently verified.

    Restricted to AND/OR, IS DISTINCT FROM, simple equality, and the one
    independently verified text-typed IN list on cases_revoke_case_access.
    Unknown expressions and unverified column types are left unchanged
    (fail closed).
    """
    if not when_clause:
        return when_clause
    normalized = normalize_sql_fragment(when_clause)
    try:
        tokens = _when_tokens(normalized)
        tree = _parse_when_tokens(tokens)
        emitted = _emit_when_node(tree, trigger=trigger, table=table)
        return f"({emitted})"
    except (_WhenParseError, IndexError, KeyError, TypeError):
        return normalized


def trigger_record(item: dict[str, str]) -> dict[str, str]:
    return {
        "id": item["id"],
        "trigger": item["trigger"],
        "timing": item["timing"],
        "events": item["events"],
        "table": item["table"],
        "scope": item["scope"],
        "function": item["function"],
        "args_sha256": fragment_sha256(item.get("args")),
        "when_sha256": fragment_sha256(item.get("when")),
    }


def classify_dump_trigger(dump: dict[str, str], overlay_records: list[dict[str, str]]) -> dict[str, object]:
    """Compare one parsed dump trigger to overlay records. Never returns SQL text."""
    dump_id = dump["id"]
    overlay_by_id = {item["id"]: item for item in overlay_records}
    if dump_id in overlay_by_id:
        return {
            "category": "exact_match",
            "dump_id": dump_id,
            "overlay_id": dump_id,
            "format_fields": [],
            "unverified_fields": [],
            "genuine_fields": [],
        }
    name_hits = [item for item in overlay_records if item["trigger"] == dump["trigger"]]
    if not name_hits:
        return {
            "category": "dump_only",
            "dump_id": dump_id,
            "overlay_id": None,
            "dump_trigger": dump["trigger"],
            "dump_table": dump["table"],
            "dump_function": dump["function"],
            "format_fields": [],
            "unverified_fields": [],
            "genuine_fields": [],
        }

    def field_diff(overlay: dict[str, str]) -> tuple[list[str], list[str], list[str], int]:
        format_fields: list[str] = []
        unverified_fields: list[str] = []
        genuine_fields: list[str] = []
        if dump["timing"] != overlay["timing"]:
            genuine_fields.append("timing")
        if dump["scope"] != overlay["scope"]:
            genuine_fields.append("scope")
        if dump.get("args", "") != overlay.get("args", ""):
            genuine_fields.append("args")
        dump_events = event_set(dump["events"])
        overlay_events = event_set(overlay["events"])
        if dump_events != overlay_events:
            genuine_fields.append("events")
        elif dump["events"] != overlay["events"]:
            format_fields.append("event_order")
        if qualify_relation(dump["table"]) == qualify_relation(overlay["table"]):
            if dump["table"] != overlay["table"]:
                format_fields.append("table_schema_qualification")
        else:
            genuine_fields.append("table")
        if qualify_relation(dump["function"]) == qualify_relation(overlay["function"]):
            if dump["function"] != overlay["function"]:
                format_fields.append("function_schema_qualification")
        else:
            genuine_fields.append("function")
        if fragment_sha256(dump.get("when")) != fragment_sha256(overlay.get("when")):
            unverified_fields.append("when_expression")
        matched = 8 - len(format_fields) - len(unverified_fields) - len(genuine_fields)
        return format_fields, unverified_fields, genuine_fields, matched

    scored = []
    for overlay in name_hits:
        format_fields, unverified_fields, genuine_fields, matched = field_diff(overlay)
        scored.append((matched, overlay, format_fields, unverified_fields, genuine_fields))
    scored.sort(key=lambda row: (-row[0], row[1]["id"]))
    best_matched, overlay, format_fields, unverified_fields, genuine_fields = scored[0]
    tied = [row for row in scored if row[0] == best_matched and row[1]["id"] != overlay["id"]]
    if tied and genuine_fields:
        return {
            "category": "ambiguous_overlay_candidates",
            "dump_id": dump_id,
            "overlay_id": overlay["id"],
            "overlay_candidate_ids": [overlay["id"], *[row[1]["id"] for row in tied]],
            "format_fields": format_fields,
            "unverified_fields": unverified_fields,
            "genuine_fields": genuine_fields,
        }
    if genuine_fields:
        category = "genuine_field_mismatch"
    elif unverified_fields and format_fields:
        category = "mixed_unverified"
    elif unverified_fields:
        category = "when_expression_unverified"
    elif format_fields:
        if format_fields == ["event_order"]:
            category = "format_event_order"
        elif set(format_fields) <= {"table_schema_qualification", "function_schema_qualification"}:
            category = "format_schema_qualification"
        else:
            category = "format_pg_dump"
    else:
        category = "exact_match"
    return {
        "category": category,
        "dump_id": dump_id,
        "overlay_id": overlay["id"],
        "dump_trigger": dump["trigger"],
        "dump_table": dump["table"],
        "dump_function": dump["function"],
        "format_fields": format_fields,
        "unverified_fields": unverified_fields,
        "genuine_fields": genuine_fields,
        "dump_when_sha256": fragment_sha256(dump.get("when")),
        "overlay_when_sha256": fragment_sha256(overlay.get("when")),
        "dump_args_sha256": fragment_sha256(dump.get("args")),
        "overlay_args_sha256": fragment_sha256(overlay.get("args")),
    }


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


def skip_quoted(text: str, start: int, quote: str) -> int:
    j = start + 1
    n = len(text)
    while j < n:
        if text[j] == quote and j + 1 < n and text[j + 1] == quote:
            j += 2
            continue
        if text[j] == quote:
            return j + 1
        j += 1
    return n


def take_paren_list(text: str, start: int) -> tuple[str, int] | None:
    i = start
    n = len(text)
    while i < n and text[i].isspace():
        i += 1
    if i >= n or text[i] != "(":
        return None
    depth = 0
    j = i
    while j < n:
        ch = text[j]
        if ch == "$":
            dollar = skip_dollar_quote(text, j)
            if dollar is not None:
                j = dollar
                continue
        if ch in ("'", '"'):
            j = skip_quoted(text, j, ch)
            continue
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
            if depth == 0:
                return text[i : j + 1], j + 1
        j += 1
    return None


def normalize_sql_fragment(text: str) -> str:
    """Fold unquoted SQL; preserve case and whitespace inside strings and quoted idents."""
    out: list[str] = []
    i = 0
    n = len(text)
    while i < n:
        dollar = skip_dollar_quote(text, i)
        if dollar is not None:
            out.append(text[i:dollar])
            i = dollar
            continue
        ch = text[i]
        if ch == "'":
            j = skip_quoted(text, i, "'")
            out.append(text[i:j])
            i = j
            continue
        if ch == '"':
            j = skip_quoted(text, i, '"')
            out.append(canonical_ident(text[i:j]))
            i = j
            continue
        if i + 1 < n and text[i : i + 2] == "--":
            nl = text.find("\n", i)
            i = n if nl == -1 else nl + 1
            if out and out[-1] != " ":
                out.append(" ")
            continue
        if i + 1 < n and text[i : i + 2] == "/*":
            close = text.find("*/", i + 2)
            i = n if close == -1 else close + 2
            if out and out[-1] != " ":
                out.append(" ")
            continue
        if ch.isspace():
            if out and out[-1] != " ":
                out.append(" ")
            i += 1
            continue
        if ch.isalpha() or ch == "_":
            j = i + 1
            while j < n and (text[j].isalnum() or text[j] == "_"):
                j += 1
            out.append(text[i:j].lower())
            i = j
            continue
        out.append(ch)
        i += 1
    return "".join(out).strip()


def normalize_args(raw: str | None) -> str:
    if not raw:
        return "()"
    inner = raw.strip()
    if inner.startswith("(") and inner.endswith(")"):
        inner = inner[1:-1]
    return f"({normalize_sql_fragment(inner)})"


def function_signature(name: str, args: str | None) -> str:
    return f"{canonical_relation_name(name)}{normalize_args(args)}"


def strip_on_conflict_do(sql: str) -> str:
    return ON_CONFLICT_DO_RE.sub(" ", sql)


def sql_opens_anonymous_do(sql: str) -> bool:
    stripped = strip_on_conflict_do(sql).rstrip()
    return bool(ANONYMOUS_DO_TAIL_RE.search(stripped))


def quoted_do_body(content: str) -> bool:
    return bool(DYNAMIC_DO_BLOCK_RE.search(content))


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


def _skip_ws_and_comments(text: str, i: int) -> int:
    n = len(text)
    while i < n:
        while i < n and text[i].isspace():
            i += 1
        if i + 1 < n and text[i : i + 2] == "--":
            nl = text.find("\n", i)
            i = n if nl == -1 else nl + 1
            continue
        if i + 1 < n and text[i : i + 2] == "/*":
            close = text.find("*/", i + 2)
            i = n if close == -1 else close + 2
            continue
        break
    return i


def _take_ident(text: str, i: int) -> tuple[str, int] | None:
    i = _skip_ws_and_comments(text, i)
    match = IDENT_TOKEN_RE.match(text[i:])
    if not match:
        return None
    return match.group(0), i + match.end()


def _match_keyword(text: str, i: int, keyword: str) -> int | None:
    i = _skip_ws_and_comments(text, i)
    if text[i : i + len(keyword)].lower() == keyword.lower() and (
        i + len(keyword) == len(text) or not (text[i + len(keyword)].isalnum() or text[i + len(keyword)] == "_")
    ):
        return i + len(keyword)
    return None


def _take_trigger_event(statement: str, i: int) -> tuple[str, int] | None:
    for name in ("INSERT", "DELETE", "TRUNCATE", "UPDATE"):
        nxt = _match_keyword(statement, i, name)
        if nxt is None:
            continue
        if name != "UPDATE":
            return name.lower(), nxt
        of_kw = _match_keyword(statement, nxt, "OF")
        if of_kw is None:
            return "update", nxt
        cols: list[str] = []
        j = of_kw
        while True:
            ident = _take_ident(statement, j)
            if ident is None:
                return None
            cols.append(canonical_relation_name(ident[0]))
            j = _skip_ws_and_comments(statement, ident[1])
            if j < len(statement) and statement[j] == ",":
                j += 1
                continue
            break
        if not cols:
            return None
        return "update of " + ",".join(sorted(cols)), j
    return None


def parse_create_trigger(statement: str) -> dict[str, str] | None:
    match = CREATE_TRIGGER_HEAD_RE.search(statement)
    if not match:
        return None
    if re.search(r"CREATE\s+(?:OR\s+REPLACE\s+)?CONSTRAINT\s+TRIGGER\b", statement, re.I):
        return None
    trigger = canonical_relation_name(match.group("trigger"))
    timing = re.sub(r"\s+", " ", match.group("timing")).strip().lower()
    i = match.end()
    events: list[str] = []
    while True:
        parsed_event = _take_trigger_event(statement, i)
        if parsed_event is None:
            return None
        raw_event, i = parsed_event
        events.append(raw_event)
        nxt = _match_keyword(statement, i, "OR")
        if nxt is not None:
            i = nxt
            continue
        break
    on = _match_keyword(statement, i, "ON")
    if on is None:
        return None
    table_tok = _take_ident(statement, on)
    if table_tok is None:
        return None
    table = canonical_relation_name(table_tok[0])
    i = table_tok[1]
    # Constraint, deferrable, transition-table, and FROM-referenced definitions
    # are not independently verified. Do not skip them into a partial identity.
    if (
        _match_keyword(statement, i, "FROM")
        or _match_keyword(statement, i, "NOT DEFERRABLE")
        or _match_keyword(statement, i, "DEFERRABLE")
        or _match_keyword(statement, i, "INITIALLY")
        or _match_keyword(statement, i, "REFERENCING")
    ):
        return None
    scope = "statement"
    for_kw = _match_keyword(statement, i, "FOR")
    if for_kw is not None:
        each = _match_keyword(statement, for_kw, "EACH")
        rest = each if each is not None else for_kw
        row = _match_keyword(statement, rest, "ROW")
        stmt = _match_keyword(statement, rest, "STATEMENT")
        if row is not None:
            scope = "row"
            i = row
        elif stmt is not None:
            scope = "statement"
            i = stmt
        else:
            return None
    when_clause = ""
    when_kw = _match_keyword(statement, i, "WHEN")
    if when_kw is not None:
        taken = take_paren_list(statement, when_kw)
        if taken is None:
            return None
        when_clause = canonicalize_when_clause(
            taken[0], trigger=trigger, table=table
        )
        i = taken[1]
    execute = _match_keyword(statement, i, "EXECUTE")
    if execute is None:
        return None
    fn_kw = _match_keyword(statement, execute, "FUNCTION") or _match_keyword(statement, execute, "PROCEDURE")
    if fn_kw is None:
        return None
    fn_tok = _take_ident(statement, fn_kw)
    if fn_tok is None:
        return None
    function = canonical_relation_name(fn_tok[0])
    args_taken = take_paren_list(statement, fn_tok[1])
    if args_taken is None:
        return None
    args = normalize_args(args_taken[0])
    events_clause = canonical_trigger_events(events)
    identity = "|".join(
        [trigger, timing, events_clause, table, scope, function, args, when_clause]
    )
    return {
        "trigger": trigger,
        "timing": timing,
        "events": events_clause,
        "table": table,
        "scope": scope,
        "function": function,
        "args": args,
        "when": when_clause,
        "identity": identity,
        "id": catalog_id(identity),
        "signature": function_signature(function, args),
    }


CREATE_TRIGGER_START_RE = re.compile(
    r"CREATE\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?TRIGGER\b",
    re.IGNORECASE,
)
CREATE_EVENT_TRIGGER_START_RE = re.compile(
    r"CREATE\s+(?:OR\s+REPLACE\s+)?EVENT\s+TRIGGER\b",
    re.IGNORECASE,
)
CREATE_EVENT_TRIGGER_HEAD_RE = re.compile(
    r"CREATE\s+(?:OR\s+REPLACE\s+)?EVENT\s+TRIGGER\s+"
    r"(?P<trigger>(?:\"[^\"]+\"|[A-Za-z_][A-Za-z0-9_]*))\s+"
    r"ON\s+(?P<event>[A-Za-z_][A-Za-z0-9_]*)",
    re.IGNORECASE,
)


def extract_statements_for(text: str, start_re: re.Pattern[str]) -> list[str]:
    statements: list[str] = []
    n = len(text)
    for match in start_re.finditer(text):
        i = match.start()
        j = i
        while j < n:
            dollar = skip_dollar_quote(text, j)
            if dollar is not None:
                j = dollar
                continue
            ch = text[j]
            if ch in ("'", '"'):
                j = skip_quoted(text, j, ch)
                continue
            if j + 1 < n and text[j : j + 2] == "--":
                nl = text.find("\n", j)
                j = n if nl == -1 else nl + 1
                continue
            if j + 1 < n and text[j : j + 2] == "/*":
                close = text.find("*/", j + 2)
                j = n if close == -1 else close + 2
                continue
            if ch == ";":
                statements.append(text[i : j + 1])
                break
            j += 1
        else:
            statements.append(text[i:])
    return statements


def extract_create_trigger_statements(text: str) -> list[str]:
    return extract_statements_for(text, CREATE_TRIGGER_START_RE)


def parse_create_event_trigger(statement: str) -> dict[str, str] | None:
    match = CREATE_EVENT_TRIGGER_HEAD_RE.search(statement)
    if not match:
        return None
    trigger = canonical_relation_name(match.group("trigger"))
    event = match.group("event").lower()
    i = match.end()
    when_clause = ""
    when_kw = _match_keyword(statement, i, "WHEN")
    if when_kw is not None:
        taken = take_paren_list(statement, when_kw)
        if taken is None:
            return None
        when_clause = normalize_sql_fragment(taken[0])
        i = taken[1]
    execute = _match_keyword(statement, i, "EXECUTE")
    if execute is None:
        return None
    fn_kw = _match_keyword(statement, execute, "FUNCTION") or _match_keyword(statement, execute, "PROCEDURE")
    if fn_kw is None:
        return None
    fn_tok = _take_ident(statement, fn_kw)
    if fn_tok is None:
        return None
    function = canonical_relation_name(fn_tok[0])
    args_taken = take_paren_list(statement, fn_tok[1])
    if args_taken is None:
        return None
    args = normalize_args(args_taken[0])
    identity = "|".join(["event_trigger", trigger, event, function, args, when_clause])
    return {
        "kind": "event_trigger",
        "trigger": trigger,
        "event": event,
        "function": function,
        "args": args,
        "when": when_clause,
        "identity": identity,
        "id": catalog_id(identity),
    }


def parse_triggers(text: str) -> tuple[list[dict[str, str]], int]:
    parsed: list[dict[str, str]] = []
    ambiguous = 0
    for statement in extract_create_trigger_statements(text):
        item = parse_create_trigger(statement)
        if item is None:
            ambiguous += 1
            continue
        parsed.append(item)
    return parsed, ambiguous


def parse_event_triggers(text: str) -> tuple[list[dict[str, str]], int]:
    parsed: list[dict[str, str]] = []
    ambiguous = 0
    for statement in extract_statements_for(text, CREATE_EVENT_TRIGGER_START_RE):
        item = parse_create_event_trigger(statement)
        if item is None:
            ambiguous += 1
            continue
        parsed.append(item)
    return parsed, ambiguous


def function_body_hashes(text: str) -> dict[str, str]:
    hashes: dict[str, str] = {}
    for match in CREATE_FUNCTION_RE.finditer(text):
        args_taken = take_paren_list(text, match.end())
        if args_taken is None:
            continue
        signature = function_signature(match.group("name"), args_taken[0])
        rest = text[args_taken[1] :]
        dollar = rest.find("$")
        if dollar == -1:
            continue
        abs_dollar = args_taken[1] + dollar
        end = skip_dollar_quote(text, abs_dollar)
        if end is None:
            continue
        body = text[abs_dollar:end]
        hashes[signature] = hashlib.sha256(body.encode("utf-8", errors="replace")).hexdigest()
    return hashes


def plpgsql_execute_functions_from_text(text: str) -> set[str]:
    names: set[str] = set()
    for match in CREATE_FUNCTION_RE.finditer(text):
        args_taken = take_paren_list(text, match.end())
        if args_taken is None:
            continue
        signature = function_signature(match.group("name"), args_taken[0])
        rest = text[args_taken[1] :]
        dollar = rest.find("$")
        if dollar == -1:
            continue
        abs_dollar = args_taken[1] + dollar
        end = skip_dollar_quote(text, abs_dollar)
        if end is None:
            continue
        body = text[abs_dollar:end]
        for ematch in DYNAMIC_EXECUTE_RE.finditer(body):
            if execute_kind(body, ematch) == "dynamic_execute":
                names.add(signature)
                break
    return names


def catalog_has_anonymous_do(text: str) -> bool:
    return bool(DYNAMIC_DO_BLOCK_RE.search(strip_on_conflict_do(text)))


def load_overlay_catalog(repo_root: Path) -> dict[str, object]:
    trigger_functions: set[str] = set()
    trigger_identities: dict[str, str] = {}
    trigger_records: dict[str, dict[str, str]] = {}
    event_trigger_identities: dict[str, str] = {}
    plpgsql_functions: set[str] = set()
    body_hashes: dict[str, str] = {}
    anonymous_do_files: list[str] = []
    ambiguous_trigger_files: list[str] = []
    for path in overlay_sql_files(repo_root):
        text = path.read_text(encoding="utf-8")
        rel = str(path.relative_to(repo_root))
        parsed, ambiguous = parse_triggers(text)
        events, event_ambiguous = parse_event_triggers(text)
        if ambiguous or event_ambiguous:
            ambiguous_trigger_files.append(rel)
        for item in parsed:
            trigger_functions.add(item["function"])
            trigger_identities[item["id"]] = item["identity"]
            trigger_records[item["id"]] = item
        for item in events:
            event_trigger_identities[item["id"]] = item["identity"]
        if catalog_has_anonymous_do(text):
            anonymous_do_files.append(rel)
        body_hashes.update(function_body_hashes(text))
        plpgsql_functions.update(plpgsql_execute_functions_from_text(text))
    return {
        "trigger_functions": sorted(trigger_functions),
        "trigger_ids": trigger_identities,
        "trigger_records": list(trigger_records.values()),
        "event_trigger_ids": event_trigger_identities,
        "plpgsql_execute_functions": sorted(plpgsql_functions),
        "function_body_hashes": body_hashes,
        "anonymous_do_files": anonymous_do_files,
        "ambiguous_trigger_files": ambiguous_trigger_files,
        "overlay_fixture": str(OVERLAY_FIXTURE_REL),
        "overlay_version": OVERLAY_VERSION,
    }

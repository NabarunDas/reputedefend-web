#!/usr/bin/env python3
"""Overlay-approved source catalog for Step 22B SQL inspection.

Compares dump findings against the 42-row Production overlay migrations and
the published country-match fixture. This is not a blanket allowlist:
unrecognised EXECUTE/DO remains BLOCKED. Dump SQL is never printed.

Trigger matching uses the complete definition (schema, table, timing, events,
scope, function, arguments). Function-name matching alone is not sufficient.
Overloaded functions are keyed by exact signature.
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
    while True:
        from_kw = _match_keyword(statement, i, "FROM")
        if from_kw is None:
            break
        ref = _take_ident(statement, from_kw)
        if ref is None:
            return None
        i = ref[1]
        break
    for keyword in ("NOT DEFERRABLE", "DEFERRABLE", "INITIALLY IMMEDIATE", "INITIALLY DEFERRED"):
        nxt = _match_keyword(statement, i, keyword)
        if nxt is not None:
            i = nxt
    referencing = _match_keyword(statement, i, "REFERENCING")
    if referencing is not None:
        i = referencing
        while True:
            old_or_new = _match_keyword(statement, i, "OLD") or _match_keyword(statement, i, "NEW")
            if old_or_new is None:
                break
            table_kw = _match_keyword(statement, old_or_new, "TABLE")
            if table_kw is None:
                return None
            as_kw = _match_keyword(statement, table_kw, "AS")
            ident = _take_ident(statement, as_kw if as_kw is not None else table_kw)
            if ident is None:
                return None
            i = ident[1]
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
    identity = "|".join(
        [trigger, timing, " or ".join(events), table, scope, function, args, when_clause]
    )
    return {
        "trigger": trigger,
        "timing": timing,
        "events": " or ".join(events),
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
        for item in events:
            event_trigger_identities[item["id"]] = item["identity"]
        if catalog_has_anonymous_do(text):
            anonymous_do_files.append(rel)
        body_hashes.update(function_body_hashes(text))
        plpgsql_functions.update(plpgsql_execute_functions_from_text(text))
    return {
        "trigger_functions": sorted(trigger_functions),
        "trigger_ids": trigger_identities,
        "event_trigger_ids": event_trigger_identities,
        "plpgsql_execute_functions": sorted(plpgsql_functions),
        "function_body_hashes": body_hashes,
        "anonymous_do_files": anonymous_do_files,
        "ambiguous_trigger_files": ambiguous_trigger_files,
        "overlay_fixture": str(OVERLAY_FIXTURE_REL),
        "overlay_version": OVERLAY_VERSION,
    }

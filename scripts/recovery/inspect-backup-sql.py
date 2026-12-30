#!/usr/bin/env python3
"""Private Production backup SQL inspection for Step 22B preflight.

Findings are file, line, category, id and certainty only.
Matched text is never printed.
Regex absence is not a PASS: uncertain constructs are REVIEW_REQUIRED
and fail closed as BLOCKED.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from overlay_sql_catalog import (  # noqa: E402
    CREATE_FUNCTION_RE,
    DYNAMIC_DO_BLOCK_RE,
    DYNAMIC_EXECUTE_RE,
    catalog_id,
    execute_kind,
    function_signature,
    load_overlay_catalog,
    parse_create_event_trigger,
    parse_create_trigger,
    quoted_do_body,
    relation_name,
    skip_dollar_quote,
    sql_opens_anonymous_do,
    take_paren_list,
    unquote_ident,
)

REQUIRED_FILES = (
    "roles.sql",
    "schema.sql",
    "data.sql",
    "history_schema.sql",
    "history_data.sql",
)

DDL_FILES = frozenset({"roles.sql", "schema.sql", "history_schema.sql"})

ALLOWED_EXTENSIONS = frozenset(
    {
        "plpgsql",
        "uuid-ossp",
        "pgcrypto",
        "pg_stat_statements",
        "pg_graphql",
        "pg_trgm",
        "btree_gin",
        "btree_gist",
        "citext",
        "pgjwt",
        "pgsodium",
        "supabase_vault",
        "pg_jsonschema",
        "hypopg",
        "index_advisor",
        "unaccent",
        "fuzzystrmatch",
        "intarray",
        "ltree",
        "hstore",
        "tablefunc",
        "moddatetime",
        "pg_prewarm",
        "pg_visibility",
        "amcheck",
        "pageinspect",
        "pgrowlocks",
        "pg_stat_monitor",
    }
)

BLOCKED_EXTENSIONS = frozenset(
    {
        "pg_cron",
        "pg_net",
        "http",
        "dblink",
        "postgres_fdw",
        "file_fdw",
        "mysql_fdw",
        "tds_fdw",
        "oracle_fdw",
        "plpython3u",
        "plpythonu",
        "plperlu",
        "pltclu",
        "wrappers",
    }
)

DANGEROUS_COPY_RELATIONS = frozenset(
    {
        "cron.job",
        "cron.job_run_details",
        "net.http_request_queue",
        "net._http_response",
        "supabase_functions.hooks",
        "vault.secrets",
        "vault.decrypted_secrets",
    }
)

ALLOWED_PSQL_META = frozenset({"restrict", "unrestrict"})
BLOCKED_PSQL_META = frozenset(
    {"connect", "c", "copy", "gexec", "gx", "shell", "!", "watch", "out", "o", "edit", "set", "gset", "crosstabview"}
)

OUTBOUND_NEEDLES = (
    ("scheduled_jobs", "pg_cron", "pg_cron"),
    ("scheduled_jobs", "cron_schedule", "cron.schedule"),
    ("scheduled_jobs", "cron_unschedule", "cron.unschedule"),
    ("scheduled_jobs", "cron_alter_job", "cron.alter_job"),
    ("scheduled_jobs", "cron_job_relation", "cron.job"),
    ("outbound_http", "pg_net", "pg_net"),
    ("outbound_http", "net_http", "net.http"),
    ("outbound_http", "extensions_http", "extensions.http"),
    ("outbound_http", "http_post", "http_post"),
    ("outbound_http", "http_get", "http_get"),
    ("outbound_http", "http_request", "http_request"),
    ("outbound_http", "dblink", "dblink"),
    ("outbound_http", "postgres_fdw", "postgres_fdw"),
    ("outbound_http", "supabase_functions_hooks", "supabase_functions.hooks"),
)

SECRET_PATTERNS: tuple[tuple[str, str], ...] = (
    ("stripe_key", r"\b(?:sk|rk|pk)_(?:test|live)_[A-Za-z0-9]{16,}\b"),
    ("stripe_webhook", r"\bwhsec_[A-Za-z0-9]{16,}\b"),
    ("resend_key", r"\bre_[A-Za-z0-9_-]{16,}\b"),
    ("google_oauth_client_secret", r"\bGOCSPX-[A-Za-z0-9_-]{10,}\b"),
    ("aws_access_key_id", r"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b"),
    ("jwt", r"\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b"),
    ("supabase_api_key", r"\bsb_(?:publishable|secret)_[A-Za-z0-9_-]{16,}\b"),
    ("github_token", r"\bgh[pousr]_[A-Za-z0-9]{30,}\b"),
    ("private_key_block", r"-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----"),
    ("postgres_url_password", r"\bpostgres(?:ql)?://[^\s:@/]+:[^\s@/]+@"),
    ("basic_auth_url", r"\bhttps://[^\s:@/]+:[^\s@/]+@"),
)

LOG_MIN_GRANT = re.compile(
    r'^GRANT\s+SET\s+ON\s+PARAMETER\s+"log_min_messages"\s+TO\s+[^;\r\n]+;\s*$',
    re.IGNORECASE,
)
COPY_HEAD_RE = re.compile(
    r"COPY\s+(?P<name>(?:\"[^\"]+\"|[A-Za-z_][A-Za-z0-9_]*)(?:\s*\.\s*(?:\"[^\"]+\"|[A-Za-z_][A-Za-z0-9_]*))?)",
    re.IGNORECASE,
)
COPY_PROGRAM_RE = re.compile(
    r"COPY\s+.+\s+(?:FROM|TO)\s+PROGRAM\b",
    re.IGNORECASE | re.DOTALL,
)
EXTENSION_RE = re.compile(
    r"CREATE\s+EXTENSION\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:\"([^\"]+)\"|'([^']+)'|([A-Za-z0-9_-]+))",
    re.IGNORECASE,
)
PSQL_META_RE = re.compile(r"^\\([A-Za-z!]+)")
INLINE_PSQL_META_RE = re.compile(r"(?:^|[;\s])\\+([A-Za-z!]+)", re.MULTILINE)


def line_of(text: str, index: int) -> int:
    return text.count("\n", 0, index) + 1


def finding(
    file: str,
    line: int,
    category: str,
    ident: str,
    reviewed: bool,
    certainty: str = "blocked",
) -> dict[str, object]:
    return {
        "file": file,
        "line": line,
        "category": category,
        "id": ident,
        "reviewed": reviewed,
        "certainty": certainty,
    }


def iter_sql_segments(text: str) -> list[tuple[str, int, str]]:
    """Split into (kind, start_index, content) where kind is sql|string|comment."""
    segments: list[tuple[str, int, str]] = []
    i = 0
    n = len(text)
    sql_start = 0
    in_copy = False
    while i < n:
        if in_copy:
            if text.startswith("\\.", i) and (i == 0 or text[i - 1] == "\n"):
                segments.append(("copy_data", sql_start, text[sql_start:i]))
                sql_start = i
                in_copy = False
                i += 2
                continue
            i += 1
            continue
        dollar = skip_dollar_quote(text, i)
        if dollar is not None:
            if i > sql_start:
                segments.append(("sql", sql_start, text[sql_start:i]))
            segments.append(("string", i, text[i:dollar]))
            sql_start = dollar
            i = dollar
            continue
        ch = text[i]
        nxt = text[i + 1] if i + 1 < n else ""
        if ch == "-" and nxt == "-":
            if i > sql_start:
                segments.append(("sql", sql_start, text[sql_start:i]))
            nl = text.find("\n", i)
            end = n if nl == -1 else nl
            segments.append(("comment", i, text[i:end]))
            sql_start = end
            i = end
            continue
        if ch == "/" and nxt == "*":
            if i > sql_start:
                segments.append(("sql", sql_start, text[sql_start:i]))
            close = text.find("*/", i + 2)
            end = n if close == -1 else close + 2
            segments.append(("comment", i, text[i:end]))
            sql_start = end
            i = end
            continue
        if ch == "'":
            if i > sql_start:
                segments.append(("sql", sql_start, text[sql_start:i]))
            j = i + 1
            while j < n:
                if text[j] == "'" and j + 1 < n and text[j + 1] == "'":
                    j += 2
                    continue
                if text[j] == "'":
                    j += 1
                    break
                j += 1
            segments.append(("string", i, text[i:j]))
            sql_start = j
            i = j
            continue
        if ch == '"':
            j = i + 1
            while j < n:
                if text[j] == '"' and j + 1 < n and text[j + 1] == '"':
                    j += 2
                    continue
                if text[j] == '"':
                    j += 1
                    break
                j += 1
            # quoted identifier stays in SQL; skip ahead without splitting
            i = j
            continue
        rest = text[i:]
        copy_match = re.match(r"COPY\b", rest, re.IGNORECASE)
        if copy_match:
            stdin = re.search(r"FROM\s+stdin\s*;", rest, re.IGNORECASE)
            program = re.search(r"(?:FROM|TO)\s+PROGRAM\b", rest, re.IGNORECASE)
            if stdin and (not program or stdin.start() < program.start()):
                end_head = i + stdin.end()
                if end_head > sql_start:
                    segments.append(("sql", sql_start, text[sql_start:end_head]))
                sql_start = end_head
                in_copy = True
                i = end_head
                continue
        i += 1
    if sql_start < n:
        kind = "copy_data" if in_copy else "sql"
        segments.append((kind, sql_start, text[sql_start:]))
    return segments


def normalize_idents(sql: str) -> str:
    def repl(match: re.Match[str]) -> str:
        return unquote_ident(match.group(0))

    out = re.sub(r'"[^"]*"', repl, sql)
    out = re.sub(r"\s*\.\s*", ".", out)
    out = re.sub(r"\s+", " ", out)
    return out.lower()


def reviewed_roles_grant(path: Path) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
    lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    reviewed: list[dict[str, object]] = []
    unreviewed: list[dict[str, object]] = []
    if len(lines) != 15:
        unreviewed.append(finding("roles.sql", 1, "roles_shape", "roles_sql_line_count", False))
        return reviewed, unreviewed
    if not LOG_MIN_GRANT.fullmatch(lines[12].strip()):
        unreviewed.append(finding("roles.sql", 13, "roles_shape", "roles_sql_logging_grant", False))
        return reviewed, unreviewed
    mentions = sum("log_min_messages" in line.lower() for line in lines)
    if mentions != 1:
        unreviewed.append(finding("roles.sql", 13, "roles_shape", "roles_sql_logging_grant_count", False))
        return reviewed, unreviewed
    reviewed.append(finding("roles.sql", 13, "roles_shape", "roles_logging_grant", True, "reviewed"))
    return reviewed, unreviewed


def add_outbound(hits: list[dict[str, object]], file: str, line: int, normalized: str, certainty: str) -> None:
    for category, ident, needle in OUTBOUND_NEEDLES:
        if needle in normalized:
            hits.append(finding(file, line, category, ident, False, certainty))


def note_psql_meta(
    hits_blocked: list[dict[str, object]],
    hits_required: list[dict[str, object]],
    file: str,
    line: int,
    command: str,
) -> None:
    command = command.lower()
    if command in ALLOWED_PSQL_META or command == ".":
        return
    if command in BLOCKED_PSQL_META or command == "!":
        hits_blocked.append(finding(file, line, "psql_meta", f"psql_{command}", False))
    else:
        hits_required.append(
            finding(file, line, "psql_meta", f"psql_{command}", False, "review_required")
        )


def note_copy_findings(
    hits: list[dict[str, object]],
    file: str,
    line: int,
    sql: str,
) -> None:
    copy_match = COPY_HEAD_RE.search(sql)
    if copy_match:
        rel = relation_name(copy_match.group("name"))
        if rel in DANGEROUS_COPY_RELATIONS:
            category = (
                "provider_secrets"
                if rel.startswith("vault.")
                else "scheduled_jobs" if rel.startswith("cron.") else "outbound_http"
            )
            hits.append(finding(file, line, category, f"copy_{rel}", False))
    if COPY_PROGRAM_RE.search(sql):
        hits.append(finding(file, line, "external_execution", "copy_program", False))


def current_function_name(sql_before: str) -> str | None:
    last = None
    for match in CREATE_FUNCTION_RE.finditer(sql_before):
        args_taken = take_paren_list(sql_before, match.end())
        if args_taken is None:
            last = relation_name(match.group("name"))
            continue
        last = function_signature(match.group("name"), args_taken[0])
    return last


def note_dynamic_execution(
    hits: list[dict[str, object]],
    file: str,
    line: int,
    sql: str,
    *,
    kind: str,
    catalog: dict[str, object] | None,
    function_name: str | None,
) -> None:
    plpgsql_functions = set(catalog.get("plpgsql_execute_functions") or []) if catalog else set()
    if kind == "sql" and DYNAMIC_DO_BLOCK_RE.search(sql):
        hits.append(finding(file, line, "dynamic_execution", "dynamic_do", False))
    for match in DYNAMIC_EXECUTE_RE.finditer(sql):
        classified = execute_kind(sql, match)
        if classified is None:
            continue
        if classified == "trigger_execute":
            continue
        if function_name and function_name in plpgsql_functions:
            hits.append(
                finding(
                    file,
                    line,
                    "dynamic_execution",
                    f"source_plpgsql_execute:{catalog_id(function_name)}",
                    False,
                    "review_required",
                )
            )
            continue
        hits.append(finding(file, line, "dynamic_execution", "dynamic_execute", False))


def note_anonymous_do(
    hits: list[dict[str, object]],
    file: str,
    line: int,
    sql_before: str,
    string_content: str,
) -> None:
    if sql_opens_anonymous_do(sql_before) or quoted_do_body(string_content):
        hits.append(finding(file, line, "dynamic_execution", "dynamic_do", False))


def note_triggers(
    hits: list[dict[str, object]],
    file: str,
    line: int,
    statement: str,
    catalog: dict[str, object] | None,
) -> None:
    if re.search(r"\bCREATE\s+(?:OR\s+REPLACE\s+)?EVENT\s+TRIGGER\b", statement, re.I):
        parsed = parse_create_event_trigger(statement)
        event_ids = catalog.get("event_trigger_ids") if catalog else {}
        if parsed is None:
            hits.append(finding(file, line, "trigger_execute", "ambiguous_event_trigger", False))
            return
        digest = parsed["id"]
        if digest in (event_ids or {}):
            hits.append(
                finding(
                    file,
                    line,
                    "trigger_execute",
                    f"event_trigger:{digest}",
                    True,
                    "source_matched",
                )
            )
            return
        hits.append(
            finding(
                file,
                line,
                "trigger_execute",
                f"unmatched_event_trigger:{digest}",
                False,
            )
        )
        return
    if not re.search(r"\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?TRIGGER\b", statement, re.I):
        return
    parsed = parse_create_trigger(statement)
    trigger_ids = catalog.get("trigger_ids") if catalog else {}
    if parsed is None:
        hits.append(finding(file, line, "trigger_execute", "ambiguous_trigger", False))
        return
    digest = parsed["id"]
    if digest in (trigger_ids or {}):
        hits.append(
            finding(
                file,
                line,
                "trigger_execute",
                f"trigger_execute:{digest}",
                True,
                "source_matched",
            )
        )
        return
    hits.append(
        finding(
            file,
            line,
            "trigger_execute",
            f"unmatched_trigger_definition:{digest}",
            False,
        )
    )


def bucket_dynamic(
    reviewed: list[dict[str, object]],
    unreviewed: list[dict[str, object]],
    required: list[dict[str, object]],
    hits: list[dict[str, object]],
) -> None:
    for item in hits:
        if item.get("reviewed"):
            reviewed.append(item)
        elif item.get("certainty") == "review_required":
            required.append(item)
        else:
            unreviewed.append(item)


def scan_file(
    path: Path,
    catalog: dict[str, object] | None,
) -> tuple[list[dict[str, object]], list[dict[str, object]], list[dict[str, object]]]:
    reviewed: list[dict[str, object]] = []
    unreviewed: list[dict[str, object]] = []
    required: list[dict[str, object]] = []
    raw = path.read_text(encoding="utf-8", errors="replace")
    if path.name == "roles.sql":
        extra_reviewed, extra_unreviewed = reviewed_roles_grant(path)
        reviewed.extend(extra_reviewed)
        unreviewed.extend(extra_unreviewed)

    for number, line in enumerate(raw.splitlines(), 1):
        stripped = line.lstrip()
        meta = PSQL_META_RE.match(stripped)
        if meta:
            note_psql_meta(unreviewed, required, path.name, number, meta.group(1))

    segments = iter_sql_segments(raw)
    sql_parts: list[tuple[int, str]] = []
    sql_so_far = ""
    current_fn: str | None = None
    last_sql = ""
    stmt_buf = ""
    stmt_line = 1
    for kind, start, content in segments:
        line = line_of(raw, start)
        dynamic_hits: list[dict[str, object]] = []
        if kind == "sql":
            sql_parts.append((line, content))
            sql_so_far += content
            last_sql += content
            current_fn = current_function_name(sql_so_far) or current_fn
            note_copy_findings(unreviewed, path.name, line, content)
            note_dynamic_execution(
                dynamic_hits,
                path.name,
                line,
                content,
                kind="sql",
                catalog=catalog,
                function_name=current_fn,
            )
            offset = 0
            while True:
                semi = content.find(";", offset)
                if semi == -1:
                    if not stmt_buf:
                        stmt_line = line
                    stmt_buf += content[offset:]
                    break
                piece = content[offset:semi]
                statement = stmt_buf + piece
                trigger_hits: list[dict[str, object]] = []
                note_triggers(trigger_hits, path.name, stmt_line if stmt_buf else line, statement, catalog)
                bucket_dynamic(reviewed, unreviewed, required, trigger_hits)
                stmt_buf = ""
                stmt_line = line
                offset = semi + 1
            bucket_dynamic(reviewed, unreviewed, required, dynamic_hits)
            for match in INLINE_PSQL_META_RE.finditer(content):
                note_psql_meta(unreviewed, required, path.name, line, match.group(1))
            for ext in EXTENSION_RE.findall(content):
                name = next(part for part in ext if part).lower()
                if name in BLOCKED_EXTENSIONS:
                    category = "scheduled_jobs" if name == "pg_cron" else "outbound_http"
                    unreviewed.append(finding(path.name, line, category, f"extension_{name}", False))
                elif name not in ALLOWED_EXTENSIONS:
                    required.append(
                        finding(path.name, line, "unreviewed_extension", f"extension_{name}", False, "review_required")
                    )
            add_outbound(unreviewed, path.name, line, normalize_idents(content), "blocked")
        elif kind == "string":
            if not stmt_buf:
                stmt_line = line
            stmt_buf += content
            normalized = normalize_idents(content)
            if path.name in DDL_FILES:
                add_outbound(required, path.name, line, normalized, "review_required")
            note_anonymous_do(dynamic_hits, path.name, line, last_sql, content)
            note_dynamic_execution(
                dynamic_hits,
                path.name,
                line,
                content,
                kind="string",
                catalog=catalog,
                function_name=current_fn,
            )
            bucket_dynamic(reviewed, unreviewed, required, dynamic_hits)
            last_sql = ""
            for ident, pattern in SECRET_PATTERNS:
                if re.search(pattern, content):
                    unreviewed.append(finding(path.name, line, "provider_secrets", ident, False))
        elif kind == "copy_data":
            current_fn = None
            last_sql = ""
            stmt_buf = ""
            for ident, pattern in SECRET_PATTERNS:
                if re.search(pattern, content):
                    unreviewed.append(
                        finding(path.name, line_of(raw, start), "provider_secrets", ident, False)
                    )
        elif kind == "comment":
            normalized = normalize_idents(content)
            if path.name in DDL_FILES:
                add_outbound(required, path.name, line, normalized, "review_required")

    if stmt_buf.strip():
        leftover_hits: list[dict[str, object]] = []
        note_triggers(leftover_hits, path.name, stmt_line, stmt_buf, catalog)
        bucket_dynamic(reviewed, unreviewed, required, leftover_hits)

    joined_sql = normalize_idents(" ".join(part for _, part in sql_parts))
    add_outbound(unreviewed, path.name, 1, joined_sql, "blocked")
    note_copy_findings(unreviewed, path.name, 1, joined_sql)
    joined_hits: list[dict[str, object]] = []
    note_dynamic_execution(
        joined_hits,
        path.name,
        1,
        joined_sql,
        kind="sql",
        catalog=catalog,
        function_name=None,
    )
    bucket_dynamic(reviewed, unreviewed, required, joined_hits)
    return reviewed, unreviewed, required


def dedupe(items: list[dict[str, object]]) -> list[dict[str, object]]:
    seen: set[tuple[object, ...]] = set()
    out: list[dict[str, object]] = []
    for item in items:
        key = (item["file"], item["line"], item["category"], item["id"], item["certainty"])
        if key in seen:
            continue
        seen.add(key)
        out.append(item)
    return out


def inspect_dir(directory: Path, repo_root: Path | None = None) -> dict[str, object]:
    reviewed: list[dict[str, object]] = []
    unreviewed: list[dict[str, object]] = []
    required: list[dict[str, object]] = []
    catalog: dict[str, object] | None = None
    if repo_root is not None:
        catalog = load_overlay_catalog(repo_root)
    missing = [name for name in REQUIRED_FILES if not (directory / name).is_file()]
    if missing:
        unreviewed.append(finding(missing[0], 1, "archive_members", "missing_" + missing[0], False))
    for name in REQUIRED_FILES:
        path = directory / name
        if not path.is_file():
            continue
        file_reviewed, file_unreviewed, file_required = scan_file(path, catalog)
        reviewed.extend(file_reviewed)
        unreviewed.extend(file_unreviewed)
        required.extend(file_required)
    reviewed = dedupe(reviewed)
    unreviewed = dedupe(unreviewed)
    required = dedupe(required)
    status = "PASS" if not unreviewed and not required else "BLOCKED"
    return {
        "status": status,
        "reviewed": reviewed,
        "unreviewed": unreviewed,
        "review_required": required,
        "catalog_trigger_functions": len((catalog or {}).get("trigger_functions") or []),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dir", required=True, help="Directory containing extracted dump members")
    parser.add_argument(
        "--repo",
        default=str(SCRIPT_DIR.parents[1]),
        help="Repository root for overlay source comparison",
    )
    args = parser.parse_args()
    directory = Path(args.dir)
    if not directory.is_dir():
        print(
            json.dumps(
                {
                    "status": "BLOCKED",
                    "reviewed": [],
                    "unreviewed": [finding(".", 1, "archive_members", "missing_extract_dir", False)],
                    "review_required": [],
                }
            )
        )
        raise SystemExit(2)
    result = inspect_dir(directory, Path(args.repo))
    json.dump(result, sys.stdout, sort_keys=True)
    sys.stdout.write("\n")
    raise SystemExit(0 if result["status"] == "PASS" else 2)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Read-only archive default-ACL review. Never prints dump SQL.

Parses top-level ALTER DEFAULT PRIVILEGES from dump DDL, replays GRANT and
REVOKE in order, and compares the normalized net effect to
restore-acl-default-baseline.json. Unsupported statements fail closed.
Output is redacted counts, identity pins and hashes only.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import re
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent


def load_scorer():
    spec = importlib.util.spec_from_file_location(
        "step22b_score", SCRIPT_DIR / "step-22b-score-post-restore.py"
    )
    if spec is None or spec.loader is None:
        raise SystemExit("score-helper")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


scorer = load_scorer()
APP_SCHEMAS = scorer.APP_SCHEMAS
ARCHIVE_SHA_RE = scorer.ARCHIVE_SHA_RE
BACKUP_ID_RE = scorer.BACKUP_ID_RE
LEDGER = scorer.LEDGER
LIVE_POLICY = scorer.LIVE_POLICY
PRIVATE_INVOKER_DIGEST = scorer.PRIVATE_INVOKER_DIGEST
RECOVERY_REF = scorer.RECOVERY_REF
REVIEWED_RESTORE_SOURCE = scorer.REVIEWED_RESTORE_SOURCE
SOURCE_COMMIT_RE = scorer.SOURCE_COMMIT_RE
compare_default_acls = scorer.compare_default_acls
load_default_acl_baseline = scorer.load_default_acl_baseline

PINNED_ARCHIVE_ID = "20261230T183912Z"
PINNED_ARCHIVE_SHA256 = "f98dbd190029248bee51a87d0e76de45fced2541fcc7f650e43ede0d55a414f1"
DDL_FILES = ("roles.sql", "schema.sql", "history_schema.sql")
IDENT_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
KEYWORDS = frozenset(
    {
        "ALTER", "DEFAULT", "PRIVILEGES", "FOR", "ROLE", "USER", "IN", "SCHEMA",
        "GRANT", "REVOKE", "ALL", "ON", "TABLES", "SEQUENCES", "FUNCTIONS",
        "TO", "FROM", "WITH", "OPTION", "PUBLIC", "GROUP", "CASCADE", "RESTRICT",
        "SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES",
        "TRIGGER", "MAINTAIN", "USAGE", "EXECUTE", "CREATE", "TYPES", "SCHEMAS",
        "ROUTINES",
    }
)
TABLE_PRIVS = ("SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER", "MAINTAIN")
SEQUENCE_PRIVS = ("USAGE", "SELECT", "UPDATE")
FUNCTION_PRIVS = ("EXECUTE",)
OBJTYPES = {"TABLES": "r", "SEQUENCES": "S", "FUNCTIONS": "f"}
PRIVS_FOR = {"r": TABLE_PRIVS, "S": SEQUENCE_PRIVS, "f": FUNCTION_PRIVS}
KNOWN_GRANTEES = frozenset({"postgres", "anon", "authenticated", "service_role", "PUBLIC"})
LEFTOVER_PRIVS = ("TRUNCATE", "REFERENCES", "TRIGGER", "MAINTAIN")
LEFTOVER_GRANTEES = ("anon", "authenticated", "service_role")


class UnsupportedAcl(ValueError):
    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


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
    raise UnsupportedAcl("unterminated_quote")


def skip_dollar_quote(text: str, start: int) -> int | None:
    if start >= len(text) or text[start] != "$":
        return None
    j = start + 1
    n = len(text)
    while j < n and (text[j].isalnum() or text[j] == "_"):
        j += 1
    if j >= n or text[j] != "$":
        return None
    tag = text[start:j + 1]
    end = text.find(tag, j + 1)
    if end < 0:
        raise UnsupportedAcl("unterminated_dollar_quote")
    return end + len(tag)


def iter_sql_segments(text: str) -> list[tuple[str, str]]:
    segments: list[tuple[str, str]] = []
    i = 0
    n = len(text)
    sql_start = 0
    while i < n:
        dollar = skip_dollar_quote(text, i)
        if dollar is not None:
            if i > sql_start:
                segments.append(("sql", text[sql_start:i]))
            segments.append(("string", text[i:dollar]))
            sql_start = dollar
            i = dollar
            continue
        ch = text[i]
        nxt = text[i + 1] if i + 1 < n else ""
        if ch == "-" and nxt == "-":
            if i > sql_start:
                segments.append(("sql", text[sql_start:i]))
            nl = text.find("\n", i)
            end = n if nl == -1 else nl
            segments.append(("comment", text[i:end]))
            sql_start = end
            i = end
            continue
        if ch == "/" and nxt == "*":
            if i > sql_start:
                segments.append(("sql", text[sql_start:i]))
            close = text.find("*/", i + 2)
            if close < 0:
                raise UnsupportedAcl("unterminated_block_comment")
            end = close + 2
            segments.append(("comment", text[i:end]))
            sql_start = end
            i = end
            continue
        if ch == "'":
            if i > sql_start:
                segments.append(("sql", text[sql_start:i]))
            end = skip_quoted(text, i, "'")
            segments.append(("string", text[i:end]))
            sql_start = end
            i = end
            continue
        if ch == '"':
            i = skip_quoted(text, i, '"')
            continue
        i += 1
    if sql_start < n:
        segments.append(("sql", text[sql_start:]))
    return segments


def split_sql_statements(text: str) -> list[str]:
    statements: list[str] = []
    buf: list[str] = []
    for kind, content in iter_sql_segments(text):
        if kind != "sql":
            buf.append(" ")
            continue
        offset = 0
        while True:
            semi = content.find(";", offset)
            if semi == -1:
                buf.append(content[offset:])
                break
            buf.append(content[offset:semi])
            stmt = "".join(buf).strip()
            if stmt:
                statements.append(stmt)
            buf = []
            offset = semi + 1
    leftover = "".join(buf).strip()
    if leftover:
        raise UnsupportedAcl("unterminated_statement")
    return statements


def statement_is_default_acl(stmt: str) -> bool:
    stripped = re.sub(r"\s+", " ", stmt).strip()
    return re.match(r"ALTER\s+DEFAULT\s+PRIVILEGES\b", stripped, re.IGNORECASE) is not None


def extract_default_acl_statements(text: str) -> list[str]:
    found: list[str] = []
    for stmt in split_sql_statements(text):
        if statement_is_default_acl(stmt):
            found.append(stmt)
    return found


def lex(stmt: str) -> list[tuple[str, str]]:
    i = 0
    n = len(stmt)
    out: list[tuple[str, str]] = []
    while i < n:
        ch = stmt[i]
        if ch.isspace():
            i += 1
            continue
        if ch == "-" and i + 1 < n and stmt[i + 1] == "-":
            nl = stmt.find("\n", i)
            i = n if nl < 0 else nl + 1
            continue
        if ch == "/" and i + 1 < n and stmt[i + 1] == "*":
            end = stmt.find("*/", i + 2)
            if end < 0:
                raise UnsupportedAcl("unterminated_block_comment")
            i = end + 2
            continue
        if ch in "'$()[]":
            raise UnsupportedAcl("unsupported_token")
        if ch == '"':
            end = skip_quoted(stmt, i, '"')
            inner = stmt[i + 1:end - 1].replace('""', '"')
            out.append(("IDENT", inner))
            i = end
            continue
        if ch == ",":
            out.append(("COMMA", ","))
            i += 1
            continue
        match = IDENT_RE.match(stmt, i)
        if match:
            raw = match.group(0)
            upper = raw.upper()
            if upper in KEYWORDS:
                out.append(("KW", upper))
            else:
                out.append(("IDENT", raw.lower()))
            i = match.end()
            continue
        raise UnsupportedAcl("unparsed_token")
    return out


def expect_kw(tokens: list[tuple[str, str]], index: int, *names: str) -> int:
    if index >= len(tokens) or tokens[index][0] != "KW" or tokens[index][1] not in names:
        raise UnsupportedAcl("unexpected_keyword")
    return index + 1


IDENT_KEYWORD_BLOCKLIST = frozenset(
    {
        "ALTER", "DEFAULT", "PRIVILEGES", "FOR", "ROLE", "USER", "IN", "SCHEMA",
        "GRANT", "REVOKE", "ALL", "ON", "TO", "FROM", "WITH", "OPTION", "GROUP",
        "CASCADE", "RESTRICT",
    }
)


def take_ident(tokens: list[tuple[str, str]], index: int) -> tuple[str, int]:
    if index >= len(tokens):
        raise UnsupportedAcl("expected_identifier")
    kind, raw = tokens[index]
    if kind == "IDENT":
        value = raw
    elif kind == "KW" and raw not in IDENT_KEYWORD_BLOCKLIST and IDENT_RE.fullmatch(raw):
        value = raw.lower()
    else:
        raise UnsupportedAcl("expected_identifier")
    if not value or "\n" in value or "\x00" in value:
        raise UnsupportedAcl("invalid_identifier")
    return value, index + 1


def take_comma_list(tokens: list[tuple[str, str]], index: int, item_fn) -> tuple[list, int]:
    items = []
    value, index = item_fn(tokens, index)
    items.append(value)
    while index < len(tokens) and tokens[index] == ("COMMA", ","):
        value, index = item_fn(tokens, index + 1)
        items.append(value)
    return items, index


def take_privilege(tokens: list[tuple[str, str]], index: int) -> tuple[str, int]:
    if index >= len(tokens) or tokens[index][0] != "KW":
        raise UnsupportedAcl("expected_privilege")
    name = tokens[index][1]
    if name not in TABLE_PRIVS + SEQUENCE_PRIVS + FUNCTION_PRIVS:
        raise UnsupportedAcl("unsupported_privilege")
    return name, index + 1


def take_grantee(tokens: list[tuple[str, str]], index: int) -> tuple[str, int]:
    if index < len(tokens) and tokens[index] == ("KW", "GROUP"):
        index += 1
    if index >= len(tokens):
        raise UnsupportedAcl("expected_grantee")
    kind, value = tokens[index]
    if kind == "KW" and value == "PUBLIC":
        return "PUBLIC", index + 1
    if kind == "IDENT":
        return value, index + 1
    raise UnsupportedAcl("unsupported_grantee")


def expand_privileges(objtype: str, privileges: list[str] | str) -> tuple[str, ...]:
    allowed = PRIVS_FOR[objtype]
    if privileges == "ALL":
        return allowed
    extra = [name for name in privileges if name not in allowed]
    if extra:
        raise UnsupportedAcl("privilege_object_mismatch")
    if len(set(privileges)) != len(privileges):
        raise UnsupportedAcl("duplicate_privilege")
    return tuple(privileges)


def parse_default_acl_statement(stmt: str) -> dict:
    tokens = lex(stmt)
    index = 0
    index = expect_kw(tokens, index, "ALTER")
    index = expect_kw(tokens, index, "DEFAULT")
    index = expect_kw(tokens, index, "PRIVILEGES")
    grantor = None
    schema = ""
    if index < len(tokens) and tokens[index] == ("KW", "FOR"):
        index += 1
        if index >= len(tokens) or tokens[index][0] != "KW" or tokens[index][1] not in ("ROLE", "USER"):
            raise UnsupportedAcl("unsupported_for_clause")
        index += 1
        grantor, index = take_ident(tokens, index)
        if index < len(tokens) and tokens[index] == ("COMMA", ","):
            raise UnsupportedAcl("multiple_roles")
    if grantor is None:
        raise UnsupportedAcl("missing_for_role")
    if index < len(tokens) and tokens[index] == ("KW", "IN"):
        index = expect_kw(tokens, index, "IN")
        index = expect_kw(tokens, index, "SCHEMA")
        schema, index = take_ident(tokens, index)
        if index < len(tokens) and tokens[index] == ("COMMA", ","):
            raise UnsupportedAcl("multiple_schemas")
        if schema != schema.lower() or not re.fullmatch(r"[a-z_][a-z0-9_]*", schema):
            raise UnsupportedAcl("unsupported_schema")
    if index >= len(tokens) or tokens[index][0] != "KW" or tokens[index][1] not in ("GRANT", "REVOKE"):
        raise UnsupportedAcl("missing_grant_or_revoke")
    action = tokens[index][1]
    index += 1
    if action == "REVOKE" and index < len(tokens) and tokens[index] == ("KW", "GRANT"):
        raise UnsupportedAcl("grant_option_for")
    if index < len(tokens) and tokens[index] == ("KW", "ALL"):
        index += 1
        if index < len(tokens) and tokens[index] == ("KW", "PRIVILEGES"):
            index += 1
        privileges: list[str] | str = "ALL"
    else:
        privileges, index = take_comma_list(tokens, index, take_privilege)
    index = expect_kw(tokens, index, "ON")
    if index >= len(tokens) or tokens[index][0] != "KW":
        raise UnsupportedAcl("missing_object_type")
    obj_name = tokens[index][1]
    if obj_name not in OBJTYPES:
        raise UnsupportedAcl("unsupported_object_type")
    index += 1
    objtype = OBJTYPES[obj_name]
    expected_kw = "TO" if action == "GRANT" else "FROM"
    index = expect_kw(tokens, index, expected_kw)
    grantees, index = take_comma_list(tokens, index, take_grantee)
    if len(set(grantees)) != len(grantees):
        raise UnsupportedAcl("duplicate_grantee")
    grantable = False
    if action == "GRANT" and index < len(tokens) and tokens[index] == ("KW", "WITH"):
        index += 1
        index = expect_kw(tokens, index, "GRANT")
        index = expect_kw(tokens, index, "OPTION")
        grantable = True
    if index < len(tokens) and tokens[index] == ("KW", "CASCADE"):
        raise UnsupportedAcl("cascade")
    if index < len(tokens) and tokens[index] == ("KW", "RESTRICT"):
        index += 1
    if index != len(tokens):
        raise UnsupportedAcl("leftover_tokens")
    expanded = expand_privileges(objtype, privileges)
    return {
        "action": action,
        "grantor": grantor,
        "schema": schema,
        "objtype": objtype,
        "privileges": expanded,
        "grantees": tuple(grantees),
        "grantable": grantable,
    }


def replay_default_acls(statements: list[dict]) -> tuple[list[dict], int]:
    grants: dict[tuple, bool] = {}
    unexpected_grantors = 0
    in_scope: list[dict] = []
    for item in statements:
        schema = item["schema"]
        grantor = item["grantor"]
        if schema in APP_SCHEMAS:
            if grantor != "postgres":
                unexpected_grantors += 1
                continue
            in_scope.append(item)
        elif grantor == "postgres" and schema not in APP_SCHEMAS:
            continue
        else:
            continue
    for item in in_scope:
        for grantee in item["grantees"]:
            for privilege in item["privileges"]:
                key = (item["grantor"], item["schema"], item["objtype"], grantee, privilege)
                if item["action"] == "GRANT":
                    grants[key] = bool(grants.get(key, False) or item["grantable"])
                else:
                    grants.pop(key, None)
    grouped: dict[tuple, list[dict]] = {}
    for (grantor, schema, objtype, grantee, privilege), grantable in grants.items():
        grouped.setdefault((grantor, schema, objtype), []).append(
            {
                "grantor": grantor,
                "grantee": grantee,
                "privilege": privilege,
                "grantable": grantable,
            }
        )
    snapshot = [
        {
            "grantor": grantor,
            "schema": schema,
            "objtype": objtype,
            "entries": sorted(
                entries,
                key=lambda entry: (entry["grantee"], entry["privilege"], entry["grantable"]),
            ),
        }
        for (grantor, schema, objtype), entries in sorted(grouped.items())
    ]
    return snapshot, unexpected_grantors


def redacted_reason(reason: str) -> str:
    if not re.fullmatch(r"[a-z0-9_]+", reason):
        return "unsupported_statement"
    return reason


def remaining_scope() -> dict:
    return {
        "status": "REVIEW_REQUIRED",
        "admin_prefixed_rpc": "LIVE_SCORED_PREFIX_ONLY",
        "non_admin_public_rpc": "REVIEW_REQUIRED",
        "recovery_provider_bindings": "REVIEW_REQUIRED",
        "recovery_auth_hooks": "REVIEW_REQUIRED",
        "recovery_edge_realtime": "REVIEW_REQUIRED",
        "evidence_bytes": "NOT_VERIFIED",
        "full_service_rto": "NOT_VERIFIED",
        "production_default_acl_leftovers": {
            "status": "OUTSTANDING",
            "schema": "public",
            "objtype": "r",
            "grantees": list(LEFTOVER_GRANTEES),
            "privileges": list(LEFTOVER_PRIVS),
            "note": "Overlay 20261004223358 revoked Data API DML defaults only. TRUNCATE, REFERENCES, TRIGGER and MAINTAIN remain on the live Production public-table default ACL and in the restore baseline leftovers.",
        },
    }


def bind_identity(archive_id: str, archive_sha: str, source_commit: str) -> dict | None:
    if not (
        isinstance(archive_id, str) and BACKUP_ID_RE.fullmatch(archive_id)
        and isinstance(archive_sha, str) and ARCHIVE_SHA_RE.fullmatch(archive_sha)
        and isinstance(source_commit, str) and SOURCE_COMMIT_RE.fullmatch(source_commit)
        and archive_id == PINNED_ARCHIVE_ID
        and archive_sha == PINNED_ARCHIVE_SHA256
        and source_commit == REVIEWED_RESTORE_SOURCE
    ):
        return None
    return {
        "archive_id": archive_id,
        "archive_sha256": archive_sha,
        "source_commit": source_commit,
        "recovery_ref": RECOVERY_REF,
        "ledger_digest": LEDGER,
        "private_invoker_digest": PRIVATE_INVOKER_DIGEST,
        "policy": LIVE_POLICY,
    }


def review_sql(sql: str, *, schema_sha: str | None = None) -> dict:
    baseline = load_default_acl_baseline()
    try:
        raw_statements = extract_default_acl_statements(sql)
        parsed = [parse_default_acl_statement(stmt) for stmt in raw_statements]
        snapshot, unexpected_grantors = replay_default_acls(parsed)
        compared = compare_default_acls(snapshot, baseline)
    except UnsupportedAcl as exc:
        return {
            "acl_effect_reviewed": False,
            "matches_live_baseline": False,
            "status": "BLOCKED",
            "unsupported_statements": 1,
            "unsupported_reason": redacted_reason(exc.reason),
            "statement_count": 0,
            "forbidden": None,
            "missing_legitimate": None,
            "unexpected": None,
            "unexpected_empty": None,
            "missing_empty": None,
            "grant_option": None,
            "unexpected_grantors": None,
            "schema_sql_sha256": schema_sha,
            "diagnostic_only": False,
            "claims_backup_fidelity": False,
            "external_inhibition_and_rpc_scope": remaining_scope(),
        }
    grant_option = 0
    for item in snapshot:
        for entry in item.get("entries") or []:
            if entry.get("grantable") is True:
                grant_option += 1
    matched = (
        compared["forbidden"] == 0
        and compared["missing_legitimate"] == 0
        and compared["unexpected"] == 0
        and compared["unexpected_empty"] == 0
        and compared["missing_empty"] == 0
        and unexpected_grantors == 0
        and grant_option == 0
    )
    if unexpected_grantors:
        status = "BLOCKED"
        matched = False
    elif matched:
        status = "PASS"
    else:
        status = "REVIEW_REQUIRED"
    return {
        "acl_effect_reviewed": True,
        "matches_live_baseline": matched,
        "status": status,
        "unsupported_statements": 0,
        "unsupported_reason": None,
        "statement_count": len(parsed),
        "forbidden": compared["forbidden"],
        "missing_legitimate": compared["missing_legitimate"],
        "unexpected": compared["unexpected"],
        "unexpected_empty": compared["unexpected_empty"],
        "missing_empty": compared["missing_empty"],
        "grant_option": grant_option,
        "unexpected_grantors": unexpected_grantors,
        "schema_sql_sha256": schema_sha,
        "diagnostic_only": False,
        "claims_backup_fidelity": matched,
        "external_inhibition_and_rpc_scope": remaining_scope(),
    }


def review_dir(directory: Path) -> dict:
    texts: list[str] = []
    hashes: dict[str, str] = {}
    for name in DDL_FILES:
        path = directory / name
        if not path.is_file() or path.is_symlink():
            raise UnsupportedAcl("missing_ddl")
        data = path.read_bytes()
        hashes[name] = hashlib.sha256(data).hexdigest()
        texts.append(data.decode("utf-8", errors="replace"))
    joined = "\n".join(texts)
    report = review_sql(joined, schema_sha=hashes.get("schema.sql"))
    report["ddl_sha256"] = hashes
    return report


def evidence_payload(review: dict, identity: dict | None) -> dict:
    payload = {
        "policy": LIVE_POLICY,
        "archive_id": identity["archive_id"] if identity else None,
        "archive_sha256": identity["archive_sha256"] if identity else None,
        "acl_effect_reviewed": False,
        "matches_live_baseline": False,
        "status": "REVIEW_REQUIRED",
        "private_invoker_digest": PRIVATE_INVOKER_DIGEST,
        "ledger_digest": LEDGER,
        "recovery_ref": RECOVERY_REF,
        "source_commit": identity["source_commit"] if identity else None,
        "diagnostic_only": False,
        "claims_backup_fidelity": False,
        "notes": [
            "Redacted archive ACL-effect review. Dump SQL, credentials and personal data are omitted.",
            "Caller-populated booleans are not proof. Identity pins must match the approved archive.",
        ],
    }
    if identity is None:
        payload["status"] = "BLOCKED"
        payload["unsupported_reason"] = "archive_identity_mismatch"
        payload["external_inhibition_and_rpc_scope"] = remaining_scope()
        return payload
    payload.update(review)
    payload["policy"] = LIVE_POLICY
    payload["archive_id"] = identity["archive_id"]
    payload["archive_sha256"] = identity["archive_sha256"]
    payload["source_commit"] = identity["source_commit"]
    payload["recovery_ref"] = RECOVERY_REF
    payload["ledger_digest"] = LEDGER
    payload["private_invoker_digest"] = PRIVATE_INVOKER_DIGEST
    if review.get("status") != "PASS":
        payload["claims_backup_fidelity"] = False
        payload["matches_live_baseline"] = False
        if review.get("status") != "BLOCKED":
            payload["status"] = "REVIEW_REQUIRED"
    return payload


def sql_contains_forbidden_output(text: str) -> bool:
    lowered = text.lower()
    needles = (
        "create table", "copy ", "password", "secret", "@",
        "alter default privileges for role",
    )
    return any(needle in lowered for needle in needles)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dir", help="Extracted dump directory (roles/schema/history_schema.sql)")
    parser.add_argument("--sql", help="Single DDL file for local regression")
    parser.add_argument("--archive-id", default=PINNED_ARCHIVE_ID)
    parser.add_argument("--archive-sha256", default=PINNED_ARCHIVE_SHA256)
    parser.add_argument("--source-commit", default=REVIEWED_RESTORE_SOURCE)
    args = parser.parse_args()
    identity = bind_identity(args.archive_id, args.archive_sha256, args.source_commit)
    try:
        if args.dir:
            review = review_dir(Path(args.dir))
        elif args.sql:
            path = Path(args.sql)
            data = path.read_bytes()
            review = review_sql(
                data.decode("utf-8", errors="replace"),
                schema_sha=hashlib.sha256(data).hexdigest(),
            )
        else:
            review = {
                "acl_effect_reviewed": False,
                "matches_live_baseline": False,
                "status": "BLOCKED",
                "unsupported_reason": "supply_dir_or_sql",
                "diagnostic_only": False,
                "claims_backup_fidelity": False,
                "external_inhibition_and_rpc_scope": remaining_scope(),
            }
    except UnsupportedAcl as exc:
        review = {
            "acl_effect_reviewed": False,
            "matches_live_baseline": False,
            "status": "BLOCKED",
            "unsupported_statements": 1,
            "unsupported_reason": redacted_reason(exc.reason),
            "diagnostic_only": False,
            "claims_backup_fidelity": False,
            "external_inhibition_and_rpc_scope": remaining_scope(),
        }
    payload = evidence_payload(review, identity)
    encoded = json.dumps(payload, indent=2, sort_keys=True)
    if sql_contains_forbidden_output(encoded):
        print("STOP: redacted review output failed closed", file=sys.stderr)
        return 2
    sys.stdout.write(encoded + "\n")
    if payload.get("status") == "PASS" and payload.get("claims_backup_fidelity") is True:
        return 0
    return 2


if __name__ == "__main__":
    raise SystemExit(main())

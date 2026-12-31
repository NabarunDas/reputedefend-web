#!/usr/bin/env python3
"""Verify a downloaded Gitleaks archive against a pinned SHA-256 digest."""

from __future__ import annotations

import hashlib
import sys
from pathlib import Path


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while True:
            chunk = handle.read(1024 * 1024)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


def verify_archive(path: Path, expected: str) -> None:
    if not path.is_file():
        raise SystemExit(f"ERROR: Gitleaks archive missing: {path}")
    expected = expected.strip().lower()
    if len(expected) != 64 or any(char not in "0123456789abcdef" for char in expected):
        raise SystemExit("ERROR: Gitleaks SHA-256 pin is invalid")
    actual = sha256_file(path)
    if actual != expected:
        raise SystemExit(f"ERROR: Gitleaks archive checksum mismatch (got {actual[:12]}…)")


def main(argv: list[str] | None = None) -> int:
    args = argv if argv is not None else sys.argv[1:]
    if len(args) != 2:
        print("usage: gitleaks-verify-archive.py ARCHIVE SHA256", file=sys.stderr)
        return 2
    verify_archive(Path(args[0]), args[1])
    print("PASS: gitleaks checksum")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

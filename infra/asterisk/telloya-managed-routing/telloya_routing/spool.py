"""Durable local queue for mobile-leg metering. Hangup path enqueue-only.

Enqueue takes an exclusive flock on the spool directory. Drain snapshots
under that lock, posts without it, then locks again to unlink or quarantine.
HTTP 409 quarantines the event for investigation and does not delete it.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, Callable

PostFn = Callable[[dict[str, str], dict[str, Any]], dict[str, Any]]


def event_path(directory: Path, event_id: str) -> Path:
    safe = "".join(ch for ch in event_id if ch.isalnum() or ch in "-_")
    return directory / f"{safe}.json"


def _lock_path(directory: Path) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    return directory / ".lock"


def _exclusive(directory: Path):
    import fcntl

    lock = _lock_path(directory)
    handle = lock.open("a+")
    fcntl.flock(handle.fileno(), fcntl.LOCK_EX)
    return handle


def enqueue(directory: Path, event: dict[str, Any]) -> Path:
    handle = _exclusive(directory)
    try:
        path = event_path(directory, str(event["eventId"]))
        if path.exists():
            existing = json.loads(path.read_text(encoding="utf-8"))
            comparable = {key: event[key] for key in existing.keys() if key in event}
            if existing != comparable and existing != event:
                raise ValueError("event_conflict")
            return path
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(event, separators=(",", ":"), sort_keys=True), encoding="utf-8")
        os.replace(tmp, path)
        return path
    finally:
        handle.close()


def quarantine(directory: Path, path: Path, reason: str) -> Path:
    dest_dir = directory / "conflict"
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / path.name
    payload = json.loads(path.read_text(encoding="utf-8"))
    payload["_quarantineReason"] = reason
    dest.write_text(json.dumps(payload, separators=(",", ":"), sort_keys=True), encoding="utf-8")
    path.unlink(missing_ok=True)
    return dest


def drain(directory: Path, config: dict[str, str], post: PostFn) -> list[str]:
    """Snapshot under the spool lock, POST without it, then lock to unlink.

    The global flock must not be held during the network request.
    """
    sent: list[str] = []
    if not directory.exists():
        return sent
    pending: list[tuple[Path, dict[str, Any]]] = []
    handle = _exclusive(directory)
    try:
        for path in sorted(directory.glob("*.json")):
            pending.append((path, json.loads(path.read_text(encoding="utf-8"))))
    finally:
        handle.close()
    for path, event in pending:
        result = post(config, event)
        handle = _exclusive(directory)
        try:
            if not path.exists():
                continue
            current = json.loads(path.read_text(encoding="utf-8"))
            if current != event:
                continue
            if result.get("conflict"):
                quarantine(directory, path, "http_409")
                continue
            if result.get("ok"):
                path.unlink(missing_ok=True)
                sent.append(str(event.get("eventId")))
        finally:
            handle.close()
    return sent

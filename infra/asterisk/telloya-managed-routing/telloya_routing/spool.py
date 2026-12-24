"""Durable retry spool for routing ingest. No conversation content is stored."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, Callable

PostFn = Callable[[dict[str, str], dict[str, Any]], dict[str, Any]]


def event_path(directory: Path, event_id: str) -> Path:
    safe = "".join(ch for ch in event_id if ch.isalnum() or ch in "-_")
    return directory / f"{safe}.json"


def enqueue(directory: Path, event: dict[str, Any]) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    path = event_path(directory, str(event["eventId"]))
    if path.exists():
        existing = json.loads(path.read_text(encoding="utf-8"))
        if existing != event:
            raise ValueError("event_conflict")
        return path
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(event, separators=(",", ":"), sort_keys=True), encoding="utf-8")
    os.replace(tmp, path)
    return path


def drain(directory: Path, config: dict[str, str], post: PostFn) -> list[str]:
    sent: list[str] = []
    if not directory.exists():
        return sent
    for path in sorted(directory.glob("*.json")):
        event = json.loads(path.read_text(encoding="utf-8"))
        result = post(config, event)
        if result.get("ok") or result.get("conflict"):
            path.unlink(missing_ok=True)
            sent.append(str(event.get("eventId")))
    return sent

#!/usr/bin/env python3
"""Fail before inbound Goto cutover if Telloya dialplan modules are missing.

Source-only. Does not change PJSIP, security, RTP, or routing. Does not load
modules itself. Run after Asterisk restart and before rewriting
[voipline-inbound-test] to Goto telloya-mbn-inbound.
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

REQUIRED_MODULES = (
    "app_exec",
    "func_callerid",
    "func_channel",
    "func_logic",
    "app_dial",
    "app_read",
    "app_stack",
    "app_playback",
    "res_agi",
)

REQUIRED_APPLICATIONS = (
    "AGI",
    "Dial",
    "ExecIf",
    "Goto",
    "GotoIf",
    "Hangup",
    "NoOp",
    "Playback",
    "Read",
    "Return",
    "Set",
)

REQUIRED_FUNCTIONS = (
    "CALLERID",
    "CHANNEL",
    "IF",
)


def parse_names(text: str) -> set[str]:
    names: set[str] = set()
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("Description") or line.startswith("---") or line.startswith("Module"):
            continue
        token = line.split()[0].rstrip(":")
        names.add(token.split(".so")[0])
        if "/" in token:
            names.add(token.split("/")[-1])
    return names


def run_cli(command: str) -> str:
    asterisk = shutil.which("asterisk")
    if asterisk is None:
        raise SystemExit("asterisk CLI is not available; refuse cutover")
    result = subprocess.run(
        [asterisk, "-rx", command],
        check=False,
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise SystemExit(f"asterisk -rx {command!r} failed; refuse cutover")
    return result.stdout


def missing(required: tuple[str, ...], observed: set[str]) -> list[str]:
    found = set()
    for name in required:
        if name in observed or f"{name}.so" in observed:
            found.add(name)
            continue
        if any(item == name or item.startswith(f"{name} ") or item.endswith(f"/{name}") for item in observed):
            found.add(name)
    return [name for name in required if name not in found]


def check(module_text: str, application_text: str, function_text: str) -> list[str]:
    problems: list[str] = []
    for label, required, text in (
        ("module", REQUIRED_MODULES, module_text),
        ("application", REQUIRED_APPLICATIONS, application_text),
        ("function", REQUIRED_FUNCTIONS, function_text),
    ):
        absent = missing(required, parse_names(text))
        for name in absent:
            problems.append(f"missing {label}: {name}")
    return problems


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--list", action="store_true", help="print required modules, applications, and functions")
    parser.add_argument("--module-show", type=Path, help="saved `module show` output instead of a live CLI")
    parser.add_argument("--application-show", type=Path, help="saved `core show applications` output")
    parser.add_argument("--function-show", type=Path, help="saved `core show functions` output")
    args = parser.parse_args(argv)
    if args.list:
        print("modules:", " ".join(REQUIRED_MODULES))
        print("applications:", " ".join(REQUIRED_APPLICATIONS))
        print("functions:", " ".join(REQUIRED_FUNCTIONS))
        return 0
    if args.module_show or args.application_show or args.function_show:
        if not (args.module_show and args.application_show and args.function_show):
            print("provide --module-show, --application-show, and --function-show together", file=sys.stderr)
            return 2
        module_text = args.module_show.read_text()
        application_text = args.application_show.read_text()
        function_text = args.function_show.read_text()
    else:
        module_text = run_cli("module show")
        application_text = run_cli("core show applications")
        function_text = run_cli("core show functions")
    problems = check(module_text, application_text, function_text)
    if problems:
        print("Telloya managed-routing preflight failed; refuse inbound Goto cutover", file=sys.stderr)
        for problem in problems:
            print(problem, file=sys.stderr)
        return 1
    print("Telloya managed-routing modules, applications, and functions are loaded")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

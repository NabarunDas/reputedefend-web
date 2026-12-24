"""Minimal Asterisk AGI I/O. Channel variables are not process environment."""

from __future__ import annotations

import sys
from typing import TextIO


def read_env(stdin: TextIO = sys.stdin) -> dict[str, str]:
    env: dict[str, str] = {}
    while True:
        line = stdin.readline()
        if line in ("", "\n"):
            break
        if ":" in line:
            key, value = line.split(":", 1)
            env[key.strip()] = value.strip()
    return env


def command(line: str, stdin: TextIO = sys.stdin, stdout: TextIO = sys.stdout) -> str:
    stdout.write(line + "\n")
    stdout.flush()
    return stdin.readline().rstrip("\n")


def set_variable(name: str, value: str, stdin: TextIO = sys.stdin, stdout: TextIO = sys.stdout) -> None:
    safe = value.replace('"', "")
    command(f'SET VARIABLE {name} "{safe}"', stdin, stdout)


def get_variable(name: str, stdin: TextIO = sys.stdin, stdout: TextIO = sys.stdout) -> str:
    reply = command(f"GET VARIABLE {name}", stdin, stdout)
    if "result=1" in reply and "(" in reply and reply.endswith(")"):
        return reply[reply.find("(") + 1 : -1]
    return ""

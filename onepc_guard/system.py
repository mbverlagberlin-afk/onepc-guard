"""Dünne Schicht um PowerShell, damit alle Prüfungen testbar bleiben."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from typing import Any, Callable, Optional

Runner = Callable[[str], Optional[str]]

IS_WINDOWS = sys.platform == "win32"


def run_powershell(command: str, timeout: int = 25) -> Optional[str]:
    """Führt einen PowerShell-Befehl aus. Gibt None zurück, wenn er fehlschlägt."""
    if not IS_WINDOWS:
        return None
    try:
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", command],
            capture_output=True,
            text=True,
            timeout=timeout,
            creationflags=flags,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if proc.returncode != 0:
        return None
    return proc.stdout.strip()


def ps_json(runner: Runner, command: str) -> Any:
    """Führt einen Befehl aus und liest die Ausgabe als JSON (oder None)."""
    out = runner(command)
    if not out:
        return None
    try:
        return json.loads(out)
    except ValueError:
        return None


def as_bool(value: Any) -> Optional[bool]:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    if isinstance(value, str):
        v = value.strip().lower()
        if v in {"true", "1", "yes", "ja"}:
            return True
        if v in {"false", "0", "no", "nein"}:
            return False
    return None


def data_dir() -> str:
    base = os.environ.get("APPDATA") or os.path.expanduser("~")
    path = os.path.join(base, "OnePC-Guard")
    os.makedirs(path, exist_ok=True)
    return path

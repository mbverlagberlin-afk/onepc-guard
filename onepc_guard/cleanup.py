"""Aufräumen: temporäre Dateien und Browser-Cache. Löscht nur in bekannten Ordnern."""

from __future__ import annotations

import os
import time
from dataclasses import dataclass
from typing import Dict, Iterable, List, Optional


@dataclass
class CleanupReport:
    files: int = 0
    bytes: int = 0
    errors: int = 0

    @property
    def megabytes(self) -> float:
        return self.bytes / 1_048_576


def default_targets(env: Optional[Dict[str, str]] = None) -> Dict[str, str]:
    env = env if env is not None else dict(os.environ)
    local = env.get("LOCALAPPDATA", "")
    targets = {"Temporäre Dateien (Benutzer)": env.get("TEMP", "")}
    win = env.get("WINDIR", "")
    if win:
        targets["Temporäre Dateien (Windows)"] = os.path.join(win, "Temp")
    if env.get("ProgramData"):
        targets["Absturzberichte"] = os.path.join(env["ProgramData"], "Microsoft", "Windows", "WER", "ReportArchive")
    if local:
        targets["Absturzabbilder"] = os.path.join(local, "CrashDumps")
        targets.update({
            "Chrome-Cache": os.path.join(local, "Google", "Chrome", "User Data", "Default", "Cache"),
            "Edge-Cache": os.path.join(local, "Microsoft", "Edge", "User Data", "Default", "Cache"),
            "Firefox-Cache": os.path.join(local, "Mozilla", "Firefox", "Profiles"),
        })
    return {k: v for k, v in targets.items() if v}


def _iter_files(root: str) -> Iterable[str]:
    for base, dirs, files in os.walk(root, followlinks=False):
        dirs[:] = [d for d in dirs if not os.path.islink(os.path.join(base, d))]
        for name in files:
            path = os.path.join(base, name)
            if not os.path.islink(path):
                yield path


def clean(roots: Iterable[str], dry_run: bool = True, min_age_days: float = 1.0,
          now: Optional[float] = None) -> CleanupReport:
    """Löscht (oder zählt bei dry_run) Dateien, die älter als min_age_days sind."""
    now = now if now is not None else time.time()
    limit = now - min_age_days * 86400
    report = CleanupReport()
    for root in roots:
        if not root or not os.path.isdir(root):
            continue
        for path in _iter_files(root):
            try:
                st = os.stat(path)
                if st.st_mtime > limit:
                    continue
                if not dry_run:
                    os.remove(path)
                report.files += 1
                report.bytes += st.st_size
            except OSError:
                report.errors += 1
    return report


def clean_defaults(dry_run: bool = True) -> Dict[str, CleanupReport]:
    return {name: clean([path], dry_run=dry_run) for name, path in default_targets().items()}


def empty_recycle_bin(run=None) -> bool:
    """Leert den Papierkorb über PowerShell (nur Windows)."""
    from .system import run_powershell
    return (run or run_powershell)("Clear-RecycleBin -Force -ErrorAction SilentlyContinue; 'done'") is not None


def largest_files(root: str, count: int = 20):
    """Die größten Dateien unter root als Liste (Größe in Byte, Pfad), größte zuerst."""
    found = []
    for path in _iter_files(root):
        try:
            found.append((os.path.getsize(path), path))
        except OSError:
            pass
    found.sort(reverse=True)
    return found[:count]

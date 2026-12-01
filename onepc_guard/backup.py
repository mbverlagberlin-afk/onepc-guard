"""Automatische Sicherung auf Festplatte oder NAS (Spiegelung, löscht nichts am Ziel)."""

from __future__ import annotations

import json
import os
import shutil
from dataclasses import dataclass
from datetime import datetime
from typing import Iterable, List, Optional

from .system import data_dir

STATE = "backup.json"


@dataclass
class BackupReport:
    copied: int = 0
    skipped: int = 0
    errors: int = 0
    bytes: int = 0


def default_sources() -> List[str]:
    home = os.path.expanduser("~")
    return [p for p in (os.path.join(home, n) for n in ("Documents", "Dokumente", "Desktop", "Pictures", "Bilder"))
            if os.path.isdir(p)]


def _state_path() -> str:
    return os.path.join(data_dir(), STATE)


def load_state() -> dict:
    try:
        with open(_state_path(), encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {}


def save_state(state: dict) -> None:
    with open(_state_path(), "w", encoding="utf-8") as fh:
        json.dump(state, fh, ensure_ascii=False, indent=2)


def last_backup() -> Optional[datetime]:
    raw = load_state().get("last_backup")
    try:
        return datetime.fromisoformat(raw) if raw else None
    except ValueError:
        return None


def run_backup(sources: Iterable[str], target: str, record: bool = True) -> BackupReport:
    """Kopiert neue und geänderte Dateien nach <target>/OnePC-Guard-Sicherung/<Ordnername>."""
    report = BackupReport()
    stamp = datetime.now().strftime("%Y-%m-%d_%H%M%S")
    dest_root = os.path.join(target, "OnePC-Guard-Sicherung")
    for src in sources:
        if not os.path.isdir(src):
            continue
        if os.path.commonpath([os.path.abspath(src), os.path.abspath(dest_root)]) == os.path.abspath(src):
            continue  # Ziel darf nicht innerhalb der Quelle liegen
        name = os.path.basename(os.path.normpath(src))
        for base, dirs, files in os.walk(src):
            rel = os.path.relpath(base, src)
            out_dir = os.path.normpath(os.path.join(dest_root, name, rel))
            for f in files:
                s, d = os.path.join(base, f), os.path.join(out_dir, f)
                try:
                    st = os.stat(s)
                    if os.path.exists(d):
                        dt = os.stat(d)
                        if dt.st_size == st.st_size and dt.st_mtime >= st.st_mtime:
                            report.skipped += 1
                            continue
                    os.makedirs(out_dir, exist_ok=True)
                    if os.path.exists(d):  # alte Fassung aufbewahren statt überschreiben
                        keep = os.path.join(dest_root, "_Versionen", stamp, name, rel)
                        os.makedirs(keep, exist_ok=True)
                        shutil.move(d, os.path.join(keep, f))
                    shutil.copy2(s, d)
                    report.copied += 1
                    report.bytes += st.st_size
                except OSError:
                    report.errors += 1
    if record and report.errors == 0:
        state = load_state()
        state.update(last_backup=datetime.now().isoformat(timespec="seconds"), target=target)
        save_state(state)
    return report


def restore(target: str, destination: str) -> BackupReport:
    """Stellt die Sicherung in einen NEUEN Ordner wieder her. Vorhandene Dateien werden nie überschrieben."""
    report = BackupReport()
    root = os.path.join(target, "OnePC-Guard-Sicherung")
    for base, dirs, files in os.walk(root):
        dirs[:] = [d for d in dirs if d != "_Versionen"]
        rel = os.path.relpath(base, root)
        for f in files:
            out = os.path.join(destination, rel, f)
            if os.path.exists(out):
                report.skipped += 1
                continue
            try:
                os.makedirs(os.path.dirname(out), exist_ok=True)
                shutil.copy2(os.path.join(base, f), out)
                report.copied += 1
            except OSError:
                report.errors += 1
    return report


TASK_NAME = "OnePC-Guard-Sicherung"


def schedule_daily(command: str, time_hhmm: str = "20:00", run=None) -> bool:
    """Legt eine tägliche Aufgabe in der Windows-Aufgabenplanung an (läuft auch bei geschlossenem Programm)."""
    import subprocess
    import sys
    if sys.platform != "win32":
        return False
    cmd = ["schtasks", "/Create", "/F", "/SC", "DAILY", "/ST", time_hhmm, "/TN", TASK_NAME, "/TR", command]
    try:
        return (run or subprocess.run)(cmd, capture_output=True, text=True, timeout=30).returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def unschedule() -> bool:
    import subprocess
    import sys
    if sys.platform != "win32":
        return False
    try:
        return subprocess.run(["schtasks", "/Delete", "/F", "/TN", TASK_NAME], capture_output=True, timeout=30).returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False

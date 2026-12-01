"""Automatische Updates: prüft bei GitHub auf eine neuere Version, lädt sie und ersetzt das Programm."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import urllib.request
import zipfile
from typing import Callable, Optional, Tuple

from . import __version__

LATEST = "https://api.github.com/repos/mbverlagberlin-afk/onepc-guard/releases/latest"
FALLBACK_PAGE = "https://oneberlinmedia.de/onemultimedia/#onepc-guard"


def is_newer(a: str, b: str) -> bool:
    def parts(v: str):
        out = []
        for p in v.lstrip("v").split("."):
            digits = "".join(ch for ch in p if ch.isdigit())
            out.append(int(digits) if digits else 0)
        return out
    x, y = parts(a), parts(b)
    n = max(len(x), len(y))
    x += [0] * (n - len(x))
    y += [0] * (n - len(y))
    return x > y


def check(timeout: int = 8) -> Optional[Tuple[str, str]]:
    """Liefert (Version, Download-URL), falls eine neuere Version vorliegt."""
    try:
        req = urllib.request.Request(LATEST, headers={"Accept": "application/vnd.github+json", "User-Agent": "OnePC-Guard"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 – feste https-Adresse
            data = json.load(resp)
        tag = str(data.get("tag_name", "")).lstrip("v")
        url = next((a["browser_download_url"] for a in data.get("assets", []) if a.get("name", "").endswith(".zip")), None)
        if url and tag and is_newer(tag, __version__):
            return tag, url
    except Exception:  # noqa: BLE001 – kein Netz o. Ä.: still ignorieren
        pass
    return None


def can_self_update() -> bool:
    return bool(getattr(sys, "frozen", False)) and os.name == "nt"


def apply(url: str, progress: Callable[[int], None] = lambda p: None) -> bool:
    """Lädt das Update, startet ein kleines Skript, das nach dem Beenden die Dateien ersetzt und neu startet."""
    if not can_self_update():
        return False
    app_dir = os.path.dirname(sys.executable)
    exe = os.path.basename(sys.executable)
    work = tempfile.mkdtemp(prefix="onepc-guard-update-")
    zpath = os.path.join(work, "update.zip")
    with urllib.request.urlopen(url, timeout=30) as resp, open(zpath, "wb") as out:  # noqa: S310
        total = int(resp.headers.get("Content-Length") or 0)
        done = 0
        while True:
            chunk = resp.read(64 * 1024)
            if not chunk:
                break
            out.write(chunk)
            done += len(chunk)
            if total:
                progress(done * 100 // total)
    extract = os.path.join(work, "neu")
    with zipfile.ZipFile(zpath) as zf:
        zf.extractall(extract)
    # Programmordner im Archiv finden (enthält die .exe)
    src = extract
    for root, _dirs, files in os.walk(extract):
        if exe in files:
            src = root
            break
    bat = os.path.join(work, "update.bat")
    with open(bat, "w", encoding="utf-8") as fh:
        fh.write(
            "@echo off\r\n"
            "timeout /t 2 /nobreak >nul\r\n"
            f'robocopy "{src}" "{app_dir}" /E /R:5 /W:1 >nul\r\n'
            f'start "" "{os.path.join(app_dir, exe)}"\r\n'
        )
    subprocess.Popen(["cmd", "/c", bat], creationflags=0x08000000)  # CREATE_NO_WINDOW
    return True

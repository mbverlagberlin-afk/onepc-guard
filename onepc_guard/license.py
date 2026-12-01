"""Lizenz: ohne Lizenz nur die Grundfunktionen, mit Jahreslizenz (19,99 € für 1 PC) alles.

Grundfunktionen (kostenlos): Sicherheitscheck, Schnellprüfung, Wiederherstellung.
Mit Lizenz: vollständige und gezielte Virenprüfung, Aufräumen, Sicherung.

Der Lizenzschlüssel wird beim Kauf im Shop (oneberlinmedia.de/shop/onepc-guard/)
erzeugt und per E-Mail verschickt. Diese Version prüft das Format lokal und speichert
den Schlüssel; die Online-Prüfung gegen den Shop ist vorbereitet (VERIFY_URL).
"""

from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Optional

from .system import data_dir

LICENSE_DAYS = 365
VERIFY_URL = ""  # später: https://oneberlinmedia.de/… (Online-Prüfung)
KEY_RE = re.compile(r"^[A-Z0-9]{4,8}(-[A-Z0-9]{4,8}){2,5}$")


@dataclass
class LicenseStatus:
    state: str  # free | licensed | expired
    days_left: int
    message: str


def normalize_key(key: str) -> str:
    return re.sub(r"\s+", "", key or "").upper()


def valid_key_format(key: str) -> bool:
    return bool(KEY_RE.match(normalize_key(key)))


def _path() -> str:
    return os.path.join(data_dir(), "license.json")


def _load() -> dict:
    try:
        with open(_path(), encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {}


def _save(d: dict) -> None:
    with open(_path(), "w", encoding="utf-8") as fh:
        json.dump(d, fh, indent=2)


def activate(key: str, today: Optional[date] = None) -> bool:
    key = normalize_key(key)
    if not valid_key_format(key):
        return False
    d = _load()
    d.update(key=key, activated=(today or date.today()).isoformat())
    _save(d)
    return True


def status(today: Optional[date] = None) -> LicenseStatus:
    today = today or date.today()
    d = _load()
    if d.get("key") and d.get("activated"):
        end = datetime.fromisoformat(d["activated"]).date() + timedelta(days=LICENSE_DAYS)
        left = (end - today).days
        if left >= 0:
            return LicenseStatus("licensed", left, f"Lizenziert, noch {left} Tage gültig.")
        return LicenseStatus("expired", 0, "Die Lizenz ist abgelaufen – nur noch die Grundfunktionen. Bitte verlängern.")
    return LicenseStatus("free", 0, "Ohne Lizenz: Grundfunktionen. Mit Jahreslizenz alle Funktionen.")


def is_pro(today: Optional[date] = None) -> bool:
    return status(today).state == "licensed"


NEED_LICENSE = "Diese Funktion gehört zur Jahreslizenz (19,99 € für 1 PC): https://oneberlinmedia.de/shop/onepc-guard/"

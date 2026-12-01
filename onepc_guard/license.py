"""Lizenz: 14 Tage kostenlos testen, danach Jahreslizenz (19,99 € für 1 PC).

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

TRIAL_DAYS = 14
LICENSE_DAYS = 365
VERIFY_URL = ""  # später: https://oneberlinmedia.de/… (Online-Prüfung)
KEY_RE = re.compile(r"^[A-Z0-9]{4,8}(-[A-Z0-9]{4,8}){2,5}$")


@dataclass
class LicenseStatus:
    state: str  # trial | licensed | expired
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
    if "first_run" not in d:
        d["first_run"] = today.isoformat()
        _save(d)
    if d.get("key") and d.get("activated"):
        end = datetime.fromisoformat(d["activated"]).date() + timedelta(days=LICENSE_DAYS)
        left = (end - today).days
        if left >= 0:
            return LicenseStatus("licensed", left, f"Lizenziert, noch {left} Tage gültig.")
        return LicenseStatus("expired", 0, "Die Lizenz ist abgelaufen. Bitte verlängern.")
    end = datetime.fromisoformat(d["first_run"]).date() + timedelta(days=TRIAL_DAYS)
    left = (end - today).days
    if left >= 0:
        return LicenseStatus("trial", left, f"Testversion, noch {left} Tage.")
    return LicenseStatus("expired", 0, "Die Testzeit ist vorbei. Bitte Lizenz kaufen.")

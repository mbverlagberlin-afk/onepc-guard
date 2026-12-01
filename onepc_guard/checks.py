"""Der Sicherheitscheck: 12 Prüfpunkte, Punktzahl von 0 bis 100."""

from __future__ import annotations

import json
import os
import shutil
from dataclasses import dataclass, asdict
from datetime import datetime, date
from typing import Callable, List, Optional

from .system import Runner, as_bool, ps_json, run_powershell, data_dir

OK, WARN, FAIL, UNKNOWN = "ok", "warn", "fail", "unknown"
VALUE = {OK: 1.0, WARN: 0.5, FAIL: 0.0}


@dataclass
class CheckResult:
    id: str
    title: str
    status: str
    detail: str
    hint: str = ""
    weight: int = 1


def _r(id_, title, status, detail, hint="", weight=1):
    return CheckResult(id_, title, status, detail, hint, weight)


def check_defender(run: Runner) -> CheckResult:
    d = ps_json(run, "Get-MpComputerStatus | Select-Object RealTimeProtectionEnabled,AntivirusEnabled | ConvertTo-Json")
    if not isinstance(d, dict):
        return _r("defender", "Virenschutz (Defender)", UNKNOWN, "Status konnte nicht gelesen werden.", weight=3)
    av, rt = as_bool(d.get("AntivirusEnabled")), as_bool(d.get("RealTimeProtectionEnabled"))
    if av and rt:
        return _r("defender", "Virenschutz (Defender)", OK, "Echtzeitschutz ist aktiv.", weight=3)
    return _r("defender", "Virenschutz (Defender)", FAIL, "Echtzeitschutz ist ausgeschaltet.",
              "Windows-Sicherheit öffnen und den Echtzeitschutz einschalten.", 3)


def check_signatures(run: Runner) -> CheckResult:
    d = ps_json(run, "Get-MpComputerStatus | Select-Object AntivirusSignatureAge | ConvertTo-Json")
    age = d.get("AntivirusSignatureAge") if isinstance(d, dict) else None
    if not isinstance(age, (int, float)):
        return _r("signatures", "Virensignaturen", UNKNOWN, "Alter nicht lesbar.", weight=2)
    if age <= 3:
        return _r("signatures", "Virensignaturen", OK, f"Aktuell (vor {int(age)} Tagen aktualisiert).", weight=2)
    if age <= 14:
        return _r("signatures", "Virensignaturen", WARN, f"{int(age)} Tage alt.", "Windows Update ausführen.", 2)
    return _r("signatures", "Virensignaturen", FAIL, f"{int(age)} Tage alt.", "Windows Update ausführen.", 2)


def check_firewall(run: Runner) -> CheckResult:
    d = ps_json(run, "Get-NetFirewallProfile | Select-Object Name,Enabled | ConvertTo-Json")
    if isinstance(d, dict):
        d = [d]
    if not isinstance(d, list) or not d:
        return _r("firewall", "Firewall", UNKNOWN, "Status nicht lesbar.", weight=3)
    off = [p.get("Name", "?") for p in d if as_bool(p.get("Enabled")) is not True]
    if not off:
        return _r("firewall", "Firewall", OK, "Alle Netzwerkprofile geschützt.", weight=3)
    return _r("firewall", "Firewall", FAIL, "Aus bei: " + ", ".join(off),
              "In der Windows-Sicherheit die Firewall für alle Profile einschalten.", 3)


def check_updates(run: Runner, today: Optional[date] = None) -> CheckResult:
    out = run("(Get-HotFix | Sort-Object InstalledOn -Descending | Select-Object -First 1).InstalledOn.ToString('yyyy-MM-dd')")
    try:
        last = datetime.strptime((out or "").strip(), "%Y-%m-%d").date()
    except ValueError:
        return _r("updates", "Windows-Updates", UNKNOWN, "Letztes Update nicht lesbar.", weight=3)
    days = ((today or date.today()) - last).days
    if days <= 45:
        return _r("updates", "Windows-Updates", OK, f"Letztes Update vor {days} Tagen.", weight=3)
    if days <= 90:
        return _r("updates", "Windows-Updates", WARN, f"Letztes Update vor {days} Tagen.", "Windows Update öffnen.", 3)
    return _r("updates", "Windows-Updates", FAIL, f"Letztes Update vor {days} Tagen.", "Windows Update öffnen.", 3)


def _reg(run: Runner, path: str, name: str) -> Optional[str]:
    return run(f"(Get-ItemProperty -Path '{path}' -Name '{name}' -ErrorAction Stop).'{name}'")


def check_uac(run: Runner) -> CheckResult:
    v = _reg(run, "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System", "EnableLUA")
    if v is None:
        return _r("uac", "Benutzerkontensteuerung", UNKNOWN, "Nicht lesbar.", weight=2)
    if v.strip() == "1":
        return _r("uac", "Benutzerkontensteuerung", OK, "Aktiv.", weight=2)
    return _r("uac", "Benutzerkontensteuerung", FAIL, "Ausgeschaltet.", "UAC in der Systemsteuerung aktivieren.", 2)


def check_bitlocker(run: Runner) -> CheckResult:
    v = run("(Get-BitLockerVolume -MountPoint $env:SystemDrive).ProtectionStatus")
    if v is None:
        return _r("bitlocker", "Laufwerksverschlüsselung", UNKNOWN,
                  "Nicht verfügbar (Windows Home oder keine Administratorrechte).", weight=1)
    if v.strip() in {"1", "On"}:
        return _r("bitlocker", "Laufwerksverschlüsselung", OK, "BitLocker ist aktiv.", weight=1)
    return _r("bitlocker", "Laufwerksverschlüsselung", WARN, "Systemlaufwerk ist nicht verschlüsselt.",
              "BitLocker oder die Geräteverschlüsselung einschalten.", 1)


def check_secureboot(run: Runner) -> CheckResult:
    v = run("Confirm-SecureBootUEFI")
    b = as_bool(v) if v is not None else None
    if b is None:
        return _r("secureboot", "Sicherer Start", UNKNOWN, "Nicht prüfbar (Legacy-BIOS oder fehlende Rechte).")
    return _r("secureboot", "Sicherer Start", OK if b else WARN,
              "Aktiv." if b else "Ausgeschaltet.", "" if b else "Im UEFI aktivieren.")


def check_smb1(run: Runner) -> CheckResult:
    v = run("(Get-SmbServerConfiguration).EnableSMB1Protocol")
    b = as_bool(v) if v is not None else None
    if b is None:
        return _r("smb1", "Veraltetes SMBv1", UNKNOWN, "Nicht prüfbar (Administratorrechte nötig).")
    return _r("smb1", "Veraltetes SMBv1", FAIL if b else OK,
              "Ist eingeschaltet." if b else "Ist ausgeschaltet.", "SMBv1 in den Windows-Features abschalten." if b else "")


def check_rdp(run: Runner) -> CheckResult:
    v = _reg(run, "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server", "fDenyTSConnections")
    if v is None:
        return _r("rdp", "Remotedesktop", UNKNOWN, "Nicht lesbar.")
    if v.strip() == "1":
        return _r("rdp", "Remotedesktop", OK, "Ausgeschaltet.")
    return _r("rdp", "Remotedesktop", WARN, "Ist eingeschaltet.", "Nur aktiv lassen, wenn Sie ihn wirklich nutzen.")


def check_guest(run: Runner) -> CheckResult:
    v = run("(Get-LocalUser | Where-Object { $_.SID -like '*-501' }).Enabled")
    b = as_bool(v) if v is not None else None
    if b is None:
        return _r("guest", "Gastkonto", UNKNOWN, "Nicht lesbar.")
    return _r("guest", "Gastkonto", FAIL if b else OK, "Ist aktiv." if b else "Ist deaktiviert.",
              "Gastkonto in der Computerverwaltung deaktivieren." if b else "")


def check_disk(path: Optional[str] = None) -> CheckResult:
    path = path or os.environ.get("SystemDrive", "C:") + os.sep
    try:
        total, _used, free = shutil.disk_usage(path)
    except OSError:
        return _r("disk", "Freier Speicher", UNKNOWN, "Nicht lesbar.")
    pct = 100.0 * free / total if total else 0
    detail = f"{pct:.0f} % frei ({free // 2**30} GB)."
    if pct >= 15:
        return _r("disk", "Freier Speicher", OK, detail)
    if pct >= 8:
        return _r("disk", "Freier Speicher", WARN, detail, "Mit „Aufräumen“ Platz schaffen.")
    return _r("disk", "Freier Speicher", FAIL, detail, "Mit „Aufräumen“ Platz schaffen.")


def check_backup(now: Optional[datetime] = None) -> CheckResult:
    from .backup import last_backup
    last = last_backup()
    if last is None:
        return _r("backup", "Datensicherung", FAIL, "Noch keine Sicherung gemacht.", "Unter „Sicherung“ ein Ziel wählen.", 2)
    days = ((now or datetime.now()) - last).days
    if days <= 7:
        return _r("backup", "Datensicherung", OK, f"Letzte Sicherung vor {days} Tagen.", weight=2)
    if days <= 30:
        return _r("backup", "Datensicherung", WARN, f"Letzte Sicherung vor {days} Tagen.", "Sicherung starten.", 2)
    return _r("backup", "Datensicherung", FAIL, f"Letzte Sicherung vor {days} Tagen.", "Sicherung starten.", 2)


def run_all(run: Runner = run_powershell) -> List[CheckResult]:
    return [
        check_defender(run), check_signatures(run), check_firewall(run), check_updates(run),
        check_uac(run), check_bitlocker(run), check_secureboot(run), check_smb1(run),
        check_rdp(run), check_guest(run), check_disk(), check_backup(),
    ]


def score(results: List[CheckResult]) -> int:
    """Gewichtete Punktzahl 0–100. Nicht prüfbare Punkte zählen nicht mit."""
    total = sum(r.weight for r in results if r.status in VALUE)
    if not total:
        return 0
    got = sum(r.weight * VALUE[r.status] for r in results if r.status in VALUE)
    return round(100 * got / total)


def to_json(results: List[CheckResult]) -> str:
    return json.dumps({"score": score(results), "checks": [asdict(r) for r in results]},
                      ensure_ascii=False, indent=2)

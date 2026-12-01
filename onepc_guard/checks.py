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


def _other_antivirus(run: Runner) -> Optional[str]:
    """Name eines anderen aktiven Virenschutzes (Windows-Sicherheitscenter), sonst None."""
    d = ps_json(run, "Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct | Select-Object displayName,productState | ConvertTo-Json")
    if isinstance(d, dict):
        d = [d]
    for p in d if isinstance(d, list) else []:
        name, state = p.get("displayName", ""), p.get("productState")
        # Bit 0x1000 = Produkt ist eingeschaltet
        if isinstance(state, int) and state & 0x1000 and name.lower() not in {"windows defender", "microsoft defender antivirus", "microsoft defender"}:
            return name
    return None


def check_defender(run: Runner) -> CheckResult:
    title = "Virenschutz"
    d = ps_json(run, "Get-MpComputerStatus | Select-Object RealTimeProtectionEnabled,AntivirusEnabled | ConvertTo-Json")
    other = _other_antivirus(run)
    if other:
        return _r("defender", title, OK, f"{other} ist aktiv.", weight=3)
    if not isinstance(d, dict):
        return _r("defender", title, UNKNOWN, "Status konnte nicht gelesen werden.", weight=3)
    av, rt = as_bool(d.get("AntivirusEnabled")), as_bool(d.get("RealTimeProtectionEnabled"))
    if av and rt:
        return _r("defender", title, OK, "Microsoft Defender: Echtzeitschutz ist aktiv.", weight=3)
    return _r("defender", title, FAIL, "Echtzeitschutz ist ausgeschaltet.",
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


def check_rdp(run: Runner) -> CheckResult:
    v = _reg(run, "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server", "fDenyTSConnections")
    if v is None:
        return _r("rdp", "Remotedesktop", UNKNOWN, "Nicht lesbar.")
    if v.strip() == "1":
        return _r("rdp", "Remotedesktop", OK, "Ausgeschaltet.")
    return _r("rdp", "Remotedesktop", WARN, "Ist eingeschaltet.", "Nur aktiv lassen, wenn Sie ihn wirklich nutzen.")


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


def check_last_scan(run: Runner, now: Optional[datetime] = None) -> CheckResult:
    d = ps_json(run, "Get-MpComputerStatus | Select-Object @{n='q';e={$_.QuickScanEndTime.ToString('s')}},@{n='f';e={$_.FullScanEndTime.ToString('s')}} | ConvertTo-Json")
    if not isinstance(d, dict):
        return _r("lastscan", "Letzte Virenprüfung", UNKNOWN, "Nicht lesbar.", weight=2)
    times = []
    for k in ("q", "f"):
        try:
            times.append(datetime.fromisoformat(d.get(k)))
        except (TypeError, ValueError):
            pass
    if not times:
        return _r("lastscan", "Letzte Virenprüfung", FAIL, "Noch nie geprüft.", "Unter „Virenprüfung“ eine Schnellprüfung starten.", 2)
    days = ((now or datetime.now()) - max(times)).days
    if days <= 7:
        return _r("lastscan", "Letzte Virenprüfung", OK, f"Vor {days} Tagen.", weight=2)
    if days <= 30:
        return _r("lastscan", "Letzte Virenprüfung", WARN, f"Vor {days} Tagen.", "Schnellprüfung starten.", 2)
    return _r("lastscan", "Letzte Virenprüfung", FAIL, f"Vor {days} Tagen.", "Schnellprüfung starten.", 2)


def check_reboot(run: Runner) -> CheckResult:
    v = run("$k='HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired','HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending'; ($k | ForEach-Object { Test-Path $_ }) -contains $true")
    b = as_bool(v) if v is not None else None
    if b is None:
        return _r("reboot", "Ausstehender Neustart", UNKNOWN, "Nicht lesbar.")
    if b:
        return _r("reboot", "Ausstehender Neustart", WARN, "Windows wartet auf einen Neustart.", "PC neu starten, damit Updates wirksam werden.")
    return _r("reboot", "Ausstehender Neustart", OK, "Kein Neustart nötig.")


def check_windows_version(run: Runner) -> CheckResult:
    v = run("(Get-CimInstance Win32_OperatingSystem).BuildNumber")
    try:
        build = int(v.strip())
    except (AttributeError, ValueError):
        return _r("winver", "Windows-Version", UNKNOWN, "Nicht lesbar.", weight=2)
    if build >= 22000:
        return _r("winver", "Windows-Version", OK, f"Windows 11 (Build {build}).", weight=2)
    return _r("winver", "Windows-Version", FAIL, f"Windows 10 (Build {build}) erhält keine Sicherheitsupdates mehr.",
              "Auf Windows 11 umsteigen oder erweiterte Updates (ESU) prüfen.", 2)


def check_autostart(run: Runner) -> CheckResult:
    v = run("(Get-CimInstance Win32_StartupCommand | Measure-Object).Count")
    try:
        n = int(v.strip())
    except (AttributeError, ValueError):
        return _r("autostart", "Autostart-Programme", UNKNOWN, "Nicht lesbar.")
    if n <= 10:
        return _r("autostart", "Autostart-Programme", OK, f"{n} Programme starten mit Windows.")
    if n <= 20:
        return _r("autostart", "Autostart-Programme", WARN, f"{n} Programme starten mit Windows.", "Unnötige Programme im Task-Manager deaktivieren.")
    return _r("autostart", "Autostart-Programme", FAIL, f"{n} Programme starten mit Windows.", "Unnötige Programme im Task-Manager deaktivieren.")


def run_all(run: Runner = run_powershell) -> List[CheckResult]:
    """Die 12 Prüfpunkte, in der Reihenfolge der Anzeige."""
    return [
        check_defender(run), check_signatures(run), check_last_scan(run), check_firewall(run),
        check_updates(run), check_reboot(run), check_uac(run), check_rdp(run),
        check_bitlocker(run), check_windows_version(run), check_disk(), check_autostart(run),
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

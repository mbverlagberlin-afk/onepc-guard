"""Virenprüfung über den in Windows integrierten Microsoft Defender."""

from __future__ import annotations

from typing import List, Optional

from .system import Runner, ps_json, run_powershell


def start_scan(kind: str = "quick", run: Runner = run_powershell, path: str = "") -> bool:
    """Startet eine Schnell-, Voll- oder Ordnerprüfung (path). True, wenn Defender sie angenommen hat."""
    if path:
        safe = path.replace("'", "''")
        return run(f"Start-MpScan -ScanType CustomScan -ScanPath '{safe}'; 'done'") is not None
    scan_type = "FullScan" if kind == "full" else "QuickScan"
    return run(f"Start-MpScan -ScanType {scan_type}; 'done'") is not None


def update_signatures(run: Runner = run_powershell) -> bool:
    return run("Update-MpSignature; 'done'") is not None


def threats(run: Runner = run_powershell) -> Optional[List[dict]]:
    """Liste der erkannten Bedrohungen. None, wenn Defender nicht antwortet."""
    out = run("$t = Get-MpThreat -ErrorAction SilentlyContinue; if ($t) { $t | Select-Object ThreatName,SeverityID,IsActive | ConvertTo-Json } else { '[]' }")
    if out is None:
        return None
    data = ps_json(lambda _c: out, "")
    if data is None:
        return []
    return [data] if isinstance(data, dict) else list(data)

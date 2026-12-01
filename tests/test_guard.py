import json
import os
import time
from datetime import date, datetime, timedelta

import pytest

from onepc_guard import backup, checks, cleanup, license as lic, cli


@pytest.fixture(autouse=True)
def appdata(tmp_path, monkeypatch):
    monkeypatch.setenv("APPDATA", str(tmp_path / "appdata"))
    return tmp_path


def fake(answers):
    def run(cmd):
        for key, val in answers.items():
            if key in cmd:
                return val
        return None
    return run


def test_defender_ok_and_fail():
    ok = checks.check_defender(fake({"RealTimeProtectionEnabled": json.dumps({"AntivirusEnabled": True, "RealTimeProtectionEnabled": True})}))
    bad = checks.check_defender(fake({"RealTimeProtectionEnabled": json.dumps({"AntivirusEnabled": True, "RealTimeProtectionEnabled": False})}))
    assert ok.status == "ok" and bad.status == "fail"


def test_unknown_when_powershell_unavailable():
    assert checks.check_defender(fake({})).status == "unknown"
    assert checks.check_firewall(fake({})).status == "unknown"


def test_firewall_single_profile_dict_is_accepted():
    r = checks.check_firewall(fake({"Get-NetFirewallProfile": json.dumps({"Name": "Public", "Enabled": 1})}))
    assert r.status == "ok"


def test_firewall_reports_disabled_profiles():
    r = checks.check_firewall(fake({"Get-NetFirewallProfile": json.dumps([{"Name": "Domain", "Enabled": True}, {"Name": "Public", "Enabled": False}])}))
    assert r.status == "fail" and "Public" in r.detail


@pytest.mark.parametrize("days,status", [(10, "ok"), (60, "warn"), (120, "fail")])
def test_update_age(days, status):
    today = date(2026, 12, 1)
    last = (today - timedelta(days=days)).isoformat()
    assert checks.check_updates(fake({"Get-HotFix": last}), today=today).status == status


def test_signature_age():
    mk = lambda n: fake({"AntivirusSignatureAge": json.dumps({"AntivirusSignatureAge": n})})
    assert checks.check_signatures(mk(1)).status == "ok"
    assert checks.check_signatures(mk(10)).status == "warn"
    assert checks.check_signatures(mk(40)).status == "fail"


def test_registry_checks():
    assert checks.check_uac(fake({"EnableLUA": "1"})).status == "ok"
    assert checks.check_uac(fake({"EnableLUA": "0"})).status == "fail"
    assert checks.check_rdp(fake({"fDenyTSConnections": "1"})).status == "ok"
    assert checks.check_rdp(fake({"fDenyTSConnections": "0"})).status == "warn"


def test_run_all_has_twelve_checks_and_unique_ids():
    res = checks.run_all(fake({}))
    assert len(res) == 12
    assert len({r.id for r in res}) == 12


def test_score_ignores_unknown_and_weights():
    r = [checks.CheckResult("a", "A", "ok", "", weight=3),
         checks.CheckResult("b", "B", "fail", "", weight=1),
         checks.CheckResult("c", "C", "unknown", "", weight=5)]
    assert checks.score(r) == 75
    assert checks.score([checks.CheckResult("c", "C", "unknown", "")]) == 0


def test_backup_state_roundtrip(tmp_path):
    assert backup.last_backup() is None
    src = tmp_path / "Dokumente"
    src.mkdir()
    (src / "a.txt").write_text("hallo")
    rep = backup.run_backup([str(src)], str(tmp_path / "nas"))
    assert rep.copied == 1 and rep.errors == 0
    assert (tmp_path / "nas" / "OnePC-Guard-Sicherung" / "Dokumente" / "a.txt").read_text() == "hallo"
    assert backup.last_backup() is not None
    rep2 = backup.run_backup([str(src)], str(tmp_path / "nas"))
    assert rep2.copied == 0 and rep2.skipped == 1


def test_changed_file_keeps_old_version_and_restore_never_overwrites(tmp_path):
    src = tmp_path / "Dokumente"
    src.mkdir()
    f = src / "a.txt"
    f.write_text("eins")
    nas = tmp_path / "nas"
    backup.run_backup([str(src)], str(nas))
    f.write_text("zwei-zwei")
    future = time.time() + 100
    os.utime(f, (future, future))
    rep = backup.run_backup([str(src)], str(nas))
    assert rep.copied == 1
    root = nas / "OnePC-Guard-Sicherung"
    assert (root / "Dokumente" / "a.txt").read_text() == "zwei-zwei"
    olds = list((root / "_Versionen").rglob("a.txt"))
    assert len(olds) == 1 and olds[0].read_text() == "eins"
    out = tmp_path / "wieder"
    out.mkdir()
    (out / "Dokumente").mkdir()
    (out / "Dokumente" / "a.txt").write_text("vorhanden")
    r = backup.restore(str(nas), str(out))
    assert (out / "Dokumente" / "a.txt").read_text() == "vorhanden" and r.skipped == 1
    assert not list(out.rglob("_Versionen"))


def test_backup_refuses_target_inside_source(tmp_path):
    src = tmp_path / "Dokumente"
    src.mkdir()
    (src / "a.txt").write_text("x")
    rep = backup.run_backup([str(src)], str(src))
    assert rep.copied == 0


def test_cleanup_dry_run_and_apply(tmp_path):
    old, new = tmp_path / "old.tmp", tmp_path / "new.tmp"
    old.write_text("x" * 100)
    new.write_text("y")
    past = time.time() - 3 * 86400
    os.utime(old, (past, past))
    dry = cleanup.clean([str(tmp_path)], dry_run=True)
    assert dry.files == 1 and dry.bytes == 100 and old.exists()
    cleanup.clean([str(tmp_path)], dry_run=False)
    assert not old.exists() and new.exists()


def test_license_free_then_licensed_then_expired():
    d0 = date(2026, 12, 1)
    assert lic.status(d0).state == "free" and not lic.is_pro(d0)
    assert lic.activate("onepc-abcd1-efgh2-ijkl3", d0)
    s = lic.status(d0 + timedelta(days=1))
    assert s.state == "licensed" and s.days_left == 364 and lic.is_pro(d0)
    assert lic.status(d0 + timedelta(days=366)).state == "expired"


def test_pro_features_blocked_without_license(capsys):
    assert cli.main(["clean"]) == 3
    assert cli.main(["backup", "X"]) == 3
    assert cli.main(["scan", "--full"]) == 3
    assert "Jahreslizenz" in capsys.readouterr().out


def test_license_rejects_bad_keys():
    assert not lic.activate("abc")
    assert not lic.activate("")


def test_cli_check_json_runs_anywhere(capsys):
    cli.main(["check", "--json"])
    data = json.loads(capsys.readouterr().out)
    assert len(data["checks"]) == 12


def test_new_checks():
    now = datetime(2026, 12, 1, 12, 0)
    ok = json.dumps({"q": "2026-11-28T10:00:00", "f": None})
    old = json.dumps({"q": "2026-09-01T10:00:00", "f": None})
    assert checks.check_last_scan(fake({"QuickScanEndTime": ok}), now=now).status == "ok"
    assert checks.check_last_scan(fake({"QuickScanEndTime": old}), now=now).status == "fail"
    assert checks.check_last_scan(fake({"QuickScanEndTime": json.dumps({"q": None, "f": None})}), now=now).status == "fail"
    assert checks.check_reboot(fake({"RebootRequired": "True"})).status == "warn"
    assert checks.check_reboot(fake({"RebootRequired": "False"})).status == "ok"
    assert checks.check_windows_version(fake({"BuildNumber": "26100"})).status == "ok"
    assert checks.check_windows_version(fake({"BuildNumber": "19045"})).status == "fail"
    assert checks.check_autostart(fake({"StartupCommand": "6"})).status == "ok"
    assert checks.check_autostart(fake({"StartupCommand": "15"})).status == "warn"
    assert checks.check_autostart(fake({"StartupCommand": "30"})).status == "fail"


def test_largest_files(tmp_path):
    (tmp_path / "a").write_bytes(b"x" * 10)
    (tmp_path / "b").write_bytes(b"x" * 500)
    (tmp_path / "c").write_bytes(b"x" * 50)
    top = cleanup.largest_files(str(tmp_path), 2)
    assert [t[0] for t in top] == [500, 50]


def test_scan_commands():
    from onepc_guard import scan
    seen = []
    scan.start_scan("quick", run=lambda c: seen.append(c) or "done")
    scan.start_scan("full", run=lambda c: seen.append(c) or "done")
    scan.start_scan(path="D:\\Max's Daten", run=lambda c: seen.append(c) or "done")
    assert "QuickScan" in seen[0] and "FullScan" in seen[1]
    assert "CustomScan" in seen[2] and "Max''s" in seen[2]
    assert scan.start_scan(run=lambda c: None) is False


def test_other_antivirus_counts_as_protected():
    run = fake({
        "SecurityCenter2": json.dumps([{"displayName": "Bitdefender", "productState": 266240}]),
        "RealTimeProtectionEnabled": json.dumps({"AntivirusEnabled": False, "RealTimeProtectionEnabled": False}),
    })
    r = checks.check_defender(run)
    assert r.status == "ok" and "Bitdefender" in r.detail


def test_defender_passive_without_other_antivirus_fails():
    run = fake({"RealTimeProtectionEnabled": json.dumps({"AntivirusEnabled": False, "RealTimeProtectionEnabled": False})})
    assert checks.check_defender(run).status == "fail"


def test_update_version_compare():
    from onepc_guard import updater
    assert updater.is_newer("2.2.0", "2.1.0")
    assert updater.is_newer("v2.10.0", "2.9.9")
    assert not updater.is_newer("2.1.0", "2.1.0")
    assert not updater.is_newer("2.0.9", "2.1.0")

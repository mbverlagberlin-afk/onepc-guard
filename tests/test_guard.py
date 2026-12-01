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


def test_backup_state_roundtrip_and_check(tmp_path):
    assert checks.check_backup().status == "fail"
    src = tmp_path / "Dokumente"
    src.mkdir()
    (src / "a.txt").write_text("hallo")
    rep = backup.run_backup([str(src)], str(tmp_path / "nas"))
    assert rep.copied == 1 and rep.errors == 0
    assert (tmp_path / "nas" / "OnePC-Guard-Sicherung" / "Dokumente" / "a.txt").read_text() == "hallo"
    assert checks.check_backup().status == "ok"
    rep2 = backup.run_backup([str(src)], str(tmp_path / "nas"))
    assert rep2.copied == 0 and rep2.skipped == 1


def test_backup_old_state_is_flagged(tmp_path):
    backup.save_state({"last_backup": (datetime.now() - timedelta(days=40)).isoformat()})
    assert checks.check_backup().status == "fail"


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


def test_license_trial_then_expired_then_licensed():
    d0 = date(2026, 12, 1)
    assert lic.status(d0).state == "trial"
    assert lic.status(d0 + timedelta(days=14)).state == "trial"
    assert lic.status(d0 + timedelta(days=15)).state == "expired"
    assert lic.activate("onepc-abcd1-efgh2-ijkl3", d0 + timedelta(days=15))
    s = lic.status(d0 + timedelta(days=16))
    assert s.state == "licensed" and s.days_left == 364


def test_license_rejects_bad_keys():
    assert not lic.activate("abc")
    assert not lic.activate("")


def test_cli_check_json_runs_anywhere(capsys):
    cli.main(["check", "--json"])
    data = json.loads(capsys.readouterr().out)
    assert len(data["checks"]) == 12

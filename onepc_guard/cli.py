"""Kommandozeile: onepc-guard check | scan | clean | backup | license"""

from __future__ import annotations

import argparse
import sys
from typing import Optional, Sequence

from . import __version__, APP_NAME
from . import backup, checks, cleanup, license as lic, scan

ICON = {"ok": "[OK]    ", "warn": "[ACHTUNG]", "fail": "[FEHLER]", "unknown": "[?]     "}


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="onepc-guard", description=f"{APP_NAME} {__version__} – Schutzzentrale für Windows")
    p.add_argument("--version", action="version", version=f"{APP_NAME} {__version__}")
    sub = p.add_subparsers(dest="cmd")
    c = sub.add_parser("check", help="Sicherheitscheck mit 12 Prüfpunkten")
    c.add_argument("--json", action="store_true")
    s = sub.add_parser("scan", help="Virenprüfung mit Microsoft Defender")
    s.add_argument("--full", action="store_true", help="Vollprüfung statt Schnellprüfung")
    s.add_argument("--path", help="nur diesen Ordner prüfen, z. B. Downloads oder einen USB-Stick")
    k = sub.add_parser("clean", help="Temp-Dateien und Browser-Cache aufräumen")
    k.add_argument("--apply", action="store_true", help="wirklich löschen (sonst nur anzeigen)")
    k.add_argument("--largest", metavar="ORDNER", help="stattdessen die 20 größten Dateien in diesem Ordner zeigen")
    b = sub.add_parser("backup", help="Ordner auf Festplatte oder NAS sichern")
    b.add_argument("target", help="Zielordner, z. B. D:\\ oder \\\\NAS\\Sicherung")
    b.add_argument("--source", action="append", help="Quellordner (mehrfach möglich)")
    b.add_argument("--daily", metavar="HH:MM", help="zusätzlich täglich zu dieser Uhrzeit automatisch sichern")
    r = sub.add_parser("restore", help="Sicherung in einen neuen Ordner wiederherstellen (überschreibt nichts)")
    r.add_argument("target", help="Ordner, auf dem die Sicherung liegt")
    r.add_argument("destination", help="Ordner, in den wiederhergestellt wird")
    l = sub.add_parser("license", help="Lizenzstatus anzeigen oder Schlüssel eintragen")
    l.add_argument("--key", help="Lizenzschlüssel aus der Kaufmail")
    sub.add_parser("gui", help="Oberfläche starten (Standard)")
    return p


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = build_parser().parse_args(argv)
    cmd = args.cmd or "gui"
    if cmd == "gui":
        from .gui import run
        return run()
    if cmd == "check":
        res = checks.run_all()
        if args.json:
            print(checks.to_json(res))
        else:
            for r in res:
                print(f"{ICON[r.status]} {r.title}: {r.detail}" + (f"  → {r.hint}" if r.hint and r.status != "ok" else ""))
            print(f"\nSicherheitswert: {checks.score(res)} / 100")
        return 0 if checks.score(res) >= 70 else 1
    if cmd in ("clean", "backup") or (cmd == "scan" and (args.full or args.path)):
        if not lic.is_pro():
            print(lic.NEED_LICENSE)
            return 3
    if cmd == "scan":
        print("Signaturen werden aktualisiert …")
        scan.update_signatures()
        print("Prüfung läuft …")
        if not scan.start_scan("full" if args.full else "quick", path=args.path or ""):
            print("Defender hat die Prüfung nicht gestartet (nur unter Windows möglich).")
            return 2
        found = scan.threats()
        print("Keine Bedrohungen gefunden." if not found else f"{len(found)} Bedrohung(en): " +
              ", ".join(t.get("ThreatName", "?") for t in found))
        return 0 if not found else 1
    if cmd == "clean":
        if args.largest:
            for size, path in cleanup.largest_files(args.largest):
                print(f"{size / 1_048_576:9.1f} MB  {path}")
            return 0
        for name, rep in cleanup.clean_defaults(dry_run=not args.apply).items():
            print(f"{name}: {rep.files} Dateien, {rep.megabytes:.1f} MB" + ("" if args.apply else " (nur Vorschau)"))
        if args.apply:
            cleanup.empty_recycle_bin()
            print("Papierkorb geleert.")
        return 0
    if cmd == "backup":
        rep = backup.run_backup(args.source or backup.default_sources(), args.target)
        print(f"{rep.copied} kopiert, {rep.skipped} unverändert, {rep.errors} Fehler.")
        if args.daily:
            base = f'"{sys.executable}"' if getattr(sys, "frozen", False) else f'"{sys.executable}" -m onepc_guard'
            ok = backup.schedule_daily(f'{base} backup "{args.target}"', args.daily)
            print(f"Tägliche Sicherung um {args.daily} Uhr eingerichtet." if ok else "Die tägliche Aufgabe konnte nicht angelegt werden.")
        return 0 if rep.errors == 0 else 1
    if cmd == "restore":
        rep = backup.restore(args.target, args.destination)
        print(f"{rep.copied} wiederhergestellt, {rep.skipped} bereits vorhanden (nicht überschrieben), {rep.errors} Fehler.")
        return 0 if rep.errors == 0 else 1
    if cmd == "license":
        if args.key:
            ok = lic.activate(args.key)
            print("Lizenz gespeichert." if ok else "Das Format des Schlüssels ist ungültig.")
            if not ok:
                return 1
        print(lic.status().message)
        return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())

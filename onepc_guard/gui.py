"""Deutsche Oberfläche mit tkinter (liegt Python bei, keine weiteren Pakete nötig)."""

from __future__ import annotations

import threading
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

from . import APP_NAME, __version__, backup, checks, cleanup, license as lic, scan, updater

BG, FG, ACCENT = "#0B1B3F", "#FFFFFF", "#2F8BFF"
COLORS = {"ok": "#3DDC84", "warn": "#FFC53D", "fail": "#FF5C5C", "unknown": "#9FB4D8"}
LABEL = {"ok": "in Ordnung", "warn": "Achtung", "fail": "Handlungsbedarf", "unknown": "nicht prüfbar"}
BUY_URL = "https://oneberlinmedia.de/shop/onepc-guard/"


class App(tk.Tk):
    def __init__(self) -> None:
        super().__init__()
        self.title(f"{APP_NAME} {__version__}")
        self.configure(bg=BG)
        self.geometry("820x640")
        self.minsize(720, 560)

        head = tk.Frame(self, bg=BG)
        head.pack(fill="x", padx=24, pady=(20, 8))
        self.score_var = tk.StringVar(value="–")
        tk.Label(head, textvariable=self.score_var, font=("Segoe UI", 54, "bold"), fg=ACCENT, bg=BG).pack(side="left")
        txt = tk.Frame(head, bg=BG)
        txt.pack(side="left", padx=16)
        tk.Label(txt, text="Sicherheitswert", font=("Segoe UI", 16, "bold"), fg=FG, bg=BG).pack(anchor="w")
        self.lic_var = tk.StringVar()
        tk.Label(txt, textvariable=self.lic_var, fg="#D3E0F5", bg=BG).pack(anchor="w")

        bar = tk.Frame(self, bg=BG)
        bar.pack(fill="x", padx=24, pady=8)
        for label, cmd in (("Sicherheitscheck", self.do_check), ("Virenprüfung", self.do_scan),
                           ("Aufräumen", self.do_clean), ("Sicherung", self.do_backup), ("Lizenz", self.do_license)):
            ttk.Button(bar, text=label, command=cmd).pack(side="left", padx=(0, 8))

        self.tree = ttk.Treeview(self, columns=("status", "detail"), show="tree headings", height=14)
        self.tree.heading("#0", text="Prüfpunkt")
        self.tree.heading("status", text="Ergebnis")
        self.tree.heading("detail", text="Details")
        self.tree.column("#0", width=230)
        self.tree.column("status", width=120)
        self.tree.column("detail", width=420)
        for k, c in COLORS.items():
            self.tree.tag_configure(k, foreground=c)
        self.tree.pack(fill="both", expand=True, padx=24, pady=8)

        self.msg = tk.StringVar(value="Bereit.")
        tk.Label(self, textvariable=self.msg, anchor="w", fg="#D3E0F5", bg=BG).pack(fill="x", padx=24, pady=(0, 14))
        self.refresh_license()
        self.after(300, self.do_check)
        self.after(1500, self.check_update)

    def bg(self, work, done=None):
        def target():
            try:
                res = work()
            except Exception as exc:  # noqa: BLE001 – Oberfläche soll nie abstürzen
                res, err = None, exc
                self.after(0, lambda: self.msg.set(f"Fehler: {err}"))
                return
            if done:
                self.after(0, lambda: done(res))
        threading.Thread(target=target, daemon=True).start()

    def check_update(self) -> None:
        def done(res):
            if not res:
                return
            version, url = res
            if messagebox.askyesno(APP_NAME, f"Version {version} ist verfügbar (installiert: {__version__}).\n\nJetzt aktualisieren? Dein Lizenzschlüssel bleibt erhalten."):
                self.run_update(url)
        self.bg(updater.check, done)

    def run_update(self, url: str) -> None:
        if not updater.can_self_update():
            import webbrowser
            webbrowser.open(updater.FALLBACK_PAGE)
            return
        self.msg.set("Update wird geladen …")

        def work():
            return updater.apply(url, lambda p: self.after(0, lambda: self.msg.set(f"Update wird geladen … {p} %")))

        def done(ok):
            if ok:
                self.destroy()
            else:
                self.msg.set("Das Update konnte nicht installiert werden.")
        self.bg(work, done)

    def refresh_license(self) -> None:
        self.lic_var.set(lic.status().message)

    def do_check(self) -> None:
        self.msg.set("Prüfung läuft …")
        self.bg(checks.run_all, self.show_results)

    def show_results(self, res) -> None:
        self.tree.delete(*self.tree.get_children())
        for r in res:
            self.tree.insert("", "end", text=r.title, values=(LABEL[r.status], r.detail + (f"  → {r.hint}" if r.hint and r.status != "ok" else "")), tags=(r.status,))
        self.score_var.set(str(checks.score(res)))
        self.msg.set("Sicherheitscheck abgeschlossen.")

    def do_scan(self) -> None:
        self.msg.set("Defender prüft … das kann einige Minuten dauern.")
        def work():
            scan.update_signatures()
            ok = scan.start_scan("quick")
            return ok, scan.threats()
        def done(r):
            ok, found = r
            self.msg.set("Defender hat die Prüfung nicht gestartet." if not ok else
                         ("Keine Bedrohungen gefunden." if not found else f"{len(found)} Bedrohung(en) gefunden – bitte in der Windows-Sicherheit bearbeiten."))
        self.bg(work, done)

    def need_pro(self) -> bool:
        if lic.is_pro():
            return False
        if messagebox.askyesno(APP_NAME, "Diese Funktion gehört zur Jahreslizenz (19,99 € für 1 PC).\n\nShop jetzt öffnen?"):
            import webbrowser
            webbrowser.open("https://oneberlinmedia.de/shop/onepc-guard/")
        return True

    def do_clean(self) -> None:
        if self.need_pro():
            return
        prev = cleanup.clean_defaults(dry_run=True)
        total = sum(r.bytes for r in prev.values()) / 1_048_576
        n = sum(r.files for r in prev.values())
        if not n:
            self.msg.set("Nichts zum Aufräumen gefunden.")
            return
        if messagebox.askyesno(APP_NAME, f"{n} Dateien ({total:.0f} MB) löschen?\n\nTemporäre Dateien und Browser-Cache, älter als 1 Tag."):
            self.msg.set("Räume auf …")
            def work():
                cleanup.clean_defaults(dry_run=False)
                cleanup.empty_recycle_bin()
            self.bg(work, lambda _r: (self.msg.set(f"{total:.0f} MB aufgeräumt."), self.do_check()))

    def do_backup(self) -> None:
        if self.need_pro():
            return
        target = filedialog.askdirectory(title="Zielordner für die Sicherung (Festplatte oder NAS)")
        if not target:
            return
        self.msg.set("Sicherung läuft …")
        self.bg(lambda: backup.run_backup(backup.default_sources(), target),
                lambda r: (self.msg.set(f"Sicherung fertig: {r.copied} kopiert, {r.skipped} unverändert, {r.errors} Fehler."), self.offer_daily(target), self.do_check()))

    def offer_daily(self, target: str) -> None:
        import sys
        if messagebox.askyesno(APP_NAME, "Soll die Sicherung ab jetzt täglich um 20:00 Uhr automatisch laufen?\n(Auch wenn OnePC Guard geschlossen ist.)"):
            base = f'"{sys.executable}"' if getattr(sys, "frozen", False) else f'"{sys.executable}" -m onepc_guard'
            ok = backup.schedule_daily(f'{base} backup "{target}"', "20:00")
            self.msg.set("Tägliche Sicherung eingerichtet." if ok else "Die tägliche Aufgabe konnte nicht angelegt werden.")

    def do_license(self) -> None:
        win = tk.Toplevel(self)
        win.title("Lizenz")
        win.configure(bg=BG)
        tk.Label(win, text=lic.status().message, fg=FG, bg=BG).pack(padx=20, pady=(16, 6))
        entry = ttk.Entry(win, width=40)
        entry.pack(padx=20, pady=6)
        def save():
            if lic.activate(entry.get()):
                self.refresh_license()
                win.destroy()
            else:
                messagebox.showerror(APP_NAME, "Das Format des Schlüssels ist ungültig.")
        ttk.Button(win, text="Schlüssel speichern", command=save).pack(pady=6)
        import webbrowser
        ttk.Button(win, text="Lizenz kaufen (19,99 €)", command=lambda: webbrowser.open(BUY_URL)).pack(pady=(0, 16))


def run() -> int:
    App().mainloop()
    return 0

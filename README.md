<p align="center"><img src="assets/onepc-guard-icon.png" width="120" alt="OnePC Guard"></p>

# OnePC Guard

**Die Schutzzentrale für Windows** – Sicherheitscheck, Virenprüfung, Aufräumen und automatische Sicherung in einem Programm. Komplett auf Deutsch. Von [OneBerlin](https://oneberlinmedia.de/software/onepc-guard/).

![OnePC Guard](assets/onepc-guard-oberflaeche.png)

*Darstellung der Oberfläche.*

## Was es kann

| Funktion | Beschreibung |
|---|---|
| **Sicherheitscheck** | 12 Prüfpunkte, Sicherheitswert von 0 bis 100: Virenschutz, Virensignaturen, letzte Virenprüfung, Firewall, Windows-Updates, ausstehender Neustart, Benutzerkontensteuerung, Remotedesktop, BitLocker, Windows-Version, Speicherplatz, Autostart-Programme |
| **Virenprüfung** | Schnellprüfung, Vollprüfung oder gezielt ein Ordner (Downloads, USB-Stick) mit dem in Windows integrierten Microsoft Defender, inkl. Signatur-Update. Keine eigene Virendatenbank |
| **Aufräumen** | Temp-Dateien (Benutzer und Windows), Browser-Cache (Chrome, Edge, Firefox), Absturzberichte, Papierkorb; nur Dateien älter als 1 Tag, vorher mit Vorschau. Findet außerdem die größten Dateien |
| **Sicherung** | Ordner (Dokumente, Desktop, Bilder) auf Festplatte oder NAS, auf Wunsch täglich über die Windows-Aufgabenplanung. Geänderte Dateien bleiben als ältere Fassung in `_Versionen` erhalten, am Ziel wird nichts gelöscht. Die Wiederherstellung überschreibt nie vorhandene Dateien |

Nicht prüfbare Punkte (z. B. BitLocker unter Windows Home) zählen nicht in den Sicherheitswert.

## Lizenz

**Ohne Lizenz** (kostenlos): Sicherheitscheck, Schnellprüfung und Wiederherstellung.

**Mit Jahreslizenz** für 1 PC, **19,99 €** im [OneBerlin-Shop](https://oneberlinmedia.de/shop/onepc-guard/): zusätzlich vollständige und gezielte Virenprüfung, Aufräumen und Sicherung. Den Lizenzschlüssel bekommen Sie per E-Mail.

## Download

Fertige Version: [Releases](https://github.com/mbverlagberlin-afk/onepc-guard/releases) (Windows 10 und 11, `OnePC-Guard-Setup-<Version>.zip`).

## Aus dem Quelltext starten

Python 3.10 oder neuer unter Windows, keine weiteren Pakete nötig.

```
python -m onepc_guard            # Oberfläche
python -m onepc_guard check      # Sicherheitscheck in der Konsole
python -m onepc_guard check --json
python -m onepc_guard scan [--full] [--path D:\\]
python -m onepc_guard clean [--apply] [--largest ORDNER]
python -m onepc_guard backup D:\ [--source C:\Users\Ich\Dokumente] [--daily 20:00]
python -m onepc_guard restore D:\ C:\Wiederhergestellt
python -m onepc_guard license [--key SCHLÜSSEL]
```

## Entwickeln und testen

```
pip install -r requirements-dev.txt
pytest
```

Die Prüfungen laufen über PowerShell und sind in den Tests durch eine Attrappe ersetzt, sie laufen daher auch unter Linux und macOS. Unter Windows führt `python -m onepc_guard check` die echten Prüfungen aus. Einige (z. B. BitLocker) brauchen Administratorrechte, sonst gelten sie als „nicht prüfbar“.

## Exe bauen

`build.ps1` baut mit PyInstaller `dist\OnePC-Guard\OnePC-Guard.exe`. Beim Pushen eines Tags wie `v2.0.0` baut GitHub Actions die Version und hängt sie an das Release an.

## Hinweis zur Lizenzprüfung

Version 2.0 prüft das Format des Schlüssels lokal und speichert ihn. Die wöchentliche Online-Prüfung gegen den Shop (mit 30 Tagen Offline-Betrieb) ist vorbereitet (`VERIFY_URL` in `onepc_guard/license.py`), aber noch nicht aktiv. Dafür braucht der Shop eine Prüf-Schnittstelle.

## Support

support@oneberlinmedia.de · [oneberlinmedia.de/software/support](https://oneberlinmedia.de/software/support/)

© MB Verlag & Media Sounds, Michel Nörenberg, Berlin. Alle Rechte vorbehalten.

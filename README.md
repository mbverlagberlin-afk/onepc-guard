<p align="center"><img src="assets/onepc-guard-icon.png" width="120" alt="OnePC Guard"></p>

# OnePC Guard

**Die Schutzzentrale für Windows** – Sicherheitscheck, Virenprüfung, Aufräumen und automatische Sicherung in einem Programm. Komplett auf Deutsch. Von [OneBerlin](https://oneberlinmedia.de/software/onepc-guard/).

![OnePC Guard](assets/onepc-guard-programm.png)

*Darstellung der Oberfläche.*

## Was es kann

| Funktion | Beschreibung |
|---|---|
| **Sicherheitscheck** | 12 Prüfpunkte, Sicherheitswert von 0 bis 100: Defender, Virensignaturen, Firewall, Windows-Updates, Benutzerkontensteuerung, Laufwerksverschlüsselung, Sicherer Start, SMBv1, Remotedesktop, Gastkonto, freier Speicher, Datensicherung |
| **Virenprüfung** | Schnell- oder Vollprüfung mit dem in Windows integrierten Microsoft Defender, inkl. Signatur-Update |
| **Aufräumen** | Temp-Dateien und Browser-Cache (Chrome, Edge, Firefox), nur Dateien älter als 1 Tag, vorher mit Vorschau |
| **Sicherung** | Ordner (Dokumente, Desktop, Bilder) auf Festplatte oder NAS spiegeln, es wird nichts am Ziel gelöscht |

Nicht prüfbare Punkte (z. B. BitLocker unter Windows Home) zählen nicht in den Sicherheitswert.

## Lizenz

14 Tage kostenlos testen, danach Jahreslizenz für 1 PC: **19,99 €** im [OneBerlin-Shop](https://oneberlinmedia.de/shop/onepc-guard/). Den Lizenzschlüssel bekommen Sie per E-Mail.

## Download

Fertige Version: [Releases](https://github.com/mbverlagberlin-afk/onepc-guard/releases) (Windows 10 und 11, `OnePC-Guard-Setup-<Version>.zip`).

## Aus dem Quelltext starten

Python 3.10 oder neuer unter Windows, keine weiteren Pakete nötig.

```
python -m onepc_guard            # Oberfläche
python -m onepc_guard check      # Sicherheitscheck in der Konsole
python -m onepc_guard check --json
python -m onepc_guard scan [--full]
python -m onepc_guard clean [--apply]
python -m onepc_guard backup D:\ [--source C:\Users\Ich\Dokumente]
python -m onepc_guard license [--key SCHLÜSSEL]
```

## Entwickeln und testen

```
pip install -r requirements-dev.txt
pytest
```

Die Prüfungen laufen über PowerShell und sind in den Tests durch eine Attrappe ersetzt, sie laufen daher auch unter Linux und macOS. Unter Windows führt `python -m onepc_guard check` die echten Prüfungen aus. Einige (BitLocker, SMBv1, Sicherer Start) brauchen Administratorrechte, sonst gelten sie als „nicht prüfbar“.

## Exe bauen

`build.ps1` baut mit PyInstaller `dist\OnePC-Guard\OnePC-Guard.exe`. Beim Pushen eines Tags wie `v2.0.0` baut GitHub Actions die Version und hängt sie an das Release an.

## Hinweis zur Lizenzprüfung

Version 2.0 prüft das Format des Schlüssels lokal und speichert ihn. Eine Online-Prüfung gegen den Shop ist vorbereitet (`VERIFY_URL` in `onepc_guard/license.py`), aber noch nicht aktiv.

## Support

support@oneberlinmedia.de · [oneberlinmedia.de/software/support](https://oneberlinmedia.de/software/support/)

© MB Verlag & Media Sounds, Michel Nörenberg, Berlin. Alle Rechte vorbehalten.

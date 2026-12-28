# Rundumheld

Windows-Programm zum Prüfen, Aufräumen, Reparieren und Sichern. Nachfolger von OnePC Guard, kostenlos mit allen Funktionen. Wer mag, zahlt freiwillig (oneberlinmedia.de/software/#unterstuetzen).

## Funktionen

| Bereich | Was es kann |
|---|---|
| Übersicht | Bewertung, Rundum-Pflege, wöchentlicher Zeitplan |
| Sicherheit, Virenprüfung (Microsoft Defender) | Check, Schnellprüfung, vollständige Prüfung, Ordner, Definitionen |
| Privatsphäre, Autostart, Programme, Reparieren, Passwörter | ansehen und ändern |
| Aufräumen, doppelte und große Dateien | suchen, entfernen, Schredder |
| Daten vom Handy | empfangen, ansehen, einsortieren |
| Sicherung | sichern, Zeitplan, wiederherstellen |
| Mein PC, Netzwerk | Anzeigen, Optimieren, PDF-Bericht, Verbindungstest, WLAN-Passwörter |

Alles ist frei. Einen Lizenzschlüssel brauchen nur die OnePC-App und HolDir Plus (ohne Werbung). Vorhandene Schlüssel nie löschen.

Rundumheld ist kein eigenes Antivirenprogramm, es steuert Microsoft Defender. Bitte auf der Webseite auch so beschreiben.

Der Name steht in `src/lib/brand.js` und `package.json`. Diese Kennungen dürfen sich nicht ändern, sonst verlieren Kunden Lizenz oder Update: `appId`, `product`, `publicKey`, Schlüssel mit `OPC-`.

## Neue Version veröffentlichen

1. In `package.json` die `version` erhöhen und in `CHANGELOG.md` einen gleichnamigen Abschnitt ergänzen.
2. Pushen. GitHub Actions baut und testet auf Windows, veröffentlicht aber nichts.
3. Die Änderungen per Pull Request nach `main` übernehmen. Ist die Versionsnummer neu, baut, testet und veröffentlicht GitHub Actions sie von selbst. Danach holen sich alle Programme ab 1.1.0 das Update.
4. Version und Link auf den Seiten HolDirSoftware, Rundumheld und Downloads nachziehen.

Keine ZIP-Datei an ein Release hängen: Die Python-Versionen 2.x würden sie laden und daran scheitern. Wer 2.x nutzt, installiert Rundumheld einmal von Hand.

## OnePC-App (Handy)

- Wird vom Lizenz-Plugin unter `/onepc-app/` bereitgestellt (Plugin ab 1.1.0, „schöne“ Permalinks müssen aktiv sein).
- Kunden melden sich mit E-Mail-Adresse und Lizenzschlüssel aus der Bestellung an (kein Kundenkonto nötig) oder mit ihrem Kundenkonto. Angezeigt werden alle PCs mit Lizenzen auf diese E-Mail-Adresse. Im Kundenkonto erscheint zusätzlich der Menüpunkt „OnePC-App“.
- Android-App: `onepc-android/` (APK im Release `android-v…`).
- Der PC meldet sich jede Minute beim Shop (nur bei eingeschalteter Verbindung) und holt Aufträge ab; es wird kein Port am PC geöffnet. Aufträge verfallen nach 6 Stunden, wenn der PC nicht erreichbar ist.
- Auf dem Handy über „Zum Home-Bildschirm“ (iPhone: Teilen-Menü; Android: Browsermenü) als App installieren.
- Sicherheits- oder Cache-Plugins dürfen `/wp-json/onepc/` und `/onepc-app/` nicht blockieren bzw. zwischenspeichern.

## Daten vom Handy (App Rundumheld Mobil)

- Die Android-App liegt im öffentlichen Projekt `eigener-app-store-auf-webseite` unter `rundumheld-mobil/`.
- Der PC lauscht nur, solange der Empfang eingeschaltet ist (TCP 47800, UDP 47801, nur eigenes Netz). Nach einer Stunde ohne Übertragung schaltet er sich ab.
- Verbunden wird einmal mit einem Code, ohne Konto und ohne Server. Die Dateien landen in „Vom Handy“ im Benutzerordner.
- Wer das Protokoll in `src/lib/phone.js` ändert, muss die App mitziehen. „Handy und PC“ in GitHub Actions prüft beide zusammen.

## Lizenzen verwalten

*WooCommerce → Lizenzen*: suchen, sperren/entsperren, „PCs zurücksetzen“ (wenn ein Kunde einen neuen PC hat und den alten nicht mehr deaktivieren kann), Lizenzen von Hand erstellen.
Bei Stornierung oder Rückerstattung einer Bestellung werden deren Schlüssel automatisch gesperrt. Das Programm prüft die Lizenz alle 7 Tage online und funktioniert bis zu 30 Tage ohne Internet.

Die Lizenzen sind mit einer digitalen Signatur (Ed25519) geschützt: Nur dein Server kann gültige Lizenzen ausstellen.

## Vor dem Verkauf unbedingt erledigen

- **Code-Signatur-Zertifikat:** Ohne Signatur zeigt Windows beim Installieren „Der Computer wurde durch Windows geschützt“ (SmartScreen). Für Verkaufssoftware ist ein Code-Signing-Zertifikat (OV/EV, ca. 200–500 €/Jahr) praktisch Pflicht. electron-builder signiert automatisch, wenn `CSC_LINK`/`CSC_KEY_PASSWORD` als GitHub-Secrets gesetzt sind (bzw. Azure Trusted Signing).
- **Auf echten PCs testen:** Windows 10 und 11, mit und ohne Administratorrechte, mit Microsoft Defender und mit einem anderen Virenschutz.
- **Rechtliches prüfen lassen:** Lizenzvertrag `build/eula.txt` ist eine Vorlage. Datenschutzerklärung der Website um die Lizenzprüfung ergänzen (übertragen werden Lizenzschlüssel, anonyme Gerätekennung und Gerätename). Produktbeschreibung ohne Heilsversprechen („100 % Schutz“ o. Ä.).

## Entwicklung

```
npm install
npm test          # Tests (laufen auch unter Linux/Mac)
npm start         # Programm starten (Windows)
npm run dist      # Installer bauen (Windows)
node marketing/screenshots.js   # Bildschirmfotos mit Beispieldaten
```

Aufbau: `src/main.js` (Hauptprozess und Funktionen), `src/lib/*` (Sicherheitscheck, Scan, Aufräumen, Sicherung, Lizenz), `src/renderer/*` (Oberfläche), `config/app.json` (Shop-Adressen, öffentlicher Schlüssel).
Das Programm verlangt Administratorrechte (für Virenprüfung, Windows-Temp, geplante Sicherung und Autostart über die Aufgabenplanung).
Module: `src/lib/remote.js` (Verbindung zur App), `src/lib/updater.js` (automatische Updates).

'use strict';

const { spawn } = require('child_process');
const { isWindows, runPowerShell } = require('./powershell');

// Fest hinterlegte Reparaturen. Aus der Oberfläche kommt nur die Kennung.
const TASKS = {
    restorepoint: {
        title: 'Wiederherstellungspunkt anlegen',
        detail: 'Merkt sich den jetzigen Zustand von Windows. Vor größeren Änderungen empfohlen.',
        ps: `Enable-ComputerRestore -Drive ($env:SystemDrive + '\\') -ErrorAction Stop
$before = (Get-ComputerRestorePoint -ErrorAction SilentlyContinue | Measure-Object).Count
Checkpoint-Computer -Description 'Rundumheld' -RestorePointType MODIFY_SETTINGS -WarningVariable w -WarningAction SilentlyContinue -ErrorAction Stop
if ($w) { 'recent' } else { 'ok' }`,
        messages: { recent: 'Windows legt höchstens alle 24 Stunden einen Punkt an. Es gibt schon einen aktuellen.' },
        timeout: 10,
    },
    sfc: {
        title: 'Windows-Dateien prüfen und reparieren',
        detail: 'Ersetzt beschädigte Systemdateien (sfc /scannow). Dauert 10 bis 30 Minuten.',
        cmd: ['sfc.exe', ['/scannow']], timeout: 90,
    },
    dism: {
        title: 'Windows-Abbild reparieren',
        detail: 'Holt fehlende Teile von Windows Update (DISM). Sinnvoll, wenn die Dateiprüfung nicht alles reparieren konnte.',
        cmd: ['dism.exe', ['/Online', '/Cleanup-Image', '/RestoreHealth']], timeout: 120,
    },
    diskscan: {
        title: 'Laufwerk auf Fehler prüfen',
        detail: 'Prüft das Windows-Laufwerk im laufenden Betrieb, ohne etwas zu verändern.',
        ps: `(Repair-Volume -DriveLetter $env:SystemDrive.Substring(0,1) -Scan -ErrorAction Stop).ToString()`,
        messages: { NoErrorsFound: 'Keine Fehler gefunden.' },
        otherIsProblem: 'Es wurden Fehler gefunden. Sichere deine Daten und starte den PC neu, Windows repariert dann beim Start.',
        timeout: 60,
    },
    updatecache: {
        title: 'Windows Update zurücksetzen',
        detail: 'Leert den Update-Zwischenspeicher. Hilft, wenn Updates hängen bleiben.',
        ps: `Stop-Service wuauserv, bits -Force -ErrorAction Stop
try { Remove-Item (Join-Path $env:SystemRoot 'SoftwareDistribution\\Download\\*') -Recurse -Force -ErrorAction SilentlyContinue }
finally { Start-Service bits, wuauserv -ErrorAction SilentlyContinue }
'ok'`,
        timeout: 10,
    },
    dns: {
        title: 'DNS-Zwischenspeicher leeren',
        detail: 'Hilft, wenn einzelne Webseiten nicht laden.',
        ps: `Clear-DnsClientCache -ErrorAction Stop; 'ok'`, timeout: 2,
    },
    network: {
        title: 'Netzwerk zurücksetzen',
        detail: 'Setzt Winsock und TCP/IP auf den Auslieferungszustand. Danach ist ein Neustart nötig.',
        ps: `netsh winsock reset | Out-Null
netsh int ip reset | Out-Null
'reboot'`,
        messages: { reboot: 'Fertig. Bitte starte den PC neu.' }, confirm: true, timeout: 5,
    },
    iconcache: {
        title: 'Symbole und Taskleiste reparieren',
        detail: 'Baut den Symbol-Zwischenspeicher neu auf und startet den Explorer neu. Offene Ordnerfenster schließen sich.',
        ps: `Stop-Process -Name explorer -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 800
Remove-Item (Join-Path $env:LOCALAPPDATA 'Microsoft\\Windows\\Explorer\\iconcache_*.db') -Force -ErrorAction SilentlyContinue
if (-not (Get-Process explorer -ErrorAction SilentlyContinue)) { Start-Process explorer.exe }
'ok'`,
        confirm: true, timeout: 2,
    },
    spooler: {
        title: 'Druckerwarteschlange leeren',
        detail: 'Entfernt hängende Druckaufträge und startet den Druckdienst neu.',
        ps: `Stop-Service spooler -Force -ErrorAction Stop
try { Remove-Item (Join-Path $env:SystemRoot 'System32\\spool\\PRINTERS\\*') -Force -ErrorAction SilentlyContinue }
finally { Start-Service spooler }
'ok'`,
        timeout: 3,
    },
};

let running = null;

function list() {
    return Object.entries(TASKS).map(([id, t]) => ({ id, title: t.title, detail: t.detail, confirm: Boolean(t.confirm), running: running === id }));
}

function interpret(task, output) {
    const value = String(output || '').trim().split(/\r?\n/).pop() || '';
    if (task.messages && task.messages[value]) {
        return { ok: true, message: task.messages[value] };
    }
    if (task.otherIsProblem) {
        return { ok: false, message: task.otherIsProblem };
    }
    return { ok: true, message: 'Erledigt.' };
}

/** Prozentangaben aus sfc (UTF-16) und DISM, unabhängig von der Sprache. */
function parsePercent(text) {
    const all = [...String(text).replace(/\0/g, '').matchAll(/(\d{1,3})(?:[.,]\d+)?\s?%/g)];
    return all.length ? Math.min(100, Number(all[all.length - 1][1])) : null;
}

function runCommand(task, onProgress) {
    return new Promise((resolve, reject) => {
        const child = spawn(task.cmd[0], task.cmd[1], { windowsHide: true });
        const timer = setTimeout(() => child.kill(), task.timeout * 60000);
        child.stdout.on('data', (chunk) => {
            const percent = parsePercent(chunk.toString('latin1'));
            if (percent !== null) {
                onProgress(percent);
            }
        });
        child.on('error', reject);
        child.on('close', (code) => {
            clearTimeout(timer);
            if (code === 0) {
                resolve({ ok: true, message: 'Fertig. Windows hat die Prüfung abgeschlossen.' });
            } else if (code === 3010) {
                resolve({ ok: true, message: 'Fertig. Bitte starte den PC neu.' });
            } else {
                resolve({ ok: false, message: `Windows hat die Reparatur mit Code ${code} beendet. Starte den PC neu und versuche es noch einmal. Einzelheiten stehen in C:\\Windows\\Logs\\CBS\\CBS.log.` });
            }
        });
    });
}

async function run(id, onProgress = () => {}) {
    const task = Object.hasOwn(TASKS, id) ? TASKS[id] : null;
    if (!task) {
        throw new Error('Unbekannte Reparatur.');
    }
    if (!isWindows) {
        throw new Error('Reparaturen gibt es nur unter Windows.');
    }
    if (running) {
        throw new Error('Es läuft schon eine Reparatur. Bitte warte, bis sie fertig ist.');
    }
    running = id;
    try {
        if (task.cmd) {
            return await runCommand(task, onProgress);
        }
        const script = "$ErrorActionPreference = 'Continue'\n" + task.ps;
        return interpret(task, await runPowerShell(script, { timeout: task.timeout * 60000 }));
    } finally {
        running = null;
    }
}

module.exports = { list, run, interpret, parsePercent, TASKS };

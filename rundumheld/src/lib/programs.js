'use strict';

const { execFile, spawn } = require('child_process');
const { isWindows, runPowerShellJson } = require('./powershell');

const LIST_SCRIPT = String.raw`
$paths = @(
    @('hklm', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall'),
    @('hklm32', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall'),
    @('hkcu', 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'))
$out = New-Object System.Collections.ArrayList
foreach ($p in $paths) {
    Get-ChildItem -LiteralPath $p[1] -ErrorAction SilentlyContinue | ForEach-Object {
        $k = $_
        $name = [string]$k.GetValue('DisplayName')
        $cmd = [string]$k.GetValue('UninstallString')
        if ($name -and $cmd -and $k.GetValue('SystemComponent') -ne 1 -and -not $k.GetValue('ParentKeyName')) {
            [void]$out.Add(@{
                id = $p[0] + '|' + $k.PSChildName
                name = $name
                version = [string]$k.GetValue('DisplayVersion')
                publisher = [string]$k.GetValue('Publisher')
                sizeKb = [double]$(if ($k.GetValue('EstimatedSize')) { $k.GetValue('EstimatedSize') } else { 0 })
                installed = [string]$k.GetValue('InstallDate')
                uninstall = $cmd
            })
        }
    }
}
ConvertTo-Json -InputObject @($out) -Depth 3 -Compress`;

let cache = [];

async function list() {
    const items = (await runPowerShellJson(LIST_SCRIPT)) || [];
    const seen = new Set();
    cache = items.filter((p) => {
        const key = p.name + '|' + p.version;
        return !seen.has(key) && seen.add(key);
    }).sort((a, b) => a.name.localeCompare(b.name, 'de'));
    return cache.map(({ uninstall, ...rest }) => rest);
}

/** Zerlegt den UninstallString in Programm und Argumente. MSI wird immer als Entfernen (/X) gestartet. */
function parseUninstall(command) {
    const text = String(command).trim();
    const msi = /msiexec(?:\.exe)?"?\s.*?(\{[0-9a-f-]{36}\})/i.exec(text);
    if (msi) {
        return { file: 'msiexec.exe', args: '/X' + msi[1] };
    }
    const m = /^"([^"]+)"\s*(.*)$/.exec(text) || /^(.+?\.exe)(?:\s+(.*))?$/i.exec(text) || /^(\S+)\s*(.*)$/.exec(text);
    return m ? { file: m[1], args: m[2] || '' } : null;
}

/** Startet das eigene Deinstallationsprogramm des Herstellers (mit dessen Rückfragen). */
function uninstall(id) {
    const program = cache.find((p) => p.id === id);
    const cmd = program && parseUninstall(program.uninstall);
    if (!cmd || !isWindows) {
        return Promise.reject(new Error('Dieses Programm kann hier nicht entfernt werden.'));
    }
    return new Promise((resolve, reject) => {
        // argv0 selbst in Anführungszeichen, weil Windows die Argumente hier unverändert bekommt.
        const child = spawn(cmd.file, cmd.args ? [cmd.args] : [], { windowsVerbatimArguments: true, argv0: `"${cmd.file}"` });
        child.on('error', () => reject(new Error('Das Deinstallationsprogramm ließ sich nicht starten.')));
        child.on('close', () => resolve(true));
    });
}

/* Programm-Updates über den Windows-Paketmanager winget ------------------- */

function winget(args, { timeout = 180000, onLine } = {}) {
    return new Promise((resolve, reject) => {
        if (!isWindows) {
            reject(new Error('Nur unter Windows verfügbar.'));
            return;
        }
        const child = execFile('winget.exe', args, { timeout, windowsHide: true, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 }, (error, stdout) => {
            if (error && error.code === 'ENOENT') {
                const e = new Error('Der Windows-Paketmanager (winget) fehlt. Installiere im Microsoft Store den „App-Installer“.');
                e.code = 'NO_WINGET';
                reject(e);
                return;
            }
            resolve({ code: error ? error.code : 0, output: stdout || '' });
        });
        if (onLine) {
            child.stdout.on('data', (chunk) => onLine(String(chunk)));
        }
    });
}

/**
 * Liest die Tabelle von "winget upgrade". Die Spaltennamen sind übersetzt, die
 * Reihenfolge ist fest: Name, ID, Version, Verfügbar, Quelle.
 */
function parseUpgrades(output) {
    const lines = String(output).split(/\r?\n/).map((l) => l.slice(l.lastIndexOf('\r') + 1));
    const result = [];
    for (let i = 1; i < lines.length; i++) {
        if (!/^-{10,}\s*$/.test(lines[i])) {
            continue;
        }
        const starts = [...lines[i - 1].matchAll(/\S+/g)].map((m) => m.index);
        if (starts.length < 4) {
            continue;
        }
        for (let j = i + 1; j < lines.length; j++) {
            const line = lines[j];
            const cell = (n) => line.slice(starts[n], starts[n + 1]).trim();
            const row = { name: cell(0), id: cell(1), version: cell(2), available: cell(3) };
            // Ende der Tabelle: Summenzeile oder Leerzeile.
            if (!line.trim() || !row.available || /\s/.test(row.id) || !/^[\w.+-]+$/.test(row.id)) {
                if (!line.trim() || !row.available) {
                    break;
                }
                continue;
            }
            result.push(row);
        }
    }
    const seen = new Set();
    return result.filter((r) => !seen.has(r.id) && seen.add(r.id));
}

async function upgrades() {
    const { output } = await winget(['upgrade', '--source', 'winget', '--accept-source-agreements', '--disable-interactivity']);
    return parseUpgrades(output);
}

async function upgrade(id) {
    if (!/^[\w.+-]+$/.test(String(id))) {
        throw new Error('Ungültige Programmkennung.');
    }
    const { code } = await winget(['upgrade', '--id', id, '--exact', '--source', 'winget', '--silent',
        '--accept-source-agreements', '--accept-package-agreements', '--disable-interactivity'], { timeout: 30 * 60 * 1000 });
    if (code !== 0) {
        throw new Error('Das Update wurde nicht installiert. Schließe das Programm und versuche es noch einmal.');
    }
    return true;
}

module.exports = { list, uninstall, upgrades, upgrade, parseUninstall, parseUpgrades };

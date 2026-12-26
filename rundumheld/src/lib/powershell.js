'use strict';

const { execFile } = require('child_process');

const isWindows = process.platform === 'win32';

/** Holt den Meldungstext aus der XML-Ausgabe (CLIXML), die PowerShell als Fehler liefert. */
function readableError(stderr) {
    const text = String(stderr || '');
    if (!text.includes('#< CLIXML')) {
        return text.trim();
    }
    return [...text.matchAll(/<S S="Error">([^<]*)<\/S>/g)].map((m) => m[1]).join('')
        .replace(/_x([0-9A-F]{4})_/g, (all, hex) => String.fromCharCode(parseInt(hex, 16)))
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
        .split(/\r?\n/)[0].trim();
}

/**
 * Führt ein PowerShell-Skript aus. Das Skript wird als -EncodedCommand
 * übergeben, damit keine Anführungszeichen maskiert werden müssen.
 */
function runPowerShell(script, { timeout = 120000 } = {}) {
    if (!isWindows) {
        return Promise.reject(new Error('PowerShell ist nur unter Windows verfügbar.'));
    }

    const full = '$ProgressPreference = "SilentlyContinue"\n'
        + '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\n'
        + script;
    const encoded = Buffer.from(full, 'utf16le').toString('base64');

    return new Promise((resolve, reject) => {
        execFile(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
            { timeout, windowsHide: true, maxBuffer: 20 * 1024 * 1024 },
            (error, stdout, stderr) => {
                if (error) {
                    reject(new Error(readableError(stderr) || 'Windows hat den Vorgang nicht ausgeführt.'));
                    return;
                }
                resolve(stdout.trim());
            }
        );
    });
}

async function runPowerShellJson(script, options) {
    const output = await runPowerShell(script, options);
    if (!output) {
        return null;
    }
    return JSON.parse(output);
}

module.exports = { isWindows, readableError, runPowerShell, runPowerShellJson };

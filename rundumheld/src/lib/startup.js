'use strict';

const { runPowerShell, runPowerShellJson } = require('./powershell');

/*
 * Autostart-Manager. Einträge werden nicht gelöscht, sondern wie im Task-Manager
 * über "StartupApproved" aus- und wieder eingeschaltet.
 */

const RUN = 'Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const RUN32 = 'Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run';
const APPROVED = 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\';

const SOURCES = {
    'hkcu-run': { approved: `HKCU:\\${APPROVED}Run`, run: `HKCU:\\${RUN}` },
    'hklm-run': { approved: `HKLM:\\${APPROVED}Run`, run: `HKLM:\\${RUN}` },
    'hklm-run32': { approved: `HKLM:\\${APPROVED}Run32`, run: `HKLM:\\${RUN32}` },
    'user-folder': { approved: `HKCU:\\${APPROVED}StartupFolder`, folder: 'Startup' },
    'common-folder': { approved: `HKLM:\\${APPROVED}StartupFolder`, folder: 'CommonStartup' },
};

const psQuote = (value) => "'" + String(value).replace(/['‘’‚‛]/g, '$&$&') + "'";

function listScript() {
    const parts = Object.entries(SOURCES).map(([id, s]) => (s.run
        ? `AddRun '${id}' '${s.run}' '${s.approved}'`
        : `AddFolder '${id}' '${s.folder}' '${s.approved}'`));
    return String.raw`
$list = New-Object System.Collections.ArrayList
function State($approved, $name) {
    $v = $null
    try { $v = (Get-Item -LiteralPath $approved -ErrorAction Stop).GetValue($name) } catch { }
    if ($v -and $v.Length -gt 0) { return (($v[0] -band 1) -eq 0) }
    return $true
}
function AddRun($id, $path, $approved) {
    $key = Get-Item -LiteralPath $path -ErrorAction SilentlyContinue
    if (-not $key) { return }
    foreach ($n in $key.GetValueNames()) {
        if ($n) { [void]$list.Add(@{ source = $id; name = $n; command = [string]$key.GetValue($n); enabled = [bool](State $approved $n) }) }
    }
}
function AddFolder($id, $special, $approved) {
    $dir = [Environment]::GetFolderPath($special)
    if (-not $dir) { return }
    Get-ChildItem -LiteralPath $dir -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'desktop.ini' } | ForEach-Object {
        [void]$list.Add(@{ source = $id; name = $_.Name; command = $_.FullName; enabled = [bool](State $approved $_.Name) })
    }
}
${parts.join('\n')}
ConvertTo-Json -InputObject @($list) -Depth 3 -Compress`;
}

function toggleScript(source, name, enabled) {
    const s = SOURCES[source];
    if (!s || !name) {
        throw new Error('Unbekannter Autostart-Eintrag.');
    }
    return `
$p = '${s.approved}'
if (-not (Test-Path -LiteralPath $p)) { New-Item -Path $p -Force | Out-Null }
$b = New-Object byte[] 12
$b[0] = ${enabled ? 2 : 3}
${enabled ? '' : '[BitConverter]::GetBytes([DateTime]::Now.ToFileTime()).CopyTo($b, 4)'}
Set-ItemProperty -LiteralPath $p -Name ${psQuote(name)} -Value $b -Type Binary -ErrorAction Stop`;
}

async function list() {
    const items = (await runPowerShellJson(listScript())) || [];
    return items.sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

async function setEnabled(source, name, enabled) {
    await runPowerShell(toggleScript(source, name, enabled));
    return true;
}

module.exports = { list, setEnabled, toggleScript, listScript, psQuote, SOURCES };

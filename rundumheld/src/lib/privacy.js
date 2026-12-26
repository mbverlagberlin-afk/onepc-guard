'use strict';

const { runPowerShell, runPowerShellJson } = require('./powershell');

/*
 * Datenschutz-Schalter. "private" ist der datensparsame Wert, "standard" der
 * Windows-Standard (null = Eintrag entfernen). Alles lässt sich zurückstellen.
 */
const CV = 'Software\\Microsoft\\Windows\\CurrentVersion';
const OPTIONS = [
    { id: 'adid', title: 'Werbe-ID', detail: 'Apps dürfen dich nicht über eine Kennung für Werbung wiedererkennen.',
        values: [['HKCU:\\' + CV + '\\AdvertisingInfo', 'Enabled', 0, 1]] },
    { id: 'telemetry', title: 'Diagnosedaten', detail: 'Windows sendet nur die erforderlichen Diagnosedaten an Microsoft.',
        values: [['HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection', 'AllowTelemetry', 1, null]] },
    { id: 'tailored', title: 'Persönliche Tipps und Werbung', detail: 'Diagnosedaten werden nicht für Tipps und Werbung genutzt.',
        values: [['HKCU:\\' + CV + '\\Privacy', 'TailoredExperiencesWithDiagnosticDataEnabled', 0, 1]] },
    { id: 'suggestions', title: 'Vorschläge im Startmenü', detail: 'Keine App-Werbung im Startmenü und in den Einstellungen.',
        values: [
            ['HKCU:\\' + CV + '\\ContentDeliveryManager', 'SubscribedContent-338388Enabled', 0, 1],
            ['HKCU:\\' + CV + '\\ContentDeliveryManager', 'SubscribedContent-338393Enabled', 0, 1],
            ['HKCU:\\' + CV + '\\ContentDeliveryManager', 'SilentInstalledAppsEnabled', 0, 1],
        ] },
    { id: 'websearch', title: 'Websuche im Startmenü', detail: 'Eingaben im Startmenü gehen nicht an Bing. Wirkt nach dem nächsten Anmelden.',
        values: [['HKCU:\\Software\\Policies\\Microsoft\\Windows\\Explorer', 'DisableSearchBoxSuggestions', 1, null]] },
    { id: 'activity', title: 'Aktivitätsverlauf', detail: 'Windows speichert nicht, welche Programme und Dateien du öffnest.',
        values: [
            ['HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System', 'PublishUserActivities', 0, null],
            ['HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System', 'UploadUserActivities', 0, null],
        ] },
    { id: 'typing', title: 'Eingaben und Handschrift', detail: 'Windows wertet Tippen und Handschrift nicht für ein persönliches Wörterbuch aus.',
        values: [
            ['HKCU:\\Software\\Microsoft\\InputPersonalization', 'RestrictImplicitTextCollection', 1, 0],
            ['HKCU:\\Software\\Microsoft\\InputPersonalization', 'RestrictImplicitInkCollection', 1, 0],
        ] },
    { id: 'fileext', title: 'Dateiendungen anzeigen', detail: 'Zeigt Endungen wie .exe an. So fallen getarnte Schadprogramme eher auf.',
        values: [['HKCU:\\' + CV + '\\Explorer\\Advanced', 'HideFileExt', 0, 1]] },
];

function readScript() {
    const lines = OPTIONS.flatMap((o) => o.values.map(([path, name], i) => `$r['${o.id}.${i}'] = V '${path}' '${name}'`));
    return `$r = @{}
function V($p, $n) { try { [int](Get-ItemProperty -LiteralPath $p -Name $n -ErrorAction Stop).$n } catch { $null } }
${lines.join('\n')}
$r | ConvertTo-Json -Compress`;
}

function evaluate(raw) {
    return OPTIONS.map((o) => ({
        id: o.id,
        title: o.title,
        detail: o.detail,
        on: o.values.every(([, , wanted], i) => (raw || {})[`${o.id}.${i}`] === wanted),
    }));
}

function writeScript(id, on) {
    const option = OPTIONS.find((o) => o.id === id);
    if (!option) {
        throw new Error('Unbekannte Einstellung.');
    }
    return "$ErrorActionPreference = 'Stop'\n" + option.values.map(([path, name, wanted, standard]) => {
        const value = on ? wanted : standard;
        return value === null
            ? `Remove-ItemProperty -LiteralPath '${path}' -Name '${name}' -ErrorAction SilentlyContinue`
            : `if (-not (Test-Path -LiteralPath '${path}')) { New-Item -Path '${path}' -Force | Out-Null }
Set-ItemProperty -LiteralPath '${path}' -Name '${name}' -Value ${value} -Type DWord`;
    }).join('\n');
}

const list = async () => evaluate(await runPowerShellJson(readScript()));

async function set(id, on) {
    await runPowerShell(writeScript(id, Boolean(on)));
    return true;
}

module.exports = { list, set, evaluate, writeScript, readScript, OPTIONS };

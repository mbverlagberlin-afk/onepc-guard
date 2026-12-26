'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const startup = require('../src/lib/startup');
const { parseUninstall, parseUpgrades, upgrade } = require('../src/lib/programs');
const repair = require('../src/lib/repair');
const system = require('../src/lib/system');
const privacy = require('../src/lib/privacy');
const files = require('../src/lib/files');
const { rateWifi } = require('../src/lib/network');
const { runCare } = require('../src/lib/care');
const { migrateSettings } = require('../src/lib/migrate');
const { readableError } = require('../src/lib/powershell');
const { reportHtml } = require('../src/lib/report');
const brand = require('../src/lib/brand');
const pkg = require('../package.json');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rh-'));

test('Name und Kennungen passen zusammen', () => {
    assert.equal(pkg.productName, brand.NAME);
    assert.equal(pkg.build.productName, brand.NAME);
    assert.equal(pkg.build.appId, brand.APP_ID);
    assert.equal(require('../config/app.json').product, 'onepc-guard');
});

test('Autostart: Namen können kein PowerShell einschleusen', () => {
    const script = startup.toggleScript('hkcu-run', "a'; Remove-Item C:\\ -Recurse; '", false);
    assert.ok(script.includes("-Name 'a''; Remove-Item C:\\ -Recurse; '''"));
    assert.equal(startup.psQuote('a’b'), "'a’’b'");
    assert.throws(() => startup.toggleScript('andere', 'x', true));
});

test('Deinstallation: Befehle werden richtig zerlegt', () => {
    assert.deepEqual(parseUninstall('"C:\\Program Files\\A B\\un.exe" /S'), { file: 'C:\\Program Files\\A B\\un.exe', args: '/S' });
    assert.deepEqual(parseUninstall('C:\\Program Files\\A B\\un.exe'), { file: 'C:\\Program Files\\A B\\un.exe', args: '' });
    assert.deepEqual(parseUninstall('MsiExec.exe /I{12345678-1234-1234-1234-123456789ABC}'), { file: 'msiexec.exe', args: '/X{12345678-1234-1234-1234-123456789ABC}' });
});

test('winget: Tabelle wird unabhängig von der Sprache gelesen', async () => {
    const out = [
        '   - \r                    \rName                Id                  Version  Verfügbar Quelle',
        '-------------------------------------------------------------------',
        '7-Zip 24.09 (x64)   7zip.7zip           24.09    25.01     winget',
        'Mozilla Firefox     Mozilla.Firefox.de  135.0    146.0     winget',
        '2 Aktualisierungen verfügbar.',
    ].join('\r\n');
    assert.deepEqual(parseUpgrades(out).map((u) => [u.id, u.available]), [['7zip.7zip', '25.01'], ['Mozilla.Firefox.de', '146.0']]);
    assert.deepEqual(parseUpgrades('Es wurde kein installiertes Paket gefunden.'), []);
    await assert.rejects(upgrade('x & calc'), /Ungültige/);
});

test('Reparatur: nur bekannte Aufgaben, Ergebnisse verständlich', async () => {
    await assert.rejects(repair.run('constructor'), /Unbekannte/);
    assert.equal(repair.interpret(repair.TASKS.diskscan, 'NoErrorsFound').ok, true);
    assert.equal(repair.interpret(repair.TASKS.diskscan, 'ErrorsFound').ok, false);
    assert.equal(repair.parsePercent(Buffer.from('Überprüfung 42 % abgeschlossen', 'utf16le').toString('latin1')), 42);
    assert.equal(repair.parsePercent('[=====  57.3%  ]'), 57);
    assert.equal(repair.parsePercent('ohne'), null);
});

test('Laufwerke und Auslastung werden bewertet', () => {
    const disk = (d) => system.rateDisk({ health: 0, wear: null, temperature: null, ...d }).status;
    assert.equal(disk({}), 'ok');
    assert.equal(disk({ health: 2 }), 'bad');
    assert.equal(disk({ wear: 75 }), 'warn');
    assert.equal(disk({ health: 5 }), 'unknown');
    assert.equal(system.cpuLoad({ idle: 0, total: 0 }, { idle: 75, total: 100 }), 25);
});

test('Privatsphäre: jede Einstellung lässt sich zurückstellen', () => {
    for (const o of privacy.OPTIONS) {
        assert.ok(privacy.writeScript(o.id, true).includes('Set-ItemProperty'));
        assert.notEqual(privacy.writeScript(o.id, false), privacy.writeScript(o.id, true));
    }
    assert.throws(() => privacy.writeScript('x', true));
    assert.equal(privacy.evaluate({ 'adid.0': 0 }).find((o) => o.id === 'adid').on, true);
    assert.equal(privacy.evaluate(null).some((o) => o.on), false);
});

test('Doppelte Dateien: gleicher Inhalt zählt, älteste bleibt vorn', async () => {
    const dir = temp();
    const write = (name, text, age) => {
        fs.writeFileSync(path.join(dir, name), text);
        fs.utimesSync(path.join(dir, name), new Date(age), new Date(age));
    };
    write('neu.txt', 'gleich', 2e12);
    write('alt.txt', 'gleich', 1e12);
    write('anders.txt', 'ANDERS', 1e12);
    const [group, ...rest] = await files.findDuplicates({ root: dir, minBytes: 1 });
    assert.equal(rest.length, 0);
    assert.deepEqual(group.files.map((f) => path.basename(f.path)), ['alt.txt', 'neu.txt']);
    assert.equal(group.wasted, 6);
});

test('Schredder löscht Dateien und lehnt Ordner und Verknüpfungen ab', async () => {
    const dir = temp();
    const file = path.join(dir, 'geheim.txt');
    fs.writeFileSync(file, 'x'.repeat(3000));
    fs.linkSync(file, path.join(dir, 'zweit.txt'));
    await assert.rejects(files.shred(file), /mehreren Stellen/);
    fs.unlinkSync(path.join(dir, 'zweit.txt'));
    await files.shred(file);
    assert.deepEqual(fs.readdirSync(dir), []);
    await assert.rejects(files.shred(dir));
});

test('Passwörter haben Länge und alle Zeichengruppen', () => {
    for (let i = 0; i < 200; i++) {
        const { value } = files.password({ length: 8 });
        assert.equal(value.length, 8);
        assert.match(value, /[a-z]/);
        assert.match(value, /[A-Z]/);
        assert.match(value, /[0-9]/);
        assert.match(value, /[^A-Za-z0-9]/);
    }
    assert.match(files.password({ length: 999, symbols: false }).value, /^[A-Za-z0-9]{64}$/);
});

test('Rundum-Pflege läuft trotz Fehler weiter', async () => {
    const steps = await runCare({ clean: async () => { throw new Error('gesperrt'); }, security: async () => 'gut' });
    assert.deepEqual(steps.map((s) => s.status), ['failed', 'skipped', 'skipped', 'skipped', 'done']);
});

test('Umzug: Einstellungen werden einmal übernommen', () => {
    const dir = temp();
    const [oldDir, newDir] = [path.join(dir, 'alt'), path.join(dir, 'neu')];
    fs.mkdirSync(oldDir);
    fs.writeFileSync(path.join(oldDir, 'settings.json'), '{"firstRun":1}');
    assert.equal(migrateSettings(newDir, oldDir), true);
    assert.equal(fs.readFileSync(path.join(newDir, 'settings.json'), 'utf8'), '{"firstRun":1}');
    assert.equal(migrateSettings(newDir, oldDir), false);
});

test('WLAN-Bewertung, Fehlermeldungen und Bericht', () => {
    assert.equal(rateWifi('open').status, 'bad');
    assert.equal(rateWifi('WPA3SAE').status, 'ok');
    assert.equal(readableError('#< CLIXML\r\n<Objs><S S="Error">Zugriff verweigert_x000D__x000A_</S><S S="Error">In Zeile:1</S></Objs>'), 'Zugriff verweigert');
    assert.ok(reportHtml({ security: { score: 1, checks: [{ title: '<b>', status: 'ok', detail: '' }] }, version: '3' }).includes('&lt;b&gt;'));
});

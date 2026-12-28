'use strict';
// Ohne Sandbox, weil Chromium sie auf den Testrechnern von GitHub nicht starten kann.
// Startet das installierte Programm, öffnet jeden Bereich und prüft den Umzug von OnePC Guard.
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { _electron } = require('playwright-core');

const task = (name) => { try { return execFileSync('schtasks', ['/Query', '/TN', name, '/XML'], { encoding: 'utf8', stdio: 'pipe' }); } catch { return null; } };

(async () => {
    const app = await _electron.launch({ executablePath: process.argv[2], args: ['--no-sandbox'], timeout: 60000 });
    app.process().stdout.on('data', (d) => console.log('[App]', String(d).trim()));
    app.process().stderr.on('data', (d) => console.log('[App]', String(d).trim()));
    app.process().on('exit', (code) => console.log('[App] beendet mit Code', code));
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.waitForSelector('nav button.active');
    fs.mkdirSync('dist/fotos', { recursive: true });
    for (const id of ['security', 'scan', 'privacy', 'passwords', 'clean', 'startup', 'programs', 'repair', 'phone', 'backup', 'files', 'pc', 'network', 'settings', 'license', 'overview']) {
        await page.click(`.sidebar [data-page="${id}"]`);
        await page.waitForTimeout(400);
        const button = { security: 'security-check', clean: 'clean-analyze' }[id];
        if (button) { await page.click(`main [data-action="${button}"]`); await page.waitForTimeout(1000); }
        await page.waitForFunction(() => !document.querySelector('main .spinner'), null, { timeout: 120000 });
        assert.equal(await page.locator('main h1').innerText() === 'Fehler', false, id);
        await page.screenshot({ path: `dist/fotos/${id}.png` });
    }
    // Daten vom Handy: verbinden, Bild senden, Vorschau sehen, auswählen und verschieben.
    await page.click('.sidebar [data-page="phone"]');
    await page.click('[data-action="phone-start"]');
    const code = (await page.locator('.phone-code b').innerText()).trim();
    const regel = execFileSync('netsh', ['advfirewall', 'firewall', 'show', 'rule', 'name=Rundumheld Handy'], { encoding: 'utf8' });
    assert.ok(/LocalSubnet/i.test(regel), 'Firewall nur für das eigene Netz offen');
    const { token, ask } = await require('./phone-client').pair(47800, code);
    const foto = fs.readFileSync(path.join(__dirname, '../build/icon.png'));
    const gesendet = await ask('POST', '/datei', foto, { Authorization: 'Bearer ' + token, 'X-Name': encodeURIComponent('Testbild Größe.png') });
    assert.equal(gesendet.status, 200, JSON.stringify(gesendet.body));
    await ask('POST', '/datei', Buffer.from('Notiz'), { Authorization: 'Bearer ' + token, 'X-Name': 'Notiz.txt' });
    await page.waitForSelector('.tile-file[data-name="Testbild Größe.png"] img', { timeout: 20000 });
    await page.click('.pick[data-name="Testbild Größe.png"]');
    await page.screenshot({ path: 'dist/fotos/phone-angekommen.png' });
    await page.click('.look[data-name="Testbild Größe.png"]');
    await page.waitForSelector('.viewer[open] .stage img');
    await page.screenshot({ path: 'dist/fotos/phone-ansicht.png' });
    await page.click('.viewer [data-close]');
    await page.click('[data-action="phone-move"][data-target="pictures"]');
    await page.waitForFunction(() => !document.querySelector('.tile-file[data-name="Testbild Größe.png"]'));
    assert.ok(fs.readFileSync(path.join(process.env.USERPROFILE, 'Pictures', 'Testbild Größe.png')).equals(foto), 'Bild liegt unverändert unter Bilder');
    await page.click('[data-action="phone-stop"]');
    await page.waitForSelector('[data-action="phone-start"]');
    assert.throws(() => execFileSync('netsh', ['advfirewall', 'firewall', 'show', 'rule', 'name=Rundumheld Handy'], { stdio: 'pipe' }), 'Firewall wieder zu');

    await page.click('.sidebar [data-page="passwords"]');
    await page.click('[data-action="password-copy"]');
    await page.waitForFunction(() => document.getElementById('toast').textContent === 'Kopiert.');
    assert.deepEqual(errors, []);

    const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'Rundumheld', 'settings.json'), 'utf8'));
    assert.equal(settings.firstRun, Number(process.argv[3]), 'Testbeginn übernommen');
    assert.equal(settings.tasksFor, 'Rundumheld');
    assert.ok(/Rundumheld\.exe/.test(task('Rundumheld Sicherung')), 'Neue Aufgabe');
    assert.equal(task('OnePC Guard Sicherung'), null, 'Alte Aufgabe entfernt');
    console.log('Programm, Umzug und alle Bereiche in Ordnung');
    // Autostart ist aus, beim Schließen endet das Programm.
    await app.close();
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

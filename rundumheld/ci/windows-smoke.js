'use strict';
// Führt alle lesenden Funktionen auf einem echten Windows aus (nur im Windows-Build): node ci/windows-smoke.js
const assert = require('node:assert');
const { runPowerShell } = require('../src/lib/powershell');
const startup = require('../src/lib/startup');
const programs = require('../src/lib/programs');
const system = require('../src/lib/system');
const network = require('../src/lib/network');
const privacy = require('../src/lib/privacy');
const repair = require('../src/lib/repair');
const security = require('../src/lib/security');
const files = require('../src/lib/files');
const fs = require('fs');
const os = require('os');
const path = require('path');

const limit = (promise, ms) => Promise.race([promise, new Promise((ok, no) => setTimeout(() => no(new Error(`nach ${ms / 1000} s abgebrochen`)), ms))]);

const steps = {
    sicherheit: async () => { const r = await security.runSecurityCheck(); assert.ok(r.checks.length > 5); return r.score; },
    autostart: async () => {
        const run = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
        await runPowerShell(`if (-not (Test-Path '${run}')) { New-Item '${run}' -Force | Out-Null }; Set-ItemProperty '${run}' -Name "Test's Eintrag" -Value 'notepad.exe'`);
        const find = async () => (await startup.list()).find((s) => s.name === "Test's Eintrag");
        assert.equal((await find()).enabled, true);
        await startup.setEnabled('hkcu-run', "Test's Eintrag", false);
        assert.equal((await find()).enabled, false);
        await startup.setEnabled('hkcu-run', "Test's Eintrag", true);
        assert.equal((await find()).enabled, true);
        return 'an/aus geht';
    },
    programme: async () => { const l = await programs.list(); assert.ok(l.length > 3); return l.length; },
    updates: async () => { try { return await programs.upgrades(); } catch (e) { if (e.code === 'NO_WINGET') return 'kein winget'; throw e; } },
    info: async () => { const i = await system.info(); assert.ok(i.cpu && i.ram > 0); return i; },
    laufwerke: async () => { const d = await system.drives(); assert.ok(d.disks.length && d.volumes.length); return d; },
    optimieren: () => system.optimize('C'),
    netzwerk: async () => { const n = await network.status(); assert.ok(n.adapters.length); return n; },
    verbindung: async () => { const t = await network.test('github.com'); assert.ok(t.online); return t; },
    wlan: () => network.wifi(),
    privatsphaere: async () => {
        for (const on of [true, false]) {
            for (const o of privacy.OPTIONS) { await privacy.set(o.id, on); }
            assert.ok((await privacy.list()).every((o) => o.on === on));
        }
        return 'an/aus geht';
    },
    schredder: async () => { const f = path.join(os.tmpdir(), 'shred.bin'); fs.writeFileSync(f, 'x'.repeat(5e6)); await files.shred(f); assert.ok(!fs.existsSync(f)); return 'weg'; },
    dns: () => repair.run('dns'),
    drucker: () => repair.run('spooler'),
    updatecache: () => repair.run('updatecache'),
    laufwerkspruefung: () => repair.run('diskscan'),
    symbole: () => repair.run('iconcache'),
    fehlermeldung: () => runPowerShell("Get-Item 'C:\\gibtsnicht' -ErrorAction Stop").then(() => { throw new Error('kein Fehler'); }, (e) => { assert.ok(!e.message.includes('CLIXML') && e.message.length > 10); return e.message; }),
};

(async () => {
    for (const [name, step] of Object.entries(steps)) {
        const start = Date.now();
        try {
            console.log(`OK     ${name} (${Date.now() - start} ms)`, JSON.stringify(await limit(step(), 600000)).slice(0, 900));
        } catch (error) {
            process.exitCode = 1;
            console.log(`FEHLER ${name}: ${error.message}`);
        }
    }
    process.exit();
})();

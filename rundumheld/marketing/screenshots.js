'use strict';
// Erzeugt Bildschirmfotos aller Bereiche mit Beispieldaten: node marketing/screenshots.js
const path = require('path');
const { chromium } = require('playwright');
const { NAME, CLAIM, PRICE } = require('../src/lib/brand');
const repair = require('../src/lib/repair');
const privacy = require('../src/lib/privacy');

const CLICK = { security: ['security-check'], clean: ['clean-analyze'], programs: ['upgrades'], files: ['duplicates', 'large-files'], network: ['net-test', 'wifi'] };
const PAGES = ['overview', 'security', 'scan', 'privacy', 'passwords', 'clean', 'startup', 'programs', 'repair', 'phone', 'backup', 'files', 'pc', 'network', 'settings', 'license'];

(async () => {
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1240, height: 820 }, deviceScaleFactor: 2, locale: 'de-DE' });
    page.on('pageerror', (e) => { console.error('FEHLER', e.message); process.exitCode = 1; });
    await page.addInitScript(([brand, repairs, options, license]) => {
        window.DEMO_BRAND = brand; window.DEMO_REPAIR = repairs; window.DEMO_PRIVACY = options; window.DEMO_LICENSE = license;
    }, [{ name: NAME, claim: CLAIM, price: PRICE }, repair.list(), privacy.evaluate({ 'adid.0': 0, 'tailored.0': 0, 'fileext.0': 0 }),
        process.env.LICENSE ? JSON.parse(process.env.LICENSE) : null]);
    await page.addInitScript({ path: path.join(__dirname, 'demo.js') });
    await page.goto('file://' + path.join(__dirname, '../src/renderer/index.html'));
    for (const id of PAGES) {
        await page.click(`.sidebar [data-page="${id}"]`);
        for (const action of CLICK[id] || []) {
            await page.click(`main [data-action="${action}"]`);
        }
        if (id === 'phone') {
            await page.waitForTimeout(250);
            for (const i of [0, 1, 3]) {
                await page.locator('.pick').nth(i).click();
            }
        }
        await page.waitForTimeout(250);
        await page.screenshot({ path: path.join(process.env.OUT || path.join(__dirname, 'screenshots'), id + '.png') });
    }
    await browser.close();
})();

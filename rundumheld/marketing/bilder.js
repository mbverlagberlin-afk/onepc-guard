'use strict';
// Erzeugt die Shopbilder aus Logo und Bildschirmfotos: node marketing/bilder.js
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const file = (f) => path.join(__dirname, f);
const uri = (f, type) => `data:${type};base64,${fs.readFileSync(file(f)).toString('base64')}`;
const shot = (n) => uri(`screenshots/${n}.png`, 'image/png');
const css = `@font-face{font-family:F;font-weight:700;src:url(${uri('../src/renderer/figtree.woff2', 'font/woff2')})}
*{box-sizing:border-box}body{margin:0;width:100vw;height:100vh;overflow:hidden;position:relative;background:#f3f8f6;color:#14263f;font-family:F,Inter,sans-serif;font-weight:700}
h1{margin:0;letter-spacing:-.03em;line-height:1.05}img.s{position:absolute;border-radius:14px;border:1px solid #cfdcd6;box-shadow:0 24px 60px rgba(20,38,63,.18)}p{margin:0;font-family:Inter,sans-serif;font-weight:500;color:#54657a}`;
const logo = (h, dark) => `<img src="${uri(dark ? 'logo-breit-hell.svg' : 'logo-breit.svg', 'image/svg+xml')}" style="height:${h}px;display:block">`;
const band = '<div style="position:absolute;inset:auto 0 0 0;height:38%;background:#14263f"></div>';

const feature = (shotName, title, text) => [1200, 800, `<div style="padding:54px 60px 0"><h1 style="font-size:54px">${title}</h1><p style="font-size:26px;margin-top:14px">${text}</p></div><img class="s" src="${shot(shotName)}" style="left:60px;top:220px;width:1080px">`];
const IMAGES = {
    'Rundumheld-Produktbild': [1200, 1200, `${band}<div style="padding:70px 70px 0">${logo(104)}<h1 style="font-size:66px;margin-top:44px">Prüfen, aufräumen,<br>reparieren, sichern</h1></div>
        <img class="s" src="${shot('overview')}" style="left:70px;top:440px;width:1060px;height:auto;clip-path:none"><div style="position:absolute;left:0;right:0;bottom:0;height:88px;background:#0f8a5f;color:#fff;display:flex;align-items:center;justify-content:center;font-size:36px">Jahreslizenz für 1 PC</div>`],
    'Kachel-Rundumheld': [1264, 848, `${band}<div style="padding:62px 70px 0">${logo(92)}<h1 style="font-size:52px;margin-top:30px">Alles für deinen PC</h1></div><img class="s" src="${shot('overview')}" style="left:70px;top:318px;width:1124px">`],
    'Rundumheld-Start': [1600, 1000, `${band}<img class="s" src="${shot('overview')}" style="left:140px;top:62px;width:1320px">`],
    'Rundumheld-Sicherheit': feature('security', 'Sicherheit auf einen Blick', 'Virenschutz, Firewall, Updates und Verschlüsselung prüfen'),
    'Rundumheld-Aufraeumen': feature('clean', 'Mehr Platz mit wenigen Klicks', 'Du siehst vorher genau, was entfernt wird'),
    'Rundumheld-Sicherung': feature('backup', 'Fotos und Dokumente sichern', 'Täglich automatisch auf Festplatte oder Netzlaufwerk'),
    'Rundumheld-Reparieren': feature('repair', 'Hilft, wenn Windows klemmt', 'Bewährte Windows-Werkzeuge, verständlich erklärt'),
    'Rundumheld-Programme': feature('programs', 'Programme aktuell halten', 'Updates installieren und Überflüssiges entfernen'),
};

(async () => {
    const browser = await chromium.launch();
    fs.mkdirSync(file('bilder'), { recursive: true });
    for (const [name, [width, height, body]] of Object.entries(IMAGES)) {
        const page = await browser.newPage({ viewport: { width, height } });
        await page.setContent(`<style>${css}</style>${body}`);
        await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]));
        await page.screenshot({ path: file(`bilder/${name}.jpg`), type: 'jpeg', quality: 90 });
        await page.close();
    }
    await browser.close();
})();

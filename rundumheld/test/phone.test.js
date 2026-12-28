'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const dgram = require('dgram');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const { PhoneLink, safeName, kindOf, ROUNDS } = require('../src/lib/phone');
const { createCertificate, fingerprint } = require('../src/lib/cert');

const FIND = 47911;
const hmac = (key, ...parts) => crypto.createHmac('sha256', key).update(parts.join('|')).digest('hex');

function setup(options = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'handy-'));
    const data = {};
    const store = { get: (k) => data[k], set: (k, v) => { data[k] = v; } };
    const fire = [];
    const link = new PhoneLink({ store, inbox: path.join(dir, 'Vom Handy'), port: 0, findPort: FIND, name: 'TEST-PC', firewall: async (on) => { fire.push(on); }, ...options });
    return { dir, data, link, fire };
}

function ask(link, method, url, { body, headers = {}, cut } = {}) {
    return new Promise((resolve, reject) => {
        let print;
        const req = https.request({ host: '127.0.0.1', port: link.state().port, method, path: url, rejectUnauthorized: false, agent: false, headers }, (res) => {
            let text = '';
            res.on('data', (d) => { text += d; });
            res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(text), print }));
        });
        req.on('socket', (s) => s.on('secureConnect', () => { print = crypto.createHash('sha256').update(s.getPeerCertificate().raw).digest(); }));
        req.on('error', reject);
        if (cut) {
            req.write(body);
            setTimeout(() => req.destroy(new Error('abgerissen')), 100);
        } else {
            req.end(body);
        }
    });
}

/** Verhält sich wie die App auf dem Handy. */
async function pair(link, code, name = 'Testhandy', wrongPrint) {
    const nonce = crypto.randomBytes(16).toString('hex');
    const a = await ask(link, 'POST', '/koppeln', { body: JSON.stringify({ nonce }) });
    const key = crypto.pbkdf2Sync(code.replace(/-/g, ''), Buffer.concat([Buffer.from('RundumheldMobil'), wrongPrint || a.print]), ROUNDS, 32, 'sha256');
    const trusted = a.body.beweis === hmac(key, 'pc', nonce, a.body.nonce);
    const b = await ask(link, 'POST', '/koppeln/fertig', { body: JSON.stringify({ nonce: a.body.nonce, geraet: name, kennung: name, beweis: hmac(key, 'handy', nonce, a.body.nonce) }) });
    return { trusted, ...b };
}

const upload = (link, token, name, body, headers = {}) => ask(link, 'POST', '/datei', {
    body, headers: { Authorization: 'Bearer ' + token, 'X-Name': encodeURIComponent(name), 'Content-Length': body.length, ...headers },
});

test('Zertifikat ist gültig und selbst signiert', () => {
    const { cert, key } = createCertificate();
    const x = new crypto.X509Certificate(cert);
    assert.ok(x.verify(x.publicKey));
    assert.ok(x.checkPrivateKey(crypto.createPrivateKey(key)));
    assert.equal(fingerprint(cert).length, 32);
});

test('Dateinamen bleiben im Ordner und sind unter Windows erlaubt', () => {
    assert.equal(safeName('../../Windows/evil.exe'), 'evil.exe');
    assert.equal(safeName('..\\..\\a.txt'), 'a.txt');
    assert.equal(safeName('CON.txt'), '_CON.txt');
    assert.equal(safeName('a:b*c?.jpg'), 'a_b_c_.jpg');
    assert.equal(safeName('...'), 'Datei');
    assert.equal(safeName('Übergröße 1.jpg'), 'Übergröße 1.jpg');
    assert.ok(safeName('x'.repeat(500) + '.jpg').length < 140);
    assert.equal(safeName('foto\u202Egpj.exe'), 'foto_gpj.exe');
    assert.deepEqual(['a.JPG', 'b.mp4', 'c.opus', 'd.pdf', 'e'].map(kindOf), ['image', 'video', 'audio', 'document', 'document']);
});

test('Koppeln, senden, ansehen und verschieben', async (t) => {
    const { dir, data, link, fire } = setup();
    t.after(() => link.stop());
    await link.start();
    const code = link.state().code;
    assert.match(code, /^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
    const p = await pair(link, code);
    assert.ok(p.trusted);
    assert.equal(p.status, 200);
    const { token } = p.body;
    assert.ok(!JSON.stringify(data.phones).includes(token), 'Zugang steht nicht im Klartext in den Einstellungen');
    assert.notEqual(link.state().code, code, 'Code gilt nur einmal');
    assert.equal((await ask(link, 'GET', '/status', { headers: { Authorization: 'Bearer ' + token } })).body.name, 'TEST-PC');

    const body = crypto.randomBytes(3e6);
    const date = Date.UTC(2025, 6, 1);
    const r = await upload(link, token, 'Urlaub Ostsee.jpg', body, { 'X-Datum': date });
    assert.equal(r.status, 200);
    assert.equal(r.body.sha256, crypto.createHash('sha256').update(body).digest('hex'));
    assert.equal((await upload(link, token, 'Urlaub Ostsee.jpg', Buffer.from('zwei'))).body.name, 'Urlaub Ostsee (2).jpg');
    assert.equal((await upload(link, token, '../../weg.txt', Buffer.alloc(0))).body.name, 'weg.txt');

    const list = await link.list();
    assert.deepEqual(list.map((f) => f.name).sort(), ['Urlaub Ostsee (2).jpg', 'Urlaub Ostsee.jpg', 'weg.txt']);
    assert.equal(list.find((f) => f.name === 'Urlaub Ostsee.jpg').date, new Date(date).toISOString());

    const target = path.join(dir, 'Bilder');
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, 'Urlaub Ostsee.jpg'), 'alt');
    const moved = await link.move(['Urlaub Ostsee.jpg', '../weg.txt', 'fehlt.jpg'], target);
    assert.equal(moved.done, 1);
    assert.equal(moved.errors.length, 2);
    assert.equal(fs.readFileSync(path.join(target, 'Urlaub Ostsee.jpg'), 'utf8'), 'alt', 'Vorhandenes wird nicht überschrieben');
    assert.ok(fs.readFileSync(path.join(target, 'Urlaub Ostsee (2).jpg')).equals(body));
    assert.deepEqual(fs.readdirSync(target).length, 2, 'Keine leeren Reste');

    link.forget(link.state().phones[0].id);
    assert.equal((await upload(link, token, 'a.txt', Buffer.from('a'))).status, 401);
    await link.stop();
    assert.deepEqual(fire, [true, false]);
});

test('Falscher Code, fremdes Zertifikat und zu viele Versuche', async (t) => {
    const { link } = setup();
    t.after(() => link.stop());
    await link.start();
    const code = link.state().code;
    const mitm = await pair(link, code, 'x', crypto.randomBytes(32));
    assert.equal(mitm.trusted, false, 'Wer sich dazwischensetzt, fliegt auf');
    assert.equal(mitm.status, 403);
    for (let i = 0; i < 4; i++) {
        assert.equal((await pair(link, 'AAAAA-AAAAA')).status, 403);
    }
    assert.notEqual(link.state().code, code, 'Nach fünf Fehlern gibt es einen neuen Code');
    assert.equal((await pair(link, code)).status, 403);
    assert.equal(link.state().phones.length, 0);
    assert.equal((await upload(link, '', 'a.txt', Buffer.from('a'))).status, 401);
    assert.equal((await ask(link, 'POST', '/koppeln', { body: '{kaputt' })).status, 400);
});

test('Abgerissene Übertragung hinterlässt nichts', async (t) => {
    const { link } = setup();
    t.after(() => link.stop());
    await link.start();
    const { token } = (await pair(link, link.state().code)).body;
    await assert.rejects(ask(link, 'POST', '/datei', { cut: true, body: Buffer.alloc(5e5), headers: { Authorization: 'Bearer ' + token, 'X-Name': 'a.mp4', 'Content-Length': 1e7 } }));
    for (let i = 0; i < 50 && link.state().busy; i++) {
        await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(link.state().busy, false);
    assert.deepEqual(fs.readdirSync(link.inbox), []);
});

test('Das Handy findet den PC im WLAN', async (t) => {
    const { link } = setup();
    t.after(() => link.stop());
    await link.start();
    const s = dgram.createSocket('udp4');
    t.after(() => s.close());
    const answer = await new Promise((resolve, reject) => {
        s.on('message', (m) => resolve(JSON.parse(m)));
        s.send('RundumheldMobil?1', FIND, '127.0.0.1');
        setTimeout(() => reject(new Error('keine Antwort')), 3000).unref();
    });
    assert.deepEqual(answer, { app: 'Rundumheld', name: 'TEST-PC', port: link.state().port });
});

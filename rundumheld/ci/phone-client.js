'use strict';
// Verhält sich wie die App Rundumheld Mobil. Nur für Tests.
const crypto = require('crypto');
const https = require('https');

const hmac = (key, ...parts) => crypto.createHmac('sha256', key).update(parts.join('|')).digest('hex');

async function pair(port, code, name = 'Testhandy') {
    let print;
    const ask = (method, path, body = '', headers = {}) => new Promise((resolve, reject) => {
        const req = https.request({ host: '127.0.0.1', port, method, path, rejectUnauthorized: false, agent: false, headers: { ...headers, 'Content-Length': Buffer.byteLength(body) } }, (res) => {
            let text = '';
            res.on('data', (d) => { text += d; });
            res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(text) }));
        });
        req.on('socket', (s) => s.on('secureConnect', () => { print = crypto.createHash('sha256').update(s.getPeerCertificate().raw).digest(); }));
        req.on('error', reject);
        req.end(body);
    });
    const nonce = crypto.randomBytes(16).toString('hex');
    const a = (await ask('POST', '/koppeln', JSON.stringify({ nonce }))).body;
    const key = crypto.pbkdf2Sync(code.replace(/-/g, ''), Buffer.concat([Buffer.from('RundumheldMobil'), print]), 200000, 32, 'sha256');
    if (a.beweis !== hmac(key, 'pc', nonce, a.nonce)) {
        throw new Error('Der PC kennt den Code nicht');
    }
    const b = await ask('POST', '/koppeln/fertig', JSON.stringify({ nonce: a.nonce, geraet: name, kennung: name, beweis: hmac(key, 'handy', nonce, a.nonce) }));
    return { token: b.body.token, ask };
}

module.exports = { pair };

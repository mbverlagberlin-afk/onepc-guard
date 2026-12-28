'use strict';

const crypto = require('crypto');

/** Baut ein selbst ausgestelltes Zertifikat. Das Handy erkennt den PC an dessen Fingerabdruck. */
function der(tag, ...parts) {
    const body = Buffer.concat(parts);
    const length = body.length < 128 ? [body.length]
        : body.length < 256 ? [0x81, body.length] : [0x82, body.length >> 8, body.length & 255];
    return Buffer.concat([Buffer.from([tag, ...length]), body]);
}
const hex = (s) => Buffer.from(s, 'hex');

function createCertificate(commonName = 'Rundumheld') {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const algorithm = der(0x30, hex('06082a8648ce3d040302')); // ECDSA mit SHA-256
    const name = der(0x30, der(0x31, der(0x30, hex('0603550403'), der(0x0c, Buffer.from(commonName)))));
    const serial = crypto.randomBytes(16);
    serial[0] = (serial[0] & 0x7f) | 0x40; // positiv und ohne führende Null
    const time = (t) => der(0x17, Buffer.from(t));
    const tbs = der(0x30,
        der(0xa0, der(0x02, hex('02'))),
        der(0x02, serial),
        algorithm,
        name,
        der(0x30, time('260101000000Z'), time('491231235959Z')),
        name,
        publicKey.export({ type: 'spki', format: 'der' }));
    const cert = der(0x30, tbs, algorithm, der(0x03, hex('00'), crypto.sign('sha256', tbs, privateKey)));
    return {
        cert: `-----BEGIN CERTIFICATE-----\n${cert.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`,
        key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    };
}

/** SHA-256 des Zertifikats. */
const fingerprint = (pem) => crypto.createHash('sha256').update(new crypto.X509Certificate(pem).raw).digest();

module.exports = { createCertificate, fingerprint };

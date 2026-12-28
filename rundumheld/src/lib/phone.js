'use strict';

/**
 * Empfang vom Handy (App Rundumheld Mobil) im eigenen WLAN.
 *
 * Die Verbindung läuft über TLS mit einem eigenen Zertifikat. Beim ersten Mal tippt man am Handy den
 * Code vom PC ein. Beide Seiten beweisen damit, dass sie ihn kennen, ohne ihn zu übertragen. In den
 * Beweis geht der Fingerabdruck des Zertifikats ein, deshalb kann sich niemand dazwischensetzen.
 */

const crypto = require('crypto');
const dgram = require('dgram');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { createCertificate, fingerprint } = require('./cert');

const PORT = 47800;
const FIND_PORT = 47801;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // ohne I, O, 0 und 1
const CODE_MS = 10 * 60 * 1000;
const IDLE_MS = 60 * 60 * 1000;
const ROUNDS = 200000;
const RESERVE = 200 * 1024 * 1024;

const KINDS = {
    image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'bmp', 'dng', 'avif', 'tif', 'tiff'],
    video: ['mp4', 'mov', 'mkv', 'webm', '3gp', 'avi', 'm4v'],
    audio: ['mp3', 'm4a', 'ogg', 'opus', 'wav', 'flac', 'aac', 'amr', 'wma'],
};

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const hmac = (key, ...parts) => crypto.createHmac('sha256', key).update(parts.join('|')).digest('hex');

function equal(a, b) {
    const x = Buffer.from(String(a));
    const y = Buffer.from(String(b));
    return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function kindOf(name) {
    const ext = path.extname(name).slice(1).toLowerCase();
    return Object.keys(KINDS).find((k) => KINDS[k].includes(ext)) || 'document';
}

/** Macht aus einem fremden Dateinamen einen, der unter Windows erlaubt ist und im Ordner bleibt. */
function safeName(input) {
    let name = String(input || '').split(/[\\/]/).pop()
        .replace(/[<>:"|?*\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '_')
        .replace(/^\.+/, '').replace(/[. ]+$/, '').trim();
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) {
        name = '_' + name;
    }
    const ext = path.extname(name).slice(0, 12);
    return (path.basename(name, path.extname(name)).slice(0, 120).trim() || 'Datei') + ext;
}

/** Reserviert einen freien Namen im Ordner: Bild.jpg, Bild (2).jpg, … */
async function reserve(dir, name) {
    const ext = path.extname(name);
    const base = path.basename(name, ext);
    for (let i = 1; i < 10000; i++) {
        const file = path.join(dir, i === 1 ? name : `${base} (${i})${ext}`);
        try {
            await (await fs.promises.open(file, 'wx')).close();
            return file;
        } catch (error) {
            if (error.code !== 'EEXIST') {
                throw error;
            }
        }
    }
    throw new Error('Zu viele Dateien mit demselben Namen.');
}

function hashFile(file) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        fs.createReadStream(file).on('data', (c) => hash.update(c)).on('error', reject).on('end', () => resolve(hash.digest('hex')));
    });
}

/** Verschiebt eine Datei, ohne etwas zu überschreiben. Auf ein anderes Laufwerk wird kopiert und verglichen. */
async function moveFile(source, dir, name) {
    const target = await reserve(dir, name);
    try {
        await fs.promises.rename(source, target);
    } catch (error) {
        try {
            if (error.code !== 'EXDEV') {
                throw error;
            }
            await fs.promises.copyFile(source, target);
            if (await hashFile(source) !== await hashFile(target)) {
                throw new Error('Die Kopie stimmt nicht mit dem Original überein.');
            }
            const stat = await fs.promises.stat(source);
            await fs.promises.utimes(target, stat.atime, stat.mtime);
        } catch (inner) {
            await fs.promises.unlink(target).catch(() => {});
            throw inner;
        }
        await fs.promises.unlink(source);
    }
    return target;
}

function addresses() {
    return Object.values(os.networkInterfaces()).flat()
        .filter((a) => a && a.family === 'IPv4' && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address))
        .map((a) => a.address)
        // Virtuelle Netze (172.x) nach hinten: Das WLAN zu Hause ist fast immer 192.168.x oder 10.x.
        .sort((a, b) => a.startsWith('172.') - b.startsWith('172.'));
}

class PhoneLink {
    constructor({ store, inbox, onChange = () => {}, firewall = async () => {}, name = os.hostname(), port = PORT, findPort = FIND_PORT, now = Date.now }) {
        Object.assign(this, { store, inbox, onChange, firewall, name, port, findPort, now });
        this.server = null;
        this.finder = null;
        this.code = null;
        this.active = 0;
        this.received = 0;
        this.pairing = new Map();
    }

    phones() {
        return this.store.get('phones') || [];
    }

    state() {
        return {
            running: Boolean(this.server),
            port: this.server ? this.server.address().port : null,
            addresses: this.server ? addresses() : [],
            name: this.name,
            code: this.server && this.code ? this.code.text : null,
            phones: this.phones().map(({ id, name, last }) => ({ id, name, last })),
            busy: this.active > 0,
            received: this.received,
            inbox: this.inbox,
        };
    }

    changed() {
        this.onChange(this.state());
    }

    identity() {
        let id = this.store.get('phoneCert');
        if (!id) {
            id = createCertificate();
            this.store.set('phoneCert', id);
        }
        return id;
    }

    newCode() {
        const raw = Array.from({ length: 10 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('');
        this.pairing.clear();
        this.code = { raw, text: `${raw.slice(0, 5)}-${raw.slice(5)}`, until: this.now() + CODE_MS, wrong: 0, key: null };
        clearTimeout(this.codeTimer);
        this.codeTimer = setTimeout(() => { this.newCode(); this.changed(); }, CODE_MS);
        this.codeTimer.unref();
    }

    /** Aus dem Code wird ein Schlüssel, langsam berechnet und an das Zertifikat gebunden. */
    codeKey() {
        const code = this.code;
        code.key = code.key || new Promise((resolve, reject) => {
            const salt = Buffer.concat([Buffer.from('RundumheldMobil'), this.print]);
            crypto.pbkdf2(code.raw, salt, ROUNDS, 32, 'sha256', (error, key) => (error ? reject(error) : resolve(key)));
        });
        return code.key;
    }

    async start() {
        if (this.server || this.starting) {
            return this.state();
        }
        this.starting = true;
        try {
            await fs.promises.mkdir(this.inbox, { recursive: true });
            for (const f of await fs.promises.readdir(this.inbox)) {
                if (/^\.[0-9a-f]{16}\.teil$/.test(f)) {
                    await fs.promises.unlink(path.join(this.inbox, f)).catch(() => {});
                }
            }
            const id = this.identity();
            this.print = fingerprint(id.cert);
            await this.firewall(true);
            const server = https.createServer({ ...id, minVersion: 'TLSv1.2' }, (req, res) => this.route(req, res));
            server.requestTimeout = 0; // große Videos dürfen dauern
            server.headersTimeout = 20000;
            server.setTimeout(60000);
            const listen = (port) => new Promise((resolve, reject) => {
                server.once('error', reject);
                server.listen(port, '0.0.0.0', () => { server.removeListener('error', reject); resolve(); });
            });
            await listen(this.port).catch((error) => {
                if (error.code !== 'EADDRINUSE') {
                    throw error;
                }
                return listen(0);
            });
            server.on('error', () => {});
            this.server = server;
            this.received = 0;
            this.newCode();
            this.answerSearch();
            this.touch();
        } catch (error) {
            await this.firewall(false).catch(() => {});
            throw error;
        } finally {
            this.starting = false;
        }
        this.changed();
        return this.state();
    }

    async stop() {
        const { server, finder } = this;
        this.server = this.finder = this.code = null;
        clearTimeout(this.codeTimer);
        clearTimeout(this.idleTimer);
        if (finder) {
            finder.close();
        }
        if (server) {
            await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
            await this.firewall(false).catch(() => {});
        }
        this.changed();
        return this.state();
    }

    /** Ohne Nutzung schaltet sich der Empfang nach einer Stunde ab. */
    touch() {
        clearTimeout(this.idleTimer);
        this.idleTimer = setTimeout(() => (this.active ? this.touch() : this.stop()), IDLE_MS);
        this.idleTimer.unref();
    }

    /** Das Handy fragt im WLAN: „Wer ist da?“ Geantwortet werden nur Name und Port. */
    answerSearch() {
        const finder = dgram.createSocket({ type: 'udp4', reuseAddr: true });
        finder.on('error', () => { try { finder.close(); } catch { /* schon zu */ } });
        finder.on('message', (message, from) => {
            if (this.server && message.toString() === 'RundumheldMobil?1') {
                finder.send(JSON.stringify({ app: 'Rundumheld', name: this.name, port: this.server.address().port }), from.port, from.address, () => {});
            }
        });
        finder.bind(this.findPort);
        this.finder = finder;
    }

    async route(req, res) {
        const reply = (status, body) => {
            const text = JSON.stringify(body);
            // Nach einem Fehler steckt vielleicht noch eine halbe Datei in der Leitung.
            res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text), ...(status >= 400 ? { Connection: 'close' } : {}) });
            res.end(text);
        };
        try {
            const url = req.url.split('?')[0];
            if (req.method === 'POST' && url === '/koppeln') {
                return reply(200, await this.pairStart(await readJson(req)));
            }
            if (req.method === 'POST' && url === '/koppeln/fertig') {
                return reply(200, await this.pairFinish(await readJson(req)));
            }
            const token = String(req.headers.authorization || '').replace(/^Bearer /, '');
            const phone = this.phones().find((p) => equal(p.token, sha256(token)));
            if (!phone) {
                return reply(401, { fehler: 'Dieses Handy ist nicht mehr verbunden. Bitte den Code neu eingeben.' });
            }
            this.touch();
            if (req.method === 'GET' && url === '/status') {
                return reply(200, { name: this.name });
            }
            if (req.method === 'POST' && url === '/datei') {
                return reply(200, await this.receive(req, phone));
            }
            return reply(404, { fehler: 'Unbekannte Anfrage.' });
        } catch (error) {
            if (!res.headersSent && !res.destroyed) {
                reply(error.status || 500, { fehler: error.status ? error.message : 'Der PC konnte die Datei nicht speichern.' });
            }
            return undefined;
        }
    }

    async pairStart({ nonce }) {
        if (!/^[0-9a-f]{32}$/.test(nonce || '')) {
            throw problem(400, 'Ungültige Anfrage.');
        }
        const code = this.code;
        const key = await this.codeKey();
        if (this.code !== code) {
            throw problem(409, 'Der Code am PC ist neu. Bitte noch einmal eingeben.');
        }
        const mine = crypto.randomBytes(16).toString('hex');
        if (this.pairing.size > 50) {
            this.pairing.clear();
        }
        this.pairing.set(mine, nonce);
        return { nonce: mine, name: this.name, beweis: hmac(key, 'pc', nonce, mine) };
    }

    async pairFinish({ nonce, beweis, geraet, kennung }) {
        const code = this.code;
        const theirs = this.pairing.get(nonce);
        this.pairing.delete(nonce);
        if (!theirs || !code || this.now() > code.until) {
            throw problem(409, 'Der Code am PC ist neu. Bitte noch einmal eingeben.');
        }
        const key = await this.codeKey();
        if (this.code !== code || !equal(beweis, hmac(key, 'handy', theirs, nonce))) {
            if (this.code === code && ++code.wrong >= 5) {
                this.newCode();
                this.changed();
            }
            throw problem(403, 'Der Code stimmt nicht.');
        }
        const token = crypto.randomBytes(32).toString('hex');
        const name = String(geraet || 'Handy').replace(/[\u0000-\u001f]/g, '').slice(0, 60) || 'Handy';
        // Dieselbe App noch einmal verbunden: alten Eintrag ersetzen. Zwei gleiche Handys bleiben getrennt.
        const device = sha256(String(kennung || token));
        const phone = { id: crypto.randomBytes(8).toString('hex'), device, name, token: sha256(token), last: new Date(this.now()).toISOString() };
        this.store.set('phones', [...this.phones().filter((p) => p.device !== device), phone].slice(-20));
        this.newCode(); // jeder Code gilt nur einmal
        this.changed();
        return { token };
    }

    forget(id) {
        this.store.set('phones', this.phones().filter((p) => p.id !== id));
        this.changed();
        return this.state();
    }

    async receive(req, phone) {
        const size = Number(req.headers['content-length']);
        if (!Number.isSafeInteger(size) || size < 0) {
            throw problem(411, 'Die Größe der Datei fehlt.');
        }
        let name;
        try {
            name = safeName(decodeURIComponent(String(req.headers['x-name'] || '')));
        } catch {
            throw problem(400, 'Ungültiger Dateiname.');
        }
        const space = await fs.promises.statfs(this.inbox).catch(() => null);
        if (space && space.bavail * space.bsize < size + RESERVE) {
            throw problem(507, 'Auf dem PC ist zu wenig Platz.');
        }
        const part = path.join(this.inbox, `.${crypto.randomBytes(8).toString('hex')}.teil`);
        const hash = crypto.createHash('sha256');
        let got = 0;
        this.active++;
        this.changed();
        try {
            await pipeline(req, new Transform({
                transform: (chunk, encoding, done) => { got += chunk.length; hash.update(chunk); this.touch(); done(null, chunk); },
            }), fs.createWriteStream(part, { flags: 'wx', flush: true }));
            const sum = hash.digest('hex');
            if (got !== size) {
                throw problem(400, 'Die Datei kam nicht vollständig an.');
            }
            const date = Number(req.headers['x-datum']);
            if (date > 0 && date < this.now() + 864e5) {
                await fs.promises.utimes(part, new Date(date), new Date(date));
            }
            const target = await reserve(this.inbox, name);
            await fs.promises.rename(part, target);
            this.received++;
            this.store.set('phones', this.phones().map((p) => (p.id === phone.id ? { ...p, last: new Date(this.now()).toISOString() } : p)));
            return { sha256: sum, name: path.basename(target) };
        } catch (error) {
            await fs.promises.unlink(part).catch(() => {});
            throw error;
        } finally {
            this.active--;
            this.changed();
        }
    }

    /* Eingang ------------------------------------------------------------- */

    /** Voller Pfad einer Datei im Eingang. Andere Orte sind nicht erreichbar. */
    file(name) {
        const text = String(name);
        if (!text || text !== path.basename(text) || text.startsWith('.') || /[\\/]/.test(text)) {
            throw new Error('Ungültiger Dateiname.');
        }
        return path.join(this.inbox, text);
    }

    async list() {
        const entries = await fs.promises.readdir(this.inbox, { withFileTypes: true }).catch(() => []);
        const files = await Promise.all(entries.filter((e) => e.isFile() && !e.name.startsWith('.') && e.name.toLowerCase() !== 'desktop.ini').map(async (e) => {
            const stat = await fs.promises.stat(path.join(this.inbox, e.name)).catch(() => null);
            return stat && { name: e.name, size: stat.size, date: stat.mtime.toISOString(), kind: kindOf(e.name) };
        }));
        return files.filter(Boolean).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.name.localeCompare(b.name)));
    }

    async move(names, dir) {
        if (!(await fs.promises.stat(dir)).isDirectory() || path.resolve(dir) === path.resolve(this.inbox)) {
            throw new Error('Bitte einen anderen Ordner wählen.');
        }
        const result = { done: 0, errors: [] };
        for (const name of names) {
            try {
                await moveFile(this.file(name), dir, name);
                result.done++;
            } catch (error) {
                result.errors.push(`${name}: ${error.code ? 'Die Datei ließ sich nicht verschieben.' : error.message}`);
            }
        }
        return result;
    }
}

function problem(status, message) {
    return Object.assign(new Error(message), { status });
}

async function readJson(req) {
    let text = '';
    for await (const chunk of req) {
        text += chunk;
        if (text.length > 4096) {
            throw problem(413, 'Zu viele Daten.');
        }
    }
    try {
        return Object(JSON.parse(text));
    } catch {
        throw problem(400, 'Ungültige Anfrage.');
    }
}

module.exports = { PhoneLink, safeName, kindOf, moveFile, PORT, FIND_PORT, ROUNDS };

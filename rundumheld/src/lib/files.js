'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { walk } = require('./cleaner');

/* Doppelte Dateien ---------------------------------------------------------- */

function hashFile(file, bytes) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        fs.createReadStream(file, bytes ? { end: bytes - 1 } : {})
            .on('data', (chunk) => hash.update(chunk))
            .on('error', reject)
            .on('end', () => resolve(hash.digest('hex')));
    });
}

async function groupBy(files, keyOf) {
    const map = new Map();
    for (const f of files) {
        const key = await keyOf(f).catch(() => null); // gesperrte Dateien überspringen
        if (key !== null) {
            map.set(key, [...(map.get(key) || []), f]);
        }
    }
    return [...map.values()].filter((g) => g.length > 1);
}

/**
 * Findet Dateien mit gleichem Inhalt: erst gleiche Größe, dann Anfang, dann der ganze Inhalt.
 * Die älteste Fassung steht vorn und gilt als Original.
 */
async function findDuplicates({ root = os.homedir(), minBytes = 1024 * 1024, limit = 100 } = {}) {
    const files = [];
    await walk(root, (file, stat) => {
        if (stat.size >= minBytes) {
            files.push({ path: file, size: stat.size, mtime: stat.mtimeMs, inode: `${stat.dev}:${stat.ino}` });
        }
    }, { skipDir: (full, name) => name === 'AppData' || name.startsWith('.') || name === 'node_modules' });

    const result = [];
    for (const sameSize of await groupBy(files, async (f) => f.size)) {
        for (const sameStart of await groupBy(sameSize, (f) => hashFile(f.path, 65536))) {
            for (const same of await groupBy(sameStart, (f) => hashFile(f.path))) {
                // Harte Verknüpfungen belegen keinen zusätzlichen Platz.
                const unique = process.platform === 'win32' ? same : same.filter((f, i) => same.findIndex((g) => g.inode === f.inode) === i);
                if (unique.length > 1) {
                    unique.sort((a, b) => a.mtime - b.mtime);
                    result.push({
                        size: unique[0].size,
                        wasted: unique[0].size * (unique.length - 1),
                        files: unique.map((f) => ({ path: f.path, modified: new Date(f.mtime).toISOString() })),
                    });
                }
            }
        }
    }
    return result.sort((a, b) => b.wasted - a.wasted).slice(0, limit);
}

/* Datei-Schredder ------------------------------------------------------------ */

/** Überschreibt eine Datei mit Zufallsdaten, kürzt sie, benennt sie um und löscht sie. */
async function shred(file) {
    const stat = await fs.promises.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink()) {
        throw new Error('Es können nur einzelne Dateien geschreddert werden.');
    }
    if (stat.nlink > 1) {
        throw new Error('Diese Datei ist an mehreren Stellen verknüpft und wird nicht geschreddert.');
    }
    const handle = await fs.promises.open(file, 'r+');
    try {
        const block = 1024 * 1024;
        for (let pos = 0; pos < stat.size; pos += block) {
            const chunk = crypto.randomBytes(Math.min(block, stat.size - pos));
            await handle.write(chunk, 0, chunk.length, pos);
        }
        await handle.sync();
        await handle.truncate(0);
    } finally {
        await handle.close();
    }
    const hidden = path.join(path.dirname(file), crypto.randomBytes(8).toString('hex'));
    await fs.promises.rename(file, hidden);
    await fs.promises.unlink(hidden);
}

/* Passwörter ----------------------------------------------------------------- */

const SETS = {
    lower: 'abcdefghijkmnopqrstuvwxyz',
    upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ',
    digits: '23456789',
    symbols: '!#$%&*+-=?@_',
};

function password({ length = 16, symbols = true } = {}) {
    const n = Math.min(64, Math.max(8, parseInt(length, 10) || 16));
    const sets = [SETS.lower, SETS.upper, SETS.digits, ...(symbols ? [SETS.symbols] : [])];
    const all = sets.join('');
    const pick = (s) => s[crypto.randomInt(s.length)];
    // Aus jeder Gruppe mindestens ein Zeichen, danach mischen.
    const chars = [...sets.map(pick), ...Array.from({ length: n - sets.length }, () => pick(all))];
    for (let i = chars.length - 1; i > 0; i--) {
        const j = crypto.randomInt(i + 1);
        [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return { value: chars.join(''), bits: Math.floor(n * Math.log2(all.length)) };
}

module.exports = { findDuplicates, shred, password };

'use strict';

/**
 * Werbebanner aus dem Werbebereich der Webseite: eigene und die der Firmen mit Paket.
 * Läuft keins oder hat der Kunde HolDir Plus, bleibt der Platz leer.
 * Adresse und Bild müssen vom eigenen Server kommen. Das Bild lädt der Hauptprozess,
 * die Oberfläche selbst hat keinen Zugriff aufs Internet.
 */
const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const MAX_BYTES = 3 * 1024 * 1024;
const KEEP = 30 * 60 * 1000;
const RETRY = 5 * 60 * 1000;

class Ads {
    constructor({ serverUrl, licenseKey, fetchImpl = globalThis.fetch, now = () => Date.now() }) {
        this.base = serverUrl.replace(/\/$/, '');
        this.licenseKey = licenseKey;
        this.fetch = fetchImpl;
        this.now = now;
        this.reset();
    }

    /** Nach einem Lizenzwechsel neu fragen, sonst sähe ein Plus-Kunde noch Werbung. */
    reset() {
        this.current = null;
        this.until = 0;
        this.loading = null;
        this.seenId = null;
    }

    own(url) {
        try {
            const u = new URL(url);
            return u.protocol === 'https:' && u.host === new URL(this.base).host;
        } catch {
            return false;
        }
    }

    post(path, body) {
        return this.fetch(this.base + '/wp-json/' + path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(15000),
        });
    }

    async load() {
        const response = await this.post('holdir-plus/v1/banner', { license_key: this.licenseKey() || '' });
        if (!response.ok) {
            throw new Error('HTTP ' + response.status);
        }
        const { banner } = await response.json();
        if (!banner || !Number.isInteger(banner.ad) || !this.own(banner.url) || !this.own(banner.image)) {
            return null;
        }
        const image = await this.fetch(banner.image, { redirect: 'error', signal: AbortSignal.timeout(15000) });
        const type = String(image.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        if (!image.ok || !TYPES.includes(type) || Number(image.headers.get('content-length')) > MAX_BYTES) {
            return null;
        }
        const data = Buffer.from(await image.arrayBuffer());
        if (!data.length || data.length > MAX_BYTES) {
            return null;
        }
        return { id: banner.ad, label: String(banner.label || 'Anzeige'), title: String(banner.title || ''), url: banner.url, image: `data:${type};base64,${data.toString('base64')}` };
    }

    /** Für die Oberfläche, ohne die Zieladresse. Fehler bleiben still. */
    async get() {
        if (this.now() >= this.until) {
            if (!this.loading) {
                const job = this.load().then((ad) => [ad, KEEP], () => [null, RETRY]).then(([ad, time]) => {
                    if (this.loading === job) {
                        this.current = ad;
                        this.until = this.now() + time;
                        this.loading = null;
                    }
                });
                this.loading = job;
            }
            await this.loading;
        }
        const ad = this.current;
        return ad && { id: ad.id, label: ad.label, title: ad.title, image: ad.image };
    }

    /** Einblendung zählen, je Banner einmal. */
    seen(id) {
        if (!this.current || this.current.id !== id || this.seenId === id) {
            return;
        }
        this.seenId = id;
        this.post('onestream/v1/hit', { kind: 'view', id }).catch(() => {});
    }

    /** Zieladresse des gezeigten Banners. */
    target(id) {
        return this.current && this.current.id === id ? this.current.url : null;
    }
}

module.exports = { Ads };

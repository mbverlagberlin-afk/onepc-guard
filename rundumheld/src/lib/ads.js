'use strict';

/**
 * Werbebanner aus dem Werbebereich der Webseite: eigene und die der Firmen mit Paket.
 * Läuft keins oder hat der Kunde HolDir Plus, bleibt der Platz leer.
 * Jedes Banner ist eine kleine Seite vom eigenen Server und läuft in einem abgeschotteten Rahmen,
 * damit Bewegung, Video und Art der Darstellung genau so sind wie angelegt.
 */
const KEEP = 10 * 60 * 1000;
const RETRY = 5 * 60 * 1000;
const KINDS = ['popup', 'slide_in', 'sticky_top', 'sticky_bottom'];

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
        this.current = [];
        this.until = 0;
        this.loading = null;
        this.counted = new Set();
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
        const response = await this.post('holdir-plus/v1/banner', { license_key: this.licenseKey() || '', live: true });
        if (!response.ok) {
            throw new Error('HTTP ' + response.status);
        }
        const { banner, fenster } = await response.json();
        const good = (b) => b && Number.isInteger(b.ad) && this.own(b.url) && this.own(b.seite);
        const read = (b) => ({ id: b.ad, label: String(b.label || 'Anzeige'), title: String(b.title || ''), page: b.seite, url: b.url });
        const list = [];
        if (good(banner)) {
            list.push(read(banner));
        }
        if (good(fenster) && KINDS.includes(fenster.art)) {
            list.push({ ...read(fenster), kind: fenster.art, left: fenster.seite_rechts === false, width: Number(fenster.breite) || 0, after: Math.max(1, Number(fenster.nach) || 1), pause: Number(fenster.pause ?? -1) });
        }
        return list;
    }

    /** Für die Oberfläche, ohne die Zieladresse. „round“ wechselt mit jedem Abruf. Fehler bleiben still. */
    async get() {
        if (this.now() >= this.until) {
            if (!this.loading) {
                const job = this.load().then((list) => [list, KEEP], () => [[], RETRY]).then(([list, time]) => {
                    if (this.loading === job) {
                        this.current = list;
                        this.until = this.now() + time;
                        this.loading = null;
                    }
                });
                this.loading = job;
            }
            await this.loading;
        }
        const show = (ad) => {
            if (!ad) {
                return null;
            }
            const { url, ...rest } = ad;
            return rest;
        };
        return { round: this.until, banner: show(this.current.find((a) => !a.kind)), window: show(this.current.find((a) => a.kind)) };
    }

    /** Einblendung zählen, je Banner einmal. */
    seen(id) {
        if (!this.current.some((a) => a.id === id) || this.counted.has(id)) {
            return;
        }
        this.counted.add(id);
        this.post('onestream/v1/hit', { kind: 'view', id }).catch(() => {});
    }

    /** Zieladresse des gezeigten Banners. */
    target(id) {
        return this.current.find((a) => a.id === id)?.url ?? null;
    }
}

module.exports = { Ads };

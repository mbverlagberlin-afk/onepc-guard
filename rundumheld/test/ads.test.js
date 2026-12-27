'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { Ads } = require('../src/lib/ads');

const BANNER = { ad: 7, label: 'Anzeige', title: 'Firma', url: 'https://shop.test/?obs_click=7', image: 'https://shop.test/b.png' };

function setup({ banner = BANNER, type = 'image/png', status = 200, size = 4 } = {}) {
    const calls = [];
    const clock = { t: 1000 };
    const reply = { banner, status };
    const ads = new Ads({
        serverUrl: 'https://shop.test/',
        licenseKey: () => 'OPC-A',
        now: () => clock.t,
        fetchImpl: async (url, options) => {
            calls.push({ url, body: options.body && JSON.parse(options.body) });
            if (reply.status === 0) throw new Error('offline');
            return url.includes('/wp-json/')
                ? new Response(JSON.stringify({ banner: reply.banner }), { status: reply.status })
                : new Response(Buffer.alloc(size, 1), { headers: { 'content-type': type } });
        },
    });
    return { ads, calls, clock, reply };
}

test('Banner kommt mit Bild, aber ohne Zieladresse in die Oberfläche', async () => {
    const { ads, calls } = setup();
    assert.deepEqual(await ads.get(), { id: 7, label: 'Anzeige', title: 'Firma', image: 'data:image/png;base64,AQEBAQ==' });
    assert.deepEqual(calls[0], { url: 'https://shop.test/wp-json/holdir-plus/v1/banner', body: { license_key: 'OPC-A' } });
    assert.equal(ads.target(7), BANNER.url);
    assert.equal(ads.target(8), null);
});

test('30 Minuten merken, gleichzeitig nur einmal fragen', async () => {
    const { ads, calls, clock } = setup();
    await Promise.all([ads.get(), ads.get()]);
    await ads.get();
    assert.equal(calls.length, 2);
    clock.t += 31 * 60 * 1000;
    await ads.get();
    assert.equal(calls.length, 4);
});

test('kein Banner, fremde Adresse, falsches oder zu großes Bild: Platz bleibt leer', async () => {
    for (const options of [
        { banner: null },
        { banner: { ...BANNER, url: 'https://fremd.test/' } },
        { banner: { ...BANNER, image: 'https://fremd.test/b.png' } },
        { banner: { ...BANNER, url: 'file:///C:/x.exe' } },
        { type: 'image/svg+xml' }, { type: 'text/html' }, { size: 4 * 1024 * 1024 }, { size: 0 }, { status: 404 }, { status: 0 },
    ]) {
        assert.equal(await setup(options).ads.get(), null, JSON.stringify(options));
    }
});

test('nach einem Fehler später erneut versuchen', async () => {
    const { ads, clock, reply } = setup({ status: 0 });
    assert.equal(await ads.get(), null);
    reply.status = 200;
    assert.equal(await ads.get(), null);
    clock.t += 6 * 60 * 1000;
    assert.equal((await ads.get()).id, 7);
});

test('Lizenzwechsel fragt neu, auch während einer laufenden Anfrage', async () => {
    const { ads, reply } = setup();
    const old = ads.get();
    ads.reset();
    reply.banner = null;
    await old;
    assert.equal(await ads.get(), null);
});

test('Einblendung zählt einmal und nur für das gezeigte Banner', async () => {
    const { ads, calls } = setup();
    ads.seen(7);
    await ads.get();
    ads.seen(8);
    ads.seen(7);
    ads.seen(7);
    assert.deepEqual(calls.filter((c) => c.url.endsWith('/hit')).map((c) => c.body), [{ kind: 'view', id: 7 }]);
});

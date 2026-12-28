'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { Ads } = require('../src/lib/ads');

const BANNER = { ad: 7, label: 'Anzeige', title: 'Firma', url: 'https://shop.test/?obs_click=7', seite: 'https://shop.test/?zhk_live=7' };
const WINDOW = { ad: 9, label: 'Anzeige', title: 'Aktion', url: 'https://shop.test/?zhk_klick=9', seite: 'https://shop.test/?zhk_live=9', art: 'popup', seite_rechts: true, breite: 600, nach: 4, pause: 1440 };

function setup({ banner = BANNER, fenster = null, status = 200 } = {}) {
    const calls = [];
    const clock = { t: 1000 };
    const reply = { banner, fenster, status };
    const ads = new Ads({
        serverUrl: 'https://shop.test/',
        licenseKey: () => 'OPC-A',
        now: () => clock.t,
        fetchImpl: async (url, options) => {
            calls.push({ url, body: options.body && JSON.parse(options.body) });
            if (reply.status === 0) throw new Error('offline');
            return new Response(JSON.stringify({ banner: reply.banner, fenster: reply.fenster }), { status: reply.status });
        },
    });
    return { ads, calls, clock, reply };
}

test('Banner und Fenster kommen ohne Zieladresse in die Oberfläche', async () => {
    const { ads, calls } = setup({ fenster: WINDOW });
    const got = await ads.get();
    assert.deepEqual(got.banner, { id: 7, label: 'Anzeige', title: 'Firma', page: BANNER.seite });
    assert.deepEqual(got.window, { id: 9, label: 'Anzeige', title: 'Aktion', page: WINDOW.seite, kind: 'popup', left: false, width: 600, after: 4, pause: 1440 });
    assert.deepEqual(calls[0], { url: 'https://shop.test/wp-json/holdir-plus/v1/banner', body: { license_key: 'OPC-A', live: true } });
    assert.equal(ads.target(7), BANNER.url);
    assert.equal(ads.target(9), WINDOW.url);
    assert.equal(ads.target(8), null);
});

test('10 Minuten merken, gleichzeitig nur einmal fragen', async () => {
    const { ads, calls, clock } = setup();
    await Promise.all([ads.get(), ads.get()]);
    const { round } = await ads.get();
    assert.equal(calls.length, 1);
    clock.t += 11 * 60 * 1000;
    assert.notEqual((await ads.get()).round, round);
    assert.equal(calls.length, 2);
});

test('kein Banner, fremde Adresse oder unbekannte Art: Platz bleibt leer', async () => {
    for (const options of [
        { banner: null },
        { banner: { ...BANNER, url: 'https://fremd.test/' } },
        { banner: { ...BANNER, seite: 'https://fremd.test/b' } },
        { banner: { ...BANNER, url: 'file:///C:/x.exe' } },
        { banner: null, fenster: { ...WINDOW, art: 'x" onload="' } },
        { banner: null, fenster: { ...WINDOW, seite: 'http://shop.test/' } },
        { status: 404 }, { status: 0 },
    ]) {
        const got = await setup(options).ads.get();
        assert.equal(got.banner || got.window, null, JSON.stringify(options));
    }
});

test('nach einem Fehler später erneut versuchen', async () => {
    const { ads, clock, reply } = setup({ status: 0 });
    assert.equal((await ads.get()).banner, null);
    reply.status = 200;
    assert.equal((await ads.get()).banner, null);
    clock.t += 6 * 60 * 1000;
    assert.equal((await ads.get()).banner.id, 7);
});

test('Lizenzwechsel fragt neu, auch während einer laufenden Anfrage', async () => {
    const { ads, reply } = setup();
    const old = ads.get();
    ads.reset();
    reply.banner = null;
    await old;
    assert.equal((await ads.get()).banner, null);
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

'use strict';

/* Werkzeuge -------------------------------------------------------------- */

const tools = {
    startup: null, programs: null, upgrades: null, filter: '', busy: new Set(),
    repair: null, repairRunning: null, repairPercent: null, repairResult: {},
    privacy: null, info: null, drives: null, live: null, network: null, test: null, wifi: null, showPasswords: false,
    duplicates: null, large: null, shred: [], password: null, length: 16, symbols: true,
};

/** Lädt Daten für eine Seite: zeigt erst den Ladezustand, danach das Ergebnis oder den Fehler. */
async function load(key, channel, ...args) {
    tools[key] = 'loading';
    render();
    try {
        tools[key] = await call(channel, ...args);
    } catch (error) {
        tools[key] = { error: error.message };
    }
    render();
}

/** Gibt den Zustand als HTML zurück oder ruft view() mit den fertigen Daten auf. */
function show(value, text, view) {
    if (value === null || value === 'loading') {
        return loading(text);
    }
    if (value.error) {
        return `<div class="notice" style="margin:0"><p>${esc(value.error)}</p></div>`;
    }
    return view(value);
}

const first = (key, channel) => {
    if (tools[key] === null) {
        setTimeout(() => load(key, channel));
    }
};

pages.startup = async () => {
    first('startup', 'startup:list');
    return `${head('Autostart', 'Diese Programme starten mit Windows. Weniger davon heißt: Der PC ist schneller bereit.')}
        ${lockNotice()}
        <section class="panel">${show(tools.startup, 'Autostart wird gelesen', (list) => (list.length
            ? `<ul class="items">${list.map((s, i) => `<li><label class="text" for="s-${i}"><strong>${esc(s.name)}</strong><span>${esc(s.command)}</span></label>
                <input type="checkbox" class="toggle" id="s-${i}" data-startup="${i}" ${s.enabled ? 'checked' : ''} ${off(locked())}></li>`).join('')}</ul>`
            : '<div class="empty">Kein Programm startet mit Windows.</div>'))}</section>
        <p class="muted small">Ausgeschaltete Einträge bleiben erhalten und lassen sich jederzeit wieder einschalten.</p>`;
};

pages.programs = async () => {
    first('programs', 'programs:list');
    const query = tools.filter.toLowerCase();
    return `${head('Programme', 'Aktualisieren, was veraltet ist. Entfernen, was du nicht brauchst.')}
        ${lockNotice()}
        <section class="panel"><h2>Updates</h2>${tools.upgrades === null
            ? `<div class="row"><p class="spacer">Sucht mit dem Windows-Paketmanager nach neuen Versionen.</p><button class="button primary" data-action="upgrades">Updates suchen</button></div>`
            : show(tools.upgrades, 'Updates werden gesucht', (list) => (list.length
                ? `<ul class="items">${list.map((u) => `<li><div class="text"><strong>${esc(u.name)}</strong><span>${esc(u.version)} → ${esc(u.available)}</span></div>
                    <button class="button small" data-action="upgrade" data-id="${esc(u.id)}" ${off(locked() || tools.busy.has(u.id))}>${tools.busy.has(u.id) ? 'Installiert …' : 'Aktualisieren'}</button></li>`).join('')}</ul>
                    <div class="row" style="margin-top:14px"><button class="button primary" data-action="upgrade-all" ${off(locked() || tools.busy.size)}>Alle aktualisieren</button></div>`
                : '<div class="empty">Alle gefundenen Programme sind aktuell.</div>'))}</section>
        <section class="panel"><h2>Installierte Programme</h2>${show(tools.programs, 'Programme werden gelesen', (list) => `
            <input type="search" id="program-filter" aria-label="Programm suchen" placeholder="Programm suchen" value="${esc(tools.filter)}" style="width:100%;margin-bottom:12px">
            <ul class="items">${list.map((p) => `<li data-name="${esc(p.name.toLowerCase())}" ${p.name.toLowerCase().includes(query) ? '' : 'hidden'}><div class="text"><strong>${esc(p.name)}</strong><span>${esc([p.version, p.publisher].filter(Boolean).join(', '))}</span></div>
                <span class="num muted">${p.sizeKb ? esc(bytes(p.sizeKb * 1024)) : ''}</span>
                <button class="button small danger" data-action="uninstall" data-id="${esc(p.id)}" data-name="${esc(p.name)}" ${off(locked())}>Entfernen</button></li>`).join('')}</ul>`)}</section>`;
};

pages.repair = async () => {
    const list = await call('repair:list');
    return `${head('Reparieren', 'Hilft bei typischen Windows-Problemen, mit den Bordmitteln von Windows.')}
        ${lockNotice()}
        <section class="panel"><ul class="items">${list.map((t) => {
            const result = tools.repairResult[t.id];
            const running = tools.repairRunning === t.id;
            return `<li>${running ? '<div class="spinner"></div>' : ''}<div class="text"><strong>${esc(t.title)}</strong><span>${esc(t.detail)}</span>
                ${running && tools.repairPercent !== null ? `<div class="meter" style="margin-top:8px"><i style="width:${tools.repairPercent}%"></i></div>` : ''}
                ${result ? `<span class="pill ${result.ok ? 'ok' : 'warn'}" style="display:inline-block;margin-top:6px;white-space:normal">${esc(result.message)}</span>` : ''}</div>
                <button class="button small" data-action="repair" data-id="${esc(t.id)}" data-title="${esc(t.title)}" data-detail="${esc(t.detail)}" data-confirm="${t.confirm ? 1 : ''}" ${off(locked() || tools.repairRunning)}>${running ? (tools.repairPercent !== null ? tools.repairPercent + ' %' : 'Läuft …') : 'Starten'}</button></li>`;
        }).join('')}</ul></section>`;
};

pages.privacy = async () => {
    first('privacy', 'privacy:list');
    return `${head('Privatsphäre', 'Schalte ein, was Windows für sich behalten soll. Du kannst alles wieder zurückstellen.')}
        ${lockNotice()}
        <section class="panel">${show(tools.privacy, 'Einstellungen werden gelesen', (list) => `<ul class="items">${list.map((o) => `<li><label class="text" for="p-${esc(o.id)}"><strong>${esc(o.title)}</strong><span>${esc(o.detail)}</span></label>
            <input type="checkbox" class="toggle" id="p-${esc(o.id)}" data-privacy="${esc(o.id)}" ${o.on ? 'checked' : ''} ${off(locked())}></li>`).join('')}</ul>`)}</section>`;
};

pages.passwords = async () => {
    if (!tools.password) {
        tools.password = await call('password:create', { length: tools.length, symbols: tools.symbols });
    }
    const p = tools.password;
    const strength = p.bits >= 90 ? ['ok', 'Sehr stark'] : (p.bits >= 65 ? ['ok', 'Stark'] : ['warn', 'Für wichtige Konten zu kurz']);
    return `${head('Passwörter', 'Erzeugt zufällige Passwörter auf deinem PC. Nichts davon wird gespeichert oder übertragen.')}
        <section class="panel stack">
            <div class="row"><div class="password" id="password">${esc(p.value)}</div>
                <button class="button" data-action="password-new">Neu</button>
                <button class="button primary" data-action="password-copy">Kopieren</button></div>
            <span class="pill ${strength[0]}">${strength[1]}</span>
            <div class="row"><label for="pw-length" style="min-width:120px">${tools.length} Zeichen</label><input type="range" id="pw-length" min="8" max="40" value="${tools.length}"></div>
            <div class="row"><label for="pw-symbols" style="min-width:120px">Sonderzeichen</label><input type="checkbox" class="toggle" id="pw-symbols" ${tools.symbols ? 'checked' : ''}></div>
        </section>
        <div class="notice info"><p>Nimm für jedes Konto ein eigenes Passwort und bewahre es in einem Passwort-Manager auf, zum Beispiel in deinem Browser.</p></div>`;
};

function fileRow(path, detail, size, buttons) {
    const cut = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
    return `<li><div class="text"><strong>${esc(path.slice(cut + 1))}</strong><span>${esc(path.slice(0, cut))}${detail ? ', ' + esc(detail) : ''}</span></div>
        ${size === null ? '' : `<span class="num">${esc(bytes(size))}</span>`}${buttons}</li>`;
}

const showButton = (path) => `<button class="button small" data-action="file-show" data-path="${esc(path)}">Zeigen</button>`;
const trashButton = (path) => `<button class="button small danger" data-action="file-trash" data-path="${esc(path)}" ${off(locked())}>In den Papierkorb</button>`;

pages.files = async () => {
    const d = tools.duplicates;
    const l = tools.large;
    return `${head('Doppelt und groß', 'Findet Dateien in deinem Benutzerordner, die unnötig Platz belegen.')}
        ${lockNotice()}
        <section class="panel"><h2>Doppelte Dateien</h2>${d === null
            ? '<div class="row"><p class="spacer">Vergleicht den Inhalt aller Dateien ab 1 MB. Das kann einige Minuten dauern.</p><button class="button primary" data-action="duplicates">Suchen</button></div>'
            : show(d, 'Dateien werden verglichen', (groups) => (groups.length
                ? `<p class="muted" style="margin-bottom:12px">${plural(groups.length, 'Datei gibt', 'Dateien gibt')} es mehrfach. Die Kopien belegen ${esc(bytes(groups.reduce((s, g) => s + g.wasted, 0)))}. Die älteste Fassung bleibt immer stehen.</p>
                    <ul class="items">${groups.map((g) => g.files.map((f, i) => fileRow(f.path, dateTime(f.modified), g.size, i === 0 ? '<span class="pill ok">Bleibt</span>' : showButton(f.path) + trashButton(f.path))).join('')).join('')}</ul>`
                : '<div class="empty">Keine doppelten Dateien gefunden.</div>'))}</section>
        <section class="panel"><h2>Große Dateien</h2>${l === null
            ? '<div class="row"><p class="spacer">Zeigt Dateien über 500 MB, oft alte Videos oder Installationsdateien.</p><button class="button" data-action="large-files">Suchen</button></div>'
            : show(l, 'Große Dateien werden gesucht', (list) => (list.length
                ? `<ul class="items">${list.map((f) => fileRow(f.path, dateTime(f.modified), f.size, showButton(f.path) + trashButton(f.path))).join('')}</ul>`
                : '<div class="empty">Keine Dateien über 500 MB gefunden.</div>'))}</section>
        <section class="panel stack"><h2>Datei-Schredder</h2>
            <p class="muted">Überschreibt Dateien vor dem Löschen, damit sie sich nicht zurückholen lassen. Auf SSDs und USB-Sticks ist das technisch nicht garantiert, dort schützt die Laufwerksverschlüsselung.</p>
            ${tools.shred.length ? `<ul class="items">${tools.shred.map((f) => fileRow(f, '', null, '')).join('')}</ul>` : ''}
            <div class="row"><button class="button" data-action="shred-choose" ${off(locked())}>Dateien auswählen</button>
                ${tools.shred.length ? `<button class="button danger" data-action="shred-run">${plural(tools.shred.length, 'Datei', 'Dateien')} endgültig löschen</button>` : ''}</div></section>`;
};

function meter(part, whole, color) {
    return `<div class="meter"><i style="width:${whole ? Math.min(100, Math.round((100 * part) / whole)) : 0}%;--c:${color || 'var(--brand)'}"></i></div>`;
}

function liveHtml() {
    const l = tools.live;
    if (!l) {
        return '';
    }
    const days = Math.floor(l.uptime / 86400);
    return `<div class="card"><h2>Prozessor</h2><span class="value">${l.cpu === null ? '–' : l.cpu + ' %'}</span><div style="width:100%;margin-top:8px">${meter(l.cpu || 0, 100)}</div></div>
        <div class="card"><h2>Arbeitsspeicher</h2><span class="value">${esc(bytes(l.ramUsed))} von ${esc(bytes(l.ramTotal))}</span><div style="width:100%;margin-top:8px">${meter(l.ramUsed, l.ramTotal)}</div></div>
        <div class="card"><h2>Läuft seit</h2><span class="value">${days ? plural(days, 'Tag', 'Tagen') : plural(Math.floor(l.uptime / 3600), 'Stunde', 'Stunden')}</span><span class="muted">${days >= 7 ? 'Ein Neustart tut dem PC gut.' : 'Alles gut.'}</span></div>`;
}

pages.pc = async () => {
    first('info', 'system:info');
    first('drives', 'system:drives');
    tools.live = await call('system:live');
    return `${head('Mein PC', 'Auslastung, Ausstattung und Zustand der Laufwerke.')}
        <div class="grid" id="live">${liveHtml()}</div>
        <section class="panel"><h2>Laufwerke</h2>${show(tools.drives, 'Laufwerke werden geprüft', (r) => `<ul class="items">
            ${r.disks.map((d) => `<li><div class="text"><strong>${esc(d.name)}</strong><span>${esc([['SSD', 'HDD'].includes(d.type) ? (d.type === 'HDD' ? 'Festplatte' : 'SSD') : '', bytes(d.size), d.temperature ? d.temperature + ' °C' : '', d.hours ? plural(d.hours, 'Betriebsstunde', 'Betriebsstunden') : ''].filter(Boolean).join(', '))}</span></div>
                <span class="pill ${d.rating.status}">${esc(d.rating.text)}</span></li>`).join('')}
            ${r.volumes.map((v) => `<li><div class="text"><strong>${esc(v.letter)}: ${esc(v.label)}</strong><span>${esc(bytes(v.free))} von ${esc(bytes(v.size))} frei</span>
                <div style="margin-top:7px">${meter(v.size - v.free, v.size, v.free / v.size < 0.1 ? 'var(--bad)' : '')}</div></div>
                ${v.fixed ? `<button class="button small" data-action="optimize" data-letter="${esc(v.letter)}" ${off(locked() || tools.busy.has('opt-' + v.letter))}>${tools.busy.has('opt-' + v.letter) ? 'Optimiert …' : 'Optimieren'}</button>` : ''}</li>`).join('')}</ul>`)}</section>
        <section class="panel"><h2>Ausstattung</h2>${show(tools.info, 'Geräteinfos werden gelesen', (i) => `<dl>
            <dt>Gerät</dt><dd>${esc(i.name)}</dd><dt>Modell</dt><dd>${esc(`${i.maker} ${i.model}`)}</dd>
            <dt>Windows</dt><dd>${esc(i.windows)}, Build ${esc(i.build)}</dd>
            <dt>Prozessor</dt><dd>${esc(i.cpu)}, ${plural(i.cores, 'Kern', 'Kerne')}</dd>
            <dt>Arbeitsspeicher</dt><dd>${esc(bytes(i.ram))}${i.ramModules.length ? `, ${plural(i.ramModules.length, 'Riegel', 'Riegel')}` : ''}</dd>
            <dt>Grafik</dt><dd>${esc(i.gpu.join(', ') || 'Nicht erkannt')}</dd>
            <dt>Hauptplatine</dt><dd>${esc(i.board || 'Nicht erkannt')}</dd><dt>BIOS</dt><dd>${esc(i.bios)}</dd>
            ${i.battery ? `<dt>Akku</dt><dd>${i.battery.design > 0 && i.battery.full > 0 ? `${Math.min(100, Math.round((100 * i.battery.full) / i.battery.design))} % der ursprünglichen Kapazität` : `Ladestand ${i.battery.charge} %`}</dd>` : ''}
            <dt>Treiber</dt><dd>${i.devices.length ? `Problem bei: ${esc(i.devices.map((d) => d.name || 'Unbekanntes Gerät').join(', '))}` : 'Alle Geräte arbeiten ohne Fehler'}</dd></dl>`)}</section>
        <section class="panel"><div class="row"><p class="spacer">Alles zusammen als PDF, zum Beispiel für die Werkstatt oder den Verkauf</p>
            <button class="button" data-action="report" ${off(locked() || tools.busy.has('report'))}>${tools.busy.has('report') ? 'Wird erstellt …' : 'Bericht speichern'}</button></div></section>`;
};

pages.network = async () => {
    first('network', 'network:status');
    const t = tools.test;
    return `${head('Netzwerk', 'Prüft deine Verbindung und zeigt, was in deinem Netz unterwegs ist.')}
        ${lockNotice()}
        <section class="panel"><h2>Internetverbindung</h2>${t === null
            ? '<div class="row"><p class="spacer">Misst, wie schnell unser Server in Deutschland antwortet.</p><button class="button primary" data-action="net-test">Verbindung testen</button></div>'
            : show(t, 'Verbindung wird getestet', (r) => `<div class="row"><span class="badge ${r.online ? (r.lost || r.latency > 150 ? 'warn' : 'ok') : 'bad'}">${r.online ? '✓' : '✕'}</span>
                <p class="spacer"><strong>${r.online ? 'Du bist online' : 'Keine Verbindung'}</strong><br><span class="muted">${r.online ? `Antwort nach ${r.latency} ms, Adresse gefunden in ${r.dnsMs} ms${r.lost ? `, ${r.lost} von ${r.tries} Versuchen ohne Antwort` : ''}` : (r.dnsMs === null ? 'Die Adresse ließ sich nicht auflösen. Prüfe Router und Kabel oder leere unter „Reparieren“ den DNS-Zwischenspeicher.' : 'Der Server antwortet nicht.')}</span></p>
                <button class="button" data-action="net-test">Noch einmal</button></div>`)}</section>
        <section class="panel"><h2>Dieser PC</h2>${show(tools.network, 'Netzwerk wird gelesen', (n) => (n.adapters.length
            ? n.adapters.map((a) => `<dl style="margin-bottom:10px"><dt>${a.wireless ? 'WLAN' : 'Anschluss'}</dt><dd>${esc(a.name)}, ${esc(a.speed)}</dd><dt>IP-Adresse</dt><dd>${esc(a.ip)}</dd><dt>Router</dt><dd>${esc(a.gateway || 'Keiner')}</dd><dt>DNS-Server</dt><dd>${esc(a.dns.join(', ') || 'Automatisch')}</dd></dl>`).join('')
            : '<div class="empty">Keine aktive Verbindung gefunden.</div>'))}</section>
        <section class="panel"><h2>Geräte im Netz</h2>${show(tools.network, 'Geräte werden gesucht', (n) => (n.devices.length
            ? `<ul class="items">${n.devices.map((d) => `<li><div class="text"><strong>${esc(d.ip)}</strong><span>${esc(d.mac)}</span></div>${n.adapters.some((a) => a.gateway === d.ip) ? '<span class="pill">Router</span>' : ''}</li>`).join('')}</ul>
                <p class="muted small" style="margin-top:10px">Zeigt Geräte, mit denen dieser PC zuletzt Kontakt hatte.</p>`
            : '<div class="empty">Dieser PC hatte zuletzt mit keinem anderen Gerät Kontakt.</div>'))}</section>
        <section class="panel"><h2>Gespeicherte WLANs</h2>${tools.wifi === null
            ? `<div class="row"><p class="spacer">Zeigt, welche Netze dein PC kennt, wie sicher sie sind und welches Passwort gespeichert ist.</p><button class="button" data-action="wifi" ${off(locked())}>Anzeigen</button></div>`
            : show(tools.wifi, 'WLANs werden gelesen', (list) => (list.length
                ? `<ul class="items">${list.map((w) => `<li><div class="text"><strong>${esc(w.name)}</strong><span>${w.password ? (tools.showPasswords ? esc(w.password) : '••••••••') : 'Kein Passwort gespeichert'}</span></div><span class="pill ${w.rating.status}">${esc(w.rating.label)}</span></li>`).join('')}</ul>
                    <div class="row" style="margin-top:14px"><button class="button small" data-action="wifi-toggle">${tools.showPasswords ? 'Passwörter verbergen' : 'Passwörter anzeigen'}</button></div>`
                : '<div class="empty">Keine WLANs gespeichert.</div>'))}</section>`;
};

/* Aktionen ---------------------------------------------------------------- */

async function busy(id, work) {
    tools.busy.add(id);
    render();
    try {
        return await work();
    } catch (error) {
        fail(error);
        return undefined;
    } finally {
        tools.busy.delete(id);
        render();
    }
}

async function newPassword() {
    tools.password = null;
    await render();
}

async function upgradeOne(id) {
    const ok = await busy(id, () => call('programs:upgrade', id));
    if (ok && Array.isArray(tools.upgrades)) {
        tools.upgrades = tools.upgrades.filter((u) => u.id !== id);
        render();
    }
    return ok;
}

Object.assign(actions, {
    upgrades: () => load('upgrades', 'programs:upgrades'),
    async upgrade(el) {
        if (await upgradeOne(el.dataset.id)) {
            toast('Aktualisiert.');
        }
    },
    async 'upgrade-all'() {
        const ids = tools.upgrades.map((u) => u.id);
        let done = 0;
        for (const id of ids) {
            done += await upgradeOne(id) ? 1 : 0;
        }
        toast(`${done} von ${ids.length} Programmen aktualisiert.`, done < ids.length);
    },
    async uninstall(el) {
        const { id, name } = el.dataset;
        if (!confirm(`„${name}“ entfernen? Es öffnet sich das Deinstallationsprogramm des Herstellers.`)) {
            return;
        }
        await busy(id, () => call('programs:uninstall', id));
        load('programs', 'programs:list');
    },
    async repair(el) {
        const { id, title, detail } = el.dataset;
        if (el.dataset.confirm && !confirm(`${title}?\n\n${detail}`)) {
            return;
        }
        tools.repairRunning = id;
        tools.repairPercent = null;
        delete tools.repairResult[id];
        render();
        try {
            tools.repairResult[id] = await call('repair:run', id);
        } catch (error) {
            tools.repairResult[id] = { ok: false, message: error.message };
        }
        tools.repairRunning = null;
        if (state.page === 'repair') {
            render();
        } else {
            toast(`${title}: ${tools.repairResult[id].message}`, !tools.repairResult[id].ok);
        }
    },
    duplicates: () => load('duplicates', 'files:duplicates'),
    'large-files': () => load('large', 'clean:large-files'),
    'file-show': (el) => call('file:show', el.dataset.path).catch(fail),
    async 'file-trash'(el) {
        const { path } = el.dataset;
        if (!confirm(`„${path}“ in den Papierkorb verschieben?`)) {
            return;
        }
        try {
            await call('file:trash', path);
        } catch (error) {
            fail(error);
            return;
        }
        if (Array.isArray(tools.large)) {
            tools.large = tools.large.filter((f) => f.path !== path);
        }
        if (Array.isArray(tools.duplicates)) {
            tools.duplicates = tools.duplicates
                .map((g) => ({ ...g, files: g.files.filter((f) => f.path !== path) }))
                .map((g) => ({ ...g, wasted: g.size * (g.files.length - 1) }))
                .filter((g) => g.files.length > 1);
        }
        toast('In den Papierkorb verschoben.');
        render();
    },
    async 'shred-choose'() {
        try {
            tools.shred = await call('files:choose-shred');
        } catch (error) {
            fail(error);
        }
        render();
    },
    async 'shred-run'() {
        if (!confirm(`${plural(tools.shred.length, 'Datei', 'Dateien')} endgültig löschen? Das lässt sich nicht rückgängig machen.`)) {
            return;
        }
        try {
            const result = await call('files:shred');
            toast(result.errors.length ? result.errors.join('\n') : `${plural(result.done, 'Datei', 'Dateien')} gelöscht.`, result.errors.length > 0);
        } catch (error) {
            fail(error);
        }
        tools.shred = [];
        render();
    },
    'password-new': newPassword,
    async 'password-copy'() {
        await navigator.clipboard.writeText(tools.password.value);
        toast('Kopiert.');
    },
    async optimize(el) {
        const { letter } = el.dataset;
        if (await busy('opt-' + letter, () => call('system:optimize', letter))) {
            toast(`Laufwerk ${letter}: ist optimiert.`);
        }
    },
    async report() {
        const file = await busy('report', () => call('system:report'));
        if (file) {
            toast('Bericht gespeichert: ' + file);
        }
    },
    'net-test': () => load('test', 'network:test'),
    wifi: () => load('wifi', 'network:wifi'),
    'wifi-toggle'() {
        tools.showPasswords = !tools.showPasswords;
        render();
    },
});

content.addEventListener('input', (event) => {
    if (event.target.id === 'program-filter') {
        tools.filter = event.target.value;
        const query = tools.filter.toLowerCase();
        content.querySelectorAll('li[data-name]').forEach((li) => { li.hidden = !li.dataset.name.includes(query); });
    }
});

content.addEventListener('change', async (event) => {
    const el = event.target;
    if (el.id === 'pw-length' || el.id === 'pw-symbols') {
        tools.length = Number(document.getElementById('pw-length').value);
        tools.symbols = document.getElementById('pw-symbols').checked;
        newPassword();
        return;
    }
    if (el.dataset.startup === undefined && el.dataset.privacy === undefined) {
        return;
    }
    el.disabled = true;
    try {
        if (el.dataset.startup !== undefined) {
            const item = tools.startup[el.dataset.startup];
            await call('startup:set', item.source, item.name, el.checked);
            item.enabled = el.checked;
        } else {
            await call('privacy:set', el.dataset.privacy, el.checked);
            tools.privacy.find((o) => o.id === el.dataset.privacy).on = el.checked;
        }
        toast('Gespeichert.');
    } catch (error) {
        el.checked = !el.checked;
        fail(error);
    }
    el.disabled = false;
});

window.api.on('repair:progress', ({ id, percent }) => {
    if (tools.repairRunning === id && tools.repairPercent !== percent) {
        tools.repairPercent = percent;
        if (state.page === 'repair') {
            render();
        }
    }
});

setInterval(async () => {
    if (state.page !== 'pc' || document.hidden) {
        return;
    }
    tools.live = await call('system:live').catch(() => null);
    const el = document.getElementById('live');
    if (el) {
        el.innerHTML = liveHtml();
    }
}, 2000);

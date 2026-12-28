'use strict';

const content = document.getElementById('content');
let BRAND = { name: '', claim: '', price: '' };
const state = {
    page: 'overview',
    license: null,
    security: null,
    care: null,
    scan: { running: false, result: null },
    clean: { analysis: null, busy: false, large: null },
    backup: { running: false, progress: null },
    update: null,
    remote: null,
};

/* Hilfsfunktionen -------------------------------------------------------- */

function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function bytes(value) {
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let n = Number(value) || 0;
    let u = 0;
    while (n >= 1024 && u < units.length - 1) {
        n /= 1024;
        u++;
    }
    return n.toLocaleString('de-DE', { maximumFractionDigits: u > 1 ? 1 : 0 }) + ' ' + units[u];
}

function dateTime(iso) {
    return iso ? new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '–';
}

function duration(ms) {
    const s = Math.round(ms / 1000);
    return s < 60 ? `${s} Sekunden` : `${Math.floor(s / 60)} Min. ${s % 60} Sek.`;
}

let toastTimer;
function toast(message, isError = false) {
    const el = document.getElementById('toast');
    el.textContent = message;
    el.className = 'show' + (isError ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = ''; }, isError ? 6000 : 3500);
}

async function call(channel, ...args) {
    const result = await window.api.invoke(channel, ...args);
    if (!result.ok) {
        const error = new Error(result.error);
        error.code = result.code;
        throw error;
    }
    return result.data;
}

function fail(error) {
    if (error.code === 'LICENSE_REQUIRED') {
        toast('Für diese Funktion wird eine Lizenz benötigt.', true);
        go('license');
        return;
    }
    toast(error.message, true);
}

function locked() {
    return state.license && !state.license.fullAccess;
}

function lockNotice(text = 'Ansehen kannst du hier alles. Zum Ändern brauchst du eine kostenlose Lizenz.') {
    if (!locked()) {
        return '';
    }
    return `<div class="notice"><p><strong>${esc(text)}</strong><br>Du holst sie im Shop für 0 €, sie gilt ein Jahr für einen PC.</p>
        <button class="button primary" data-action="go" data-target="license">Vollversion freischalten</button></div>`;
}

function statusIcon(status) {
    return { ok: '✓', warn: '!', bad: '✕', unknown: '?', done: '✓', failed: '!', waiting: '·', skipped: '–' }[status] || '?';
}

function scoreColor(score) {
    if (score >= 80) return 'var(--brand)';
    if (score >= 50) return 'var(--warn-line)';
    return 'var(--bad)';
}

function ring(score, small = false) {
    const length = 2 * Math.PI * 44;
    const part = score === null ? 0 : (length * score) / 100;
    return `<div class="ring${small ? ' small-ring' : ''}" style="--c:${scoreColor(score)}" role="img" aria-label="${score === null ? 'Noch nicht geprüft' : `${score} von 100 Punkten`}">
        <svg viewBox="0 0 100 100"><circle class="track" cx="50" cy="50" r="44"/>${part ? `<circle class="bar" cx="50" cy="50" r="44" stroke-dasharray="${part} ${length}"/>` : ''}</svg>
        <b>${score === null ? '–' : score}<small>${score === null ? 'offen' : 'von 100'}</small></b></div>`;
}

const loading = (text) => `<div class="row"><div class="spinner"></div><span>${esc(text)}</span></div>`;
const head = (title, lead) => `<h1>${esc(title)}</h1><p class="lead">${esc(lead)}</p>`;
const plural = (n, one, many) => `${Number(n).toLocaleString('de-DE')} ${n === 1 ? one : many}`;
const off = (condition) => (condition ? 'disabled' : '');

/* Navigation ------------------------------------------------------------- */

const NAV = [
    ['', [['overview', 'home', 'Übersicht']]],
    ['Schützen', [['security', 'shield', 'Sicherheit'], ['scan', 'scan', 'Virenprüfung'], ['privacy', 'eye', 'Privatsphäre'], ['passwords', 'key', 'Passwörter']]],
    ['Pflegen', [['clean', 'clean', 'Aufräumen'], ['startup', 'rocket', 'Autostart'], ['programs', 'apps', 'Programme'], ['repair', 'wrench', 'Reparieren']]],
    ['Dateien', [['phone', 'phone', 'Daten vom Handy'], ['backup', 'save', 'Sicherung'], ['files', 'files', 'Doppelt und groß']]],
    ['Gerät', [['pc', 'pc', 'Mein PC'], ['network', 'wifi', 'Netzwerk'], ['settings', 'settings', 'Einstellungen']]],
];

document.querySelector('nav').innerHTML = NAV.map(([group, entries]) => (group ? `<div class="group">${group}</div>` : '')
    + entries.map(([id, symbol, label]) => `<button data-page="${id}">${icon(symbol)}${label}</button>`).join('')).join('');

function go(page) {
    state.page = page;
    document.querySelectorAll('nav button').forEach((b) => {
        const active = b.dataset.page === page;
        b.classList.toggle('active', active);
        if (active) {
            b.setAttribute('aria-current', 'page');
            b.scrollIntoView({ block: 'nearest' });
        } else {
            b.removeAttribute('aria-current');
        }
    });
    render();
    content.scrollTop = 0;
    content.focus();
}

document.querySelector('.sidebar').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-page]');
    if (button) {
        go(button.dataset.page);
    }
});

function renderLicenseBadge() {
    const l = state.license;
    const el = document.getElementById('license-badge');
    if (!l) {
        el.innerHTML = '';
        return;
    }
    const text = {
        licensed: ['Vollversion', l.expiresAt ? 'Gültig bis ' + new Date(l.expiresAt).toLocaleDateString('de-DE') : 'Unbegrenzt gültig'],
        trial: ['Testversion', `Noch ${plural(l.daysLeft, 'Tag', 'Tage')}`],
        'trial-ended': ['Basisversion', 'Vollversion freischalten'],
        expired: ['Lizenz abgelaufen', 'Bitte verlängern'],
        offline: ['Lizenzprüfung nötig', 'Bitte Internet verbinden'],
    }[l.status] || ['', ''];
    el.innerHTML = `<strong>${esc(text[0])}</strong>${esc(text[1])}`;
}

async function loadLicense() {
    try {
        state.license = await call('license:state');
    } catch {
        state.license = null;
    }
    renderLicenseBadge();
}

/* Seiten ----------------------------------------------------------------- */

const pages = {};

function careSteps(steps) {
    return `<ul class="items">${steps.map((s) => `<li>${s.status === 'running' ? '<div class="spinner"></div>' : `<span class="badge ${s.status}">${statusIcon(s.status)}</span>`}
        <div class="text"><strong>${esc(s.title)}</strong>${s.detail ? `<span>${esc(s.detail)}</span>` : ''}</div></li>`).join('')}</ul>`;
}

pages.overview = async () => {
    const o = await call('app:overview');
    state.license = o.license;
    renderLicenseBadge();
    const sec = o.lastSecurity;
    const l = o.license;

    let notice = '';
    if (l.status === 'trial') {
        notice = `<div class="notice info"><p>Du testest gerade alle Funktionen. Noch <strong>${plural(l.daysLeft, 'Tag', 'Tage')}</strong>, danach brauchst du eine kostenlose Lizenz aus dem Shop.</p>
            <button class="button" data-action="open" data-target="shop">Zum Shop</button>
            <button class="button" data-action="go" data-target="license">Schlüssel eingeben</button></div>`;
    } else if (!l.fullAccess) {
        notice = lockNotice('Sicherheitscheck, Schnellprüfung und Wiederherstellung sind weiter kostenlos.');
    }

    const title = !sec ? 'Wie geht es deinem PC?'
        : (sec.problems ? `${plural(sec.problems, 'Punkt braucht', 'Punkte brauchen')} deine Aufmerksamkeit` : 'Deinem PC geht es gut');
    const running = state.care && state.care.running;
    const steps = running ? state.care.steps : (state.care && state.care.steps);

    return `${head('Übersicht', 'So steht es um deinen PC.')}
        ${notice}
        <section class="panel hero">
            ${ring(sec ? sec.score : null)}
            <div>
                <h2>${title}</h2>
                <p class="muted">${sec ? 'Zuletzt geprüft: ' + esc(dateTime(sec.at)) : 'Der Sicherheitscheck liest nur Einstellungen aus und ändert nichts.'}</p>
                <div class="row">
                    <button class="button primary big" data-action="care" ${off(running || locked())}>${running ? 'Pflege läuft …' : 'Rundum-Pflege starten'}</button>
                    <button class="button big" data-action="go" data-target="security">Sicherheit prüfen</button>
                </div>
            </div>
        </section>
        ${steps ? `<section class="panel"><h2>Rundum-Pflege</h2>${careSteps(steps)}</section>` : ''}
        <div class="grid">
            <div class="card"><div class="tile">${icon('scan')}</div><h2>Virenprüfung</h2>
                <p class="muted">${o.lastScan ? (o.lastScan.threatsFound ? 'Bedrohung gefunden' : 'Keine Bedrohung') + ', ' + esc(dateTime(o.lastScan.at)) : 'Noch nicht geprüft'}</p>
                <button class="button" data-action="go" data-target="scan">Prüfen</button></div>
            <div class="card"><div class="tile">${icon('clean')}</div><h2>Speicherplatz</h2>
                <p class="muted">${o.lastClean ? esc(bytes(o.lastClean.freed)) + ' freigeräumt, ' + esc(dateTime(o.lastClean.at)) : 'Noch nicht aufgeräumt'}</p>
                <button class="button" data-action="go" data-target="clean">Aufräumen</button></div>
            <div class="card"><div class="tile">${icon('save')}</div><h2>Sicherung</h2>
                <p class="muted">${!o.backupConfigured ? 'Noch nicht eingerichtet' : (o.lastBackup ? (o.lastBackup.ok ? 'Gesichert' : 'Mit Fehlern') + ', ' + esc(dateTime(o.lastBackup.at)) : 'Noch nicht gesichert')}</p>
                <button class="button" data-action="go" data-target="backup">${o.backupConfigured ? 'Öffnen' : 'Einrichten'}</button></div>
        </div>
        <div id="ad"></div>
        <section class="panel"><div class="row"><div class="spacer"><strong>Jede Woche automatisch pflegen</strong><p class="muted">Sonntags um 11 Uhr, wenn der PC an ist.</p></div>
            <input type="checkbox" class="toggle" data-setting="careWeekly" aria-label="Jede Woche automatisch pflegen" ${o.careWeekly ? 'checked' : ''} ${off(locked() && !o.careWeekly)}></div></section>
        ${o.platform !== 'win32' ? '<div class="notice"><p>Die Prüfungen funktionieren nur unter Windows.</p></div>' : ''}`;
};

pages.security = async () => {
    const r = state.security;
    const top = head('Sicherheit', 'Prüft Virenschutz, Firewall, Updates, Verschlüsselung und mehr. Der Check ist immer kostenlos.');
    if (r === 'loading') {
        return `${top}<section class="panel">${loading('Dein PC wird geprüft. Das dauert meist unter einer Minute.')}</section>`;
    }
    if (!r) {
        return `${top}<section class="panel"><div class="row"><p class="spacer">Der Check liest nur Einstellungen aus und ändert nichts an deinem PC.</p>
            <button class="button primary" data-action="security-check">Prüfung starten</button></div></section>`;
    }
    const order = { bad: 0, warn: 1, unknown: 2, ok: 3 };
    return `${top}
        <section class="panel hero">
            ${ring(r.score, true)}
            <div><h2>${r.score >= 80 ? 'Dein PC ist gut geschützt' : (r.score >= 50 ? 'Hier geht noch etwas' : 'Dein PC braucht Hilfe')}</h2>
                <p class="muted">Geprüft: ${esc(dateTime(r.checkedAt))}</p>
                <div class="row"><button class="button" data-action="security-check">Noch einmal prüfen</button></div></div>
        </section>
        <section class="panel"><ul class="items">
            ${[...r.checks].sort((a, b) => order[a.status] - order[b.status]).map((c) => `<li><span class="badge ${c.status}">${statusIcon(c.status)}</span>
                <div class="text"><strong>${esc(c.title)}</strong><span>${esc(c.detail)}</span></div>
                ${c.action ? `<button class="button small" data-action="check-action" data-type="${esc(c.action.type)}" data-target="${esc(c.action.target || '')}">${esc(c.action.label)}</button>` : ''}</li>`).join('')}
        </ul></section>`;
};

pages.scan = async () => {
    const o = await call('app:overview');
    const s = state.scan;
    let result = '';
    if (s.running) {
        result = `<section class="panel stack"><h2>Prüfung läuft</h2><div class="meter run"><i></i></div>
            <p class="muted">${s.type === 'quick' ? 'Eine Schnellprüfung dauert meist 2 bis 10 Minuten.' : 'Das kann über eine Stunde dauern. Du kannst den PC weiter benutzen.'}</p>
            <button class="button" data-action="scan-cancel">Abbrechen</button></section>`;
    } else if (s.result && s.result.cancelled) {
        result = '<div class="notice info"><p>Die Prüfung wurde abgebrochen.</p></div>';
    } else if (s.result && !s.result.threatsFound) {
        result = `<div class="notice ok"><p><strong>Keine Bedrohung gefunden.</strong> Dauer: ${esc(duration(s.result.durationMs))}.</p></div>`;
    } else if (s.result) {
        result = `<div class="notice bad"><p><strong>${s.result.threats.length ? plural(s.result.threats.length, 'Bedrohung', 'Bedrohungen') : 'Bedrohung'} gefunden.</strong> Einzelheiten und den Umgang damit zeigt die Windows-Sicherheit im Schutzverlauf.</p>
            <button class="button" data-action="open" data-target="defender">Schutzverlauf öffnen</button></div>
            ${s.result.threats.length ? `<section class="panel"><ul class="items">${s.result.threats.map((t) => `<li><span class="badge ${t.removed ? 'ok' : 'bad'}">${t.removed ? '✓' : '!'}</span>
                <div class="text"><strong>${esc(t.name)}</strong><span>${esc(t.files.join(', '))}</span></div><span class="pill ${t.removed ? 'ok' : 'bad'}">${t.removed ? 'Entfernt' : 'Bitte prüfen'}</span></li>`).join('')}</ul></section>` : ''}`;
    }
    const no = s.running || !o.defenderAvailable;
    return `${head('Virenprüfung', 'Durchsucht deinen PC mit Microsoft Defender, dem Virenschutz von Windows.')}
        ${lockNotice('Die Schnellprüfung ist kostenlos. Für alles Weitere brauchst du eine kostenlose Lizenz.')}
        ${!o.defenderAvailable ? '<div class="notice"><p>Microsoft Defender ist hier nicht verfügbar. Nutzt du ein anderes Virenschutzprogramm, starte die Prüfung bitte dort.</p></div>' : ''}
        ${result}
        <div class="grid">
            <div class="card"><h2>Schnellprüfung</h2><p class="muted">Prüft die Stellen, an denen sich Schadprogramme meist verstecken.</p>
                <button class="button primary" data-action="scan" data-type="quick" ${off(no)}>Starten</button></div>
            <div class="card"><h2>Vollständige Prüfung</h2><p class="muted">Prüft alle Dateien auf allen Laufwerken.</p>
                <button class="button" data-action="scan" data-type="full" ${off(no || locked())}>Starten</button></div>
            <div class="card"><h2>Ordner prüfen</h2><p class="muted">Zum Beispiel Downloads oder einen USB-Stick.</p>
                <button class="button" data-action="scan" data-type="custom" ${off(no || locked())}>Ordner wählen</button></div>
        </div>
        <section class="panel"><div class="row"><p class="spacer">Neueste Virendefinitionen von Microsoft holen</p>
            <button class="button" data-action="update-signatures" ${off(no || locked())}>Aktualisieren</button></div></section>`;
};

pages.clean = async () => {
    const c = state.clean;
    let body;
    if (c.analysis === 'loading') {
        body = loading('Überflüssige Dateien werden gesucht');
    } else if (c.analysis) {
        const total = c.analysis.reduce((sum, item) => sum + item.size, 0);
        body = `<ul class="items">${c.analysis.map((item) => `<li>
                <input type="checkbox" class="clean-item" id="c-${esc(item.id)}" value="${esc(item.id)}" ${item.size > 0 && item.id !== 'recyclebin' ? 'checked' : ''}>
                <label class="text" for="c-${esc(item.id)}"><strong>${esc(item.label)}</strong><span>${esc(item.description)}</span></label>
                <span class="num">${esc(bytes(item.size))}</span></li>`).join('')}</ul>
            <div class="row" style="margin-top:18px"><strong class="spacer">Gefunden: ${esc(bytes(total))}</strong>
                <button class="button" data-action="clean-analyze" ${off(c.busy)}>Neu suchen</button>
                <button class="button primary" data-action="clean-run" ${off(c.busy || locked())}>${c.busy ? 'Räumt auf …' : 'Auswahl entfernen'}</button></div>`;
    } else {
        body = `<div class="row"><p class="spacer">Findet temporäre Dateien, Browser-Zwischenspeicher, Absturzberichte und den Inhalt des Papierkorbs.</p>
            <button class="button primary" data-action="clean-analyze">Suchen</button></div>`;
    }
    return `${head('Aufräumen', 'Schafft Platz. Deine persönlichen Dateien bleiben unberührt.')}
        ${lockNotice()}<section class="panel">${body}</section>
        <section class="panel"><div class="row"><p class="spacer">Noch mehr Platz schaffst du mit doppelten und großen Dateien.</p>
            <button class="button" data-action="go" data-target="files">Dateien ansehen</button></div></section>`;
};

pages.backup = async () => {
    const b = await call('backup:get');
    const s = b.settings;
    state.backup.running = b.running;
    state.backup.settings = s;
    const last = (await call('app:overview')).lastBackup;

    let lastHtml = '';
    if (state.backup.running) {
        const p = state.backup.progress;
        lastHtml = `<div class="notice info"><div class="spinner"></div><p>Sicherung läuft … ${p ? `${p.processed} Dateien geprüft, ${p.copied} kopiert` : ''}</p></div>`;
    } else if (last) {
        lastHtml = last.ok
            ? `<div class="notice ok"><p>Letzte Sicherung ${esc(dateTime(last.at))}: ${last.stats.copied} Dateien kopiert, ${last.stats.unchanged} unverändert${last.stats.versioned ? `, ${last.stats.versioned} ältere Fassungen aufbewahrt` : ''}.</p></div>`
            : `<div class="notice bad"><p>Letzte Sicherung ${esc(dateTime(last.at))} mit Fehlern: ${esc(last.error || `${last.stats.failed} Datei(en) konnten nicht gesichert werden (z. B. weil sie geöffnet waren).`)}</p></div>`;
    }

    const sources = s.sources.length
        ? `<ul class="items">${s.sources.map((src, i) => `<li><div class="text"><strong>${esc(src)}</strong></div>
            <button class="button small" data-action="backup-restore" data-index="${i}" ${s.target ? '' : 'disabled'}>Wiederherstellen</button>
            <button class="button small danger" data-action="backup-remove" data-index="${i}">Entfernen</button></li>`).join('')}</ul>`
        : '<div class="empty">Noch keine Ordner ausgewählt. Gut für den Anfang: Dokumente, Bilder und Desktop.</div>';

    const versions = b.versions.length
        ? `<ul class="items">${b.versions.slice(0, 15).map((v) => `<li><div class="text"><strong>${esc(dateTime(v.time))}</strong></div>
            <button class="button small" data-action="backup-version" data-path="${esc(v.path)}">Öffnen</button></li>`).join('')}</ul>`
        : '<p class="muted">Noch keine älteren Fassungen vorhanden.</p>';

    return `${head('Sicherung', 'Kopiert deine Ordner auf eine externe Festplatte oder ein Netzlaufwerk. Ältere Fassungen geänderter und gelöschter Dateien bleiben erhalten.')}
        ${lockNotice('Wiederherstellen geht immer. Für neue Sicherungen brauchst du eine kostenlose Lizenz.')}
        ${lastHtml}
        <section class="panel">
            <h2>Was soll gesichert werden?</h2>
            ${sources}
            <button class="button" data-action="backup-add" style="margin-top:14px">Ordner hinzufügen</button>
        </section>
        <section class="panel">
            <h2>Wohin?</h2>
            <div class="row">
                <span class="spacer">${s.target ? esc(s.target) : '<span class="muted">Kein Speicherort gewählt</span>'}</span>
                <button class="button" data-action="backup-target">${s.target ? 'Ändern' : 'Speicherort wählen'}</button>
                ${s.target ? '<button class="button" data-action="backup-open">Öffnen</button>' : ''}
            </div>
        </section>
        <section class="panel">
            <h2>Wann?</h2>
            <ul class="items">
                <li><label class="text" for="backup-daily"><strong>Jeden Tag automatisch sichern</strong><span>Läuft auch, wenn das Programm geschlossen ist. Verpasste Sicherungen holt es beim nächsten Start nach.</span></label>
                    <input type="checkbox" class="toggle" id="backup-daily" ${s.schedule === 'daily' ? 'checked' : ''}></li>
                <li><label class="text" for="backup-time"><strong>Uhrzeit</strong></label><input type="time" id="backup-time" value="${esc(s.time)}"></li>
                <li><label class="text" for="backup-keep"><strong>Ältere Fassungen aufbewahren</strong><span>In Tagen</span></label><input type="number" id="backup-keep" min="1" max="365" value="${esc(s.keepDays)}" style="width:90px"></li>
            </ul>
            <div class="row" style="margin-top:16px">
                <button class="button" data-action="backup-save">Einstellungen speichern</button>
                <span class="spacer"></span>
                <button class="button primary" data-action="backup-run" ${state.backup.running || locked() || !s.target || !s.sources.length ? 'disabled' : ''}>Jetzt sichern</button>
            </div>
        </section>
        <section class="panel"><h2>Ältere Fassungen</h2>${versions}</section>`;
};

pages.license = async () => {
    const l = await call('license:state');
    state.license = l;
    renderLicenseBadge();
    const licensed = l.status === 'licensed';

    let status;
    if (licensed) {
        status = `<div class="notice ok"><p><strong>Die Vollversion ist aktiv.</strong> ${l.expiresAt ? 'Gültig bis ' + esc(new Date(l.expiresAt).toLocaleDateString('de-DE')) : 'Unbegrenzt gültig'}, für ${plural(l.maxActivations, 'PC', 'PCs')}.<br>
            Schlüssel ${esc(l.key)}${l.customer ? `, ${esc(l.customer)}` : ''}</p></div>`;
    } else if (l.status === 'trial') {
        status = `<div class="notice info"><p>Du testest alle Funktionen. Noch <strong>${plural(l.daysLeft, 'Tag', 'Tage')}</strong>.</p></div>`;
    } else {
        status = `<div class="notice"><p>${esc(l.message)}</p></div>`;
    }

    const form = licensed
        ? `<section class="panel stack"><h2>Lizenz auf diesem PC</h2>
            <p class="muted">Neuer PC? Schalte die Lizenz hier ab, dann kannst du sie dort aktivieren.</p>
            <div class="row"><button class="button" data-action="license-refresh">Lizenz prüfen</button>
            <button class="button danger" data-action="license-deactivate">Auf diesem PC abschalten</button></div></section>`
        : `<section class="panel stack"><h2>Lizenzschlüssel eingeben</h2>
            <p class="muted">Du findest ihn in der E-Mail zur Bestellung und in deinem Kundenkonto auf oneberlinmedia.de.</p>
            <form id="license-form" class="row">
                <input class="key" id="license-key" type="text" aria-label="Lizenzschlüssel" placeholder="OPC-XXXX-XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false" required>
                <button class="button primary" type="submit">Aktivieren</button>
            </form></section>`;

    return `${head('Lizenz', 'Alle Funktionen, ein Preis.')}
        ${status}
        ${licensed ? '' : `<div class="grid">
            <div class="card"><h2>Vollversion</h2><span class="value">${esc(BRAND.price)}</span>
                <p class="muted">Alle Werkzeuge für einen PC: Rundum-Pflege, Sicherung, Aufräumen, Autostart, Programme, Reparieren, Privatsphäre und mehr.</p>
                <button class="button primary" data-action="open" data-target="shop">Im Shop kaufen</button></div>
            <div class="card"><h2>Basisversion</h2><span class="value">Kostenlos</span>
                <p class="muted">Sicherheitscheck, Schnellprüfung, Wiederherstellen, Passwörter und alle Anzeigen bleiben nach dem Test nutzbar.</p></div>
        </div>`}
        ${form}
        <section class="panel"><div class="row"><p class="spacer">Fragen zur Lizenz oder zum Programm?</p>
            <button class="button" data-action="open" data-target="support">Hilfe und Kontakt</button></div></section>`;
};

pages.settings = async () => {
    const st = await call('settings:get');
    state.update = st.update;
    state.remote = st.remoteState;
    const licensed = state.license && state.license.status === 'licensed';
    const r = st.remoteState || {};

    let remoteStatus = '';
    if (st.remote) {
        remoteStatus = r.connected
            ? `<div class="notice ok"><p><strong>Verbunden.</strong> Zuletzt abgeglichen: ${esc(dateTime(r.lastSync))}${r.busy ? ' · Auftrag aus der App läuft' : ''}</p></div>`
            : `<div class="notice"><p>Verbindung wird hergestellt …${r.error ? ' ' + esc(r.error) : ''}</p></div>`;
    }

    const u = st.update || {};
    const updateText = {
        disabled: 'Automatische Updates sind in der Entwicklerversion ausgeschaltet.',
        idle: 'Noch nicht geprüft.',
        checking: 'Suche nach Updates …',
        current: 'Du hast die neueste Version.',
        downloading: `Version ${esc(u.version || '')} wird geladen … ${u.percent || 0} %`,
        ready: `Version ${esc(u.version || '')} ist bereit und wird beim nächsten Start installiert.`,
        error: 'Updates konnten gerade nicht geprüft werden (keine Internetverbindung?).',
    }[u.status] || '';

    return `${head('Einstellungen', 'Start, Verbindung mit dem Handy und Updates.')}
        <section class="panel"><ul class="items">
            <li><label class="text" for="set-auto"><strong>Mit Windows starten</strong><span>Läuft im Infobereich neben der Uhr.</span></label>
                <input type="checkbox" class="toggle" id="set-auto" data-setting="autostart" ${st.autostart ? 'checked' : ''}></li>
            <li><label class="text" for="set-remote"><strong>Mit der OnePC-App verbinden</strong>
                <span>Zeigt den Zustand auf dem Handy und startet Prüfung und Aufräumen aus der Ferne. Übertragen werden Bewertung, gefundene Probleme, Ergebnisse und Programmversion, keine Dateien.</span></label>
                <input type="checkbox" class="toggle" id="set-remote" data-setting="remote" ${st.remote ? 'checked' : ''} ${off(!licensed)}></li>
        </ul>
        ${licensed ? '' : '<p class="muted small" style="margin-top:12px">Die Verbindung mit dem Handy gibt es mit gekaufter Lizenz.</p>'}</section>
        ${remoteStatus}
        <section class="panel"><div class="row"><p class="spacer">Melde dich in der App mit E-Mail-Adresse und Lizenzschlüssel aus der Bestellung an.</p>
            <button class="button" data-action="open" data-target="mobileapp">App-Adresse öffnen</button></div></section>
        <section class="panel"><div class="row"><p class="spacer"><strong>${esc(BRAND.name)} ${esc(st.version)}</strong><br><span class="muted">${updateText}</span></p>
            ${u.status === 'ready'
                ? '<button class="button primary" data-action="update-install">Jetzt neu starten</button>'
                : `<button class="button" data-action="update-check" ${off(['disabled', 'checking', 'downloading'].includes(u.status))}>Nach Updates suchen</button>`}</div></section>`;
};

function renderUpdateBar() {
    const bar = document.getElementById('update-bar');
    const u = state.update;
    if (u && u.status === 'ready') {
        bar.innerHTML = `<p><strong>Update bereit:</strong> Version ${esc(u.version)} ist geladen.</p>
            <button class="button primary" data-action="update-install">Jetzt neu starten</button>`;
        bar.hidden = false;
    } else {
        bar.hidden = true;
    }
}

document.getElementById('update-bar').addEventListener('click', (event) => {
    if (event.target.closest('[data-action="update-install"]')) {
        call('update:install').catch(fail);
    }
});

/** Rahmen mit der Bannerseite. Sie meldet ihre Höhe, einen Klick und das Schließen, sonst kommt nichts heraus. */
function adFrame(ad, onHeight, onClose) {
    const frame = document.createElement('iframe');
    frame.title = ad.title || 'Werbung';
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    frame.setAttribute('scrolling', 'no');
    frame.referrerPolicy = 'no-referrer';
    frame.src = ad.page;
    const listen = (event) => {
        if (!frame.isConnected) {
            window.removeEventListener('message', listen);
            return;
        }
        if (event.source !== frame.contentWindow || !event.data || event.data.zhk !== ad.id) {
            return;
        }
        if (event.data.hoehe) {
            onHeight(Math.min(2000, Number(event.data.hoehe) || 0));
        }
        if (event.data.klick) {
            call('ad:open', ad.id).catch(fail);
        }
        if (event.data.zu || event.data.klick) {
            onClose();
        }
    };
    window.addEventListener('message', listen);
    return frame;
}

/** Banner einsetzen, wo die Seite einen Platz dafür hat. Gezählt wird erst, wenn es wirklich zu sehen ist. */
async function showAd() {
    const place = document.getElementById('ad');
    const ads = place && await call('ad:get').catch(() => null);
    if (!ads || !place.isConnected) {
        return;
    }
    planAdWindow(ads);
    if (!ads.banner) {
        return;
    }
    const label = document.createElement('span');
    label.className = 'ad-label';
    label.textContent = ads.banner.label;
    label.hidden = true;
    let watching = false;
    const frame = adFrame(ads.banner, (height) => {
        frame.style.height = height + 'px';
        label.hidden = false;
        if (watching) {
            return;
        }
        watching = true;
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting) && document.visibilityState === 'visible') {
                observer.disconnect();
                call('ad:seen', ads.banner.id).catch(() => {});
            }
        }, { threshold: 0.5 });
        observer.observe(frame);
    }, () => {});
    place.replaceChildren(label, frame);
}

/** Popup, Einschub oder Leiste, zur angelegten Zeit und so oft wie dort eingestellt. */
let adRound = 0;
const adShown = new Set();
function planAdWindow({ round, window: ad }) {
    if (!ad || round === adRound) {
        return;
    }
    adRound = round;
    const key = 'werbefenster-' + ad.id;
    const last = Number(localStorage.getItem(key)) || 0;
    const due = ad.pause === 0 || (ad.pause === -1 ? !adShown.has(ad.id) : ad.pause === -2 ? !last : Date.now() - last > ad.pause * 60000);
    if (!due) {
        return;
    }
    const start = (tries) => {
        if (document.visibilityState !== 'visible' || document.querySelector('dialog[open]')) {
            if (tries < 60) {
                setTimeout(start, 2000, tries + 1);
            }
            return;
        }
        const box = document.createElement('div');
        box.className = `ad-window ${ad.kind}${ad.left ? ' left' : ''}`;
        const frame = adFrame(ad, (height) => {
            if (ad.kind !== 'popup') {
                frame.style.height = height + 'px';
            }
            box.classList.add('on');
            adShown.add(ad.id);
            localStorage.setItem(key, String(Date.now()));
            call('ad:seen', ad.id).catch(() => {});
        }, () => box.remove());
        if (ad.kind === 'slide_in') {
            box.style.maxWidth = (ad.width || 340) + 32 + 'px';
        }
        box.append(frame);
        document.body.append(box);
        setTimeout(() => { if (!box.classList.contains('on')) { box.remove(); } }, 15000);
    };
    setTimeout(start, ad.after * 1000, 0);
}

async function render() {
    const page = state.page;
    try {
        const html = await pages[page]();
        if (state.page === page) {
            content.innerHTML = html;
            showAd();
        }
    } catch (error) {
        content.innerHTML = `<h1>Fehler</h1><div class="notice bad"><p>${esc(error.message)}</p></div>`;
    }
}

/* Aktionen --------------------------------------------------------------- */

const actions = {
    go: (el) => go(el.dataset.target),
    open: (el) => call('app:open', el.dataset.target).catch(fail),

    async care() {
        state.care = { running: true, steps: [] };
        render();
        try {
            const steps = await call('care:run');
            state.care = { running: false, steps };
            toast('Die Rundum-Pflege ist fertig.');
        } catch (error) {
            state.care = null;
            fail(error);
        }
        if (state.page === 'overview') {
            render();
        }
    },

    async 'security-check'() {
        state.security = 'loading';
        render();
        try {
            state.security = await call('security:check');
        } catch (error) {
            state.security = null;
            fail(error);
        }
        render();
    },
    async 'check-action'(el) {
        const { type, target } = el.dataset;
        if (type === 'page') {
            go(target);
        } else if (type === 'open') {
            call('app:open', target).catch(fail);
        } else if (type === 'defender-update') {
            await actions['update-signatures'](el);
            actions['security-check']();
        }
    },

    async 'update-signatures'(el) {
        el.disabled = true;
        toast('Virendefinitionen werden aktualisiert …');
        try {
            await call('security:update-signatures');
            toast('Virendefinitionen sind aktuell.');
        } catch (error) {
            fail(error);
        }
        el.disabled = false;
    },

    async scan(el) {
        const type = el.dataset.type;
        let target = null;
        if (type === 'custom') {
            target = await call('scan:choose-folder').catch(fail);
            if (!target) {
                return;
            }
        }
        state.scan = { running: true, type, result: null };
        render();
        try {
            state.scan.result = await call('scan:start', type, target);
        } catch (error) {
            fail(error);
        }
        state.scan.running = false;
        if (state.page === 'scan') {
            render();
        }
    },
    'scan-cancel': () => call('scan:cancel').catch(fail),

    async 'update-check'() {
        try {
            state.update = await call('update:check');
        } catch (error) {
            fail(error);
        }
        render();
    },
    'update-install': () => call('update:install').catch(fail),

    async 'clean-analyze'() {
        state.clean.analysis = 'loading';
        render();
        try {
            state.clean.analysis = await call('clean:analyze');
        } catch (error) {
            state.clean.analysis = null;
            fail(error);
        }
        render();
    },
    async 'clean-run'() {
        const ids = [...document.querySelectorAll('.clean-item:checked')].map((i) => i.value);
        if (!ids.length) {
            toast('Bitte mindestens einen Bereich auswählen.', true);
            return;
        }
        state.clean.busy = true;
        render();
        try {
            const result = await call('clean:run', ids);
            toast(`${bytes(result.freed)} freigegeben.${result.failed ? ` ${result.failed} Datei(en) waren in Benutzung und wurden übersprungen.` : ''}`);
            state.clean.analysis = await call('clean:analyze');
        } catch (error) {
            fail(error);
        }
        state.clean.busy = false;
        render();
    },
    async 'backup-add'() {
        const folders = await call('backup:choose-folder', 'source').catch(fail);
        if (folders && folders.length) {
            const sources = [...new Set([...state.backup.settings.sources, ...folders])];
            await saveBackup({ sources });
        }
    },
    async 'backup-remove'(el) {
        const sources = state.backup.settings.sources.filter((_, i) => i !== Number(el.dataset.index));
        await saveBackup({ sources });
    },
    async 'backup-target'() {
        const folders = await call('backup:choose-folder', 'target').catch(fail);
        if (folders && folders.length) {
            await saveBackup({ target: folders[0] });
        }
    },
    'backup-open': () => call('backup:open-target').catch(fail),
    'backup-version': (el) => call('backup:open-version', el.dataset.path).catch(fail),
    async 'backup-save'() {
        await saveBackup({}, true);
    },
    async 'backup-run'() {
        state.backup.running = true;
        state.backup.progress = null;
        render();
        try {
            const stats = await call('backup:run');
            toast(`Sicherung fertig: ${stats.copied} Dateien kopiert.`);
        } catch (error) {
            fail(error);
        }
        state.backup.running = false;
        if (state.page === 'backup') {
            render();
        }
    },
    async 'backup-restore'(el) {
        try {
            const destination = await call('backup:restore', state.backup.settings.sources[el.dataset.index]);
            if (destination) {
                toast('Dateien wiederhergestellt nach ' + destination);
            }
        } catch (error) {
            fail(error);
        }
    },

    async 'license-deactivate'() {
        if (!confirm('Lizenz auf diesem PC deaktivieren?')) {
            return;
        }
        try {
            await call('license:deactivate');
            toast('Lizenz deaktiviert.');
        } catch (error) {
            fail(error);
        }
        await loadLicense();
        render();
    },
    async 'license-refresh'() {
        try {
            await call('license:refresh');
            toast('Lizenz geprüft.');
        } catch (error) {
            fail(error);
        }
        await loadLicense();
        render();
    },
};

async function saveBackup(changes, announce = false) {
    const s = state.backup.settings;
    const daily = document.getElementById('backup-daily');
    const input = {
        sources: s.sources,
        target: s.target,
        keepDays: document.getElementById('backup-keep')?.value ?? s.keepDays,
        schedule: daily ? (daily.checked ? 'daily' : 'off') : s.schedule,
        time: document.getElementById('backup-time')?.value || s.time,
        ...changes,
    };
    try {
        state.backup.settings = await call('backup:save', input);
        if (announce) {
            toast(input.schedule === 'daily' ? `Gespeichert. Tägliche Sicherung um ${input.time} Uhr.` : 'Gespeichert.');
        }
    } catch (error) {
        fail(error);
    }
    render();
}

content.addEventListener('click', (event) => {
    const el = event.target.closest('[data-action]');
    if (el && !el.disabled && actions[el.dataset.action]) {
        actions[el.dataset.action](el);
    }
});

content.addEventListener('change', async (event) => {
    const input = event.target.closest('input[data-setting]');
    if (!input) {
        return;
    }
    input.disabled = true;
    try {
        await call('settings:save', { [input.dataset.setting]: input.checked });
        toast(input.checked ? 'Eingeschaltet.' : 'Ausgeschaltet.');
    } catch (error) {
        input.checked = !input.checked;
        fail(error);
    }
    render();
});

content.addEventListener('submit', async (event) => {
    if (event.target.id !== 'license-form') {
        return;
    }
    event.preventDefault();
    const button = event.target.querySelector('button');
    button.disabled = true;
    try {
        await call('license:activate', document.getElementById('license-key').value);
    } catch (error) {
        // Eingabe stehen lassen, damit der Schlüssel korrigiert werden kann.
        button.disabled = false;
        fail(error);
        return;
    }
    toast('Vielen Dank! Die Vollversion ist aktiviert.');
    await loadLicense();
    render();
});

window.api.on('care:progress', (steps) => {
    if (state.care && state.care.running) {
        state.care.steps = steps;
        if (state.page === 'overview') {
            render();
        }
    }
});
window.api.on('backup:progress', (progress) => {
    state.backup.progress = progress;
    if (state.page === 'backup') {
        const p = content.querySelector('.notice.info p');
        if (p) {
            p.textContent = `Sicherung läuft … ${progress.processed} Dateien geprüft, ${progress.copied} kopiert`;
        }
    }
});
window.api.on('backup:state', ({ running }) => {
    state.backup.running = running;
    if (state.page === 'backup') {
        render();
    }
});
window.api.on('update:state', (update) => {
    state.update = update;
    renderUpdateBar();
    if (state.page === 'settings') {
        render();
    }
});
window.api.on('remote:state', (remote) => {
    state.remote = remote;
});
window.api.on('remote:activity', ({ type, running }) => {
    const names = { 'scan-quick': 'Schnellprüfung', 'scan-full': 'Vollständige Prüfung', clean: 'Aufräumen', 'security-check': 'Sicherheitscheck' };
    toast(running ? `Die OnePC-App hat „${names[type] || type}“ gestartet.` : `„${names[type] || type}“ aus der OnePC-App ist fertig.`);
    if (!running && state.page !== 'license' && state.page !== 'settings') {
        render();
    }
});
window.api.on('license:changed', (license) => {
    state.license = license;
    renderLicenseBadge();
});

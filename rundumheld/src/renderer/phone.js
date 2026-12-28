'use strict';

/* Daten vom Handy --------------------------------------------------------- */

const phoneView = { link: null, files: null, chosen: new Set(), filter: 'all', pictures: new Map(), busy: false, shown: null };

const PHONE_KINDS = [['all', 'Alle'], ['image', 'Fotos'], ['video', 'Videos'], ['audio', 'Musik'], ['document', 'Dokumente']];
const PHONE_TARGETS = [['pictures', 'Bilder'], ['videos', 'Videos'], ['music', 'Musik'], ['documents', 'Dokumente'], ['desktop', 'Desktop']];

const phoneFiles = () => (phoneView.files || []).filter((f) => phoneView.filter === 'all' || f.kind === phoneView.filter);

function phoneTile(f) {
    const on = phoneView.chosen.has(f.name);
    const picture = phoneView.pictures.get(f.name);
    return `<li class="tile-file${on ? ' on' : ''}" data-name="${esc(f.name)}">
        <button class="pick" role="checkbox" aria-checked="${on}" data-action="phone-pick" data-name="${esc(f.name)}" aria-label="${esc(f.name)}" title="${esc(f.name)}">
            <span class="picture">${picture ? `<img src="${picture}" alt="">` : icon(f.kind)}</span>
            <span class="check">${on ? '✓' : ''}</span>
            ${f.kind === 'video' ? '<span class="film">Video</span>' : ''}
            <strong>${esc(f.name)}</strong><span class="muted small">${bytes(f.size)}</span></button>
        <button class="look" data-action="phone-look" data-name="${esc(f.name)}" aria-label="${esc(f.name)} ansehen">${icon('scan')}</button></li>`;
}

function phoneConnection(l) {
    if (!l.running) {
        return `<section class="panel"><h2>Handy verbinden</h2>
            <p>Installiere die App Rundumheld Mobil auf deinem Android-Handy. Handy und PC müssen im selben WLAN sein.</p>
            <div class="row" style="margin-top:14px"><button class="button primary big" data-action="phone-start" ${off(phoneView.busy)}>Empfang einschalten</button>
            <button class="button big" data-action="open" data-target="phoneapp">App holen</button></div></section>`;
    }
    const address = l.addresses.map((a) => a + (l.port === 47800 ? '' : ':' + l.port));
    return `<section class="panel"><div class="row"><div class="spacer"><h2>${l.busy ? 'Dateien kommen an …' : 'Bereit für dein Handy'}</h2>
            <p class="muted">${l.received ? `${plural(l.received, 'Datei', 'Dateien')} empfangen.` : 'Wähle am Handy Dateien aus und tippe auf „An PC senden“.'}</p></div>
            <button class="button" data-action="phone-stop">Empfang ausschalten</button></div>
        <div class="phone-code"><div><span class="muted">Code für ein neues Handy</span><b>${esc(l.code)}</b></div>
            <p class="muted small">Den Code gibst du nur beim ersten Mal ein. Dieser PC heißt „${esc(l.name)}“${address.length ? `, Adresse ${esc(address.join(' oder '))}` : ''}.</p></div>
        ${address.length ? '' : '<div class="notice" style="margin:14px 0 0"><p>Dieser PC ist gerade mit keinem Heimnetz verbunden.</p></div>'}</section>`;
}

pages.phone = async () => {
    const [link, files] = await Promise.all([call('phone:state'), call('phone:list')]);
    Object.assign(phoneView, { link, files });
    const names = new Set(files.map((f) => f.name));
    phoneView.chosen.forEach((n) => { if (!names.has(n)) phoneView.chosen.delete(n); });
    phoneView.pictures.forEach((v, n) => { if (!names.has(n)) phoneView.pictures.delete(n); });
    if (phoneView.filter !== 'all' && !phoneFiles().length) {
        phoneView.filter = 'all';
    }
    setTimeout(phonePictures);
    const list = phoneFiles();
    return `${head('Daten vom Handy', 'Hol Fotos, Videos, Musik und Dokumente vom Handy und verteile sie auf deinem PC.')}
        ${phoneConnection(link)}
        <section class="panel"><h2>Angekommen</h2>
        ${files.length ? `<div class="chips" role="group" aria-label="Art der Dateien">${PHONE_KINDS.map(([id, label]) => {
        const n = id === 'all' ? files.length : files.filter((f) => f.kind === id).length;
        return n ? `<button class="chip${phoneView.filter === id ? ' on' : ''}" aria-pressed="${phoneView.filter === id}" data-action="phone-filter" data-kind="${id}">${label} <span>${n}</span></button>` : '';
    }).join('')}</div>
            <ul class="tiles">${list.map(phoneTile).join('')}</ul>
            <div class="phone-bar" id="phone-bar">${phoneBar()}</div>`
        : '<div class="empty">Hier erscheinen die Dateien von deinem Handy, mit Vorschau zum Anklicken.</div>'}</section>
        ${link.phones.length ? `<section class="panel"><h2>Verbundene Handys</h2><ul class="items">${link.phones.map((p) => `<li><div class="text"><strong>${esc(p.name)}</strong><span>Zuletzt ${esc(dateTime(p.last))}</span></div>
            <button class="button small" data-action="phone-forget" data-id="${esc(p.id)}" data-name="${esc(p.name)}">Trennen</button></li>`).join('')}</ul></section>` : ''}`;
};

function phoneBar() {
    const chosen = phoneView.files.filter((f) => phoneView.chosen.has(f.name));
    const list = phoneFiles();
    const all = list.length > 0 && list.every((f) => phoneView.chosen.has(f.name));
    const none = !chosen.length || phoneView.busy;
    return `<div class="row"><strong class="spacer" aria-live="polite">${chosen.length ? `${plural(chosen.length, 'Datei', 'Dateien')} ausgewählt, ${bytes(chosen.reduce((n, f) => n + f.size, 0))}` : 'Klicke Dateien an, um sie auszuwählen'}</strong>
            <button class="button small" data-action="phone-all">${all ? 'Auswahl aufheben' : 'Alle auswählen'}</button>
            <button class="button small danger" data-action="phone-trash" ${off(none)}>In den Papierkorb</button></div>
        <div class="row"><span class="muted">Verschieben nach</span>${PHONE_TARGETS.map(([id, label]) => `<button class="button small" data-action="phone-move" data-target="${id}" ${off(none)}>${label}</button>`).join('')}
            <button class="button small primary" data-action="phone-move" data-target="other" ${off(none)}>Anderer Ordner …</button></div>`;
}

/** Nur Haken und Leiste erneuern, damit die Seite beim Anklicken nicht springt. */
function phoneMarks() {
    content.querySelectorAll('.tile-file').forEach((li) => {
        const on = phoneView.chosen.has(li.dataset.name);
        li.classList.toggle('on', on);
        li.querySelector('.pick').setAttribute('aria-checked', on);
        li.querySelector('.check').textContent = on ? '✓' : '';
    });
    const bar = document.getElementById('phone-bar');
    if (bar) {
        bar.innerHTML = phoneBar();
    }
}

/** Vorschaubilder erst laden, wenn die Kachel in die Nähe des Sichtbaren kommt. */
let phoneObserver;
const phoneQueue = [];
let phoneLoading = 0;

function phonePictures() {
    if (phoneObserver) {
        phoneObserver.disconnect();
    }
    phoneQueue.length = 0;
    phoneObserver = new IntersectionObserver((entries) => entries.filter((e) => e.isIntersecting).forEach((e) => {
        phoneObserver.unobserve(e.target);
        phoneQueue.push(e.target.dataset.name);
        phoneNext();
    }), { root: content, rootMargin: '400px' });
    content.querySelectorAll('.tile-file').forEach((li) => {
        if (!phoneView.pictures.has(li.dataset.name)) {
            phoneObserver.observe(li);
        }
    });
}

async function phoneNext() {
    if (phoneLoading >= 4 || !phoneQueue.length) {
        return;
    }
    phoneLoading++;
    const name = phoneQueue.shift();
    const picture = await call('phone:picture', name, false).catch(() => null);
    phoneView.pictures.set(name, picture);
    const li = picture && [...content.querySelectorAll('.tile-file')].find((e) => e.dataset.name === name);
    if (li) {
        const img = new Image();
        img.alt = '';
        img.src = picture;
        li.querySelector('.picture').replaceChildren(img);
    }
    phoneLoading--;
    phoneNext();
}

const phoneRefresh = () => { if (state.page === 'phone') { render(); } };

async function phoneRun(work) {
    phoneView.busy = true;
    phoneMarks();
    try {
        return await work();
    } catch (error) {
        fail(error);
        return null;
    } finally {
        phoneView.busy = false;
        phoneRefresh();
    }
}

const phoneDone = (result, text) => toast(result.errors.length ? `${result.errors.slice(0, 3).join('\n')}${result.errors.length > 3 ? `\nund ${result.errors.length - 3} weitere` : ''}` : text, result.errors.length > 0);

/* Große Ansicht */

const phoneViewer = document.createElement('dialog');
phoneViewer.className = 'viewer';
document.body.append(phoneViewer);

async function phoneLook(name) {
    phoneView.shown = name;
    const list = phoneFiles();
    const f = list.find((x) => x.name === name);
    if (!f) {
        phoneViewer.close();
        return;
    }
    const draw = (picture) => {
        phoneViewer.innerHTML = `<div class="stage">${picture ? `<img src="${picture}" alt="${esc(f.name)}">` : `<div>${icon(f.kind)}<p>Von dieser Datei gibt es kein Vorschaubild.</p></div>`}</div>
            <div class="row"><div class="spacer"><strong>${esc(f.name)}</strong><br><span class="muted small">${bytes(f.size)}, ${esc(dateTime(f.date))}</span></div>
            <button class="button" data-step="-1" ${off(list[0] === f)}>Zurück</button><button class="button" data-step="1" ${off(list[list.length - 1] === f)}>Weiter</button>
            <button class="button" data-show>Im Ordner zeigen</button>
            <button class="button primary" data-pick>${phoneView.chosen.has(name) ? 'Auswahl aufheben' : 'Auswählen'}</button><button class="button" data-close>Schließen</button></div>`;
    };
    draw(phoneView.pictures.get(name));
    if (!phoneViewer.open) {
        phoneViewer.showModal();
    }
    const large = await call('phone:picture', name, true).catch(() => null);
    if (large && phoneView.shown === name && phoneViewer.open) {
        draw(large);
    }
}

function phoneStep(step) {
    const list = phoneFiles();
    const next = list[list.findIndex((f) => f.name === phoneView.shown) + step];
    if (next) {
        phoneLook(next.name);
    }
}

function phoneToggle(name) {
    if (!phoneView.chosen.delete(name)) {
        phoneView.chosen.add(name);
    }
    phoneMarks();
}

phoneViewer.addEventListener('click', (event) => {
    const b = event.target.closest('button');
    if (event.target === phoneViewer || (b && 'close' in b.dataset)) {
        phoneViewer.close();
    } else if (b && b.dataset.step) {
        phoneStep(Number(b.dataset.step));
    } else if (b && 'show' in b.dataset) {
        call('phone:show', phoneView.shown).catch(fail);
    } else if (b && 'pick' in b.dataset) {
        phoneToggle(phoneView.shown);
        b.textContent = phoneView.chosen.has(phoneView.shown) ? 'Auswahl aufheben' : 'Auswählen';
    }
});
phoneViewer.addEventListener('close', () => { phoneView.shown = null; });
document.addEventListener('keydown', (event) => {
    if (phoneViewer.open && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        phoneStep(event.key === 'ArrowLeft' ? -1 : 1);
    }
});

Object.assign(actions, {
    'phone-start': () => phoneRun(() => call('phone:start')),
    'phone-stop': () => phoneRun(() => call('phone:stop')),
    'phone-forget'(el) {
        if (confirm(`„${el.dataset.name}“ trennen? Zum Verbinden brauchst du dann wieder den Code.`)) {
            phoneRun(() => call('phone:forget', el.dataset.id));
        }
    },
    'phone-filter'(el) {
        phoneView.filter = el.dataset.kind;
        render();
    },
    'phone-pick': (el) => phoneToggle(el.dataset.name),
    'phone-look': (el) => phoneLook(el.dataset.name),
    'phone-all'() {
        const list = phoneFiles();
        const all = list.every((f) => phoneView.chosen.has(f.name));
        list.forEach((f) => (all ? phoneView.chosen.delete(f.name) : phoneView.chosen.add(f.name)));
        phoneMarks();
    },
    'phone-move': (el) => phoneRun(async () => {
        const result = await call('phone:move', [...phoneView.chosen], el.dataset.target);
        if (result) {
            phoneDone(result, `${plural(result.done, 'Datei', 'Dateien')} verschoben nach ${result.dir}`);
        }
    }),
    async 'phone-trash'() {
        if (!confirm(`${plural(phoneView.chosen.size, 'Datei', 'Dateien')} in den Papierkorb verschieben?`)) {
            return;
        }
        await phoneRun(async () => {
            const result = await call('phone:trash', [...phoneView.chosen]);
            phoneDone(result, `${plural(result.done, 'Datei', 'Dateien')} im Papierkorb.`);
        });
    },
});

// Bei vielen Dateien höchstens zweimal in der Sekunde neu zeichnen.
let phoneTimer;
window.api.on('phone:changed', () => {
    phoneTimer = phoneTimer || setTimeout(() => { phoneTimer = null; if (!phoneView.busy) { phoneRefresh(); } }, 500);
});

'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, Notification, Tray, nativeImage } = require('electron');

const config = require('../config/app.json');
const { Store } = require('./lib/store');
const { LicenseManager, getDeviceId } = require('./lib/license');
const security = require('./lib/security');
const scanner = require('./lib/scanner');
const cleaner = require('./lib/cleaner');
const backup = require('./lib/backup');
const { isWindows } = require('./lib/powershell');
const { RemoteLink } = require('./lib/remote');
const { createUpdater } = require('./lib/updater');
const { NAME, OLD_NAME, PRICE, CLAIM, APP_ID } = require('./lib/brand');
const startup = require('./lib/startup');
const programs = require('./lib/programs');
const repair = require('./lib/repair');
const system = require('./lib/system');
const network = require('./lib/network');
const privacy = require('./lib/privacy');
const files = require('./lib/files');
const { reportHtml } = require('./lib/report');
const { runCare } = require('./lib/care');
const { migrateSettings } = require('./lib/migrate');
const { Ads } = require('./lib/ads');
const { PhoneLink, kindOf } = require('./lib/phone');

const TASK_NAME = `${NAME} Sicherung`;
const AUTOSTART_TASK = `${NAME} Autostart`;
const CARE_TASK = `${NAME} Pflege`;
const CARE_NOW = process.argv.includes('--care-now');
const BACKUP_NOW = process.argv.includes('--backup-now');
const START_HIDDEN = process.argv.includes('--hidden');
// Bereiche, die beim Aufräumen aus der App bereinigt werden (ohne Papierkorb).
const REMOTE_CLEAN_IDS = ['usertemp', 'wintemp', 'chrome', 'edge', 'firefox', 'crashdumps'];

// Ziele für "Einstellungen öffnen"-Knöpfe. Nur diese dürfen aus der Oberfläche geöffnet werden.
const OPEN_TARGETS = {
    defender: { uri: 'windowsdefender:' },
    firewall: { uri: 'windowsdefender://network/' },
    windowsupdate: { uri: 'ms-settings:windowsupdate' },
    startupapps: { uri: 'ms-settings:startupapps' },
    remotedesktop: { uri: 'ms-settings:remotedesktop' },
    uac: { command: ['UserAccountControlSettings.exe', []] },
    bitlocker: { command: ['control.exe', ['/name', 'Microsoft.BitLockerDriveEncryption']] },
    shop: { uri: config.shopUrl },
    mobileapp: { uri: config.serverUrl.replace(/\/$/, '') + '/onepc-app/' },
    support: { uri: config.supportUrl },
    phoneapp: { uri: config.serverUrl.replace(/\/$/, '') + '/app-store/#rundumheldmobil' },
};

let mainWindow = null;
let tray = null;
let quitting = false;
let store;
let license;
let ads;
let remote;
let updater;
let phone;
let backupRunning = false;
let careRunning = false;
// Nur Dateien, die das Programm selbst gefunden oder der Nutzer ausgewählt hat, dürfen verändert werden.
const knownFiles = new Set();
let shredFiles = [];

/* ----------------------------------------------------------------------- */

function requireFullAccess() {
    if (!license.state().fullAccess) {
        const error = new Error('Für diese Funktion wird eine gültige Lizenz benötigt.');
        error.code = 'LICENSE_REQUIRED';
        throw error;
    }
}

function handle(channel, fn) {
    ipcMain.handle(channel, async (event, ...args) => {
        try {
            return { ok: true, data: await fn(...args) };
        } catch (error) {
            return { ok: false, error: error.message, code: error.code || null };
        }
    });
}

function send(channel, payload) {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(channel, payload);
    }
}

function remember(key, value) {
    store.set(key, { ...value, at: new Date().toISOString() });
}

function scheduleCommand(flag) {
    return app.isPackaged
        ? `"${process.execPath}" ${flag}`
        : `"${process.execPath}" "${app.getAppPath()}" ${flag}`;
}

function schtasks(args) {
    return new Promise((resolve, reject) => {
        execFile('schtasks.exe', args, { windowsHide: true }, (error, stdout, stderr) => {
            if (error) {
                reject(new Error((stderr || error.message).trim()));
            } else {
                resolve(stdout);
            }
        });
    });
}

async function applyBackupSchedule(settings) {
    if (!isWindows) {
        return;
    }
    if (settings.schedule === 'daily') {
        await schtasks(['/Create', '/F', '/TN', TASK_NAME, '/SC', 'DAILY', '/ST', settings.time || '12:00', '/RL', 'HIGHEST', '/TR', scheduleCommand('--backup-now')]);
    } else {
        await schtasks(['/Delete', '/F', '/TN', TASK_NAME]).catch(() => {});
    }
}

async function performBackup() {
    requireFullAccess();
    if (backupRunning) {
        throw new Error('Es läuft bereits eine Sicherung.');
    }

    const settings = store.get('backup');
    backupRunning = true;
    send('backup:state', { running: true });
    try {
        const stats = await backup.runBackup({
            sources: settings.sources,
            target: settings.target,
            keepDays: settings.keepDays,
            onProgress: (progress) => send('backup:progress', progress),
        });
        remember('lastBackup', { ok: stats.failed === 0, stats });
        return stats;
    } catch (error) {
        remember('lastBackup', { ok: false, error: error.message });
        throw error;
    } finally {
        backupRunning = false;
        send('backup:state', { running: false });
    }
}

function notify(title, body) {
    if (Notification.isSupported()) {
        new Notification({ title, body, icon: path.join(__dirname, 'renderer', 'icon.png') }).show();
    }
}

async function backupAndNotify() {
    try {
        const stats = await performBackup();
        notify('Sicherung abgeschlossen', stats.failed
            ? `${stats.copied} Dateien gesichert, ${stats.failed} konnten nicht gesichert werden.`
            : `${stats.copied} Dateien neu gesichert, ${stats.unchanged} unverändert.`);
    } catch (error) {
        notify('Sicherung fehlgeschlagen', error.message);
    }
}

async function applyAutostart(enabled) {
    if (!isWindows) {
        return;
    }
    if (enabled) {
        // Aufgabenplanung statt Autostart-Ordner: startet mit Administratorrechten ohne Rückfrage.
        await schtasks(['/Create', '/F', '/TN', AUTOSTART_TASK, '/SC', 'ONLOGON', '/RL', 'HIGHEST', '/TR', scheduleCommand('--hidden')]);
    } else {
        await schtasks(['/Delete', '/F', '/TN', AUTOSTART_TASK]).catch(() => {});
    }
}

async function applyCareSchedule(enabled) {
    if (!isWindows) {
        return;
    }
    if (enabled) {
        await schtasks(['/Create', '/F', '/TN', CARE_TASK, '/SC', 'WEEKLY', '/D', 'SUN', '/ST', '11:00', '/RL', 'HIGHEST', '/TR', scheduleCommand('--care-now')]);
    } else {
        await schtasks(['/Delete', '/F', '/TN', CARE_TASK]).catch(() => {});
    }
}

/** Aufgaben der Vorgängerversion unter dem neuen Namen anlegen, danach die alten entfernen. */
async function migrateTasks() {
    if (!isWindows || !app.isPackaged || store.get('tasksFor') === NAME) {
        return;
    }
    await applyBackupSchedule(store.get('backup'));
    await applyAutostart(Boolean(store.get('autostart')));
    for (const old of ['Sicherung', 'Autostart']) {
        await schtasks(['/Delete', '/F', '/TN', `${OLD_NAME} ${old}`]).catch(() => {});
    }
    store.set('tasksFor', NAME);
}

async function performCare() {
    requireFullAccess();
    if (careRunning) {
        throw new Error('Die Rundum-Pflege läuft schon.');
    }
    careRunning = true;
    try {
        const result = await runCare({
            clean: async () => {
                const r = await cleaner.clean(REMOTE_CLEAN_IDS);
                remember('lastClean', { freed: r.freed });
                return `${security.formatBytes(r.freed)} freigegeben`;
            },
            signatures: scanner.isAvailable() ? async () => {
                await scanner.updateSignatures();
                return 'Virendefinitionen sind aktuell';
            } : null,
            scan: scanner.isAvailable() ? async () => {
                const r = await scanner.startScan('quick');
                if (r.cancelled) {
                    throw new Error('Abgebrochen');
                }
                remember('lastScan', { type: 'quick', threats: r.threats.length, threatsFound: r.threatsFound });
                return r.threatsFound ? 'Bedrohung gefunden, siehe Schutzverlauf' : 'Keine Bedrohung gefunden';
            } : null,
            optimize: async () => {
                await system.optimize((process.env.SystemDrive || 'C:')[0].toUpperCase());
                return 'Windows-Laufwerk optimiert';
            },
            security: async () => {
                const r = await runSecurity();
                return `${r.score} von 100 Punkten`;
            },
        }, (steps) => send('care:progress', steps));
        remember('lastCare', { steps: result });
        return result;
    } finally {
        careRunning = false;
    }
}

async function careAndNotify() {
    try {
        const steps = await performCare();
        const failed = steps.filter((s) => s.status === 'failed').length;
        notify('Rundum-Pflege abgeschlossen', failed ? `${failed} von ${steps.length} Schritten haben nicht geklappt.` : 'Dein PC ist gepflegt und geprüft.');
    } catch (error) {
        notify('Rundum-Pflege nicht gestartet', error.message);
    }
}

async function saveReport() {
    const [info, drives] = await Promise.all([system.info().catch(() => null), system.drives().catch(() => null)]);
    const sec = await runSecurity();
    const target = await dialog.showSaveDialog(mainWindow, {
        title: 'Bericht speichern',
        defaultPath: path.join(app.getPath('documents'), `PC-Bericht-${new Date().toISOString().slice(0, 10)}.pdf`),
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (target.canceled) {
        return null;
    }
    const win = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } });
    try {
        const html = reportHtml({ security: sec, info, drives, version: app.getVersion() });
        await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
        await fs.promises.writeFile(target.filePath, await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true }));
    } finally {
        win.destroy();
    }
    shell.openPath(target.filePath);
    return target.filePath;
}

function saveSecurity(result) {
    store.set('lastSecurity', {
        score: result.score,
        at: result.checkedAt,
        problems: result.checks.filter((c) => c.status === 'bad' || c.status === 'warn').length,
        details: result.checks
            .filter((c) => c.status === 'bad' || c.status === 'warn')
            .map((c) => ({ title: c.title, status: c.status, detail: c.detail })),
    });
}

async function runSecurity() {
    const result = await security.runSecurityCheck();
    saveSecurity(result);
    return result;
}

async function analyzeCleanable() {
    const analysis = await cleaner.analyze();
    const total = analysis.filter((a) => REMOTE_CLEAN_IDS.includes(a.id)).reduce((sum, a) => sum + a.size, 0);
    store.set('lastAnalysis', { total, at: new Date().toISOString() });
    return analysis;
}

function deviceStatus() {
    const sec = store.get('lastSecurity');
    const analysis = store.get('lastAnalysis');
    const update = updater ? updater.state() : {};
    return {
        version: app.getVersion(),
        score: sec ? sec.score : null,
        checkedAt: sec ? sec.at : null,
        problems: sec && sec.details ? sec.details.slice(0, 10) : [],
        lastScan: store.get('lastScan') || null,
        lastClean: store.get('lastClean') || null,
        lastBackup: store.get('lastBackup') ? { ok: store.get('lastBackup').ok, at: store.get('lastBackup').at } : null,
        cleanable: analysis ? analysis.total : null,
        defenderAvailable: scanner.isAvailable(),
        updateReady: update.status === 'ready',
    };
}

const ACTIVITY = {
    'scan-quick': 'Schnellprüfung',
    'scan-full': 'Vollständige Prüfung',
    clean: 'Aufräumen',
    'security-check': 'Sicherheitscheck',
};

async function executeRemote(type) {
    requireFullAccess();
    send('remote:activity', { type, running: true });
    try {
        if (type === 'scan-quick' || type === 'scan-full') {
            const result = await scanner.startScan(type === 'scan-quick' ? 'quick' : 'full');
            remember('lastScan', { type, threats: result.threats.length, threatsFound: result.threatsFound });
            notify('Virenprüfung abgeschlossen (über die OnePC-App gestartet)', result.threatsFound
                ? 'Bedrohungen wurden gefunden und von Microsoft Defender behandelt.'
                : 'Keine Bedrohung gefunden.');
            return {
                threatsFound: result.threatsFound,
                threats: result.threats.length,
                names: result.threats.slice(0, 5).map((t) => t.name),
                durationMs: result.durationMs,
            };
        }
        if (type === 'clean') {
            const result = await cleaner.clean(REMOTE_CLEAN_IDS);
            remember('lastClean', { freed: result.freed });
            await analyzeCleanable().catch(() => {});
            notify('Aufräumen abgeschlossen (über die OnePC-App gestartet)', `${security.formatBytes(result.freed)} freigegeben.`);
            return result;
        }
        if (type === 'security-check') {
            const result = await runSecurity();
            return { score: result.score, problems: store.get('lastSecurity').problems };
        }
        throw new Error('Unbekannter Auftrag.');
    } finally {
        send('remote:activity', { type, running: false });
    }
}

/** Windows-Firewall: Nur solange der Empfang läuft, darf das Handy aus dem eigenen Netz herein. */
function phoneFirewall(open) {
    if (!isWindows) {
        return Promise.resolve();
    }
    const run = (args) => new Promise((resolve) => {
        execFile('netsh.exe', ['advfirewall', 'firewall', ...args], { windowsHide: true }, (error) => resolve(!error));
    });
    const rule = `name=${NAME} Handy`;
    return run(['delete', 'rule', rule]).then(() => (open
        ? run(['add', 'rule', rule, 'dir=in', 'action=allow', `program=${process.execPath}`, 'remoteip=localsubnet', 'enable=yes'])
        : true));
}

/** Vorschaubild als Daten-URL oder null. Windows liefert auch Bilder zu Videos und PDF, wenn es sie kennt. */
async function phonePicture(file, large) {
    const size = large ? 1400 : 320;
    let image;
    try {
        image = await nativeImage.createThumbnailFromPath(file, { width: size, height: size });
    } catch {
        image = kindOf(file) === 'image' ? nativeImage.createFromPath(file) : null;
        if (image && !image.isEmpty()) {
            const { width, height } = image.getSize();
            const f = Math.min(1, size / Math.max(width, height));
            image = image.resize({ width: Math.max(1, Math.round(width * f)), height: Math.max(1, Math.round(height * f)) });
        }
    }
    return image && !image.isEmpty() ? `data:image/jpeg;base64,${image.toJPEG(large ? 88 : 80).toString('base64')}` : null;
}

function settings() {
    return {
        remote: Boolean(store.get('remoteEnabled')),
        autostart: Boolean(store.get('autostart')),
    };
}

/* ----------------------------------------------------------------------- */

let registered = false;

function registerHandlers() {
    registered = true;
    handle('app:brand', () => ({ name: NAME, claim: CLAIM, price: PRICE }));
    handle('app:overview', () => ({
        careWeekly: Boolean(store.get('careWeekly')),
        careRunning,
        lastCare: store.get('lastCare') || null,
        version: app.getVersion(),
        platform: process.platform,
        license: license.state(),
        defenderAvailable: scanner.isAvailable(),
        lastSecurity: store.get('lastSecurity') || null,
        lastScan: store.get('lastScan') || null,
        lastClean: store.get('lastClean') || null,
        lastBackup: store.get('lastBackup') || null,
        backupConfigured: Boolean(store.get('backup').target && store.get('backup').sources.length),
    }));

    handle('app:open', (target) => {
        const entry = OPEN_TARGETS[target];
        if (!entry) {
            throw new Error('Unbekanntes Ziel.');
        }
        if (entry.uri) {
            return shell.openExternal(entry.uri);
        }
        return new Promise((resolve) => {
            execFile(entry.command[0], entry.command[1], { windowsHide: false }, () => resolve());
        });
    });

    // Sicherheitscheck ist immer frei nutzbar, auch ohne Lizenz.
    handle('ad:get', () => ads.get());
    handle('ad:seen', (id) => ads.seen(id));
    handle('ad:open', (id) => {
        const url = ads.target(id);
        return url ? shell.openExternal(url) : undefined;
    });

    handle('security:check', () => runSecurity());

    handle('security:update-signatures', async () => {
        requireFullAccess();
        await scanner.updateSignatures();
        return true;
    });

    // Die Schnellprüfung bleibt auch ohne Lizenz nutzbar.
    handle('scan:start', async (type, target) => {
        if (type !== 'quick') {
            requireFullAccess();
        }
        const result = await scanner.startScan(type, target);
        if (!result.cancelled) {
            remember('lastScan', { type, threats: result.threats.length, threatsFound: result.threatsFound });
        }
        return result;
    });
    handle('scan:cancel', () => scanner.cancelScan());
    handle('scan:choose-folder', async () => {
        const result = await dialog.showOpenDialog(mainWindow, { title: 'Ordner prüfen', properties: ['openDirectory'] });
        return result.canceled ? null : result.filePaths[0];
    });

    handle('clean:analyze', () => analyzeCleanable());
    handle('clean:run', async (ids) => {
        requireFullAccess();
        const result = await cleaner.clean(Array.isArray(ids) ? ids : []);
        remember('lastClean', { freed: result.freed });
        return result;
    });
    handle('clean:large-files', async () => {
        const found = await cleaner.findLargeFiles();
        found.forEach((f) => knownFiles.add(f.path));
        return found;
    });
    handle('files:duplicates', async () => {
        const groups = await files.findDuplicates();
        // Das Original (erste Datei) bleibt immer stehen.
        groups.forEach((g) => g.files.slice(1).forEach((f) => knownFiles.add(f.path)));
        return groups;
    });
    handle('files:choose-shred', async () => {
        requireFullAccess();
        const result = await dialog.showOpenDialog(mainWindow, { title: 'Dateien zum Schreddern auswählen', properties: ['openFile', 'multiSelections'] });
        shredFiles = result.canceled ? [] : result.filePaths;
        return shredFiles;
    });
    handle('files:shred', async () => {
        requireFullAccess();
        const list = shredFiles;
        shredFiles = [];
        const result = { done: 0, errors: [] };
        for (const file of list) {
            try {
                await files.shred(file);
                result.done++;
            } catch (error) {
                result.errors.push(`${path.basename(file)}: ${error.code ? 'Die Datei ist geöffnet oder schreibgeschützt.' : error.message}`);
            }
        }
        return result;
    });
    handle('password:create', (options) => files.password(options || {}));
    handle('file:show', (file) => shell.showItemInFolder(String(file)));

    handle('care:run', () => performCare());
    handle('startup:list', () => startup.list());
    handle('startup:set', (source, name, enabled) => {
        requireFullAccess();
        return startup.setEnabled(String(source), String(name), Boolean(enabled));
    });
    handle('programs:list', () => programs.list());
    handle('programs:upgrades', () => programs.upgrades());
    handle('programs:upgrade', (id) => {
        requireFullAccess();
        return programs.upgrade(String(id));
    });
    handle('programs:uninstall', (id) => {
        requireFullAccess();
        return programs.uninstall(String(id));
    });
    handle('repair:list', () => repair.list());
    handle('repair:run', (id) => {
        requireFullAccess();
        return repair.run(String(id), (percent) => send('repair:progress', { id, percent }));
    });
    handle('system:info', () => system.info());
    handle('system:drives', () => system.drives());
    handle('system:live', () => system.live());
    handle('system:optimize', (letter) => {
        requireFullAccess();
        return system.optimize(String(letter));
    });
    handle('system:report', () => {
        requireFullAccess();
        return saveReport();
    });
    handle('network:status', () => network.status());
    handle('network:test', () => network.test(new URL(config.serverUrl).hostname));
    handle('network:wifi', () => {
        requireFullAccess();
        return network.wifi();
    });
    handle('privacy:list', () => privacy.list());
    handle('privacy:set', (id, on) => {
        requireFullAccess();
        return privacy.set(String(id), Boolean(on));
    });
    handle('file:trash', async (file) => {
        requireFullAccess();
        if (!knownFiles.has(String(file))) {
            throw new Error('Diese Datei steht nicht in der Liste.');
        }
        await shell.trashItem(String(file));
        knownFiles.delete(String(file));
        return true;
    });

    handle('backup:get', async () => {
        const settings = store.get('backup');
        return {
            settings,
            running: backupRunning,
            versions: settings.target ? await backup.listVersions(settings.target) : [],
        };
    });
    handle('backup:save', async (input) => {
        const current = store.get('backup');
        const settings = {
            sources: Array.isArray(input.sources) ? input.sources.map(String) : current.sources,
            target: typeof input.target === 'string' ? input.target : current.target,
            keepDays: Math.min(365, Math.max(1, parseInt(input.keepDays, 10) || 30)),
            schedule: input.schedule === 'daily' ? 'daily' : 'off',
            time: /^\d{2}:\d{2}$/.test(input.time) ? input.time : '12:00',
        };
        if (settings.schedule === 'daily') {
            requireFullAccess();
        }
        if (settings.target && settings.sources.length) {
            backup.validate(settings.sources, settings.target);
        }
        await applyBackupSchedule(settings);
        store.set('backup', settings);
        return settings;
    });
    handle('backup:choose-folder', async (purpose) => {
        const result = await dialog.showOpenDialog(mainWindow, {
            title: purpose === 'target' ? 'Speicherort für die Sicherung wählen' : 'Ordner zum Sichern auswählen',
            properties: purpose === 'target' ? ['openDirectory', 'createDirectory'] : ['openDirectory', 'multiSelections'],
        });
        return result.canceled ? [] : result.filePaths;
    });
    handle('backup:run', () => performBackup());
    handle('backup:open-target', () => shell.openPath(backup.backupRoot(store.get('backup').target)));
    handle('backup:open-version', (versionPath) => {
        const root = backup.backupRoot(store.get('backup').target);
        if (!path.resolve(versionPath).startsWith(path.resolve(root))) {
            throw new Error('Ungültiger Pfad.');
        }
        return shell.openPath(versionPath);
    });
    // Wiederherstellen geht immer: Niemand soll ohne Lizenz an die eigenen Dateien nicht herankommen.
    handle('backup:restore', async (source) => {
        const result = await dialog.showOpenDialog(mainWindow, {
            title: 'Wohin sollen die Dateien wiederhergestellt werden?',
            properties: ['openDirectory', 'createDirectory'],
        });
        if (result.canceled) {
            return null;
        }
        const destination = await backup.restore({ target: store.get('backup').target, source, destination: result.filePaths[0] });
        shell.openPath(destination);
        return destination;
    });

    // Daten vom Handy gehen immer, auch ohne Lizenz: Es sind die eigenen Dateien.
    handle('phone:state', () => phone.state());
    handle('phone:start', () => phone.start());
    handle('phone:stop', () => phone.stop());
    handle('phone:forget', (id) => phone.forget(String(id)));
    handle('phone:list', () => phone.list());
    handle('phone:picture', (name, large) => phonePicture(phone.file(name), Boolean(large)));
    handle('phone:show', (name) => shell.showItemInFolder(phone.file(name)));
    handle('phone:move', async (names, target) => {
        let dir;
        if (['pictures', 'videos', 'music', 'documents', 'desktop'].includes(target)) {
            dir = app.getPath(target);
            await fs.promises.mkdir(dir, { recursive: true });
        } else {
            const result = await dialog.showOpenDialog(mainWindow, { title: 'Wohin sollen die Dateien?', properties: ['openDirectory', 'createDirectory'] });
            if (result.canceled) {
                return null;
            }
            dir = result.filePaths[0];
        }
        return { ...await phone.move(Array.isArray(names) ? names.map(String) : [], dir), dir };
    });
    handle('phone:trash', async (names) => {
        const result = { done: 0, errors: [] };
        for (const name of Array.isArray(names) ? names.map(String) : []) {
            try {
                await shell.trashItem(phone.file(name));
                result.done++;
            } catch {
                result.errors.push(`${name} ließ sich nicht löschen.`);
            }
        }
        return result;
    });

    handle('license:state', () => license.state());
    handle('license:activate', async (key) => {
        const state = await license.activate(key);
        ads.reset();
        return state;
    });
    handle('license:deactivate', async () => {
        const state = await license.deactivate();
        ads.reset();
        return state;
    });
    handle('license:refresh', () => license.refresh({ force: true }));

    handle('settings:get', () => ({ ...settings(), remoteState: remote.state, update: updater.state(), version: app.getVersion() }));
    handle('settings:save', async (input) => {
        if (typeof input.autostart === 'boolean') {
            await applyAutostart(input.autostart);
            store.set('autostart', input.autostart);
        }
        if (typeof input.careWeekly === 'boolean') {
            if (input.careWeekly) {
                requireFullAccess();
            }
            await applyCareSchedule(input.careWeekly);
            store.set('careWeekly', input.careWeekly);
        }
        if (typeof input.remote === 'boolean') {
            if (input.remote && !license.licenseKey()) {
                const error = new Error('Die Verbindung mit der OnePC-App ist mit der Vollversion verfügbar.');
                error.code = 'LICENSE_REQUIRED';
                throw error;
            }
            store.set('remoteEnabled', input.remote);
            if (input.remote) {
                runSecurity().catch(() => {});
                analyzeCleanable().catch(() => {});
                remote.start(1000);
            }
        }
        updateTray();
        return settings();
    });
    handle('update:check', () => updater.check());
    handle('update:install', () => {
        quitting = true;
        return updater.install();
    });
}

/* ----------------------------------------------------------------------- */

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1240,
        height: 820,
        minWidth: 960,
        minHeight: 640,
        show: false,
        title: NAME,
        backgroundColor: '#f3f8f6',
        icon: path.join(__dirname, 'renderer', 'icon.png'),
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
        },
    });

    mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
    mainWindow.once('ready-to-show', () => {
        if (!START_HIDDEN || !tray) {
            mainWindow.show();
        }
    });
    mainWindow.on('close', (event) => {
        // Mit App-Verbindung oder Autostart läuft das Programm im Infobereich weiter.
        if (!quitting && (settings().remote || settings().autostart)) {
            event.preventDefault();
            mainWindow.hide();
        }
    });
    mainWindow.on('closed', () => { mainWindow = null; });
}

let servicesStarted = false;

function startServices() {
    if (servicesStarted) {
        return;
    }
    servicesStarted = true;
    updateTray();
    remote.start();

    // Status für die App aktuell halten.
    const refreshStatus = () => {
        if (settings().remote && license.licenseKey()) {
            runSecurity().catch(() => {});
            analyzeCleanable().catch(() => {});
        }
    };
    setTimeout(refreshStatus, 20 * 1000);
    setInterval(refreshStatus, 6 * 60 * 60 * 1000);

    const refreshLicense = () => license.refresh().then((state) => send('license:changed', state)).catch(() => {});
    refreshLicense();
    setInterval(refreshLicense, 12 * 60 * 60 * 1000);
    setTimeout(catchUpBackup, 60 * 1000);
}

function showWindow() {
    if (!registered) {
        return; // Start läuft noch.
    }
    startServices();
    if (!mainWindow) {
        createWindow();
    }
    if (mainWindow.isMinimized()) {
        mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
}

function updateTray() {
    const wanted = settings().remote || settings().autostart;
    if (!wanted) {
        if (tray) {
            tray.destroy();
            tray = null;
        }
        return;
    }
    if (!tray) {
        tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'renderer', 'icon.png')).resize({ width: 16, height: 16 }));
        tray.setToolTip(NAME);
        tray.on('click', showWindow);
    }
    tray.setContextMenu(Menu.buildFromTemplate([
        { label: `${NAME} öffnen`, click: showWindow },
        { label: settings().remote ? 'Mit der OnePC-App verbunden' : 'Nicht mit der App verbunden', enabled: false },
        { type: 'separator' },
        { label: 'Beenden', click: () => { quitting = true; app.quit(); } },
    ]));
}

function catchUpBackup() {
    const settings = store.get('backup');
    const last = store.get('lastBackup');
    const due = !last || Date.now() - Date.parse(last.at) > 26 * 60 * 60 * 1000;
    if (settings.schedule === 'daily' && settings.target && settings.sources.length && due && license.state().fullAccess) {
        backupAndNotify();
    }
}

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on('second-instance', (event, argv) => {
        // Geplante Sicherung, während das Programm schon läuft: hier ausführen.
        if (argv.includes('--backup-now')) {
            backupAndNotify();
            return;
        }
        if (argv.includes('--care-now')) {
            careAndNotify();
            return;
        }
        if (!argv.includes('--hidden')) {
            showWindow();
        }
    });

    app.whenReady().then(async () => {
        app.setAppUserModelId(APP_ID);
        Menu.setApplicationMenu(null);

        migrateSettings(app.getPath('userData'), path.join(app.getPath('appData'), OLD_NAME));
        store = new Store(path.join(app.getPath('userData'), 'settings.json'), {
            backup: { sources: [], target: '', keepDays: 30, schedule: 'off', time: '12:00' },
        });
        license = new LicenseManager({ store, config, deviceId: getDeviceId(store) });
        ads = new Ads({ serverUrl: config.serverUrl, licenseKey: () => license.licenseKey() });

        updater = createUpdater({ app, onState: (state) => send('update:state', state) });
        remote = new RemoteLink({
            request: (action, body) => license.request(action, body),
            licenseKey: () => license.licenseKey(),
            isEnabled: () => settings().remote,
            getStatus: deviceStatus,
            execute: executeRemote,
            onChange: (state) => send('remote:state', state),
        });

        phone = new PhoneLink({
            store,
            inbox: path.join(app.getPath('home'), 'Vom Handy'),
            firewall: phoneFirewall,
            onChange: (state) => send('phone:changed', state),
        });

        registerHandlers();

        if (BACKUP_NOW || CARE_NOW) {
            await license.refresh().catch(() => {});
            await (BACKUP_NOW ? backupAndNotify() : careAndNotify());
            // Kurz warten, damit die Benachrichtigung angezeigt wird. Hat der Nutzer
            // das Programm inzwischen geöffnet, läuft es weiter.
            setTimeout(() => {
                if (!mainWindow && !tray) {
                    app.quit();
                }
            }, 5000);
            return;
        }

        migrateTasks().catch(() => {});
        createWindow();
        startServices();
    });

    app.on('web-contents-created', (event, contents) => {
        contents.on('will-navigate', (e) => e.preventDefault());
        contents.setWindowOpenHandler(({ url }) => {
            if (/^https:\/\//.test(url)) {
                shell.openExternal(url);
            }
            return { action: 'deny' };
        });
    });

    let phoneClosed = false;
    app.on('before-quit', (event) => {
        quitting = true;
        // Erst den Empfang und die Firewall-Regel schließen, dann beenden.
        if (phone && phone.server && !phoneClosed) {
            event.preventDefault();
            phone.stop().catch(() => {}).finally(() => { phoneClosed = true; app.quit(); });
        }
    });

    app.on('window-all-closed', () => {
        // Eine laufende Sicherung oder Pflege noch zu Ende führen.
        const timer = setInterval(() => {
            if (!backupRunning && !careRunning) {
                clearInterval(timer);
                if (!mainWindow && !tray) {
                    app.quit();
                }
            }
        }, 200);
    });
}

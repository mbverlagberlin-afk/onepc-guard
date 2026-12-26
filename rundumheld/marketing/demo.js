// Beispieldaten für Bildschirmfotos. Wird nur vom Bildergenerator geladen, nicht vom Programm.
(() => {
    const GB = 1024 ** 3;
    const now = Date.now();
    const ago = (h) => new Date(now - h * 3600e3).toISOString();
    const data = {
        'app:brand': window.DEMO_BRAND,
        'app:overview': { version: '3.0.0', platform: 'win32', license: window.DEMO_LICENSE || { status: 'licensed', fullAccess: true, key: 'OPC-****-****-****-7KQ2', expiresAt: new Date(now + 300 * 864e5).toISOString(), maxActivations: 1 },
            defenderAvailable: true, lastSecurity: { score: 92, at: ago(1), problems: 1 }, lastScan: { threatsFound: false, at: ago(20) }, lastClean: { freed: 6.4 * GB, at: ago(44) }, lastBackup: { ok: true, at: ago(3), stats: { copied: 214, unchanged: 18320, versioned: 12 } }, backupConfigured: true, careWeekly: true },
        'security:check': { score: 92, checkedAt: ago(0), startup: [], checks: [
            ['Virenschutz', 'ok', 'Microsoft Defender mit Echtzeitschutz ist aktiv.'], ['Virendefinitionen', 'ok', 'Die Virendefinitionen sind aktuell.'], ['Firewall', 'ok', 'Die Windows-Firewall ist für alle Netzwerke aktiv.'], ['Windows-Updates', 'ok', 'Letztes Update vor 6 Tag(en).'], ['Windows-Version', 'ok', 'Microsoft Windows 11 Home wird unterstützt.'], ['Benutzerkontensteuerung', 'ok', 'Die Benutzerkontensteuerung ist aktiv.'], ['Speicherplatz', 'ok', '212,4 GB von 476,3 GB frei auf C:.']].map(([title, status, detail]) => ({ title, status, detail }))
            .concat({ title: 'Laufwerksverschlüsselung', status: 'warn', detail: 'Das Systemlaufwerk ist nicht verschlüsselt. Bei Diebstahl sind die Daten lesbar.', action: { label: 'Verschlüsselung einrichten', type: 'open', target: 'bitlocker' } }) },
        'clean:analyze': [['usertemp', 'Temporäre Dateien (Benutzer)', 'Reste von Installationen und Programmen. Nur Dateien älter als 24 Stunden.', 2.8], ['chrome', 'Google Chrome – Zwischenspeicher', 'Logins und Lesezeichen bleiben erhalten.', 1.4], ['edge', 'Microsoft Edge – Zwischenspeicher', 'Logins und Favoriten bleiben erhalten.', 0.6], ['crashdumps', 'Absturzberichte', 'Fehlerberichte abgestürzter Programme.', 0.3], ['recyclebin', 'Papierkorb', 'Gelöschte Dateien werden endgültig entfernt.', 1.9]].map(([id, label, description, g]) => ({ id, label, description, size: g * GB })),
        'startup:list': [['OneDrive', '"C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe" /background', true], ['Spotify', 'C:\\Users\\Alex\\AppData\\Roaming\\Spotify\\Spotify.exe --autostart', false], ['Steam', '"C:\\Program Files (x86)\\Steam\\steam.exe" -silent', false], ['Microsoft Teams', 'ms-teams.exe msteams:system-initiated', true], ['Realtek Audio', 'C:\\Windows\\System32\\RtkAudUService64.exe', true]].map(([name, command, enabled]) => ({ source: 'hkcu-run', name, command, enabled })),
        'programs:list': [['7-Zip', '24.09', 'Igor Pavlov', 5600], ['LibreOffice', '25.2.1', 'The Document Foundation', 780000], ['Mozilla Firefox', '135.0', 'Mozilla', 245000], ['VLC media player', '3.0.21', 'VideoLAN', 180000]].map(([name, version, publisher, sizeKb], i) => ({ id: 'x' + i, name, version, publisher, sizeKb })),
        'programs:upgrades': [['7-Zip', '7zip.7zip', '24.09', '25.01'], ['Mozilla Firefox', 'Mozilla.Firefox.de', '135.0', '146.0'], ['VLC media player', 'VideoLAN.VLC', '3.0.21', '3.0.23']].map(([name, id, version, available]) => ({ name, id, version, available })),
        'repair:list': window.DEMO_REPAIR,
        'privacy:list': window.DEMO_PRIVACY,
        'password:create': { value: 'mH7#kTq2vRz9+Wdn', bits: 98 },
        'system:live': { cpu: 14, ramUsed: 7.2 * GB, ramTotal: 16 * GB, uptime: 9 * 3600 },
        'system:drives': { disks: [{ name: 'Samsung SSD 980 1TB', type: 'SSD', size: 931.5 * GB, temperature: 41, hours: 6210, rating: { status: 'ok', text: 'Gesund' } }], volumes: [{ letter: 'C', label: 'Windows', size: 476.3 * GB, free: 212.4 * GB, fixed: true }, { letter: 'D', label: 'Daten', size: 455 * GB, free: 38 * GB, fixed: true }] },
        'system:info': { name: 'WOHNZIMMER-PC', maker: 'Beispiel', model: 'Notebook 15', windows: 'Microsoft Windows 11 Home', build: '26200', cpu: 'Intel Core i5-1235U', cores: 10, ram: 16 * GB, ramModules: [{}, {}], gpu: ['Intel Iris Xe Graphics'], board: 'Beispiel B15', bios: '1.14', devices: [], battery: { design: 50000, full: 45500, charge: 80 } },
        'network:status': { adapters: [{ name: 'WLAN', wireless: true, speed: '866.7 Mbps', ip: '192.168.178.24', gateway: '192.168.178.1', dns: ['192.168.178.1'] }], devices: [{ ip: '192.168.178.1', mac: '3C-A6-2F-00-00-01' }, { ip: '192.168.178.31', mac: '58-D3-49-00-00-02' }] },
        'network:test': { online: true, latency: 21, dnsMs: 9, lost: 0, tries: 4 },
        'network:wifi': [{ name: 'Zuhause', password: 'geheim', rating: { status: 'ok', label: 'WPA2' } }, { name: 'Hotel Gast', password: '', rating: { status: 'bad', label: 'Offen, ohne Schutz' } }],
        'files:duplicates': [{ size: 1.2 * GB, wasted: 1.2 * GB, files: [{ path: 'C:\\Users\\Alex\\Videos\\Urlaub Ostsee.mp4', modified: ago(9000) }, { path: 'C:\\Users\\Alex\\Desktop\\Urlaub Ostsee (1).mp4', modified: ago(3000) }] }, { size: 48e6, wasted: 48e6, files: [{ path: 'C:\\Users\\Alex\\Documents\\Handbuch.pdf', modified: ago(5000) }, { path: 'C:\\Users\\Alex\\Downloads\\Handbuch.pdf', modified: ago(4000) }] }],
        'clean:large-files': [{ path: 'C:\\Users\\Alex\\Downloads\\Win11_German_x64.iso', size: 5.8 * GB, modified: ago(7000) }],
        'backup:get': { running: false, settings: { sources: ['C:\\Users\\Alex\\Documents', 'C:\\Users\\Alex\\Pictures'], target: 'E:\\', keepDays: 30, schedule: 'daily', time: '12:00' }, versions: [{ time: ago(27), path: 'x' }, { time: ago(51), path: 'y' }] },
        'settings:get': { remote: true, autostart: true, version: '3.0.0', remoteState: { connected: true, lastSync: ago(0) }, update: { status: 'current' } },
    };
    data['license:state'] = data['app:overview'].license;
    window.api = {
        invoke: async (channel) => (channel in data ? { ok: true, data: structuredClone(data[channel]) } : { ok: false, error: 'Nicht in den Beispieldaten: ' + channel }),
        on: () => () => {},
    };
})();

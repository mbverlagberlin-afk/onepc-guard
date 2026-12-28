'use strict';
// Startet nur den Empfang von Rundumheld, damit die App Rundumheld Mobil auf einem Testgerät dagegen geprüft werden kann.
const fs = require('fs');
const path = require('path');
const { PhoneLink } = require('../src/lib/phone');

const dir = process.argv[2];
const inbox = path.join(dir, 'eingang');
let saved = {};
const store = { get: (k, d) => (k in saved ? saved[k] : d), set: (k, v) => { saved = { ...saved, [k]: v }; } };
const link = new PhoneLink({ store, inbox, name: 'Test-PC', onChange: write });

function write() {
    const { code, name } = link.state();
    if (code) {
        fs.writeFileSync(path.join(dir, 'pc.json'), JSON.stringify({ code, eingang: inbox, name }));
    }
}

fs.mkdirSync(inbox, { recursive: true });
link.start().then(write);

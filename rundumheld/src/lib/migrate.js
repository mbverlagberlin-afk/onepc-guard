'use strict';

const fs = require('fs');
const path = require('path');

/** Übernimmt Einstellungen, Lizenz und Testbeginn der Vorgängerversion beim ersten Start. */
function migrateSettings(newDir, oldDir) {
    const target = path.join(newDir, 'settings.json');
    const source = path.join(oldDir, 'settings.json');
    if (fs.existsSync(target) || !fs.existsSync(source)) {
        return false;
    }
    fs.mkdirSync(newDir, { recursive: true });
    fs.copyFileSync(source, target);
    return true;
}

module.exports = { migrateSettings };

'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const INVOKE = [
    'app:brand', 'app:overview', 'app:open', 'ad:get', 'ad:seen', 'ad:open',
    'security:check', 'security:update-signatures',
    'scan:start', 'scan:cancel', 'scan:choose-folder',
    'clean:analyze', 'clean:run', 'clean:large-files', 'file:show', 'file:trash',
    'care:run', 'startup:list', 'startup:set', 'programs:list', 'programs:upgrades', 'programs:upgrade', 'programs:uninstall',
    'repair:list', 'repair:run', 'system:info', 'system:drives', 'system:live', 'system:optimize', 'system:report',
    'network:status', 'network:test', 'network:wifi', 'privacy:list', 'privacy:set',
    'files:duplicates', 'files:choose-shred', 'files:shred', 'password:create',
    'backup:get', 'backup:save', 'backup:choose-folder', 'backup:run', 'backup:open-target', 'backup:open-version', 'backup:restore',
    'phone:state', 'phone:start', 'phone:stop', 'phone:forget', 'phone:list', 'phone:picture', 'phone:show', 'phone:move', 'phone:trash',
    'license:state', 'license:activate', 'license:deactivate', 'license:refresh',
    'settings:get', 'settings:save', 'update:check', 'update:install',
];
const EVENTS = ['care:progress', 'repair:progress', 'backup:progress', 'backup:state', 'license:changed', 'update:state', 'remote:state', 'remote:activity', 'phone:changed'];

contextBridge.exposeInMainWorld('api', {
    invoke(channel, ...args) {
        if (!INVOKE.includes(channel)) {
            return Promise.reject(new Error('Unbekannter Kanal: ' + channel));
        }
        return ipcRenderer.invoke(channel, ...args);
    },
    on(channel, callback) {
        if (!EVENTS.includes(channel)) {
            return () => {};
        }
        const listener = (event, payload) => callback(payload);
        ipcRenderer.on(channel, listener);
        return () => ipcRenderer.removeListener(channel, listener);
    },
});

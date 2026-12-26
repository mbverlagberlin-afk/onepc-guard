'use strict';

const { formatBytes } = require('./security');
const { NAME } = require('./brand');

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LABEL = { ok: 'In Ordnung', warn: 'Achtung', bad: 'Handeln', unknown: 'Nicht prüfbar' };

/** Druckfertiger Zustandsbericht (wird als PDF gespeichert). */
function reportHtml({ security, info, drives, version, now = new Date() }) {
    const row = (a, b) => (b ? `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>` : '');
    return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${NAME} Bericht</title><style>
body{font:12px/1.5 "Segoe UI",system-ui,sans-serif;color:#14263f;margin:0}
h1{font-size:24px;margin:0}h2{font-size:15px;margin:22px 0 6px}
table{width:100%;border-collapse:collapse}td{padding:6px 8px 6px 0;border-top:1px solid #dfe7e4;vertical-align:top}
td:first-child{width:32%;font-weight:600}.s{width:16%;font-weight:600}.ok{color:#0b7a50}.warn{color:#96590a}.bad{color:#b3261e}
.score{font-size:44px;font-weight:700;margin:10px 0 0}p{margin:2px 0}</style></head><body>
<h1>PC-Bericht</h1><p>${esc(now.toLocaleString('de-DE', { dateStyle: 'long', timeStyle: 'short' }))} · ${NAME} ${esc(version)}</p>
${security ? `<p class="score">${security.score} von 100</p><h2>Sicherheit</h2><table>${security.checks.map((c) => `<tr><td>${esc(c.title)}</td><td class="s ${c.status}">${LABEL[c.status]}</td><td>${esc(c.detail)}</td></tr>`).join('')}</table>` : ''}
${info ? `<h2>Gerät</h2><table>${row('Name', info.name)}${row('Modell', `${info.maker} ${info.model}`.trim())}${row('Windows', `${info.windows} (Build ${info.build})`)}${row('Prozessor', info.cpu)}${row('Arbeitsspeicher', formatBytes(info.ram))}${row('Grafik', (info.gpu || []).join(', '))}</table>` : ''}
${drives ? `<h2>Laufwerke</h2><table>${drives.disks.map((d) => `<tr><td>${esc(d.name)}</td><td class="s ${d.rating.status}">${esc(d.rating.text)}</td><td>${esc(formatBytes(d.size))}</td></tr>`).join('')}${drives.volumes.map((v) => row(`${v.letter}: ${v.label}`, `${formatBytes(v.free)} von ${formatBytes(v.size)} frei`)).join('')}</table>` : ''}
</body></html>`;
}

module.exports = { reportHtml };

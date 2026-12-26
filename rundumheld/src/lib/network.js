'use strict';

const dns = require('dns');
const net = require('net');
const { runPowerShellJson } = require('./powershell');

const STATUS_SCRIPT = String.raw`
$r = [ordered]@{}
$r.adapters = @(Get-NetIPConfiguration -ErrorAction SilentlyContinue | Where-Object { $_.IPv4Address -and $_.NetAdapter.Status -eq 'Up' } | ForEach-Object {
    @{
        name = [string]$_.InterfaceAlias; device = [string]$_.InterfaceDescription
        ip = [string]($_.IPv4Address | Select-Object -First 1).IPAddress
        gateway = [string]($_.IPv4DefaultGateway | Select-Object -First 1).NextHop
        dns = @($_.DNSServer | Where-Object { $_.AddressFamily -eq 2 } | ForEach-Object { $_.ServerAddresses })
        speed = [string]$_.NetAdapter.LinkSpeed
        wireless = ([string]$_.NetAdapter.PhysicalMediaType -match '802\.11')
    }
})
$r.devices = @(Get-NetNeighbor -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.State -in 'Reachable','Stale','Delay','Probe','Permanent' -and $_.LinkLayerAddress -match '^[0-9A-F]{2}(-[0-9A-F]{2}){5}$' -and $_.LinkLayerAddress -notmatch '^(FF-FF|01-00-5E|00-00-00-00)' } |
    ForEach-Object { @{ ip = $_.IPAddress; mac = $_.LinkLayerAddress } })
$r | ConvertTo-Json -Depth 4 -Compress`;

// Exportiert die WLAN-Profile dieses PCs als XML (sprachunabhängig) und löscht den Export sofort wieder.
const WLAN_SCRIPT = String.raw`
$dir = Join-Path ([IO.Path]::GetTempPath()) ('wlan-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $dir | Out-Null
$out = New-Object System.Collections.ArrayList
try {
    netsh wlan export profile key=clear folder="$dir" | Out-Null
    Get-ChildItem -LiteralPath $dir -Filter *.xml | ForEach-Object {
        $x = [xml](Get-Content -LiteralPath $_.FullName -Raw -Encoding UTF8)
        $s = $x.WLANProfile.MSM.security
        [void]$out.Add(@{ name = [string]$x.WLANProfile.SSIDConfig.SSID.name; security = [string]$s.authEncryption.authentication; password = [string]$s.sharedKey.keyMaterial })
    }
} finally { Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue }
ConvertTo-Json -InputObject @($out) -Depth 3 -Compress`;

const SECURITY = {
    open: { status: 'bad', label: 'Offen, ohne Schutz' },
    WEP: { status: 'bad', label: 'WEP, unsicher' },
    shared: { status: 'bad', label: 'WEP, unsicher' },
    WPA: { status: 'warn', label: 'WPA, veraltet' },
    WPAPSK: { status: 'warn', label: 'WPA, veraltet' },
    WPA2: { status: 'ok', label: 'WPA2' },
    WPA2PSK: { status: 'ok', label: 'WPA2' },
    WPA3SAE: { status: 'ok', label: 'WPA3' },
    WPA3ENT: { status: 'ok', label: 'WPA3' },
    OWE: { status: 'ok', label: 'Offen, verschlüsselt' },
};

const rateWifi = (auth) => SECURITY[auth] || { status: 'unknown', label: auth || 'Unbekannt' };

function connectTime(host, port = 443, timeout = 4000) {
    return new Promise((resolve) => {
        const start = process.hrtime.bigint();
        const socket = net.connect({ host, port });
        const done = (ok) => {
            socket.destroy();
            resolve(ok ? Math.round(Number(process.hrtime.bigint() - start) / 1e6) : null);
        };
        socket.setTimeout(timeout, () => done(false));
        socket.on('connect', () => done(true));
        socket.on('error', () => done(false));
    });
}

async function status() {
    return (await runPowerShellJson(STATUS_SCRIPT)) || { adapters: [], devices: [] };
}

/** Prüft Namensauflösung und Verbindungsaufbau zum eigenen Server. */
async function test(host) {
    const started = Date.now();
    const address = await dns.promises.lookup(host).catch(() => null);
    const dnsMs = address ? Date.now() - started : null;
    const times = [];
    for (let i = 0; address && i < 4; i++) {
        times.push(await connectTime(address.address));
    }
    const ok = times.filter((t) => t !== null);
    return {
        dnsMs,
        online: ok.length > 0,
        latency: ok.length ? Math.round(ok.reduce((a, b) => a + b, 0) / ok.length) : null,
        lost: times.length - ok.length,
        tries: times.length,
    };
}

async function wifi() {
    const list = (await runPowerShellJson(WLAN_SCRIPT)) || [];
    return list.map((p) => ({ ...p, rating: rateWifi(p.security) })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

module.exports = { status, test, wifi, rateWifi };

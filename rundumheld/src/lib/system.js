'use strict';

const os = require('os');
const { runPowerShell, runPowerShellJson } = require('./powershell');

/* PC-Infos ----------------------------------------------------------------- */

const INFO_SCRIPT = String.raw`
$r = [ordered]@{}
$cs = Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue
$os = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue
$cpu = Get-CimInstance Win32_Processor -ErrorAction SilentlyContinue | Select-Object -First 1
$bb = Get-CimInstance Win32_BaseBoard -ErrorAction SilentlyContinue | Select-Object -First 1
$bios = Get-CimInstance Win32_BIOS -ErrorAction SilentlyContinue
$r.name = $env:COMPUTERNAME
$r.maker = [string]$cs.Manufacturer; $r.model = [string]$cs.Model
$r.windows = [string]$os.Caption; $r.build = [string]$os.BuildNumber
$r.installed = if ($os.InstallDate) { $os.InstallDate.ToUniversalTime().ToString('o') } else { $null }
$r.boot = if ($os.LastBootUpTime) { $os.LastBootUpTime.ToUniversalTime().ToString('o') } else { $null }
$r.cpu = ([string]$cpu.Name).Trim(); $r.cores = [int]$cpu.NumberOfCores; $r.threads = [int]$cpu.NumberOfLogicalProcessors
$r.ram = [double]$cs.TotalPhysicalMemory
$r.ramModules = @(Get-CimInstance Win32_PhysicalMemory -ErrorAction SilentlyContinue | ForEach-Object { @{ size = [double]$_.Capacity; speed = [int]$_.Speed } })
$r.gpu = @(Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | ForEach-Object { [string]$_.Name })
$r.board = ([string]$bb.Manufacturer + ' ' + [string]$bb.Product).Trim()
$r.bios = ([string]$bios.SMBIOSBIOSVersion).Trim()
$r.devices = @(Get-CimInstance Win32_PnPEntity -Filter 'ConfigManagerErrorCode <> 0 AND ConfigManagerErrorCode <> 22 AND ConfigManagerErrorCode <> 45' -ErrorAction SilentlyContinue |
    ForEach-Object { @{ name = [string]$_.Name; code = [int]$_.ConfigManagerErrorCode } })
$b = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1
if ($b) {
    $full = (Get-CimInstance -Namespace root/wmi -ClassName BatteryFullChargedCapacity -ErrorAction SilentlyContinue | Select-Object -First 1).FullChargedCapacity
    $design = (Get-CimInstance -Namespace root/wmi -ClassName BatteryStaticData -ErrorAction SilentlyContinue | Select-Object -First 1).DesignedCapacity
    $r.battery = @{ charge = [int]$b.EstimatedChargeRemaining; full = [double]$(if ($full) { $full } else { 0 }); design = [double]$(if ($design) { $design } else { 0 }) }
} else { $r.battery = $null }
$r | ConvertTo-Json -Depth 4 -Compress`;

const info = () => runPowerShellJson(INFO_SCRIPT, { timeout: 90000 });

/* Laufwerke ---------------------------------------------------------------- */

const DRIVES_SCRIPT = String.raw`
$r = [ordered]@{}
$r.disks = @(Get-PhysicalDisk -ErrorAction SilentlyContinue | ForEach-Object {
    $c = $null
    try { $c = $_ | Get-StorageReliabilityCounter -ErrorAction Stop } catch { }
    @{
        name = [string]$_.FriendlyName; type = [string]$_.MediaType; bus = [string]$_.BusType; size = [double]$_.Size
        health = [int]([Microsoft.Management.Infrastructure.CimInstance]$_).CimInstanceProperties['HealthStatus'].Value
        temperature = if ($c -and $c.Temperature) { [int]$c.Temperature } else { $null }
        hours = if ($c -and $c.PowerOnHours) { [int]$c.PowerOnHours } else { $null }
        wear = if ($c -and $c.Wear -ne $null) { [int]$c.Wear } else { $null }
    }
})
$r.volumes = @(Get-Volume -ErrorAction SilentlyContinue | Where-Object { $_.DriveLetter -and $_.Size -gt 0 } | Sort-Object DriveLetter | ForEach-Object {
    @{ letter = [string]$_.DriveLetter; label = [string]$_.FileSystemLabel; fs = [string]$_.FileSystemType; size = [double]$_.Size; free = [double]$_.SizeRemaining; fixed = ([string]$_.DriveType -eq 'Fixed') }
})
$r | ConvertTo-Json -Depth 4 -Compress`;

/** Zustand eines Datenträgers. health: 0 = gesund, 1 = Warnung, 2 = fehlerhaft, 5 = unbekannt. */
function rateDisk(d) {
    if (d.health === 2) {
        return { status: 'bad', text: 'Fehlerhaft. Sichere deine Daten sofort.' };
    }
    if (d.health === 1) {
        return { status: 'warn', text: 'Windows meldet eine Warnung. Sichere deine Daten.' };
    }
    if (d.wear !== null && d.wear >= 90) {
        return { status: 'bad', text: `Lebensdauer fast verbraucht (${d.wear} %).` };
    }
    if (d.wear !== null && d.wear >= 70) {
        return { status: 'warn', text: `${d.wear} % der Lebensdauer verbraucht.` };
    }
    if (d.temperature !== null && d.temperature >= 65) {
        return { status: 'warn', text: `Sehr warm (${d.temperature} °C).` };
    }
    return d.health === 0 ? { status: 'ok', text: 'Gesund' } : { status: 'unknown', text: 'Zustand nicht lesbar' };
}

async function drives() {
    const r = (await runPowerShellJson(DRIVES_SCRIPT, { timeout: 90000 })) || { disks: [], volumes: [] };
    return { disks: r.disks.map((d) => ({ ...d, rating: rateDisk(d) })), volumes: r.volumes };
}

/** Windows wählt selbst das Richtige: TRIM bei SSDs, Defragmentierung bei Festplatten. */
async function optimize(letter) {
    if (!/^[A-Z]$/.test(letter)) {
        throw new Error('Unbekanntes Laufwerk.');
    }
    await runPowerShell(`Optimize-Volume -DriveLetter ${letter} -ErrorAction Stop`, { timeout: 4 * 60 * 60 * 1000 });
    return true;
}

/* Live-Werte --------------------------------------------------------------- */

let lastCpu = null;

function cpuTimes(cpus = os.cpus()) {
    return cpus.reduce((sum, c) => {
        const total = Object.values(c.times).reduce((a, b) => a + b, 0);
        return { idle: sum.idle + c.times.idle, total: sum.total + total };
    }, { idle: 0, total: 0 });
}

function cpuLoad(before, after) {
    const total = after.total - before.total;
    return total > 0 ? Math.round(100 * (1 - (after.idle - before.idle) / total)) : 0;
}

function live() {
    const now = cpuTimes();
    const cpu = lastCpu ? cpuLoad(lastCpu, now) : null;
    lastCpu = now;
    const total = os.totalmem();
    return { cpu, ramUsed: total - os.freemem(), ramTotal: total, uptime: os.uptime() };
}

module.exports = { info, drives, optimize, rateDisk, live, cpuLoad };

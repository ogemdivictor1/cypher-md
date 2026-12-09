param([int]$Tail = 120, [switch]$Follow)

$ErrorActionPreference = 'SilentlyContinue'
$adbPath = (Resolve-Path (Join-Path $PSScriptRoot '..\..\.android-sdk\platform-tools\adb.exe')).Path

function Invoke-Adb {
    param([string[]]$Arguments)
    & $adbPath @Arguments 2>$null
}

function Show-Heading {
    param([string]$Text)
    ''
    '===== ' + $Text + ' ====='
}

function Get-RuntimeLog {
    @(Invoke-Adb @('shell', 'run-as', 'com.cypher.md', 'cat', 'files/data/logs/runtime.log'))
}

if ($Follow) {
    '===== FOLLOW (Ctrl+C to stop) ====='
    $lastCount = (Get-RuntimeLog).Count
    while ($true) {
        Start-Sleep -Seconds 5
        $lines = Get-RuntimeLog
        if ($lines.Count -gt $lastCount) {
            for ($i = $lastCount; $i -lt $lines.Count; $i++) {
                ('{0,5}: {1}' -f ($i + 1), $lines[$i])
            }
            $lastCount = $lines.Count
        }
    }
}

Show-Heading 'STATUS'
& $adbPath forward tcp:10001 tcp:10000 2>$null | Out-Null
try {
    (Invoke-WebRequest -Uri 'http://127.0.0.1:10001/status' -UseBasicParsing -TimeoutSec 5).Content
} catch {
    'STATUS TIMEOUT'
}

Show-Heading ('RUNTIME LOG (last ' + $Tail + ')')
$runtimeLog = Get-RuntimeLog
$start = [Math]::Max(0, $runtimeLog.Count - $Tail)
for ($i = $start; $i -lt $runtimeLog.Count; $i++) {
    ('{0,5}: {1}' -f ($i + 1), $runtimeLog[$i])
}

Show-Heading 'TRACE LINES'
$runtimeLog | Where-Object { $_ -match '\[TRACE\]' } | Select-Object -Last 60

Show-Heading 'AUTH FILES'
$authDirs = @(Invoke-Adb @('shell', 'run-as', 'com.cypher.md', 'ls', 'files/data/auth_info'))
foreach ($dir in $authDirs) {
    if ($dir -match '^\d+$') {
        '--- ' + $dir
        Invoke-Adb @('shell', 'run-as', 'com.cypher.md', 'ls', '-l', ('files/data/auth_info/' + $dir))
        $credsRaw = @(Invoke-Adb @('shell', 'run-as', 'com.cypher.md', 'cat', ('files/data/auth_info/' + $dir + '/creds.json'))) -join "`n"
        try {
            $creds = $credsRaw | ConvertFrom-Json
            ('registered=' + $creds.registered + ' id=' + $creds.me.id + ' lid=' + $creds.me.lid + ' platform=' + $creds.platform)
        } catch {
            'creds.json unreadable'
        }
    }
}

Show-Heading 'PROCESS'
Invoke-Adb @('shell', 'ps', '-A') | Where-Object { $_ -match 'com.cypher.md|PID' }
Invoke-Adb @('shell', 'dumpsys', 'activity', 'oom') | Where-Object { $_ -match 'com.cypher.md|u0_a296|9713' } | Select-Object -Last 14

Show-Heading 'OEM / POWER STATE'
Invoke-Adb @('shell', 'cmd', 'appops', 'get', 'com.cypher.md', 'RUN_IN_BACKGROUND', 'RUN_ANY_IN_BACKGROUND', 'WAKE_LOCK', 'SYSTEM_ALERT_WINDOW')
Invoke-Adb @('shell', 'dumpsys', 'deviceidle', 'whitelist') | Where-Object { $_ -match 'com.cypher.md' }
Invoke-Adb @('shell', 'dumpsys', 'power') | Where-Object { $_ -match 'mWakefulness=|mHolding|WakeLock' } | Select-Object -First 10

Show-Heading 'LOGCAT'
Invoke-Adb @('logcat', '-d', '-t', '3000') | Where-Object { $_ -match 'CYPHER-NODE' -or ($_ -match 'MTK_APPList' -and $_ -match 'notifyAPPstate|notifyPID|notifyNetdUID') } | Select-Object -Last 80

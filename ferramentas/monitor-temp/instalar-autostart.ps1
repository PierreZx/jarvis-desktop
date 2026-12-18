param([switch]$Uninstall)

$ErrorActionPreference = 'Stop'
$scriptDir = Split-Path -Parent $PSCommandPath
$scriptPath = Join-Path $scriptDir 'monitor-temp.ps1'
$taskName = 'MonitorTemp'

function Test-Admin {
    ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
        [Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (-not (Test-Admin)) {
    $args = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`""
    if ($Uninstall) { $args += ' -Uninstall' }
    Start-Process powershell.exe -Verb RunAs -ArgumentList $args
    exit
}

if ($Uninstall) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
    $lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Monitor de Temperatura.lnk'
    if (Test-Path $lnk) { Remove-Item $lnk -Force }
    Write-Host 'Autostart removido e atalho apagado.' -ForegroundColor Yellow
    Start-Sleep 3
    exit
}

# Atalho na Area de Trabalho
$desktop = [Environment]::GetFolderPath('Desktop')
$lnkPath = Join-Path $desktop 'Monitor de Temperatura.lnk'
$wsh = New-Object -ComObject WScript.Shell
$lnk = $wsh.CreateShortcut($lnkPath)
$lnk.TargetPath = Join-Path $scriptDir 'Monitor-Temp.cmd'
$lnk.WorkingDirectory = $scriptDir
$lnk.WindowStyle = 7
$lnk.Description = 'Mostra temperatura do CPU e GPU'
$lnk.Save()

# Tarefa agendada: inicia no logon, com privilegio maximo (CPU precisa de admin)
$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}"' -f $scriptPath)
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger `
    -Settings $settings -RunLevel Highest -Force | Out-Null

Write-Host ''
Write-Host 'OK! Configurado:' -ForegroundColor Green
Write-Host " - Atalho na Area de Trabalho: $lnkPath"
Write-Host " - Inicia junto com o Windows (tarefa '$taskName', elevada)."
Write-Host ''
Write-Host 'Abrindo o monitor agora...'
schtasks /run /tn $taskName | Out-Null
Start-Sleep 3

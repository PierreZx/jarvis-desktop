@echo off
rem Abre o monitor de temperatura. Se a tarefa agendada existir, usa ela
rem (roda elevado, sem UAC). Senao, abre normal.
schtasks /query /tn "MonitorTemp" >nul 2>&1
if not errorlevel 1 (
    schtasks /run /tn "MonitorTemp" >nul 2>&1
    if not errorlevel 1 exit /b
)
start "" powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0monitor-temp.ps1"
exit /b

@echo off
rem Lancador da interface de voz do Jarvis (local, 127.0.0.1)
cd /d "%~dp0"
py -m backend.servidor
pause

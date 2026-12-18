@echo off
title INSTALAR JARVIS
rem Instalador do Jarvis Desktop em janela de console.
rem Roda instalador\instalar.ps1 (instala tudo que falta via winget e compila o app).
rem Para a versao com janela grafica, use INSTALAR-JARVIS.exe.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalador\instalar.ps1"
echo.
pause

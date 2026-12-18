<# : batch portion (executa a parte PowerShell abaixo)
@echo off
title INICIAR JARVIS
powershell -NoProfile -ExecutionPolicy Bypass -Command "$t=Get-Content -LiteralPath '%~f0' -Raw; $PSSelf='%~f0'; iex $t"
exit /b
#>

# ================================================================
# INICIAR-JARVIS.cmd - lancador diario do Jarvis Desktop
# 1. Garante o backend de voz rodando na porta 8787 (sem duplicar).
# 2. Garante o app desktop Jarvis aberto (sem duplicar).
# ================================================================

$ErrorActionPreference = 'Continue'
$self = if ($PSSelf) { $PSSelf } else { $PSCommandPath }
$root = Split-Path -Parent $self
$ok = $true

function Teste-Backend {
    try {
        $r = Invoke-WebRequest -Uri 'http://127.0.0.1:8787/api/health' -TimeoutSec 2 -UseBasicParsing
        return ($r.StatusCode -eq 200)
    } catch { return $false }
}

Write-Host ''
Write-Host '=== INICIAR JARVIS ===' -ForegroundColor Cyan

# ---- 1. Backend de voz (porta 8787) ----
if (Teste-Backend) {
    Write-Host '[1/2] Backend de voz: ja ativo na porta 8787 (nao duplicado).' -ForegroundColor Green
} else {
    Write-Host '[1/2] Backend de voz: iniciando...' -ForegroundColor Yellow
    $py = Get-Command 'py' -ErrorAction SilentlyContinue
    if (-not $py) {
        Write-Host '      ERRO: lancador do Python ("py") nao encontrado.' -ForegroundColor Red
        Write-Host '      Rode INSTALAR-JARVIS.cmd ou instale o Python.' -ForegroundColor Red
        $ok = $false
    } else {
        $voz = Join-Path $root 'voz'
        $pyVoz = Join-Path $root 'voz\.venv\Scripts\python.exe'
        $cmdPy = if (Test-Path -LiteralPath $pyVoz) { "`"$pyVoz`" -m backend.servidor" } else { 'py -m backend.servidor' }
        $p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $cmdPy `
             -WindowStyle Hidden -WorkingDirectory $voz -PassThru
        $pronto = $false
        foreach ($i in 1..15) {
            Start-Sleep -Seconds 1
            if (Teste-Backend) { $pronto = $true; break }
        }
        if ($pronto) {
            Write-Host '      Backend ativo em http://127.0.0.1:8787' -ForegroundColor Green
        } else {
            Write-Host '      ATENCAO: backend nao respondeu apos 15 s.' -ForegroundColor Red
            Write-Host '      O app desktop abre mesmo assim (funciona sem voz).' -ForegroundColor Yellow
        }
    }
}

# ---- 2. App desktop (jarvis-desktop.exe) ----
$exe = Join-Path $root 'desktop\src-tauri\target\release\jarvis-desktop.exe'
if (Get-Process -Name 'jarvis-desktop' -ErrorAction SilentlyContinue) {
    Write-Host '[2/2] App desktop: ja aberto (nao duplicado).' -ForegroundColor Green
} elseif (Test-Path -LiteralPath $exe) {
    Start-Process -FilePath $exe -WorkingDirectory (Split-Path -Parent $exe)
    Write-Host '[2/2] App desktop: aberto agora.' -ForegroundColor Green
} else {
    Write-Host '[2/2] ERRO: jarvis-desktop.exe nao encontrado.' -ForegroundColor Red
    Write-Host '      Caminho esperado: desktop\src-tauri\target\release\jarvis-desktop.exe' -ForegroundColor Red
    Write-Host '      Rode INSTALAR-JARVIS.cmd para compilar o app.' -ForegroundColor Red
    $ok = $false
}

Write-Host ''
if ($ok) { Write-Host 'Jarvis pronto. Esta janela fecha em 5 s.' -ForegroundColor Cyan }
Start-Sleep -Seconds 5

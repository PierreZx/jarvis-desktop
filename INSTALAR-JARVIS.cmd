<# : batch portion (executa a parte PowerShell abaixo)
@echo off
title INSTALAR JARVIS
powershell -NoProfile -ExecutionPolicy Bypass -Command "$t=Get-Content -LiteralPath '%~f0' -Raw; $PSSelf='%~f0'; iex $t"
pause
exit /b
#>

# ================================================================
# INSTALAR-JARVIS.cmd - instalador completo do Jarvis Desktop
# Rode este arquivo uma vez em cada maquina nova, DENTRO da pasta
# do projeto ja clonada do GitHub (repositorio privado PierreZx/jarvis-desktop).
#
# Ele verifica e instala (fontes oficiais, via winget):
#   Git, Python (lancador py), Node.js, Rust/Cargo, Build Tools do
#   Visual Studio (compilador C++), WebView2, FFmpeg, GitHub CLI.
# Depois compila o app desktop (npm install + cargo build --release).
# ================================================================

$ErrorActionPreference = 'Continue'
# Enxerga programas recem-instalados sem precisar reabrir o terminal
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')

function Tem-Comando($nome) { [bool](Get-Command $nome -ErrorAction SilentlyContinue) }

function Tem-Py {
    if (Tem-Comando 'py') {
        try { py -3 -c 'pass' 2>$null; return $LASTEXITCODE -eq 0 } catch { return $false }
    }
    return $false
}

function Tem-Winget { [bool](Get-Command 'winget' -ErrorAction SilentlyContinue) }

function Instalar-Winget($id, $nome, $argumentos) {
    Write-Host "      Instalando $nome via winget (fonte oficial)..." -ForegroundColor Yellow
    if (-not (Tem-Winget)) {
        Write-Host '      ERRO: winget indisponivel nesta maquina.' -ForegroundColor Red
        Write-Host '      Instale manualmente: Microsoft Store > Instalador de Aplicativo.' -ForegroundColor Red
        return $false
    }
    $args = @('install','--id',$id,'--exact','--silent','--accept-package-agreements','--accept-source-agreements')
    if ($argumentos) { $args += @('--override', $argumentos) }
    & winget @args
    if ($LASTEXITCODE -eq 0) {
        Write-Host "      $nome instalado." -ForegroundColor Green
        return $true
    } elseif ($LASTEXITCODE -eq -1978335189) {
        Write-Host "      $nome ja estava instalado." -ForegroundColor Green
        return $true
    } else {
        Write-Host "      FALHA ao instalar $nome (codigo $LASTEXITCODE). Instale manualmente e rode de novo." -ForegroundColor Red
        return $false
    }
}

Write-Host ''
Write-Host '=== INSTALAR JARVIS ===' -ForegroundColor Cyan
Write-Host 'Este instalador verifica as dependencias e compila o app desktop.'
Write-Host 'Ele instala programas APENAS com o seu "s" confirmado.'
Write-Host ''

$plano = @(
    @{ teste = { Tem-Comando 'git' };      id = 'Git.Git';                            nome = 'Git' },
    @{ teste = { Tem-Py };                 id = 'Python.Python.3.12';                 nome = 'Python 3.12 (lancador py)' },
    @{ teste = { Tem-Comando 'node' };     id = 'OpenJS.NodeJS.LTS';                  nome = 'Node.js LTS' },
    @{ teste = { Tem-Comando 'cargo' };    id = 'Rustlang.Rustup';                    nome = 'Rust / Cargo' },
    @{ teste = { ((Test-Path "${env:ProgramFiles(x86)}\Microsoft Visual Studio\2022\BuildTools\VC\Tools\MSVC") -or (Test-Path "${env:ProgramFiles}\Microsoft Visual Studio\2022\BuildTools\VC\Tools\MSVC")) }; id = 'Microsoft.VisualStudio.2022.BuildTools'; nome = 'Build Tools do VS (C++)'; override = '--add Microsoft.VisualStudio.Workload.VCTools --includeRecommended --passive' },
    @{ teste = { Test-Path "${env:ProgramFiles(x86)}\Microsoft\EdgeWebView\Application" }; id = 'Microsoft.EdgeWebView2Runtime'; nome = 'WebView2 Runtime' },
    @{ teste = { (Test-Path 'C:\ffmpeg\bin\ffmpeg.exe') -or (Tem-Comando 'ffmpeg') }; id = 'Gyan.FFmpeg'; nome = 'FFmpeg'; nota = 'obs: voz/config.json aponta para C:\ffmpeg\bin\ffmpeg.exe; ajuste o caminho se precisar' },
    @{ teste = { Tem-Comando 'gh' };       id = 'GitHub.cli';                         nome = 'GitHub CLI (opcional)' }
)

# O Build Tools e pesado (~2-6 GB); so fica no plano quando realmente faltar,
# e pede confirmacao propria abaixo.
$faltando = @()
foreach ($item in $plano) {
    $tem = & $item.teste
    $estado = 'OK'; if (-not $tem) { $estado = 'FALTA'; $faltando += $item }
    Write-Host ("  [{0}] {1}" -f $estado, $item.nome) -ForegroundColor $(if ($tem) { 'Green' } else { 'Yellow' })
    if ($item.nota) { Write-Host ("         {0}" -f $item.nota) -ForegroundColor DarkGray }
}

if (-not $faltando) {
    Write-Host ''
    Write-Host 'Todas as dependencias OK. Indo direto para a compilacao.' -ForegroundColor Green
} else {
    Write-Host ''
    Write-Host 'Itens que faltam, com tamanho aproximado de download:'
    foreach ($item in $faltando) {
        Write-Host ("  - {0}" -f $item.nome) -ForegroundColor Yellow
    }
    Write-Host '  (Rust ~250 MB, Build Tools ~2-6 GB, demais <300 MB cada)'
    $resp = Read-Host 'Instalar os itens que faltam agora? (s/N)'
    if ($resp -notmatch '^[sS]') {
        Write-Host 'Instalacao cancelada. Nada foi instalado.' -ForegroundColor Red
        exit 1
    }
    foreach ($item in $faltando) {
        $dummy = Instalar-Winget $item.id $item.nome $item.override
        if (-not $dummy) { Write-Host "Prosseguindo apesar da falha em $($item.nome)." -ForegroundColor Yellow }
    }
}

# Refresca o PATH desta sessao para enxergar recem-instalados
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')

# ---- Compilacao do app desktop ----
$self = if ($PSSelf) { $PSSelf } else { $PSCommandPath }
$root = Split-Path -Parent $self
$desktop = Join-Path $root 'desktop'
Write-Host ''
Write-Host '=== Compilando o app desktop ===' -ForegroundColor Cyan

if (-not (Tem-Comando 'npm')) {
    Write-Host 'ERRO: npm nao disponivel (instale o Node.js e rode de novo).' -ForegroundColor Red
    exit 1
}
Write-Host '[1/2] npm install (pode levar alguns minutos)...'
& cmd /c "cd /d `"$desktop`" && npm install"
if ($LASTEXITCODE -ne 0) { Write-Host 'FALHA no npm install.' -ForegroundColor Red; exit 1 }

if (-not (Tem-Comando 'cargo')) {
    Write-Host 'ERRO: cargo nao disponivel (instale Rust + Build Tools e rode de novo).' -ForegroundColor Red
    exit 1
}
Write-Host '[2/2] cargo build --release (5-10 min na primeira vez)...'
Push-Location (Join-Path $desktop 'src-tauri')
& cargo build --release
$buildOk = ($LASTEXITCODE -eq 0)
Pop-Location
if (-not $buildOk) { Write-Host 'FALHA no cargo build.' -ForegroundColor Red; exit 1 }

$exe = Join-Path $root 'desktop\src-tauri\target\release\jarvis-desktop.exe'
if (Test-Path -LiteralPath $exe) {
    Write-Host ''
    Write-Host 'INSTALACAO CONCLUIDA.' -ForegroundColor Green
    Write-Host 'Para usar o Jarvis todos os dias, rode INICIAR-JARVIS.cmd'
} else {
    Write-Host ''
    Write-Host 'Compilou, mas o executavel nao foi encontrado em:' -ForegroundColor Red
    Write-Host "  $exe" -ForegroundColor Red
}

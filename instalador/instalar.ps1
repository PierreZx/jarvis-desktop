# instalar.ps1 - instalacao completa e automatica do Jarvis Desktop
# Chamado por INSTALAR-JARVIS.cmd (janela de console) ou por INSTALAR-JARVIS.exe (janela grafica).
# Nao faz nenhuma pergunta: instala tudo que falta (winget silencioso) e compila o app.
#
# Saida: linhas comuns + marcadores "##PROGRESSO n total texto" e "##FIM ok|erro texto"
# (a janela grafica le esses marcadores; o console apenas ignora os "#").

param(
    [switch]$Gui,
    [switch]$Elevado,
    [switch]$SemIniciar
)

$ErrorActionPreference = 'Continue'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
$Total = 11
$script:Erros = @()
$script:LogPath = $null

function Escrever($texto) {
    Write-Output $texto
    if ($script:LogPath) {
        try { Add-Content -LiteralPath $script:LogPath -Value $texto -Encoding UTF8 } catch {}
    }
}
function Log($texto) {
    if ($Gui) { Escrever $texto } else { Write-Host ("    " + $texto) }
}
function Etapa($n, $texto) {
    if ($Gui) { Escrever ("##PROGRESSO {0} {1} {2}" -f $n, $Total, $texto) }
    else { Write-Host ("`n=== [{0}/{1}] {2}" -f $n, $Total, $texto) -ForegroundColor Cyan }
    if ($script:LogPath) { try { Add-Content -LiteralPath $script:LogPath -Value ("=== [{0}/{1}] {2}" -f $n, $Total, $texto) -Encoding UTF8 } catch {} }
}
function Aviso($texto) {
    if ($Gui) { Escrever ("AVISO: " + $texto) } else { Write-Host ("    AVISO: " + $texto) -ForegroundColor Yellow }
    $script:Erros += $texto
}

function Atualizar-Path {
    $partes = @()
    $partes += [Environment]::GetEnvironmentVariable('Path', 'Machine')
    $partes += [Environment]::GetEnvironmentVariable('Path', 'User')
    $partes += (Join-Path $env:APPDATA 'npm')
    $partes += (Join-Path $env:USERPROFILE '.cargo\bin')
    $partes += 'C:\ffmpeg\bin'
    $novo = ($partes | Where-Object { $_ -and ($_ -notmatch '^\s*$') }) -join ';'
    $env:Path = $novo
}
function Tem-Comando($nome) { [bool](Get-Command $nome -ErrorAction SilentlyContinue) }
function Tem-Py {
    if (Tem-Comando 'py') {
        try { & py -3 -c 'pass' 2>$null; return ($LASTEXITCODE -eq 0) } catch { return $false }
    }
    return $false
}
function Teste-Admin {
    $id = [Security.Principal.WindowsIdentity]::GetCurrent()
    $p = New-Object Security.Principal.WindowsPrincipal($id)
    return $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}
function Instalar-Winget($id, $nome, $override) {
    if (-not (Tem-Comando 'winget')) {
        Aviso "winget indisponivel: instale Manualmente o 'Instalador de Aplicativo' da Microsoft Store."
        return $false
    }
    Log ("Instalando {0} via winget (silencioso)..." -f $nome)
    $argumentos = @('install', '--id', $id, '--exact', '--silent', '--disable-interactivity',
                    '--accept-package-agreements', '--accept-source-agreements')
    if ($override) { $argumentos += @('--override', $override) }
    & winget @argumentos 2>&1 | Out-Null
    $codigo = $LASTEXITCODE
    if ($codigo -eq 0 -or $codigo -eq -1978335189) {
        Log ("{0}: ok" -f $nome)
        return $true
    }
    Aviso ("winget falhou em {0} (codigo {1}); siga tentando." -f $nome, $codigo)
    return $false
}

Atualizar-Path

# ---------------------------------------------------------------- elevacao
if ((-not (Teste-Admin)) -and (-not $Elevado)) {
    if (-not $Gui) {
        Write-Host 'Pedindo privilegio de administrador (confirme o UAC)...' -ForegroundColor Yellow
        $a = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $PSCommandPath + '"'), '-Elevado')
        if ($SemIniciar) { $a += '-SemIniciar' }
        try {
            Start-Process -FilePath 'powershell.exe' -ArgumentList $a -Verb RunAs | Out-Null
            exit 0
        } catch {
            Write-Host 'Nao foi possivel elevar; seguindo sem administrador (pode falhar).' -ForegroundColor Yellow
        }
    }
}

# ---------------------------------------------------------------- 1/11 projeto
Etapa 1 'Localizando o projeto Jarvis'
$raiz = Split-Path -Parent $PSScriptRoot
$marcador = Join-Path $raiz 'desktop\src-tauri\tauri.conf.json'
if (-not (Test-Path -LiteralPath $marcador)) {
    # Instalador avulso (sem o projeto junto): baixa o repositorio
    $destino = Join-Path $env:USERPROFILE 'Jarvis'
    Log ("Projeto nao esta junto ao instalador; usando {0}" -f $destino)
    $marcador2 = Join-Path $destino 'desktop\src-tauri\tauri.conf.json'
    if (-not (Test-Path -LiteralPath $marcador2)) {
        if (-not (Tem-Comando 'git')) {
            Log 'Git ausente: instalando para poder baixar o projeto...'
            $null = Instalar-Winget 'Git.Git' 'Git'
            Atualizar-Path
        }
        if (-not (Tem-Comando 'git')) {
            Escrever '##FIM erro Nao foi possivel obter o Git para baixar o projeto.'
            exit 2
        }
        Log 'Baixando o projeto do GitHub (PierreZx/jarvis-desktop)...'
        & git clone --quiet https://github.com/PierreZx/jarvis-desktop.git $destino 2>&1 | Out-Null
        if (-not (Test-Path -LiteralPath $marcador2)) {
            Escrever 'O repositorio e privado e o git nao tem acesso nesta maquina.'
            Escrever 'Autorize com: gh auth login --web  (ou copie a pasta do Jarvis para ' + $destino + ')'
            Escrever '##FIM erro Repositorio privado: autorize com gh auth login e rode de novo.'
            exit 2
        }
    }
    $raiz = $destino
}
Set-Location -LiteralPath $raiz
$script:LogPath = Join-Path $raiz 'instalar.log'
Log ("Projeto em {0}" -f $raiz)

# ---------------------------------------------------------------- 2/11 dependencias
Etapa 2 'Verificando dependencias (Git, Python, Node, Rust, Build Tools, WebView2, FFmpeg, OpenCode)'
$plano = @(
    @{ nome = 'Git';                id = 'Git.Git';                                teste = { Tem-Comando 'git' } },
    @{ nome = 'Python 3.13';        id = 'Python.Python.3.13';                     teste = { Tem-Py } },
    @{ nome = 'Node.js LTS';        id = 'OpenJS.NodeJS.LTS';                      teste = { Tem-Comando 'node' } },
    @{ nome = 'Rust / Cargo';       id = 'Rustlang.Rustup';                        teste = { Tem-Comando 'cargo' } },
    @{ nome = 'Build Tools do VS (C++)'; id = 'Microsoft.VisualStudio.2022.BuildTools';
       teste = { ((Test-Path "${env:ProgramFiles(x86)}\Microsoft Visual Studio\2022\BuildTools\VC\Tools\MSVC") -or (Test-Path "${env:ProgramFiles}\Microsoft Visual Studio\2022\BuildTools\VC\Tools\MSVC")) };
       override = '--add Microsoft.VisualStudio.Workload.VCTools --includeRecommended --passive --wait' },
    @{ nome = 'WebView2 Runtime';   id = 'Microsoft.EdgeWebView2Runtime';           teste = { Test-Path "${env:ProgramFiles(x86)}\Microsoft\EdgeWebView\Application" } },
    @{ nome = 'FFmpeg';             id = 'Gyan.FFmpeg';                             teste = { (Test-Path 'C:\ffmpeg\bin\ffmpeg.exe') -or (Tem-Comando 'ffmpeg') } },
    @{ nome = 'GitHub CLI';         id = 'GitHub.cli';                              teste = { Tem-Comando 'gh' } }
)
$faltando = @()
foreach ($item in $plano) {
    $tem = $false
    try { $tem = [bool](& $item.teste) } catch { $tem = $false }
    $estado = 'OK'; if (-not $tem) { $estado = 'FALTANDO'; $faltando += $item }
    Log ("[{0}] {1}" -f $estado, $item.nome)
}

# ---------------------------------------------------------------- 3/11 instalar faltantes
Etapa 3 'Instalando o que falta via winget (pode levar bastante tempo na primeira vez)'
if ($faltando.Count -eq 0) {
    Log 'Nada a instalar: todas as dependencias ja estao presentes.'
} else {
    foreach ($item in $faltando) {
        # O Build Tools e enorme (2-6 GB) e o seu proprio instalador demora;
        # ele recebe --wait para o winget so voltar quando terminar.
        $ov = $item.override
        if ($ov) {
            if ($ov -notmatch '--wait') { $ov = $ov + ' --wait' }
        }
        $null = Instalar-Winget $item.id $item.nome $ov
        Atualizar-Path
    }
}
Atualizar-Path

# ---------------------------------------------------------------- 4/11 OpenCode CLI
Etapa 4 'Instalando o OpenCode CLI (@opencode/cli)'
$opencodeOk = (Tem-Comando 'opencode') -or (Test-Path (Join-Path $env:APPDATA 'npm\opencode.cmd'))
if ($opencodeOk) {
    Log 'OpenCode CLI ja instalado.'
} elseif (Tem-Comando 'npm') {
    Log 'Instalando @opencode/cli globalmente via npm...'
    & cmd /c "npm install -g @opencode/cli --no-audit --no-fund" 2>&1 | Out-Null
    Atualizar-Path
    if ((Tem-Comando 'opencode') -or (Test-Path (Join-Path $env:APPDATA 'npm\opencode.cmd'))) {
        Log 'OpenCode CLI instalado.'
    } else {
        Aviso 'fala ao instalar @opencode/cli (npm). O Jarvis roda mesmo assim.'
    }
} else {
    Aviso 'npm indisponivel: OpenCode CLI nao instalado.'
}

# ---------------------------------------------------------------- 5/11 Python da voz
Etapa 5 'Preparando o ambiente Python da voz (voz\.venv)'
$voz = Join-Path $raiz 'voz'
$pyVoz = Join-Path $voz '.venv\Scripts\python.exe'
$req = Join-Path $voz 'requirements.txt'
if (Test-Path -LiteralPath $pyVoz) {
    Log 'Ambiente .venv ja existe.'
} else {
    if (Tem-Py) { & py -3 -m venv (Join-Path $voz '.venv') } 
    elseif (Tem-Comando 'python') { & python -m venv (Join-Path $voz '.venv') } 
    else { Aviso 'Python nao encontrado: a voz nao vai funcionar.' }
}
if (Test-Path -LiteralPath $pyVoz) {
    if (Test-Path -LiteralPath $req) {
        Log 'Instalando bibliotecas da voz (aiohttp, edge-tts, faster-whisper...)...'
        & $pyVoz -m pip install --quiet --disable-pip-version-check --no-input -r $req 2>&1 | Out-Null
        if ($LASTEXITCODE -ne 0) { Aviso 'pip falhou em alguma biblioteca da voz.' }
        else { Log 'Bibliotecas da voz instaladas.' }
    } else { Aviso 'voz\requirements.txt ausente.' }
}

# ---------------------------------------------------------------- 6/11 .opencode
Etapa 6 'Instalando dependencias do .opencode (tools e plugin)'
$oc = Join-Path $raiz '.opencode'
if (Tem-Comando 'npm') {
    $lock = Join-Path $oc 'package-lock.json'
    if (Test-Path -LiteralPath $lock) {
        & cmd /c ('cd /d "' + $oc + '" && npm ci --no-audit --no-fund') 2>&1 | Out-Null
    } else {
        & cmd /c ('cd /d "' + $oc + '" && npm install --no-audit --no-fund') 2>&1 | Out-Null
    }
    if (Test-Path -LiteralPath (Join-Path $oc 'node_modules')) { Log '.opencode pronto.' }
    else { Aviso 'npm install no .opencode falhou.' }
} else { Aviso 'npm indisponivel: .opencode nao instalado.' }

# ---------------------------------------------------------------- 7/11 desktop npm
Etapa 7 'Instalando dependencias do app desktop (npm install)'
$desktop = Join-Path $raiz 'desktop'
if (Tem-Comando 'npm') {
    & cmd /c ('cd /d "' + $desktop + '" && npm install --no-audit --no-fund') 2>&1 | Out-Null
    Log ('npm install desktop: ' + $(if ($LASTEXITCODE -eq 0) { 'ok' } else { 'falhou' }))
} else { Aviso 'npm indisponivel: desktop nao compilado.' }

# ---------------------------------------------------------------- 8/11 cargo build
Etapa 8 'Compilando o app desktop (cargo build --release) - pode levar 5 a 15 min'
$exe = Join-Path $raiz 'desktop\src-tauri\target\release\jarvis-desktop.exe'
if (-not (Tem-Comando 'cargo')) {
    Aviso 'cargo nao encontrado: o app desktop nao foi compilado.'
} else {
    Push-Location (Join-Path $desktop 'src-tauri')
    & cargo build --release 2>&1 | Out-Null
    $cargoOk = ($LASTEXITCODE -eq 0)
    Pop-Location
    if ($cargoOk -and (Test-Path -LiteralPath $exe)) { Log 'jarvis-desktop.exe compilado.' }
    elseif ($cargoOk) { Aviso 'compilou, mas jarvis-desktop.exe nao foi encontrado no caminho esperado.' }
    else { Aviso 'cargo build falhou (veja instalar.log / rode de novo).' }
}

# ---------------------------------------------------------------- 9/11 ffmpeg no config
Etapa 9 'Ajustando o caminho do FFmpeg no voz\config.json'
$ff = $null
$cand = @('C:\ffmpeg\bin\ffmpeg.exe')
$c = Get-Command ffmpeg -ErrorAction SilentlyContinue
if ($c) { $cand += $c.Source }
$wp = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages'
if (Test-Path -LiteralPath $wp) {
    Get-ChildItem -LiteralPath $wp -Directory -Filter 'Gyan.FFmpeg*' -ErrorAction SilentlyContinue | ForEach-Object {
        Get-ChildItem -LiteralPath $_.FullName -Recurse -Filter 'ffmpeg.exe' -ErrorAction SilentlyContinue | ForEach-Object { $cand += $_.FullName }
    }
}
foreach ($x in $cand) { if ($x -and (Test-Path -LiteralPath $x)) { $ff = $x; break } }
$cfg = Join-Path $voz 'config.json'
if ($ff -and (Test-Path -LiteralPath $cfg)) {
    try {
        $j = Get-Content -LiteralPath $cfg -Raw -Encoding UTF8 | ConvertFrom-Json
        $j.ffmpeg = $ff
        $txt = $j | ConvertTo-Json -Depth 6
        [IO.File]::WriteAllText($cfg, $txt, (New-Object System.Text.UTF8Encoding $false))
        Log ("FFmpeg: {0}" -f $ff)
    } catch { Aviso 'nao consegui gravar o caminho do FFmpeg no config.json.' }
} elseif (-not $ff) { Aviso 'FFmpeg nao encontrado.' }

# ---------------------------------------------------------------- 10/11 atalhos
Etapa 10 'Criando atalhos (Area de Trabalho e iniciar com o Windows)'
$lnkOk = $false
try {
    $inciar = Join-Path $raiz 'INICIAR-JARVIS.cmd'
    $icone = Join-Path $raiz 'desktop\src-tauri\icons\icon.ico'
    $sh = New-Object -ComObject WScript.Shell
    $alvos = @()
    $alvos += (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Jarvis.lnk')
    $alvos += (Join-Path ([Environment]::GetFolderPath('Startup')) 'Jarvis.lnk')
    foreach ($alvo in $alvos) {
        $atalho = $sh.CreateShortcut($alvo)
        $atalho.TargetPath = $inciar
        $atalho.WorkingDirectory = $raiz
        $atalho.WindowStyle = 7
        $atalho.Description = 'Jarvis - assistente pessoal'
        if (Test-Path -LiteralPath $icone) { $atalho.IconLocation = $icone }
        $atalho.Save()
    }
    $lnkOk = $true
    Log 'Atalhos criados: Area de Trabalho + pasta Iniciar (abre sozinho no logon).'
} catch { Aviso 'nao consegui criar os atalhos.' }

# ---------------------------------------------------------------- 11/11 fim
Etapa 11 'Finalizando'
$faltaLogin = $false
$auth = Join-Path $env:USERPROFILE '.local\share\opencode\auth.json'
if (-not (Test-Path -LiteralPath $auth)) { $faltaLogin = $true }

Log ''
Log '------------------------------------------------------------'
if ((Test-Path -LiteralPath $exe)) { Log 'INSTALACAO CONCLUIDA.' } else { Log 'INSTALACAO TERMINOU COM PENDENCIAS (veja os avisos).' }
Log ('Jarvis: ' + $raiz)
if ($script:Erros.Count -gt 0) { Log ('Avisos: ' + $script:Erros.Count) }
Log '------------------------------------------------------------'

if ($faltaLogin) {
    Log 'Unica coisa que precisa de voce: entrar no OpenCode (login do provedor).'
    Log 'Rode uma vez:  opencode auth login    (abre o navegador).'
} else {
    Log 'Login do OpenCode ja configurado nesta maquina.'
}

if ((-not $SemIniciar) -and (Test-Path -LiteralPath $exe)) {
    Log 'Abrindo o Jarvis...'
    try { Start-Process -FilePath (Join-Path $raiz 'INICIAR-JARVIS.cmd') -WorkingDirectory $raiz | Out-Null } catch {}
}

if ($script:Erros.Count -gt 0) { Escrever ('##FIM ok Instalacao terminou com ' + $script:Erros.Count + ' aviso(s).') }
else { Escrever '##FIM ok Instalacao concluida.' }
exit 0

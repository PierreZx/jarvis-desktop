param([switch]$Test)

$ErrorActionPreference = 'Stop'

function Get-CpuTemp {
    try {
        $z = Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction Stop
        $vals = @($z | ForEach-Object { [math]::Round(($_.CurrentTemperature / 10) - 273.15, 1) } |
            Where-Object { $_ -gt 1 -and $_ -lt 110 })
        if ($vals.Count) { return [double](($vals | Measure-Object -Maximum).Maximum) }
    } catch { }
    return $null
}

function Get-GpuTemp {
    try {
        $out = & nvidia-smi --query-gpu=temperature.gpu --format=csv,noheader 2>$null
        if ($LASTEXITCODE -eq 0 -and $out) {
            $t = 0
            if ([int]::TryParse(([string]($out | Select-Object -First 1)).Trim(), [ref]$t) -and $t -ge 0 -and $t -lt 120) {
                return $t
            }
        }
    } catch { }
    return $null
}

function Get-CpuName {
    try {
        $n = (Get-CimInstance Win32_Processor | Select-Object -First 1).Name
        return ($n -replace '\(R\)|\(TM\)| CPU| @ .*', '').Trim()
    } catch { return 'CPU' }
}

function Get-GpuName {
    try {
        $g = Get-CimInstance Win32_VideoController |
            Where-Object { $_.Name -match 'NVIDIA|AMD|Radeon' } |
            Select-Object -First 1
        if ($g) { return $g.Name -replace 'NVIDIA ', '' }
    } catch { }
    return 'GPU'
}

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)

if ($Test) {
    "admin=$isAdmin"
    "cpu=$((Get-CpuTemp))"
    "gpu=$((Get-GpuTemp))"
    "cpuName=$(Get-CpuName)"
    "gpuName=$(Get-GpuName)"
    exit
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$deg  = [char]0x00B0   # grau
$dot  = [char]0x00B7   # ponto medio
$dash = [char]0x2014   # travessao (para "sem leitura")

$cores = @{
    bg     = [System.Drawing.Color]::FromArgb(13, 17, 23)
    card   = [System.Drawing.Color]::FromArgb(22, 27, 34)
    text   = [System.Drawing.Color]::FromArgb(230, 237, 243)
    muted  = [System.Drawing.Color]::FromArgb(120, 133, 148)
    cool   = [System.Drawing.Color]::FromArgb(0, 229, 255)
    warm   = [System.Drawing.Color]::FromArgb(255, 184, 0)
    hot    = [System.Drawing.Color]::FromArgb(255, 72, 96)
}

function Temp-Brush([double]$v) {
    if ($v -ge 78) { return $cores.hot }
    if ($v -ge 60) { return $cores.warm }
    return $cores.cool
}

$form = New-Object System.Windows.Forms.Form
$form.Text = 'Monitor de Temperatura'
$form.FormBorderStyle = 'None'
$form.StartPosition = 'Manual'
$form.ClientSize = New-Object System.Drawing.Size(300, 176)
$form.BackColor = $cores.bg
$form.TopMost = $true
$form.ShowInTaskbar = $true
$form.Font = New-Object System.Drawing.Font('Segoe UI', 9)

$wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$form.Left = $wa.Right - $form.Width - 18
$form.Top = $wa.Bottom - $form.Height - 18

$dragX = 0; $dragY = 0
$form.Add_MouseDown({ param($s, $e) if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) { $script:dragX = $e.X; $script:dragY = $e.Y } })
$form.Add_MouseMove({
    param($s, $e)
    if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
        $form.Left += $e.X - $script:dragX
        $form.Top += $e.Y - $script:dragY
    }
})

$btnClose = New-Object System.Windows.Forms.Label
$btnClose.Text = [char]0x00D7
$btnClose.Font = New-Object System.Drawing.Font('Segoe UI', 13, [System.Drawing.FontStyle]::Bold)
$btnClose.ForeColor = $cores.muted
$btnClose.BackColor = $cores.bg
$btnClose.AutoSize = $false
$btnClose.TextAlign = 'MiddleCenter'
$btnClose.Size = New-Object System.Drawing.Size(26, 26)
$btnClose.Location = New-Object System.Drawing.Point(270, 4)
$btnClose.Cursor = [System.Windows.Forms.Cursors]::Hand
$btnClose.Add_MouseEnter({ $btnClose.ForeColor = $cores.hot })
$btnClose.Add_MouseLeave({ $btnClose.ForeColor = $cores.muted })
$btnClose.Add_Click({ $form.Close() })
$form.Controls.Add($btnClose)

$lblTitle = New-Object System.Windows.Forms.Label
$lblTitle.Text = 'TEMPERATURAS'
$lblTitle.ForeColor = $cores.muted
$lblTitle.Font = New-Object System.Drawing.Font('Segoe UI', 8, [System.Drawing.FontStyle]::Bold)
$lblTitle.AutoSize = $true
$lblTitle.Location = New-Object System.Drawing.Point(22, 10)
$form.Controls.Add($lblTitle)

$cardCpu = New-Object System.Windows.Forms.Panel
$cardCpu.BackColor = $cores.card
$cardCpu.Size = New-Object System.Drawing.Size(124, 78)
$cardCpu.Location = New-Object System.Drawing.Point(18, 32)
$form.Controls.Add($cardCpu)

$cardGpu = New-Object System.Windows.Forms.Panel
$cardGpu.BackColor = $cores.card
$cardGpu.Size = New-Object System.Drawing.Size(124, 78)
$cardGpu.Location = New-Object System.Drawing.Point(158, 32)
$form.Controls.Add($cardGpu)

function New-CardLabel($parent, $text, $font, $color, $x, $y, $w, $h) {
    $l = New-Object System.Windows.Forms.Label
    $l.Text = $text
    $l.Font = $font
    $l.ForeColor = $color
    $l.BackColor = [System.Drawing.Color]::Transparent
    $l.AutoSize = $false
    $l.TextAlign = 'MiddleCenter'
    $l.Size = New-Object System.Drawing.Size($w, $h)
    $l.Location = New-Object System.Drawing.Point($x, $y)
    $parent.Controls.Add($l)
    return $l
}

$fCaption = New-Object System.Drawing.Font('Segoe UI', 9, [System.Drawing.FontStyle]::Bold)
$fValue = New-Object System.Drawing.Font('Segoe UI', 20, [System.Drawing.FontStyle]::Bold)

$null = New-CardLabel $cardCpu 'CPU' $fCaption $cores.muted 0 6 124 18
$lblCpu = New-CardLabel $cardCpu ([string]$dash) $fValue $cores.muted 0 24 124 44
$null = New-CardLabel $cardGpu 'GPU' $fCaption $cores.muted 0 6 124 18
$lblGpu = New-CardLabel $cardGpu ([string]$dash) $fValue $cores.muted 0 24 124 44

$lblFoot = New-Object System.Windows.Forms.Label
$lblFoot.ForeColor = $cores.muted
$lblFoot.Font = New-Object System.Drawing.Font('Segoe UI', 7.5)
$lblFoot.AutoSize = $false
$lblFoot.TextAlign = 'MiddleCenter'
$lblFoot.Size = New-Object System.Drawing.Size(268, 44)
$lblFoot.Location = New-Object System.Drawing.Point(16, 118)
$form.Controls.Add($lblFoot)

$cpuName = Get-CpuName
$gpuName = Get-GpuName

$footLine1 = "$cpuName $dot $gpuName"
if ($footLine1.Length -gt 40) { $footLine1 = $footLine1.Substring(0, 39) + [char]0x2026 }

function Update-Temps {
    $cpu = Get-CpuTemp
    $gpu = Get-GpuTemp

    if ($null -ne $cpu) {
        $lblCpu.Text = ('{0:0.#}{1}' -f $cpu, $deg)
        $lblCpu.ForeColor = Temp-Brush $cpu
    } else {
        $lblCpu.Text = [string]$dash
        $lblCpu.ForeColor = $cores.muted
    }

    if ($null -ne $gpu) {
        $lblGpu.Text = ('{0:0}{1}' -f $gpu, $deg)
        $lblGpu.ForeColor = Temp-Brush $gpu
    } else {
        $lblGpu.Text = [string]$dash
        $lblGpu.ForeColor = $cores.muted
    }

    $footLine2 = ''
    if ($null -eq $cpu) {
        if ($isAdmin) { $footLine2 = 'CPU: sensor ACPI nao respondeu' }
        else { $footLine2 = 'CPU: execute o instalador (admin)' }
    }
    if ($footLine2) { $lblFoot.Text = "$footLine1$([Environment]::NewLine)$footLine2" }
    else { $lblFoot.Text = $footLine1 }
}

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 2000
$timer.Add_Tick({ Update-Temps })
$timer.Start()

Update-Temps
$form.ShowDialog() | Out-Null
$timer.Stop()
$form.Dispose()

param(
    [Parameter(Mandatory=$true)][string]$Jsx,
    [int]$Espera = 1500
)

$ErrorActionPreference = "Stop"

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class DropMsg {
    [DllImport("user32.dll", SetLastError=true)]
    public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern IntPtr GlobalAlloc(uint uFlags, UIntPtr dwBytes);
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern IntPtr GlobalLock(IntPtr hMem);
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern bool GlobalUnlock(IntPtr hMem);
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern IntPtr GlobalFree(IntPtr hMem);
}
"@

$Jsx = (Resolve-Path -LiteralPath $Jsx).Path

$proc = Get-Process -Name Photoshop -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $proc) { throw "Photoshop nao encontrado com janela principal." }
$hwnd = $proc.MainWindowHandle

# Monta estrutura DROPFILES + lista de arquivos UTF-16
$header = New-Object byte[] 20
[BitConverter]::GetBytes([int]20).CopyTo($header, 0)      # pFiles
[BitConverter]::GetBytes([int]0).CopyTo($header, 4)       # pt.x
[BitConverter]::GetBytes([int]0).CopyTo($header, 8)       # pt.y
[BitConverter]::GetBytes([int]0).CopyTo($header, 12)      # fNC
[BitConverter]::GetBytes([int]1).CopyTo($header, 16)      # fWide = TRUE

$pathBytes = [System.Text.Encoding]::Unicode.GetBytes($Jsx)
$tail = New-Object byte[] 4
$payload = New-Object byte[] ($header.Length + $pathBytes.Length + $tail.Length)
$header.CopyTo($payload, 0)
$pathBytes.CopyTo($payload, $header.Length)
# tail ja zerado: dois terminadores nulos

$hGlobal = [DropMsg]::GlobalAlloc(0x0042, [UIntPtr]::new([UInt64]$payload.Length))
if ($hGlobal -eq [IntPtr]::Zero) { throw "GlobalAlloc falhou." }
$ptr = [DropMsg]::GlobalLock($hGlobal)
[System.Runtime.InteropServices.Marshal]::Copy($payload, 0, $ptr, $payload.Length)
[DropMsg]::GlobalUnlock($hGlobal) | Out-Null

$ok = [DropMsg]::PostMessage($hwnd, 0x0233, [IntPtr]::Zero, $hGlobal)
if (-not $ok) { throw "PostMessage falhou: $([System.Runtime.InteropServices.Marshal]::GetLastWin32Error())" }

Start-Sleep -Milliseconds $Espera
# Nao liberar memoria imediatamente: Photoshop le de forma assincrona.
Start-Sleep -Milliseconds 2500
[DropMsg]::GlobalFree($hGlobal) | Out-Null
Write-Output "DROP ENVIADO: $Jsx -> hwnd $hwnd"

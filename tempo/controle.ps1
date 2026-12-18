param(
    [string]$Acao = "click",        # click, doubleclick, rightclick, move, key, type, drag
    [int]$X = 0,
    [int]$Y = 0,
    [int]$X2 = 0,
    [int]$Y2 = 0,
    [string]$Tecla = "",
    [int]$Pausa = 150               # pausa apos a acao (ms)
)

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WinInput {
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, int dwExtra);
    [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, int dwExtra);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
}
"@

function Clicar {
    param([int]$x, [int]$y)
    [WinInput]::SetCursorPos($x, $y) | Out-Null
    Start-Sleep -Milliseconds 80
    [WinInput]::mouse_event(0x02, 0, 0, 0, 0)   # left down
    Start-Sleep -Milliseconds 50
    [WinInput]::mouse_event(0x04, 0, 0, 0, 0)   # left up
    Start-Sleep -Milliseconds 60
}

switch ($Acao) {
    "click"      { Clicar $X $Y }
    "doubleclick"{ Clicar $X $Y; Clicar $X $Y }
    "rightclick" {
        [WinInput]::SetCursorPos($X, $Y) | Out-Null
        Start-Sleep -Milliseconds 80
        [WinInput]::mouse_event(0x08, 0, 0, 0, 0); Start-Sleep -Milliseconds 50
        [WinInput]::mouse_event(0x10, 0, 0, 0, 0)
    }
    "move"       { [WinInput]::SetCursorPos($X, $Y) | Out-Null }
    "drag"       {
        [WinInput]::SetCursorPos($X, $Y) | Out-Null
        Start-Sleep -Milliseconds 120
        [WinInput]::mouse_event(0x02, 0, 0, 0, 0)
        Start-Sleep -Milliseconds 120
        [WinInput]::SetCursorPos($X2, $Y2) | Out-Null
        Start-Sleep -Milliseconds 120
        [WinInput]::mouse_event(0x04, 0, 0, 0, 0)
    }
    "key"        {
        # aceita sequencias simples: "CTRL+i", "ENTER", "ESC", "CTRL+SHIFT+n"
        $mods = @()
        $base = $Tecla.ToUpper()
        foreach ($m in @("CTRL","SHIFT","ALT")) {
            if ($base -like "*$m*") { $mods += $m; $base = $base -replace "$m\+?","" }
        }
        $vkMap = @{
            "ENTER"=0x0D; "ESC"=0x1B; "TAB"=0x09; "SPACE"=0x20; "BACKSPACE"=0x08;
            "UP"=0x26; "DOWN"=0x28; "LEFT"=0x25; "RIGHT"=0x27;
            "DELETE"=0x2E; "HOME"=0x24; "END"=0x23
        }
        $vk = if ($vkMap.ContainsKey($base)) { $vkMap[$base] } else { [byte][char]$base }
        $flags = 0x0008   # KEYEVENTF_EXTENDEDKEY? usar 0 apenas
        $flagDown = 0x0000; $flagUp = 0x0002
        foreach ($m in $mods) {
            $mvk = switch ($m) { "CTRL" {0x11} "SHIFT" {0x10} "ALT" {0x12} }
            [WinInput]::keybd_event($mvk, 0, 0, 0)
        }
        [WinInput]::keybd_event([byte]$vk, 0, 0, 0)
        Start-Sleep -Milliseconds 60
        [WinInput]::keybd_event([byte]$vk, 0, $flagUp, 0)
        foreach ($m in $mods) {
            $mvk = switch ($m) { "CTRL" {0x11} "SHIFT" {0x10} "ALT" {0x12} }
            [WinInput]::keybd_event($mvk, 0, $flagUp, 0)
        }
    }
    "type"       {
        # digita texto caractere por caractere via SendKeys (teclas simples)
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.SendKeys]::SendWait($Tecla)
    }
}

Start-Sleep -Milliseconds $Pausa
Write-Output "OK $Acao $X $Y $Tecla"

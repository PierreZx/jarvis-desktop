# Teste de fumaça: WM_CLOSE direto nas janelas do Jarvis + verificação de visibilidade.
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public class SmokeX {
  public delegate bool EnumWindowsProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr p);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowTextW(IntPtr h, [MarshalAs(UnmanagedType.LPWStr)] StringBuilder t, int n);
  [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr h, uint msg, IntPtr w, IntPtr l);
}
'@
$WM_CLOSE = [uint32]0x0010
$proc = Get-Process jarvis-desktop -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $proc) { Write-Output "SEM PROCESSO"; exit 1 }
$alvo = [uint32]$proc.Id

function Janelas {
  $lista = New-Object System.Collections.ArrayList
  $cb = [SmokeX+EnumWindowsProc]{
    param($h, $nada)
    $pid2 = [uint32]0
    [void][SmokeX]::GetWindowThreadProcessId($h, [ref]$pid2)
    if ($pid2 -eq $alvo) {
      $sb = New-Object System.Text.StringBuilder 256
      [void][SmokeX]::GetWindowTextW($h, $sb, 256)
      [void]$lista.Add([pscustomobject]@{ H = $h; Vis = [SmokeX]::IsWindowVisible($h); Tit = $sb.ToString() })
    }
    return $true
  }
  [void][SmokeX]::EnumWindows($cb, [IntPtr]::Zero)
  return $lista
}

$antes = Janelas
Write-Output ("ANTES: " + (($antes | ForEach-Object { "$($_.H)[$($_.Tit)]vis=$($_.Vis)" }) -join " "))
foreach ($j in ($antes | Where-Object { $_.Vis })) {
  [void][SmokeX]::PostMessageW($j.H, $WM_CLOSE, [IntPtr]::Zero, [IntPtr]::Zero)
  Start-Sleep -Milliseconds 900
}
Start-Sleep -Seconds 2
$depois = Janelas
Write-Output ("DEPOIS: " + (($depois | ForEach-Object { "$($_.H)[$($_.Tit)]vis=$($_.Vis)" }) -join " "))
$visiveis = ($depois | Where-Object { $_.Vis }).Count
$proc.Refresh()
Write-Output "janelas visiveis restantes: $visiveis | HasExited=$($proc.HasExited)"
exit 0

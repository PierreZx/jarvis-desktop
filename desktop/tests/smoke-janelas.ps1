param([int]$ProcId)
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public class WEnumX {
  public delegate bool EnumWindowsProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr p);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowTextW(IntPtr h, [MarshalAs(UnmanagedType.LPWStr)] StringBuilder t, int n);
}
'@
$lista = New-Object System.Collections.ArrayList
$alvo = [uint32]$ProcId
$cb = [WEnumX+EnumWindowsProc]{
  param($h, $naoUsado)
  $pid2 = [uint32]0
  [void][WEnumX]::GetWindowThreadProcessId($h, [ref]$pid2)
  if ($pid2 -eq $alvo) {
    $sb = New-Object System.Text.StringBuilder 256
    [void][WEnumX]::GetWindowTextW($h, $sb, 256)
    [void]$lista.Add("hwnd=$h visivel=$([WEnumX]::IsWindowVisible($h)) titulo='$($sb.ToString())'")
  }
  return $true
}
[void][WEnumX]::EnumWindows($cb, [IntPtr]::Zero)
return $lista

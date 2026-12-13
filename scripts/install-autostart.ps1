<#
.SYNOPSIS
  Starts Universal Remote automatically (hidden) every time you sign in to Windows.

.PARAMETER Elevated
  Run with admin rights, so the remote can also control admin windows (Task Manager,
  installers). Windows blocks input from normal apps into elevated ones. Requires an
  elevated PowerShell to install.
#>
param([switch]$Elevated)

$ErrorActionPreference = 'Stop'
$TaskName = 'Universal Remote'
$root = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node -ErrorAction Stop).Source
$log = Join-Path $root 'remote.log'

Push-Location $root
try {
  if (-not (Test-Path 'node_modules')) { npm install; if ($LASTEXITCODE) { throw 'npm install failed' } }
  npm run build
  if ($LASTEXITCODE) { throw 'Building the web app failed' }
} finally { Pop-Location }

# PowerShell -WindowStyle Hidden keeps a console window from sitting on the desktop.
$command = "Set-Location -LiteralPath '$root'; & '$node' server/src/index.js *>> '$log'"
$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command `"$command`"" `
  -WorkingDirectory $root
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
# Interactive logon: the server must run in your desktop session to see the screen and send input.
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel $(if ($Elevated) { 'Highest' } else { 'Limited' })
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName

Write-Host "Installed. Universal Remote now starts when you sign in (it's starting now)."
Write-Host "Logs: $log"
Write-Host "Remove with: npm run autostart:remove"

# Removes the scheduled task created by install-autostart.ps1 and stops the running server.
$ErrorActionPreference = 'Stop'
$TaskName = 'Universal Remote'

if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
  Write-Host 'Autostart removed.'
} else {
  Write-Host 'Autostart was not installed.'
}

# The task runs node through PowerShell, so stop the server process itself too.
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
  Where-Object { $_.CommandLine -like '*server/src/index.js*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force; Write-Host "Stopped server (PID $($_.ProcessId))." }

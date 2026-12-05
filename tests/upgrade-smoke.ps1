param(
  [Parameter(Mandatory=$true)][string]$Setup,
  [Parameter(Mandatory=$true)][string]$InstallDir,
  [Parameter(Mandatory=$true)][string]$BackupDir
)
$ErrorActionPreference = 'Stop'
$setupPath = (Resolve-Path -LiteralPath $Setup).Path
$installPath = (Resolve-Path -LiteralPath $InstallDir).Path.TrimEnd('\')
$exePath = Join-Path $installPath 'AI 사용량.exe'
$dataPath = Join-Path $installPath 'data'
if (-not (Test-Path -LiteralPath $exePath) -or -not (Test-Path -LiteralPath (Join-Path $dataPath 'data.json'))) {
  throw 'An existing installed app and account data are required'
}
Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq $exePath -and $_.CommandLine -notmatch '--type=' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId }
Start-Sleep -Milliseconds 500
if (Test-Path -LiteralPath $BackupDir) { throw 'Use a new backup directory for each check' }
New-Item -ItemType Directory -Path $BackupDir | Out-Null
Copy-Item -LiteralPath $dataPath -Destination (Join-Path $BackupDir 'data') -Recurse
$before = @(Get-ChildItem -LiteralPath $dataPath -File -Recurse | ForEach-Object {
  [pscustomobject]@{Path=$_.FullName;Hash=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash}
})
$before | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $BackupDir 'manifest.json') -Encoding UTF8
$installer = Start-Process -FilePath $setupPath -ArgumentList '/S' -WindowStyle Hidden -Wait -PassThru
if ($installer.ExitCode -ne 0) { throw "Installer failed: $($installer.ExitCode). Backup retained at $BackupDir" }
foreach ($entry in $before) {
  if (-not (Test-Path -LiteralPath $entry.Path) -or (Get-FileHash -LiteralPath $entry.Path -Algorithm SHA256).Hash -ne $entry.Hash) {
    throw "Upgrade changed saved data. Full backup retained at $BackupDir"
  }
}
Write-Output "In-place upgrade passed: all $($before.Count) saved data files unchanged"

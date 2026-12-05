$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw '.NET Framework C# compiler not found' }
$output = Join-Path $PSScriptRoot '../src/bin/hidelaunch.exe'
& $compiler /nologo /target:winexe /optimize+ "/out:$output" (Join-Path $PSScriptRoot 'HideLaunch.cs')
if ($LASTEXITCODE -ne 0) { throw 'Hidden launcher build failed' }
Write-Output 'Built GUI-subsystem hidden launcher (no console window)'

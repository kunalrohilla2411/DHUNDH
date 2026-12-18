param([switch]$MockAuth)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (!(Test-Path .venv/Scripts/python.exe)) { python -m venv .venv }
$python = (Resolve-Path .venv/Scripts/python.exe).Path
$entry = 'app.main:app'
$requirements = 'backend/requirements.txt'
if ($MockAuth) {
    $env:DHUNDH_MOCK_AUTH = '1'
    $env:VITE_MOCK_AUTH = '1'
    $entry = 'app.dev:app'
    $requirements = 'backend/requirements-dev.txt'
}
& $python -m pip install -r $requirements
if ($LASTEXITCODE) { throw 'Backend install failed' }
Push-Location frontend
try {
    if (!(Test-Path node_modules/.bin/vite.cmd) -or !(Test-Path node_modules/aws-amplify)) { npm.cmd ci; if ($LASTEXITCODE) { throw 'Frontend install failed' } }
    $server = Start-Process -WindowStyle Hidden -PassThru -WorkingDirectory "$PSScriptRoot/backend" -FilePath $python -ArgumentList "-m uvicorn $entry --port 8000 --no-proxy-headers" -RedirectStandardOutput "$PSScriptRoot/backend/output.log" -RedirectStandardError "$PSScriptRoot/backend/server.log"
    Start-Sleep -Seconds 2
    if ($server.HasExited) { throw 'API failed to start; check backend/server.log and port 8000' }
    npm.cmd run dev -- --strictPort
} finally {
    if ($server -and !$server.HasExited) { Stop-Process -Id $server.Id }
    Pop-Location
}
# Only include Lambda application code, never local DB, mock router, logs, tests or dotenv files.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$stage = Join-Path $root ".sam-source"
New-Item -ItemType Directory -Path "$stage/app/data" -Force | Out-Null
foreach ($module in "accounts","engine","main","providers","storage") {
    Copy-Item -LiteralPath "$root/backend/app/$module.py" -Destination "$stage/app/"
}
Copy-Item -LiteralPath "$root/backend/app/data/nh.json" -Destination "$stage/app/data/"
Copy-Item -LiteralPath "$root/backend/requirements.txt" -Destination $stage
$files = Get-ChildItem -LiteralPath $stage -Recurse -Force -File
if ($files.Count -ne 7) { throw "Unexpected files in .sam-source. Inspect before packaging." }
Write-Output "Staged Lambda source in $stage"

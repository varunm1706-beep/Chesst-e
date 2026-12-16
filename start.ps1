$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$python = Join-Path $PSScriptRoot '.venv/Scripts/python.exe'

if (-not (Test-Path -LiteralPath $python)) {
    python -m venv .venv
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
$hasPythonDeps = & $python -c "import importlib.util as u; print(all(u.find_spec(name) for name in ('chess', 'zstandard', 'tzdata')))"
if ($hasPythonDeps -ne 'True') {
    & $python -m pip install -r requirements.txt --disable-pip-version-check
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
if (-not (Test-Path -LiteralPath 'node_modules/.bin/vite.cmd')) {
    npm.cmd ci --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
npm.cmd run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& $python -m server.app @args
exit $LASTEXITCODE

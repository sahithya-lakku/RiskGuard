# Starts the ML service (port 5001) and the backend + frontend (port 3000) in two windows.
# First run installs dependencies. Usage:  powershell -ExecutionPolicy Bypass -File .\start-windows.ps1
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ml = Join-Path $root 'ml-service'
$be = Join-Path $root 'backend'

if (-not (Test-Path (Join-Path $ml '.venv'))) {
    Write-Host 'Creating Python virtual environment...'
    python -m venv (Join-Path $ml '.venv')
    & (Join-Path $ml '.venv\Scripts\python.exe') -m pip install -r (Join-Path $ml 'requirements.txt')
}
if (-not (Test-Path (Join-Path $be 'node_modules'))) {
    Write-Host 'Installing backend packages...'
    Push-Location $be; npm install; Pop-Location
}

Start-Process powershell -WorkingDirectory $ml -ArgumentList '-NoExit', '-Command', '.\.venv\Scripts\python.exe -m waitress --port=5001 wsgi:app'
Start-Process powershell -WorkingDirectory $be -ArgumentList '-NoExit', '-Command', 'npm start'
Write-Host 'ML service : http://localhost:5001/health'
Write-Host 'App        : http://localhost:3000'
Write-Host 'Admin      : http://localhost:3000/admin'

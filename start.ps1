# Single-command startup for BharathMart's full Docker stack.
#
# Usage (from the repo root, in PowerShell):
#   .\start.ps1
#
# What this does that a bare `docker compose up -d --build` doesn't:
#   1. Tears down any leftover containers/networks from a previous run
#      first (`down --remove-orphans`). A run that failed partway through
#      (e.g. a host port conflict) leaves containers stuck in `Created`
#      state, which silently blocks the next `up` from starting them --
#      this is exactly what happened when ai-recommendation's port 8001
#      was taken and postgres/backend/frontend never actually started.
#      (That's also why the ai-* services now use `expose` instead of
#      `ports` in docker-compose.yml -- see the port map at its top -- so
#      an AI-service port collision can no longer take the whole stack
#      down with it.)
#   2. Checks the host ports THIS stack still does bind (Postgres, Redis,
#      backend, frontend) aren't already taken by something else -- e.g. a
#      native Postgres/Redis install or another project's Compose stack --
#      and fails fast with a clear message instead of letting
#      `docker compose up` fail deep into a partial startup.
#   3. Builds and starts everything.
#   4. Actually WAITS for the backend's healthcheck (hits /api/health)
#      instead of returning the instant containers, so you know the app
#      is really up -- not just that `docker compose up` exited 0.

$ErrorActionPreference = "Stop"

# Host ports this stack binds via `docker compose up` (base + the
# auto-loaded docker-compose.override.yml — see the port map at the top of
# docker-compose.yml). Keep this list in sync with that file.
$bharathmartPorts = @{
    15432 = "postgres"
    16379 = "redis"
    14000 = "backend"
    15000 = "crm"
    15173 = "frontend (dev, via docker-compose.override.yml)"
}

Write-Host "==> Checking that required host ports are free..." -ForegroundColor Cyan
$portConflict = $false
foreach ($port in $bharathmartPorts.Keys) {
    $inUse = Test-NetConnection -ComputerName "127.0.0.1" -Port $port -InformationLevel Quiet -WarningAction SilentlyContinue
    if ($inUse) {
        Write-Host "    x Port $port ($($bharathmartPorts[$port])) is already in use." -ForegroundColor Red
        $portConflict = $true
    }
}

if ($portConflict) {
    Write-Host ""
    Write-Host "One or more ports BharathMart needs are already taken by something" -ForegroundColor Red
    Write-Host "else on this machine (a leftover BharathMart container, a locally" -ForegroundColor Red
    Write-Host "installed Postgres/Redis, or another project's stack)." -ForegroundColor Red
    Write-Host ""
    Write-Host "Try:"
    Write-Host "  1. docker compose down --remove-orphans   (clears a stuck previous run)"
    Write-Host "  2. If that doesn't free it, find and stop whatever else is bound to"
    Write-Host "     the port(s) listed above, e.g.:"
    Write-Host "       Get-Process -Id (Get-NetTCPConnection -LocalPort <port>).OwningProcess"
    Write-Host ""
    exit 1
}
Write-Host "    OK - all required ports are free." -ForegroundColor Green
Write-Host ""

Write-Host "==> Stopping any previous BharathMart containers..." -ForegroundColor Cyan
docker compose down --remove-orphans

Write-Host "==> Building and starting the stack (this can take a few minutes the first time)..." -ForegroundColor Cyan
docker compose up -d --build

Write-Host "==> Waiting for backend to be healthy..." -ForegroundColor Cyan
$maxAttempts = 60
$attempt = 0
$healthy = $false

while ($attempt -lt $maxAttempts) {
    $status = docker compose ps --format json backend 2>$null | ConvertFrom-Json -ErrorAction SilentlyContinue
    if ($status -and $status.Health -eq "healthy") {
        $healthy = $true
        break
    }
    Start-Sleep -Seconds 2
    $attempt++
}

if (-not $healthy) {
    Write-Host ""
    Write-Host "Backend did not become healthy in time. Showing recent logs:" -ForegroundColor Red
    docker compose logs backend --tail=80
    Write-Host ""
    Write-Host "Full status:" -ForegroundColor Red
    docker compose ps -a
    exit 1
}

Write-Host ""
Write-Host "==> BharathMart is up." -ForegroundColor Green
Write-Host "    Frontend:  http://localhost:15173  (dev, hot-reload -- auto-loaded via docker-compose.override.yml)"
Write-Host "    Backend:   http://localhost:14000/api/health"
Write-Host "    Operations CRM: http://localhost:15000/api/health"
Write-Host ""
Write-Host "Logs:   docker compose logs -f backend"
Write-Host "Stop:   docker compose down"

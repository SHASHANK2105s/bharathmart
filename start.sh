#!/usr/bin/env bash
# Single-command startup for BharathMart's full Docker stack.
#
# Usage (from the repo root):
#   ./start.sh
#
# See start.ps1 (Windows equivalent) for the full explanation of why this
# exists instead of a bare `docker compose up -d --build`.
set -euo pipefail

# Host ports this stack binds via `docker compose up` (base + the
# auto-loaded docker-compose.override.yml — see the port map at the top of
# docker-compose.yml). Keep this list in sync with that file.
declare -A BHARATHMART_PORTS=(
  [15432]="postgres"
  [16379]="redis"
  [14000]="backend"
  [15000]="crm"
  [15173]="frontend (dev, via docker-compose.override.yml)"
)

echo "==> Checking that required host ports are free..."
port_conflict=false
for port in "${!BHARATHMART_PORTS[@]}"; do
  # /dev/tcp is a bash builtin (no extra tooling needed); a successful
  # connect means something is already listening on that port.
  if (exec 3<>"/dev/tcp/127.0.0.1/${port}") 2>/dev/null; then
    exec 3<&- 3>&-
    echo "    ✗ Port ${port} (${BHARATHMART_PORTS[$port]}) is already in use."
    port_conflict=true
  fi
done

if [ "$port_conflict" = "true" ]; then
  echo ""
  echo "One or more ports BharathMart needs are already taken by something"
  echo "else on this machine (a leftover BharathMart container, a locally"
  echo "installed Postgres/Redis, or another project's stack)."
  echo ""
  echo "Try:"
  echo "  1. docker compose down --remove-orphans   (clears a stuck previous run)"
  echo "  2. If that doesn't free it, find and stop whatever else is bound to"
  echo "     the port(s) listed above (e.g. 'lsof -i :<port>' or"
  echo "     'sudo ss -ltnp | grep <port>' on Linux/Mac)."
  echo ""
  exit 1
fi
echo "    ✓ All required ports are free."
echo ""

echo "==> Stopping any previous BharathMart containers..."
docker compose down --remove-orphans

echo "==> Building and starting the stack (this can take a few minutes the first time)..."
docker compose up -d --build

echo "==> Waiting for backend to be healthy..."
attempt=0
max_attempts=60
healthy=false

while [ "$attempt" -lt "$max_attempts" ]; do
  status=$(docker compose ps --format json backend 2>/dev/null | grep -o '"Health":"[^"]*"' | cut -d'"' -f4 || true)
  if [ "$status" = "healthy" ]; then
    healthy=true
    break
  fi
  sleep 2
  attempt=$((attempt + 1))
done

if [ "$healthy" != "true" ]; then
  echo ""
  echo "Backend did not become healthy in time. Recent logs:"
  docker compose logs backend --tail=80
  echo ""
  echo "Full status:"
  docker compose ps -a
  exit 1
fi

echo ""
echo "==> BharathMart is up."
echo "    Frontend:  http://localhost:15173  (dev, hot-reload — auto-loaded via docker-compose.override.yml)"
echo "    Backend:   http://localhost:14000/api/health"
echo "    Operations CRM: http://localhost:15000/api/health"
echo ""
echo "Logs:   docker compose logs -f backend"
echo "Stop:   docker compose down"

#!/usr/bin/env bash
set -eo pipefail

PROJECT_DIR="/home/funboy/apps/funboy-onchain-analysis"
cd "${PROJECT_DIR}"

export NODE_OPTIONS="--max-old-space-size=4096"
export NODE_ENV="production"
export PATH="/home/funboy/.local/share/pnpm:/home/funboy/.nvm/versions/node/v24.18.0/bin:/usr/local/bin:/usr/bin:/bin"

# Assicura che non vi siano processi workerd residui prima del bootstrap
pkill -f "workerd serve --binary" 2>/dev/null || true
sleep 1

echo "[binhack-runner] Avvio wrangler dev per binhack (port 8787)..."
exec /home/funboy/.nvm/versions/node/v24.18.0/bin/node \
  --import ./scripts/sites-env.mjs \
  ./node_modules/wrangler/bin/wrangler.js dev \
  --config dist/server/wrangler.json \
  --local \
  --persist-to .wrangler/state \
  --ip 127.0.0.1 \
  --port 8787 \
  --inspector-port 0 \
  --log-level warn \
  --live-reload false

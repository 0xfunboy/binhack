#!/usr/bin/env bash
set -eo pipefail

PROJECT_DIR="/home/funboy/apps/funboy-onchain-analysis"
cd "${PROJECT_DIR}"

export NODE_OPTIONS="--max-old-space-size=4096"
export NODE_ENV="production"
export PATH="/home/funboy/.local/share/pnpm:/home/funboy/.nvm/versions/node/v24.18.0/bin:/usr/local/bin:/usr/bin:/bin"

# Cleanup on exit or signals
cleanup() {
  echo "[binhack-runner] Ricevuto segnale di terminazione, arresto processi figli..."
  if [[ -n "${APP_PID:-}" ]] && kill -0 "${APP_PID}" 2>/dev/null; then
    # Termina l'albero di processi
    pkill -P "${APP_PID}" 2>/dev/null || true
    kill -TERM "${APP_PID}" 2>/dev/null || true
    wait "${APP_PID}" 2>/dev/null || true
  fi
  # Assicura che nessun processo workerd rimasto appeso blocchi la porta 8787
  pkill -f "workerd.*8787" 2>/dev/null || true
  exit 0
}

trap cleanup SIGTERM SIGINT SIGHUP

echo "[binhack-runner] Avvio wrangler dev per binhack (port 8787)..."
/home/funboy/.nvm/versions/node/v24.18.0/bin/node \
  --import ./scripts/sites-env.mjs \
  ./node_modules/wrangler/bin/wrangler.js dev \
  --config dist/server/wrangler.json \
  --local \
  --persist-to .wrangler/state \
  --ip 127.0.0.1 \
  --port 8787 \
  --inspector-port 0 &

APP_PID=$!
echo "[binhack-runner] Server avviato con PID ${APP_PID}. Attesa inizializzazione porta 8787..."

# Attesa iniziale fino a 30 secondi che la porta 8787 risponda
READY=0
for i in {1..30}; do
  if ! kill -0 "${APP_PID}" 2>/dev/null; then
    echo "[binhack-runner] Processo principale terminato inaspettatamente durante il bootstrap!"
    exit 1
  fi
  if curl -s -f -m 2 http://127.0.0.1:8787/ >/dev/null 2>&1; then
    READY=1
    echo "[binhack-runner] Porta 8787 PRONTA e verificata in ${i}s."
    break
  fi
  sleep 1
done

if [[ ${READY} -eq 0 ]]; then
  echo "[binhack-runner] TIMEOUT: la porta 8787 non ha risposto entro 30s."
  pkill -P "${APP_PID}" 2>/dev/null || true
  kill -9 "${APP_PID}" 2>/dev/null || true
  exit 1
fi

# Loop continuo di monitoraggio attivo (ogni 5 secondi)
FAIL_COUNT=0
while true; do
  # 1. Verifica che il processo principale esista ancora
  if ! kill -0 "${APP_PID}" 2>/dev/null; then
    echo "[binhack-runner] Il processo principale ${APP_PID} è morto!"
    exit 1
  fi

  # 2. Verifica che risponda su HTTP locale
  if curl -s -f -m 3 http://127.0.0.1:8787/ >/dev/null 2>&1; then
    FAIL_COUNT=0
  else
    FAIL_COUNT=$((FAIL_COUNT + 1))
    echo "[binhack-runner] Controllo salute HTTP fallito (${FAIL_COUNT}/2)..."
    if [[ ${FAIL_COUNT} -ge 2 ]]; then
      echo "[binhack-runner] ATTENZIONE: Porta 8787 bloccata o workerd terminato! Uscita forzata per innescare riavvio immediato da systemd..."
      pkill -P "${APP_PID}" 2>/dev/null || true
      kill -9 "${APP_PID}" 2>/dev/null || true
      pkill -f "workerd.*8787" 2>/dev/null || true
      exit 1
    fi
  fi

  sleep 5
done


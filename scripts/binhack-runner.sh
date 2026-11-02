#!/usr/bin/env bash
set -eo pipefail

PROJECT_DIR="/home/funboy/apps/funboy-onchain-analysis"
cd "${PROJECT_DIR}"

export NODE_OPTIONS="--max-old-space-size=4096"
export NODE_ENV="production"
export PATH="/home/funboy/.local/share/pnpm:/home/funboy/.nvm/versions/node/v24.18.0/bin:/usr/local/bin:/usr/bin:/bin"

# Soglia limite RSS in KB per workerd prima di innescare il riciclo proattivo trasparente (600 MB)
MAX_RSS_KB=614400
HEALTH_ENDPOINT="http://127.0.0.1:8787/api/status"

APP_PID=""

# Cleanup su uscita o segnali di terminazione
cleanup() {
  echo "[binhack-runner] Ricevuto segnale di terminazione, arresto processi figli..."
  if [[ -n "${APP_PID:-}" ]] && kill -0 "${APP_PID}" 2>/dev/null; then
    pkill -P "${APP_PID}" 2>/dev/null || true
    kill -TERM "${APP_PID}" 2>/dev/null || true
    wait "${APP_PID}" 2>/dev/null || true
  fi
  pkill -f "workerd.*8787" 2>/dev/null || true
  exit 0
}

trap cleanup SIGTERM SIGINT SIGHUP

start_server() {
  echo "[binhack-runner] Avvio wrangler dev per binhack (port 8787)..."
  /home/funboy/.nvm/versions/node/v24.18.0/bin/node \
    --import ./scripts/sites-env.mjs \
    ./node_modules/wrangler/bin/wrangler.js dev \
    --config dist/server/wrangler.json \
    --local \
    --persist-to .wrangler/state \
    --ip 127.0.0.1 \
    --port 8787 \
    --inspector-port 0 \
    --log-level warn \
    --live-reload false &

  APP_PID=$!
  echo "[binhack-runner] Server avviato con PID ${APP_PID}. Attesa inizializzazione porta 8787..."

  READY=0
  for i in {1..30}; do
    if ! kill -0 "${APP_PID}" 2>/dev/null; then
      echo "[binhack-runner] Processo principale terminato inaspettatamente durante il bootstrap!"
      return 1
    fi
    if curl -s -f -m 2 "${HEALTH_ENDPOINT}" >/dev/null 2>&1; then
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
    return 1
  fi
  return 0
}

# Avvio iniziale
if ! start_server; then
  exit 1
fi

# Loop continuo di monitoraggio attivo (ogni 10 secondi)
FAIL_COUNT=0
while true; do
  # 1. Verifica che il processo principale esista ancora
  if ! kill -0 "${APP_PID}" 2>/dev/null; then
    echo "[binhack-runner] Il processo principale ${APP_PID} è morto! Riavvio automatico in corso..."
    pkill -f "workerd.*8787" 2>/dev/null || true
    if ! start_server; then
      exit 1
    fi
    FAIL_COUNT=0
    sleep 10
    continue
  fi

  # 2. Controllo memoria proattivo (Memory Guard) su workerd
  WORKERD_RSS=$(ps -o rss,comm -C workerd 2>/dev/null | awk '{sum+=$1} END {print sum+0}')
  if [[ "${WORKERD_RSS}" -gt "${MAX_RSS_KB}" ]]; then
    WORKERD_MB=$((WORKERD_RSS / 1024))
    echo "[binhack-runner] Memory Guard: workerd RSS (${WORKERD_MB} MB) ha superato la soglia di sicurezza ($((MAX_RSS_KB / 1024)) MB). Riciclo preventivo e trasparente..."
    pkill -P "${APP_PID}" 2>/dev/null || true
    kill -TERM "${APP_PID}" 2>/dev/null || true
    sleep 1
    pkill -f "workerd.*8787" 2>/dev/null || true
    if ! start_server; then
      exit 1
    fi
    FAIL_COUNT=0
    sleep 10
    continue
  fi

  # 3. Verifica salute HTTP su endpoint ultra-leggero (nessun render SSR)
  if curl -s -f -m 3 "${HEALTH_ENDPOINT}" >/dev/null 2>&1; then
    FAIL_COUNT=0
  else
    FAIL_COUNT=$((FAIL_COUNT + 1))
    echo "[binhack-runner] Controllo salute HTTP fallito (${FAIL_COUNT}/2)..."
    if [[ ${FAIL_COUNT} -ge 2 ]]; then
      echo "[binhack-runner] ATTENZIONE: Porta 8787 bloccata o workerd non risponde! Riavvio immediato del processo..."
      pkill -P "${APP_PID}" 2>/dev/null || true
      kill -9 "${APP_PID}" 2>/dev/null || true
      pkill -f "workerd.*8787" 2>/dev/null || true
      if ! start_server; then
        exit 1
      fi
      FAIL_COUNT=0
    fi
  fi

  sleep 10
done

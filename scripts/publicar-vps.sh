#!/usr/bin/env bash
# Publica o app na VPS: monta aqui, envia e troca. Uso: npm run publicar
# As variaveis moram em /opt/neurojitsu/.env na VPS. Mudou la, rode de novo.
set -euo pipefail
cd "$(dirname "$0")/.."
VPS=${VPS:-getfy-vps}

publicas=$(ssh "$VPS" "grep '^VITE_' /opt/neurojitsu/.env")
while IFS='=' read -r nome valor; do export "$nome=$valor"; done <<< "$publicas"
npm run -s build

ssh "$VPS" 'rm -rf /opt/neurojitsu/novo && mkdir -p /opt/neurojitsu/novo'
tar czf - package.json servidor.mjs api src/lib dist | ssh "$VPS" 'tar xzf - --no-same-owner -C /opt/neurojitsu/novo'
rm -rf dist  # este pacote fala com o banco de verdade: os testes de tela precisam do pacote limpo

ssh "$VPS" bash -s <<'REMOTO'
set -euo pipefail
cd /opt/neurojitsu
subir() {
  docker rm -f neurojitsu >/dev/null 2>&1 || true
  docker run -d --name neurojitsu --restart unless-stopped --network easypanel \
    --user node --read-only --cap-drop ALL --security-opt no-new-privileges --memory 512m \
    --env-file .env -v /opt/neurojitsu/app:/app:ro -w /app node:24-alpine node servidor.mjs >/dev/null
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    sleep 1
    docker exec neurojitsu wget -qO /dev/null http://127.0.0.1:3000/ 2>/dev/null && return 0
  done
  return 1
}
chmod -R a+rX novo
rm -rf anterior
if [ -d app ]; then mv app anterior; fi
mv novo app
if subir; then echo "no ar"; exit 0; fi
docker logs --tail 20 neurojitsu || true
if [ -d anterior ]; then rm -rf app; mv anterior app; subir; echo "nao subiu: voltei a versao anterior"; fi
exit 1
REMOTO

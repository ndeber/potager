#!/bin/zsh
set -eu
cd -- "$(dirname -- "$0")"

if /usr/bin/curl -fsS --max-time 1 http://127.0.0.1:4317/api/health 2>/dev/null | /usr/bin/grep -q '"localOnly":true'; then
  /usr/bin/open http://127.0.0.1:4317
  exit 0
fi

potager_node="$(command -v node || true)"
if [[ -z "$potager_node" ]]; then
  for candidate in "$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node" /opt/homebrew/bin/node /usr/local/bin/node; do
    if [[ -x "$candidate" ]]; then potager_node="$candidate"; break; fi
  done
fi
if [[ -z "$potager_node" ]]; then
  print 'Node.js 22.13 ou une version plus récente est nécessaire pour lancer Potager.'
  print 'Installez la version LTS depuis https://nodejs.org/ puis relancez ce fichier.'
  read '?Appuyez sur Entrée pour fermer.'
  exit 1
fi
if ! "$potager_node" -e 'require("node:sqlite");' >/dev/null 2>&1; then
  print 'Cette version de Node.js ne fournit pas le moteur nécessaire. Installez Node.js LTS.'
  read '?Appuyez sur Entrée pour fermer.'
  exit 1
fi

potager_pid=''
potager_stop() {
  if [[ -n "$potager_pid" ]] && kill -0 "$potager_pid" 2>/dev/null; then
    kill -TERM "$potager_pid" 2>/dev/null || true
    wait "$potager_pid" 2>/dev/null || true
  fi
}
trap 'potager_stop' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

print 'Préparation de Potager… Le navigateur s’ouvrira dès que l’application sera prête.'
"$potager_node" run.mjs &
potager_pid=$!
# Le premier téléchargement des illustrations peut dépasser trente secondes.
# Attendre tant que Potager démarre, tout en laissant Ctrl+C interrompre proprement.
while true; do
  if /usr/bin/curl -fsS --max-time 1 http://127.0.0.1:4317/api/health 2>/dev/null | /usr/bin/grep -q '"localOnly":true'; then
    /usr/bin/open http://127.0.0.1:4317
    break
  fi
  if ! kill -0 "$potager_pid" 2>/dev/null; then
    print 'Le lancement a échoué. Consultez le message ci-dessus.'
    wait "$potager_pid" 2>/dev/null || true
    read '?Appuyez sur Entrée pour fermer.'
    exit 1
  fi
  sleep 1
done
wait "$potager_pid"

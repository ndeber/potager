#!/bin/zsh
set -eu
cd -- "$(dirname -- "$0")"
potager_node="$(command -v node || true)"
if [[ -z "$potager_node" ]]; then
  for candidate in "$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node" /opt/homebrew/bin/node /usr/local/bin/node; do
    if [[ -x "$candidate" ]]; then potager_node="$candidate"; break; fi
  done
fi
if [[ -z "$potager_node" ]]; then
  print 'Node.js est nécessaire. Utilisez la même installation que pour Lancer Potager.'
  read '?Appuyez sur Entrée pour fermer.'
  exit 1
fi
print 'Compléter les photos publiques des légumes depuis Wikimedia Commons.'
print 'Potager peut rester ouvert. Aucune donnée personnelle n’est envoyée.'
print 'Les photos déjà présentes seront conservées. Les pauses de Wikimedia sont suivies automatiquement.'
print 'Laissez cette fenêtre ouverte : jusqu’à trois passages, pendant quinze minutes au maximum.'
if "$potager_node" public/crop-photos/download.mjs --wait-for-rate-limit; then
  print 'Les photos sont prêtes. Actualisez la page Potager dans votre navigateur.'
else
  print 'La reprise automatique est terminée. Les photos reçues sont conservées ; certaines restent indisponibles.'
  print 'Actualisez Potager pour afficher les photos reçues.'
fi
read '?Appuyez sur Entrée pour fermer.'

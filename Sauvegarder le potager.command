#!/bin/zsh
set -eu
cd -- "${0:A:h}"
destination=$(/usr/bin/osascript -e 'POSIX path of (choose folder with prompt "Où sauvegarder les données du potager ?")') || exit 0
if ! python3 scripts/sauvegarder.py "$destination"; then
  print "La sauvegarde a échoué."
  read '?Appuyez sur Entrée pour fermer.'
  exit 1
fi
read '?Sauvegarde terminée. Appuyez sur Entrée pour fermer.'

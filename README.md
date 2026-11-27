# Potager

Application personnelle de planification et de suivi du jardin. Le serveur Node.js écoute sur l’adresse locale. La base SQLite conserve les bacs, les fiches et l’historique. Les illustrations, le catalogue source et les sauvegardes accompagnent la base dans le dossier de données.

## Démarrer sur un autre ordinateur

1. Installer Node.js 24 LTS. Aucune dépendance npm à installer.
2. Placer le code dans un dossier `Potager/code/`. Pour retrouver un jardin existant, décompresser son archive privée dans un **nouveau** dossier `Potager/`. On doit obtenir `Potager/data/potager.sqlite` à côté de `Potager/code/`.
3. Sur Mac, double-cliquer sur **Lancer Potager.command** dans `code/`. Depuis un terminal, se placer dans `code/` et exécuter `node run.mjs`. Ouvrir `http://127.0.0.1:4317`.
4. Vérifier les bacs, le nombre de fiches, les cultures et une illustration avant de reprendre les saisies.

Pour créer un jardin vide, démarrer avec un dossier de données neuf. Pour choisir un autre dossier ou tester une restauration pendant que le jardin habituel est ouvert, utiliser une adresse de données explicite et un port distinct, par exemple depuis le dossier du code.

```sh
POTAGER_DATA_DIR="/chemin/vers/la/restauration/data" POTAGER_PORT=4320 node run.mjs
```

## Ce que l’on versionne

| Emplacement | Contenu |
| --- | --- |
| `code/` | Serveur, moteur de planification, interface, tests, lanceurs et outil de sauvegarde. C’est le périmètre du dépôt Git. |
| `data/` | Base SQLite, catalogue et fiches de toutes provenances, validations, réglages, lots, journal, données de culture, médias, crédits et sauvegardes antérieures. |
| `archives-projet/` dans une archive étendue | PDF sources et fiches de travail, rapports, anciens outils de préparation et notes du projet. |

Les tests unitaires utilisent des exemples. Sept tests supplémentaires utilisent le catalogue privé s’il est présent. Lancer `npm test` depuis `code/`. La variable `POTAGER_TEST_CATALOGUE` permet de choisir explicitement le catalogue à tester.

## Sauvegarder

Depuis `code/`, avec Python 3, choisir un dossier sur un disque externe ou un dossier privé synchronisé. Pour un dossier synchronisé, attendre la fin du transfert avant de compter sur la copie distante. Le jardin peut rester ouvert. Si des données changent pendant la copie, la commande demande de relancer.

```sh
python3 scripts/sauvegarder.py "/chemin/vers/Sauvegardes-Potager"
```

Sur Mac, **Sauvegarder le potager.command** propose de choisir le dossier dans le Finder. Chaque exécution y écrit une archive ZIP datée. La sauvegarde utilise une copie cohérente de SQLite qui intègre les écritures validées du journal WAL. Elle vérifie la base, la présence des médias référencés et la lisibilité des fichiers du ZIP. Elle n’efface aucune sauvegarde antérieure. Le ZIP contient des données personnelles, le support ou l’espace de stockage doit être privé.

Pour inclure aussi les documents de travail et les PDF du projet d’origine, ajouter `--archives-projet "/chemin/vers/Potager"`. Les anciens scripts d’atelier présents dans ces archives gardent leur disposition et leurs hypothèses historiques. Le lancement du jardin et la restauration des fiches utilisent uniquement `code/` et `data/`.

Les exports JSON disponibles dans les réglages restent pratiques pour exporter l’état du jardin, les photos du journal et les schémas. L’archive ZIP ajoute notamment le catalogue source, les illustrations des fiches, leurs crédits et les sauvegardes antérieures.

## Publication du code

Le dépôt GitHub public `ndeber/potager` est destiné au contenu de `code/`, sur la branche `main`. Les archives du jardin, les fiches et leurs illustrations sont conservées dans un espace privé. L’étape d’hébergement de l’application demande un emplacement persistant pour `POTAGER_DATA_DIR`, une sauvegarde indépendante et un accès réservé au jardin.
